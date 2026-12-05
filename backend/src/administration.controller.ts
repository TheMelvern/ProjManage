import { EmailTokenService } from './email-token.service';
import { recordActivity } from './portal-activity';
import { MembershipStatus, Prisma } from '@prisma/client';
import { assertAdminContinuity, canChangeMembershipStatus, configurablePermissions, deletedRoleMarker, effectiveCustomRole, effectiveSystemRole, listWorkspaceRoles, lockRoleAssignments, lookupRole, suspendedRoleMarker, overrideKey, overridePrefix, membershipPermissions, permissionOverride, permissionCatalog, unassignedRole, systemRoles } from './role-permissions';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEmail, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';
import { notifyReviewers } from './review-notifications';

class AddUserDto {
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(configurablePermissions.length)
  @IsIn(configurablePermissions, { each: true }) permissions?: string[];
  @IsString() @MinLength(1) @MaxLength(100) name!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(100) department?: string;
}

class MembershipProposalDto {
  @IsUUID() membershipId!: string;
  @IsOptional() @IsString() @MaxLength(60) role?: string;
  @IsOptional() @IsIn(Object.values(MembershipStatus)) status?: MembershipStatus;
  @IsOptional() @IsIn(Object.values(MembershipStatus)) previousStatus?: MembershipStatus;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(configurablePermissions.length)
  @IsIn(configurablePermissions, { each: true }) permissions?: string[];
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(permissionCatalog.length)
  @IsIn(permissionCatalog.map(item => item.key), { each: true }) previousEffectivePermissions?: string[];
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

class RolePermissionsDto {
  @IsArray() @ArrayUnique() @ArrayMaxSize(configurablePermissions.length)
  @IsIn(configurablePermissions, { each: true }) permissions!: string[];
}

class RoleStatusDto {
  @IsBoolean() suspended!: boolean;
}

class CreateRoleDto extends RolePermissionsDto {
  @IsString() @MinLength(2) @MaxLength(60) name!: string;
  @IsOptional() @IsString() @MaxLength(240) description?: string;
}

class UpdateRolePermissionsDto extends RolePermissionsDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(60) previousName?: string;
  @IsOptional() @IsString() @MaxLength(240) description?: string;
  @IsOptional() @IsString() @MaxLength(240) previousDescription?: string;
  @IsArray() @ArrayUnique() @ArrayMaxSize(configurablePermissions.length)
  @IsIn(configurablePermissions, { each: true }) previousPermissions!: string[];
}

@Controller('admin')
@UseGuards(AuthGuard)
export class AdministrationController {
  constructor(private readonly prisma: PrismaService, private readonly tokens: EmailTokenService) {}
  private admin(req: AuthenticatedRequest) {
    if (req.principal.role !== 'ADMIN') throw new ForbiddenException('Administrator role required');
  }
  private customRoleName(value: string) {
    const name = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const nameKey = name.toLowerCase();
    if (name.length < 2 || name.length > 60) throw new BadRequestException('Enter a role name between 2 and 60 characters');
    if (nameKey.startsWith(overridePrefix) || systemRoles.some(role => role.name.toLowerCase() === nameKey || role.id.toLowerCase() === nameKey)) {
      throw new ConflictException('This name is reserved for a built-in role');
    }
    return { name, nameKey };
  }

  @Get('roles')
  async listRoles(@Req() req: AuthenticatedRequest) {
    this.admin(req);
    const roles = await listWorkspaceRoles(this.prisma, req.principal.organizationId);
    return { success: true, data: { capabilities: permissionCatalog, roles } };
  }

  @Post('roles')
  async createRole(@Req() req: AuthenticatedRequest, @Body() body: CreateRoleDto) {
    this.admin(req);
    const { organizationId, userId } = req.principal;
    const { name, nameKey } = this.customRoleName(body.name);
    try {
      const role = await this.prisma.$transaction(async tx => {
        const created = await tx.customRole.create({ data: {
          organizationId, name, nameKey, description: body.description?.trim() ?? '', permissions: ['work.self', ...body.permissions],
        } });
        await recordActivity(tx, {
          organizationId, actorId: userId, action: 'ROLE_CREATED', entityType: 'CUSTOM_ROLE', entityId: created.id,
        }, name + ' is ready to assign.');
        return created;
      });
      return { success: true, data: effectiveCustomRole(role) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A role with this name already exists');
      }
      throw error;
    }
  }

  @Patch('roles/:code/permissions')
  async updateRolePermissions(@Req() req: AuthenticatedRequest, @Param('code') code: string, @Body() body: UpdateRolePermissionsDto) {
    this.admin(req);
    const system = systemRoles.find(role => role.id === code);
    if (!system && !code.startsWith('CUSTOM:')) throw new NotFoundException('Role not found');
    if (system && typeof body.name === 'string') throw new ForbiddenException('Built-in role names are fixed');
    const rename = typeof body.name === 'string' ? this.customRoleName(body.name) : undefined;
    const { organizationId, userId } = req.principal;
    try {
      const data = await this.prisma.$transaction(async tx => {
        await lockRoleAssignments(tx, organizationId);
        const current = await tx.customRole.findFirst({ where: system
          ? { organizationId, nameKey: overrideKey(code) }
          : { organizationId, id: code.slice(7), NOT: { nameKey: { startsWith: overridePrefix } } } });
        if ((!system && !current) || current?.permissions.includes(deletedRoleMarker)) throw new NotFoundException('Role not found');
        const effective = system ? effectiveSystemRole(system, current ?? undefined) : effectiveCustomRole(current!);
        const before = effective.permissions.filter(key => configurablePermissions.includes(key));
        if (before.length !== body.previousPermissions.length || before.some(key => !body.previousPermissions.includes(key))) {
          throw new ConflictException('Permissions changed since you started editing. Refresh and try again.');
        }
        if (typeof body.description === 'string' && body.previousDescription !== effective.description) {
          throw new ConflictException('The role description changed. Refresh and try again.');
        }
        if (rename && body.previousName !== effective.name) {
          throw new ConflictException('The role name changed. Refresh and try again.');
        }
        const nameChanged = Boolean(rename && rename.name !== effective.name);
        const description = body.description?.trim() ?? effective.description;
        const permissionsChanged = before.length !== body.permissions.length || before.some(key => !body.permissions.includes(key));
        if (code === 'ADMIN' && permissionsChanged) {
          throw new ForbiddenException('Administrator permissions are fixed');
        }
        if (!permissionsChanged && !nameChanged && description === effective.description) return effective;
        const permissions = [
          ...(system ? [] : ['work.self']),
          ...(effective.suspended ? [suspendedRoleMarker] : []),
          ...body.permissions,
        ];
        if (current) {
          const result = await tx.customRole.updateMany({
            where: { id: current.id, organizationId, name: current.name, description: current.description, permissions: { equals: current.permissions } },
            data: { permissions, description, ...rename },
          });
          if (result.count !== 1) throw new ConflictException('Permissions changed since you started editing. Refresh and try again.');
        } else {
          await tx.customRole.create({ data: { organizationId, name: code, nameKey: overrideKey(code), description, permissions } });
        }
        await recordActivity(tx, {
          organizationId, actorId: userId, action: permissionsChanged ? 'ROLE_PERMISSIONS_UPDATED' : nameChanged ? 'ROLE_RENAMED' : 'ROLE_DESCRIPTION_UPDATED',
          entityType: system ? 'SYSTEM_ROLE' : 'CUSTOM_ROLE', entityId: current?.id ?? code,
        }, (rename?.name ?? effective.name));
        return system
          ? effectiveSystemRole(system, { id: code, name: code, nameKey: overrideKey(code), description, permissions })
          : effectiveCustomRole({ ...current!, ...rename, description, permissions });
      });
      return { success: true, data };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(rename ? 'A role with this name already exists' : 'Role changed since you started editing. Refresh and try again.');
      }
      throw error;
    }
  }

  @Patch('roles/:code/status')
  async setRoleStatus(@Req() req: AuthenticatedRequest, @Param('code') code: string, @Body() body: RoleStatusDto) {
    this.admin(req);
    if (code === 'ADMIN') throw new ForbiddenException('The Administrator role cannot be suspended');
    const { organizationId, userId } = req.principal;
    const data = await this.prisma.$transaction(async tx => {
      await lockRoleAssignments(tx, organizationId);
      const role = await lookupRole(tx, organizationId, code);
      if (!role) throw new NotFoundException('Role not found');
      if (role.suspended === body.suspended) return role;
      const permissions = [
        ...(role.system ? [] : ['work.self']),
        ...role.permissions.filter(key => configurablePermissions.includes(key)),
        ...(body.suspended ? [suspendedRoleMarker] : []),
      ];
      if (role.system) {
        const nameKey = overrideKey(code);
        await tx.customRole.upsert({
          where: { organizationId_nameKey: { organizationId, nameKey } },
          create: { organizationId, nameKey, name: code, description: role.description, permissions },
          update: { permissions },
        });
      } else {
        await tx.customRole.update({ where: { id: code.slice(7) }, data: { permissions } });
      }
      if (body.suspended) {
        await tx.user.updateMany({
          where: { memberships: { some: { organizationId, role: code } } },
          data: { sessionVersion: { increment: 1 } },
        });
      }
      await recordActivity(tx, {
        organizationId, actorId: userId, action: body.suspended ? 'ROLE_SUSPENDED' : 'ROLE_RESUMED',
        entityType: role.system ? 'SYSTEM_ROLE' : 'CUSTOM_ROLE', entityId: role.system ? code : code.slice(7),
      }, role.name + (body.suspended ? ' was suspended.' : ' was resumed.'));
      return { ...role, suspended: body.suspended };
    });
    return { success: true, data };
  }

  @Delete('roles/:code')
  async deleteRole(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    this.admin(req);
    if (code === 'ADMIN') throw new ForbiddenException('The Administrator role cannot be deleted');
    const system = systemRoles.find(role => role.id === code);
    if (!system && !code.startsWith('CUSTOM:')) throw new NotFoundException('Role not found');
    const { organizationId, userId } = req.principal;
    await this.prisma.$transaction(async tx => {
      await lockRoleAssignments(tx, organizationId);
      const role = await lookupRole(tx, organizationId, code);
      if (!role) throw new NotFoundException('Role not found');
      const id = system ? code : code.slice(7);
      const [assigned, pending] = await Promise.all([
        tx.membership.count({ where: { organizationId, role: code } }),
        tx.reviewRequest.count({ where: {
          organizationId, kind: 'MEMBERSHIP_UPDATE', status: 'PENDING',
          payload: { path: ['newRole'], equals: code },
        } }),
      ]);
      if (assigned || pending) {
        throw new ConflictException('Reassign members and resolve pending assignments before deleting this role.');
      }
      if (system) {
        const nameKey = overrideKey(code);
        await tx.customRole.upsert({
          where: { organizationId_nameKey: { organizationId, nameKey } },
          create: { organizationId, nameKey, name: code, description: system.description, permissions: [deletedRoleMarker] },
          update: { permissions: [deletedRoleMarker] },
        });
      } else {
        await tx.customRole.delete({ where: { id } });
      }
      await recordActivity(tx, {
        organizationId, actorId: userId, action: 'ROLE_DELETED', entityType: system ? 'SYSTEM_ROLE' : 'CUSTOM_ROLE', entityId: id,
      }, role.name + ' was deleted.');
    });
    return { success: true };
  }

  @Post('users')
  async addUser(@Req() req: AuthenticatedRequest, @Body() body: AddUserDto) {
    const { organizationId, userId, permissions } = req.principal;
    if (!permissions.includes('users.create')) throw new ForbiddenException('User creation permission required');
    const name = body.name.trim();
    if (!name) throw new BadRequestException('Enter a name');
    try {
      const baseline = membershipPermissions([], null);
      const desired = body.permissions;
      const needsReview = desired && (desired.length !== baseline.length || baseline.some(key => !desired.includes(key)));
      if (needsReview && !permissions.includes('users.edit')) throw new ForbiddenException('User edit permission required');
      const { member, review } = await this.prisma.$transaction(async tx => {
        const user = await tx.user.create({ data: { name, email: body.email.trim().toLowerCase() } });
        const membership = await tx.membership.create({ data: {
          organizationId, userId: user.id, role: unassignedRole, department: body.department?.trim() || null,
        } });
        await recordActivity(tx, { organizationId, actorId: userId, action: 'USER_CREATED', entityType: 'MEMBERSHIP', entityId: membership.id });
        const review = needsReview ? await this.createAccessReview(tx, req, {
          membershipId: membership.id, permissions: desired, reason: 'Set initial workflow access for ' + name,
        }) : null;
        if (review) await notifyReviewers(tx, organizationId, userId, review.summary, 'MEMBERSHIP_UPDATE', review.id);
        return { member: membership, review };
      });
      return { success: true, data: { membershipId: member.id, reviewId: review?.id } };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An account already uses this email');
      throw error;
    }
  }

  @Post('users/:id/invite')
  async inviteUser(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    if (!req.principal.permissions.includes('users.create')) throw new ForbiddenException('User creation permission required');
    const member = await this.prisma.membership.findFirst({ where: { id, organizationId: req.principal.organizationId }, include: { user: true } });
    if (!member || member.status !== 'ACTIVE' || member.user.passwordHash) throw new BadRequestException('This account is unavailable for invitation');
    await this.tokens.issue(member.userId, member.user.email, member.user.name, 'INVITE');
    return { success: true };
  }

  @Delete('users/:id')
  async deleteMember(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    this.admin(req);
    const { organizationId, userId, permissions } = req.principal;
    if (!permissions.includes('users.edit')) throw new ForbiddenException('User edit permission required');
    await this.prisma.$transaction(async tx => {
      await lockRoleAssignments(tx, organizationId);
      const member = await tx.membership.findFirst({ where: { id, organizationId } });
      if (!member) throw new NotFoundException('User not found in this workspace');
      if (member.userId === userId) throw new BadRequestException('You cannot delete your own account');
      if (member.role === 'ADMIN' && member.status === 'ACTIVE' &&
          await tx.membership.count({ where: { organizationId, role: 'ADMIN', status: 'ACTIVE' } }) <= 2)
        throw new ConflictException('At least two active administrators must remain');
      await assertAdminContinuity(tx,organizationId,member,{role:unassignedRole,status:'SUSPENDED',permissionOverride:null});
      await tx.membership.delete({ where: { id } });
      await tx.notification.deleteMany({ where: { organizationId, recipientId: member.userId } });
      await tx.user.deleteMany({ where: { id: member.userId, memberships: { none: {} } } });
      await recordActivity(tx, { organizationId, actorId: userId, action: 'USER_DELETED', entityType: 'MEMBERSHIP', entityId: id });
    });
    return { success: true };
  }

  @Get('users')
  async listUsers(@Req() req: AuthenticatedRequest) {
    if (!req.principal.permissions.includes('users.view')) throw new ForbiddenException('User directory access required');
    const users = await this.prisma.membership.findMany({
      where: { organizationId: req.principal.organizationId },
      include: { user: { select: { id: true, name: true, email: true, createdAt: true, passwordHash: true, lastLoginAt: true } } },
      orderBy: { user: { name: 'asc' } }
    });
    const roles = await listWorkspaceRoles(this.prisma, req.principal.organizationId);
    return { success: true, data: users.map(u => ({
      membershipId: u.id, userId: u.userId, name: u.user.name, email: u.user.email,
      canInvite: !u.user.passwordHash && u.status === 'ACTIVE', role: u.role, joinedAt: u.user.createdAt, department: u.department,
      lastLoginAt: u.user.lastLoginAt,
      permissions: membershipPermissions(roles.find(role => role.id === u.role)?.permissions ?? [], u.permissionOverride),
      membershipStatus: u.status,
      accessStatus: u.status === 'INACTIVE' ? 'Inactive' : u.status === 'SUSPENDED' ? 'Suspended' : u.role === 'UNASSIGNED' ? 'Unassigned'
        : roles.some(role => role.id === u.role && !role.suspended) ? 'Active' : 'Suspended'
    })) };
  }
  @Get('users/capabilities')
  userCapabilities(@Req() req: AuthenticatedRequest) {
    if (!req.principal.permissions.includes('users.view')) throw new ForbiddenException('User directory access required');
    return { success: true, data: permissionCatalog };
  }
  @Post('users/proposals')
  async roleProposal(@Req() req: AuthenticatedRequest, @Body() body: MembershipProposalDto) {
    if (!req.principal.permissions.includes('users.edit')) throw new ForbiddenException('User edit permission required');
    if (!Array.isArray(body.permissions)) this.admin(req);
    const review = await this.prisma.$transaction(async tx => {
      const created=await this.createAccessReview(tx,req,body);
      await notifyReviewers(tx,req.principal.organizationId,req.principal.userId,created.summary,'MEMBERSHIP_UPDATE',created.id);
      return created;
    });
    return { success: true, data: { id: review.id, status: review.status } };
  }

  private async createAccessReview(tx: Prisma.TransactionClient, req: AuthenticatedRequest, body: MembershipProposalDto) {
    const organizationId = req.principal.organizationId;
    await lockRoleAssignments(tx, organizationId);
    const existing = await tx.membership.findFirst({ where: { id: body.membershipId, organizationId } });
    if (!existing) throw new ForbiddenException('Membership does not exist in your organization');
    const previousRole = await lookupRole(tx, organizationId, existing.role);
    const direct = Array.isArray(body.permissions);
    const role = direct ? existing.role : body.role;
    const nextRole = direct && role === unassignedRole
      ? { id: unassignedRole, name: 'Unassigned', permissions: [], suspended: false }
      : role ? await lookupRole(tx, organizationId, role) : null;
    if (!nextRole || nextRole.suspended) throw new BadRequestException('An active membership is required');
    if (body.previousStatus && existing.status !== body.previousStatus) {
      throw new ConflictException('User status changed; refresh the directory and try again');
    }
    const nextStatus = direct ? body.status ?? existing.status : existing.status;
    if (!canChangeMembershipStatus(existing.status, nextStatus)) {
      throw new BadRequestException('This user status transition is unavailable.');
    }
    if (existing.role === 'ADMIN' && existing.status === 'ACTIVE' && nextStatus !== 'ACTIVE') {
      const activeAdmins = await tx.membership.count({ where: { organizationId, role: 'ADMIN', status: 'ACTIVE' } });
      if (activeAdmins <= 2) throw new ConflictException('At least two active administrators must remain');
    }
    const previousPermissions = permissionOverride(existing.permissionOverride);
    const before = membershipPermissions(previousRole?.permissions ?? [], previousPermissions);
    if (direct && body.previousEffectivePermissions &&
        JSON.stringify([...before].sort()) !== JSON.stringify([...body.previousEffectivePermissions].sort())) {
      throw new ConflictException('User access changed; refresh the directory and try again');
    }
    const requestedPermissions = permissionOverride(body.permissions);
    const unchangedPermissions = requestedPermissions !== null &&
      requestedPermissions.length === before.filter(key => configurablePermissions.includes(key)).length &&
      requestedPermissions.every(key => before.includes(key));
    const nextPermissions = direct ? unchangedPermissions ? previousPermissions : requestedPermissions : null;
    await assertAdminContinuity(tx,organizationId,existing,{role:nextRole.id,status:nextStatus,permissionOverride:nextPermissions});
    const after = membershipPermissions(nextRole.permissions, nextPermissions);
    const added = after.filter(key => !before.includes(key));
    const removed = before.filter(key => !after.includes(key));
    if (direct ? !added.length && !removed.length && existing.status === nextStatus : existing.role === role) {
      throw new BadRequestException('No access change is needed');
    }
    const permissionNames = (keys: string[]) => permissionCatalog
      .filter(item => keys.includes(item.key)).map(item => item.group + ' / ' + item.name).join(', ');
    const created = await tx.reviewRequest.create({
      data: { organizationId, makerId: req.principal.userId, kind: 'MEMBERSHIP_UPDATE', entityId: existing.id,
        summary: body.reason.trim(),
        payload: { userId: existing.userId, membershipId: existing.id,
          previousRole: existing.role, newRole: nextRole.id,
          previousRoleName: previousRole?.name ?? existing.role, newRoleName: nextRole.name,
          previousPermissions, nextPermissions, direct, previousStatus: existing.status, nextStatus, previousEffectivePermissions: [...before].sort(),
          permissionsAdded: permissionNames(added), permissionsRemoved: permissionNames(removed) } }
    });
    await recordActivity(tx, {
      organizationId, actorId: req.principal.userId, action: 'REVIEW_SUBMITTED',
      entityType: 'MEMBERSHIP_UPDATE', entityId: created.id
    });
    return created;
  }
  @Get('audit')
  async audit(@Req() req: AuthenticatedRequest) {
    if (!req.principal.permissions.includes('audit.view')) throw new ForbiddenException('Audit access required');
    const events = await this.prisma.auditEvent.findMany({
      where: { organizationId: req.principal.organizationId },
      orderBy: { createdAt: 'desc' }, take: 200
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(events.map(e => e.actorId))] } },
      select: { id: true, name: true }
    });
    const names = new Map(users.map(u => [u.id, u.name]));
    return { success: true, data: events.map(e => ({
      id: e.id, action: e.action, entityType: e.entityType,
      entityId: e.entityId, actorId: e.actorId,
      actorName: names.get(e.actorId) || 'Unknown user',
      createdAt: e.createdAt
    })) };
  }
}
