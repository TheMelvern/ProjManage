import { ForbiddenException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import { compare } from 'bcryptjs';
import { lookupRole, unassignedRole } from './role-permissions';
import { MfaService } from './mfa.service';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly mfa:MfaService) {}

  async logout(userId: string) {
    await this.prisma.user.update({ where: { id: userId },
      data: { sessionVersion: { increment: 1 } } });
    return { success: true, data: { revoked: true } };
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: { memberships: true }
    });
    if (!user?.passwordHash) throw new UnauthorizedException('Invalid credentials');
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpException('Too many failed attempts. Try again after the temporary lock expires.', 429);
    }
    const matches = await compare(password, user.passwordHash);
    const outcome = await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
      const current = await tx.user.findUnique({where:{id:user.id}});
      if (!current || current.passwordHash !== user.passwordHash || current.sessionVersion !== user.sessionVersion) return 'INVALID';
      const now = new Date();
      if (current.lockedUntil && current.lockedUntil > now) return 'LOCKED';
      if (!matches) {
        const failed = (current.lockedUntil ? 0 : current.failedLogins) + 1;
        await tx.user.update({where:{id:current.id},data:{failedLogins:failed,lockedUntil:failed>=5?new Date(now.getTime()+15*60*1000):null}});
        return 'INVALID';
      }
      if(current.failedLogins || current.lockedUntil)
        await tx.user.update({where:{id:current.id},data:{failedLogins:0,lockedUntil:null}});
      return 'MATCH';
    });
    if (outcome === 'LOCKED') throw new HttpException('Too many failed attempts. Try again after the temporary lock expires.', 429);
    if (outcome !== 'MATCH') throw new UnauthorizedException('Invalid credentials');
    const authorized=await this.authorizedUser(user.id,user.sessionVersion);
    if(authorized.user.mfaEnabledAt)
      return this.mfa.createChallenge(user.id,authorized.membership.organizationId,user.sessionVersion);
    return this.issueSession(user.id,user.sessionVersion,authorized.membership.organizationId,false);
  }

  async completeMfa(token:string,code:string){
    const completed=await this.mfa.completeChallenge(token,code);
    return this.issueSession(completed.userId,completed.sessionVersion,completed.organizationId,true);
  }

  private async authorizedUser(userId:string,sessionVersion:number,organizationId?:string){
    const user=await this.prisma.user.findUnique({where:{id:userId},include:{memberships:true}});
    if(!user||user.sessionVersion!==sessionVersion)throw new UnauthorizedException('Authentication state changed; sign in again');
    if (!user.emailVerifiedAt) throw new ForbiddenException('Email verification required before sign-in');
    const membership=organizationId?user.memberships.find(row=>row.organizationId===organizationId):user.memberships[0];
    if (!membership) throw new UnauthorizedException('No organization membership');
    if (membership.status !== 'ACTIVE') throw new ForbiddenException('Your workspace membership is inactive or suspended');
    if (membership.role !== unassignedRole) {
      const role = await lookupRole(this.prisma, membership.organizationId, membership.role);
      if (!role || role.suspended) throw new ForbiddenException('Your workspace role is suspended or unavailable');
    }
    return {user,membership};
  }

  private async issueSession(userId:string,sessionVersion:number,organizationId:string,secondFactor:boolean){
    const {user,membership}=await this.authorizedUser(userId,sessionVersion,organizationId);
    if(Boolean(user.mfaEnabledAt)!==secondFactor)throw new UnauthorizedException('Authentication state changed; sign in again');
    const configuredSession = await this.prisma.organizationParameter.findUnique({
      where: { organizationId_key: { organizationId: membership.organizationId,
        key: 'sessionTimeoutMinutes' } }
    });
    const configuredMinutes = Number(configuredSession?.value ?? 60);
    const sessionMinutes = Number.isFinite(configuredMinutes)
      ? Math.max(5, Math.min(Math.round(configuredMinutes), 480)) : 60;
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      org: membership.organizationId,
      role: membership.role,
      ver: user.sessionVersion
    }, { expiresIn: sessionMinutes * 60 });
    const recorded=await this.prisma.user.updateMany({where:{id:user.id,sessionVersion},data:{lastLoginAt:new Date()}});
    if(recorded.count!==1)throw new UnauthorizedException('Authentication state changed; sign in again');
    return {
      success: true,
      data: {
        accessToken,
        user: { id: user.id, name: user.name, email: user.email, role: membership.role },
        organizationId: membership.organizationId
      }
    };
  }
}
