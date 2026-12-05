import { approvalSla } from './approval-policy';
import { validateWorkflowAmendment } from './project-workflow';
import { captureActiveSprint } from './delivery-metrics';
import { validateWorkDates, validateWorkAssignee, validateWorkRelationshipPair } from './work-planning';
import { planningApproaches, projectPlanningApproach } from './planning-approach';
import {randomUUID} from 'crypto';
import { applySprint, numberedSprint, validateSprint } from './project-sprints';
import { checkAgileWorkChange, projectSetup } from './project-setup';
import { recordActivity } from './portal-activity';
import { assertAdminContinuity, canChangeMembershipStatus, capability, checkerPermission, lockRoleAssignments, lookupRole, membershipPermissions, permissionOverride, reviewViewPermission, unassignedRole } from './role-permissions';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { HealthStatus, MembershipStatus, Prisma, ProjectStatus, ReviewStatus } from '@prisma/client';
import { IsEmail, IsEnum, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { hash } from 'bcryptjs';
import { validateNewPassword } from './password-policy';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';
import { parseHolidays, workdays } from './workflow-modules.controller';
import { ThrottleService } from './throttle.service';
import { EmailTokenService } from './email-token.service';
import { notifyAssignment } from './work-assignment-notifications';
import { notifyReviewers, reviewApprovalPath } from './review-notifications';
import type { Request } from 'express';

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(140) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
  @IsString() @MinLength(2) organization!: string;
}

class ProjectReviewDto {
  @IsUUID() projectId!: string;
  @IsOptional() @IsEnum(ProjectStatus) status?: ProjectStatus;
  @IsOptional() @IsEnum(HealthStatus) health?: HealthStatus;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(140) name?: string;
  @IsOptional() @IsString() @MaxLength(140) client?: string|null;
  @IsOptional() @IsString() @MaxLength(1500) description?: string|null;
  @IsOptional() @IsIn(planningApproaches) planningApproach?: string;
  @IsOptional() @IsObject() workflowConfig?: Record<string,unknown>|null;
  @IsString() @MinLength(5) @MaxLength(400) summary!: string;
}

class DecisionDto {
  @IsIn(['APPROVED', 'REJECTED', 'RETURNED']) decision!: 'APPROVED' | 'REJECTED' | 'RETURNED';
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

function safeRequest(r: { payload: unknown; [key: string]: unknown }) {
  const { payload, ...safe } = r;
  return { ...safe, proposed: ['PROJECT_UPDATE', 'PARAMETER_UPDATE', 'LEAVE_REQUEST', 'CLAIM_REQUEST', 'MEMBERSHIP_UPDATE',
    'SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE','PROJECT_CREATE','TASK_CREATE','TASK_UPDATE','RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE',
    'ACTION_CREATE','ACTION_UPDATE','DECISION_CREATE','TIMESHEET_CREATE','REPORT_PUBLISH'].includes(String(safe.kind)) ? payload : undefined };
}

@Controller('auth')
export class RegistrationController {
  constructor(private readonly prisma: PrismaService, private readonly throttle: ThrottleService) {}

  // Requests never issue a token. Organization administrators independently approve membership.
  @Post('register')
  async register(@Body() input: RegisterDto, @Req() req: Request) {
    await this.throttle.limit('register:' + req.ip, 5, 600_000);
    const email = input.email.trim().toLowerCase();
    const org = await this.prisma.organization.findFirst({ where: { name: { equals: input.organization.trim(), mode: 'insensitive' } } });
    if (!org) throw new BadRequestException('Organization not found. Ask your administrator for the correct organization name.');
    validateNewPassword(input.password);
    const passwordHash = await hash(input.password, 12);
    const request = await this.prisma.$transaction(async tx=>{
      await lockRoleAssignments(tx,org.id);
      const existing=await tx.user.findUnique({where:{email}});
      if(existing)throw new ConflictException('This email already has an account. Sign in or contact your administrator.');
      const pending=await tx.reviewRequest.findFirst({where:{organizationId:org.id,kind:'REGISTRATION',status:'PENDING',summary:email}});
      if(pending)throw new ConflictException('A registration request for this email is pending approval');
      const created=await tx.reviewRequest.create({data:{organizationId:org.id,kind:'REGISTRATION',summary:email,
        payload:{email,name:input.name.trim(),passwordHash}}});
      await notifyReviewers(tx,org.id,null,'New account registration awaiting approval','REGISTRATION',created.id);
      return created;
    });
    return { success: true, data: { id: request.id, status: request.status, message: 'Registration submitted for administrator approval' } };
  }
}

@Controller('reviews')
@UseGuards(AuthGuard)
export class ReviewsController {
  constructor(private readonly prisma: PrismaService,
    private readonly emailTokens: EmailTokenService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest, @Query('module') module?: string, @Query('id') id?: string, @Query('pendingProject') pendingProject?: string,
    @Query('pageSize') pageSize?: string,@Query('cursor') cursor?: string,@Query('scope') scope?: string,@Query('status') status?: string) {
    const kinds: Record<string,string[]> = {
      projects:['PROJECT_CREATE','PROJECT_UPDATE','TASK_CREATE','TASK_UPDATE','SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE'],
      raid:['RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE','DECISION_CREATE','ACTION_CREATE','ACTION_UPDATE'],
      timesheets:['TIMESHEET_CREATE'], reports:['REPORT_PUBLISH'], leave:['LEAVE_REQUEST'], claims:['CLAIM_REQUEST'],
      users:['REGISTRATION','MEMBERSHIP_UPDATE'], parameters:['PARAMETER_UPDATE'], hr:['PARAMETER_UPDATE'], audit:[],
      admin:['REGISTRATION','PARAMETER_UPDATE','MEMBERSHIP_UPDATE']
    };
    if (module && !kinds[module]) throw new BadRequestException('Unknown approval module');
    const ownerPermissions: Record<string,string> = {users:'users.view',parameters:'parameters.view',hr:'hr.view',audit:'audit.view'};
    if (module && ownerPermissions[module] && !req.principal.permissions.includes(ownerPermissions[module])) throw new ForbiddenException('Module access required');
    if (module && ['admin', ...Object.keys(ownerPermissions)].includes(module) && req.principal.role !== 'ADMIN' && !req.principal.permissions.includes('adminreviews.view')) throw new ForbiddenException('Admin approvals view permission required');
    const allowedKinds = Object.keys(checkerPermission).filter(kind => kinds.admin.includes(kind)
      ? req.principal.role === 'ADMIN' && req.principal.permissions.includes('adminreviews.approve')
      : req.principal.permissions.includes(checkerPermission[kind]));
    const visibleKinds = Object.entries(checkerPermission).filter(([kind, permission]) =>
      (kinds.admin.includes(kind) ? req.principal.permissions.includes('adminreviews.view') :
        allowedKinds.includes(kind) || req.principal.permissions.includes(reviewViewPermission[permission]))
    ).map(([kind]) => kind);
    const baseWhere:Prisma.ReviewRequestWhereInput = {
        organizationId: req.principal.organizationId,
        ...(id ? { id } : {}),
        ...(pendingProject ? {status:'PENDING',payload:{path:['projectId'],equals:pendingProject}} : {}),
        ...(module === 'hr' || module === 'parameters' ? { [module === 'hr' ? 'AND' : 'NOT']: {
          OR: ['leave','claim'].map(prefix => ({payload:{path:['key'],string_starts_with:prefix}}))
        }} : {}),
        ...(module ? { kind: { in: kinds[module] } } : {}),
        OR: [{ makerId: req.principal.userId }, { kind: { in: visibleKinds } }],
    };
    // Preserve existing detail and project-pending consumers. Opt-in paging
    // applies authorization before scope, status and cursor predicates.
    const paged=pageSize!==undefined&&!id&&!pendingProject;
    if((cursor!==undefined||scope!==undefined||status!==undefined)&&!paged)
      throw new BadRequestException('Queue filters require pageSize');
    const size=paged?Number(pageSize):150;
    if(paged&&(!/^\d{1,3}$/.test(pageSize!)||!Number.isInteger(size)||size<1||size>150))
      throw new BadRequestException('Page size must be 1 to 150');
    if(scope&&!['ALL','MINE','CHECK'].includes(scope))throw new BadRequestException('Unknown queue scope');
    if(status&&status!=='ALL'&&!Object.values(ReviewStatus).includes(status as ReviewStatus))
      throw new BadRequestException('Unknown review status');
    const scopeWhere:Prisma.ReviewRequestWhereInput={AND:[baseWhere,
      ...(scope==='MINE'?[{makerId:req.principal.userId}]:scope==='CHECK'?[{status:ReviewStatus.PENDING,kind:{in:allowedKinds},OR:[{makerId:null},{makerId:{not:req.principal.userId}}]}]:[])]};
    const filteredWhere:Prisma.ReviewRequestWhereInput={AND:[scopeWhere,...(status&&status!=='ALL'?[{status:status as ReviewStatus}]:[])]};
    const cursorWhere:Prisma.ReviewRequestWhereInput[]=[];
    if(cursor!==undefined){
      try{
        if(typeof cursor!=='string'||cursor.length>160||!/^[-_a-zA-Z0-9]+$/.test(cursor))throw Error();
        const value=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));
        if(!Array.isArray(value)||value.length!==2||typeof value[0]!=='string'||typeof value[1]!=='string'||
          !/^[a-f0-9-]{36}$/i.test(value[1]))throw Error();
        const createdAt=new Date(value[0]);
        if(!Number.isFinite(createdAt.valueOf())||createdAt.toISOString()!==value[0])throw Error();
        cursorWhere.push({OR:[{createdAt:{lt:createdAt}},{createdAt,id:{lt:value[1]}}]});
      }catch{throw new BadRequestException('Invalid approval queue cursor');}
    }
    const orderBy:Prisma.ReviewRequestOrderByWithRelationInput[]=[{createdAt:'desc'},{id:'desc'}];
    const result=paged?await this.prisma.$transaction(async tx=>{
      const rows=await tx.reviewRequest.findMany({where:{AND:[filteredWhere,...cursorWhere]},orderBy,take:size+1});
      const total=await tx.reviewRequest.count({where:baseWhere});
      // Infer the generated client's groupBy result independently from the
      // transaction overload; all counts use the same consistent read snapshot.
      const groups=await tx.reviewRequest.groupBy({by:['status'],where:scopeWhere,_count:{_all:true}});
      const counts=Object.fromEntries(groups.map(row=>[row.status,row._count._all]));
      const filtered=await tx.reviewRequest.count({where:filteredWhere});
      return {rows,total,counts,filtered};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead}):
      {rows:await this.prisma.reviewRequest.findMany({where:baseWhere,orderBy,take:pendingProject?undefined:150}),total:0,counts:{},filtered:0};
    const {rows,total,counts,filtered}=result;
    const requests=paged?rows.slice(0,size):rows;
    const last=requests.at(-1);
    const pageInfo=paged?{total,filtered,counts,
      nextCursor:rows.length>size&&last?Buffer.from(JSON.stringify([last.createdAt.toISOString(),last.id])).toString('base64url'):null}:undefined;
    const ids = [...new Set(requests.flatMap(r => [r.makerId, r.checkerId]).filter((id): id is string => Boolean(id)))];
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } }, select: { id: true, name: true }
    });
    const names = new Map(users.map(u => [u.id, u.name]));
    const settings=new Map((await this.prisma.organizationParameter.findMany({where:{organizationId:req.principal.organizationId,key:{in:['leaveApprovalSlaDays','deliveryApprovalSlaDays']}}})).map(row=>[row.key,row.value]));
    const returned = requests.filter(r=>r.status==='RETURNED' && (r.kind==='PROJECT_CREATE'||r.kind==='LEAVE_REQUEST'));
    const successors = returned.length ? await this.prisma.reviewRequest.findMany({
      where:{organizationId:req.principal.organizationId, OR:returned.map(r=>({makerId:r.makerId,kind:r.kind,payload:{path:['revisesRequestId'],equals:r.id}}))},
      select:{id:true,payload:true},orderBy:[{createdAt:'asc'},{id:'asc'}]
    }) : [];
    const revisions = new Map<string,string>();
    for(const successor of successors){
      const original=(successor.payload as Prisma.JsonObject)?.revisesRequestId;
      if(typeof original==='string'&&!revisions.has(original))revisions.set(original,successor.id);
    }
    const now=new Date();
    return { success: true, data: requests.map(r => ({
      revisedByRequestId: revisions.get(r.id)||null,
      ...safeRequest(r),
      ...approvalSla(r.kind,r.createdAt,r.status,settings,now),
      approvalPath: reviewApprovalPath(r.kind, r.id, (r.payload as Prisma.JsonObject)?.key),
      canDecide: r.status === 'PENDING' && r.makerId !== req.principal.userId && allowedKinds.includes(r.kind),
      makerName: r.makerId ? names.get(r.makerId) || 'Unknown member' : 'Applicant',
      checkerName: r.checkerId ? names.get(r.checkerId) || 'Unknown reviewer' : null
    })), ...(pageInfo?{pageInfo}:{}) };
  }

  @Post('projects')
  async submitProject(@Req() req: AuthenticatedRequest, @Body() input: ProjectReviewDto) {
    if (!req.principal.permissions.includes(capability.projectUpdate)) throw new ForbiddenException('Maker permissions required');
    if(input.status===null||input.health===null||input.name===null||input.planningApproach===null||
      (typeof input.name==='string'&&input.name.trim().length<2)||input.summary.trim().length<5)
      throw new BadRequestException('Provide valid project fields and a change rationale');
    if (input.status === undefined && input.health === undefined && input.name === undefined &&
      input.client === undefined && input.description === undefined && input.planningApproach === undefined && input.workflowConfig===undefined) {
      throw new BadRequestException('Provide at least one project change');
    }
    const project = await this.prisma.project.findFirst({
      where: { id: input.projectId, organizationId: req.principal.organizationId }
    });
    if (!project) throw new NotFoundException('Project not found');
    if (input.planningApproach !== undefined) projectPlanningApproach(project.deliveryMethod,input.planningApproach);
    const config=input.workflowConfig===undefined?undefined:await validateWorkflowAmendment(this.prisma,project,input.workflowConfig);
    const change = await this.prisma.$transaction(async tx => {
      const created = await tx.reviewRequest.create({
        data: {
          organizationId: req.principal.organizationId,
          makerId: req.principal.userId,
          kind: 'PROJECT_UPDATE',
          entityId: project.id,
          summary: input.summary.trim(),
          payload: { status: input.status, health: input.health, name: input.name?.trim(),
            client: input.client, description: input.description,
            projectId:project.id,
            ...(input.planningApproach === undefined ? {} : {planningApproach:input.planningApproach}),
            ...(config===undefined?{}:{workflowConfig:config}),
            previousStatus: project.status, previousHealth: project.health,
            previousUpdatedAt: project.updatedAt.toISOString() }
        }
      });
      await recordActivity(tx, {
        organizationId: req.principal.organizationId, actorId: req.principal.userId,
        action: 'REVIEW_SUBMITTED', entityType: 'PROJECT_UPDATE', entityId: created.id
      });
      await notifyReviewers(tx, req.principal.organizationId, req.principal.userId, created.summary, 'PROJECT_UPDATE', created.id);
      return created;
    });
    return { success: true, data: safeRequest(change) };
  }

  @Post(':id/decision')
  async decide(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: DecisionDto) {
    if (!Object.values(checkerPermission).some(key => req.principal.permissions.includes(key))) {
      throw new ForbiddenException('Independent reviewer permission required');
    }
    if (body.decision !== 'APPROVED' && !body.comment?.trim()) {
      throw new BadRequestException('A reason is required when rejecting or returning a request');
    }
    const result = await this.prisma.$transaction(async tx => {
      const review = await tx.reviewRequest.findFirst({
        where: { id, organizationId: req.principal.organizationId }
      });
      if (!review) throw new NotFoundException('Review request not found');
      if (review.status !== 'PENDING') throw new ConflictException('This request has already been reviewed');
      if (review.makerId === req.principal.userId) {
        throw new ForbiddenException('Makers cannot approve or review their own requests');
      }
      const required = checkerPermission[review.kind];
      const mayDecide = required === capability.adminCheck
        ? req.principal.role === 'ADMIN' && req.principal.permissions.includes('adminreviews.approve')
        : req.principal.permissions.includes(required);
      if (!mayDecide) {
        throw new ForbiddenException('Checker permission required for this request');
      }
      // Acquire the pending state atomically inside this transaction to prevent double approval.
      const claimed = await tx.reviewRequest.updateMany({
        where: { id: review.id, organizationId: review.organizationId, status: 'PENDING' },
        data: { status: body.decision as ReviewStatus, checkerId: req.principal.userId,
          reviewedAt: new Date(), comment: body.comment?.trim() || null }
      });
      if (claimed.count !== 1) throw new ConflictException('Review request has already been decided');
      const payload = review.payload as Prisma.JsonObject;
      if (body.decision === 'APPROVED') {
        if (review.kind === 'PROJECT_CREATE') {
          const values = (payload.values || {}) as Prisma.JsonObject;
          const setup = payload.setup ? await projectSetup(tx, review.organizationId, payload.setup, values.deliveryMethod) : undefined;
          const taskIds = setup?.timeline.map(()=>randomUUID()) ?? [];
          const project = await tx.project.create({ data: {
            ...(setup ? {teamPlan: setup.team, tasks: {create:setup.timeline.map((item,index) => ({
              id:taskIds[index], assigneeId:item.assigneeId, plannedHours:item.plannedHours, durationDays:item.duration,
              dependsOnId:item.predecessor==null ? undefined : taskIds[item.predecessor],
              title:item.title, itemType:item.milestone ? 'MILESTONE' : 'TASK', startDate:new Date(item.start), dueDate:new Date(item.end)
            }))}} : {}),
            organizationId: review.organizationId, name: String(values.name),
            status: (values.status as ProjectStatus) || 'PLANNING', priority: String(values.priority || 'MEDIUM'),
            country: typeof values.country === 'string' ? values.country : undefined,
            client: typeof values.client === 'string' ? values.client : undefined,
            description: typeof values.description === 'string' ? values.description : undefined,
            deliveryMethod: ['WATERFALL','KANBAN','HYBRID'].includes(String(values.deliveryMethod)) ? String(values.deliveryMethod) : 'KANBAN',
            planningApproach: projectPlanningApproach(values.deliveryMethod,values.planningApproach),
             ...(setup?.workflowConfig ? {workflowConfig:setup.workflowConfig} : {}),
            startDate: typeof values.startDate === 'string' ? new Date(values.startDate) : undefined,
            targetEndDate: typeof values.targetEndDate === 'string' ? new Date(values.targetEndDate) : undefined
          } });
          if (setup?.sprints !== undefined) {
            if (setup.sprints.length) await tx.sprint.createMany({data:setup.sprints.map(sprint=>({
              projectId:project.id, number:sprint.number, name:sprint.name,
              startDate:sprint.startDate ? new Date(sprint.startDate) : null,
              endDate:sprint.endDate ? new Date(sprint.endDate) : null
            }))});
          } else if (setup?.backlog.length) {
            const numbers = [...new Set(setup.backlog.flatMap(item=>item.sprintNumber===null ? [] : [item.sprintNumber]))];
            if (numbers.length) await tx.sprint.createMany({data:numbers.map(number=>numberedSprint(project,number))});
          }
          if (setup?.backlog.length) {
            const ids = new Map(setup.backlog.map(item => [item.id, randomUUID()]));
            await tx.task.createMany({data: setup.backlog.map(item => ({
              ...item, id:ids.get(item.id), projectId:project.id, parentId:item.parentId ? ids.get(item.parentId) : null
            }))});
          }
        } else if (['SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE','TASK_CREATE', 'TASK_UPDATE', 'RISK_CREATE', 'RISK_UPDATE',
          'ISSUE_CREATE', 'ISSUE_UPDATE', 'ACTION_CREATE', 'ACTION_UPDATE',
          'DECISION_CREATE', 'TIMESHEET_CREATE', 'REPORT_PUBLISH'].includes(review.kind)) {
          const values = (payload.values || {}) as Prisma.JsonObject;
          const projectId = String(payload.projectId || '');
          let project = projectId ? await tx.project.findFirst({
            where: { id: projectId, organizationId: review.organizationId }
          }) : null;
          if (review.kind !== 'REPORT_PUBLISH' && !project) {
            throw new NotFoundException('Source project no longer exists');
          }
          const str = (key: string) => typeof values[key] === 'string' ? String(values[key]) : undefined;
          const date = (key: string) => str(key) ? new Date(str(key)!) : undefined;
          const nullableText = (key: string) => values[key] === null ? null : str(key);
          const nullableDate = (key: string) => values[key] === null ? null : date(key);
          const queueRank=values.queueRank as number|null|undefined;
          const storyPlan = {
            storyPoints: values.storyPoints as number | null | undefined,
            sprintNumber: values.sprintNumber as number | null | undefined,
             plannedHours: values.plannedHours as number | null | undefined,
          };
          const targetId = String(payload.targetId || '');
          const version = String(payload.previousUpdatedAt || '');
          const assertVersion = (record: { updatedAt: Date } | null) => {
            if (!record || record.updatedAt.toISOString() !== version)
              throw new ConflictException('Source record changed. Re-submit your proposal');
          };
          if (project && (review.kind.startsWith('SPRINT_') || ['TASK_CREATE','TASK_UPDATE','RISK_UPDATE','ISSUE_UPDATE','ACTION_UPDATE'].includes(review.kind))) {
            await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${project.id} FOR UPDATE`;
            project=await tx.project.findFirst({where:{id:projectId,organizationId:review.organizationId}});
            if(!project)throw new NotFoundException('Source project no longer exists');
          }
          if (review.kind === 'TASK_CREATE' || review.kind === 'TASK_UPDATE') {
            if (typeof values.sprintNumber==='number') {
              // Reviews submitted before sprint records existed may reference a new number.
              const data = numberedSprint(project!,values.sprintNumber);
              await tx.sprint.createMany({data:[data],skipDuplicates:true});
              await validateSprint(tx,project!,review.kind,values);
            }
            await checkAgileWorkChange(tx,project!,values,review.kind === 'TASK_UPDATE' ? targetId : undefined);
            await validateWorkDates(tx,projectId,values,review.kind==='TASK_UPDATE'?targetId:undefined);
            await validateWorkAssignee(tx,project!,values);
            await validateWorkRelationshipPair(tx,projectId,values,review.kind==='TASK_UPDATE'?targetId:undefined);
            // Recheck relationships at approval time, not just when proposed.
            const refs = [str('parentId'), str('dependsOnId')].filter((v): v is string => !!v);
            if (refs.length) {
              const matching = await tx.task.findMany({ where: { projectId, id: { in: refs } },
                select: { id: true, parentId: true, dependsOnId: true } });
              if (matching.length !== new Set(refs).size) throw new ConflictException('Related work items are no longer available');
              if (review.kind === 'TASK_UPDATE') {
                const all = await tx.task.findMany({ where: { projectId }, select: { id: true, parentId: true, dependsOnId: true } });
                for (const id of refs) {
                  const seen = new Set<string>();
                  const queue = [id];
                  while (queue.length) {
                    const current = queue.pop()!;
                    if (current === targetId) throw new ConflictException('Circular work item relationship');
                    if (seen.has(current)) continue;
                    seen.add(current);
                    const node = all.find(t => t.id === current);
                    if (node?.parentId) queue.push(node.parentId);
                    if (node?.dependsOnId) queue.push(node.dependsOnId);
                  }
                }
              }
            }
          }
          if (review.kind.startsWith('SPRINT_')) await applySprint(tx,project!,review.kind,values,payload.previousSprint);
          else if (review.kind === 'TASK_CREATE') {
            const createdTask=await tx.task.create({ data: { projectId, ...storyPlan, queueRank, assigneeId:str('assigneeId'), title: str('title')!,
              description: str('description'), dueDate: date('dueDate'), startDate: date('startDate'),
              itemType: str('itemType') || 'TASK', priority: str('priority') || 'MEDIUM', phase: str('phase'),
              parentId: str('parentId'), dependsOnId: str('dependsOnId') } });
            if(createdTask.assigneeId)await notifyAssignment(tx,review.organizationId,createdTask,review.makerId);
            await captureActiveSprint(tx,project!);
          } else if (review.kind === 'TASK_UPDATE') {
            const current = await tx.task.findFirst({ where: { id: targetId, projectId } });
            assertVersion(current);
            const changedTask=await tx.task.update({ where: { id: targetId }, data: {
              title: str('title'), description: values.description === null ? null : str('description'),
              dueDate: values.dueDate === null ? null : date('dueDate'), startDate: values.startDate === null ? null : date('startDate'),
              ...(str('itemType') && str('itemType') !== 'STORY' ? {storyPoints:null,sprintNumber:null,plannedHours:str('itemType')==='EPIC'?null:storyPlan.plannedHours} : storyPlan),
              queueRank, assigneeId:values.assigneeId===null?null:str('assigneeId'), itemType: str('itemType'), priority: str('priority'), phase: values.phase === null ? null : str('phase'),
              parentId: values.parentId === null ? null : str('parentId'),
              dependsOnId: values.dependsOnId === null ? null : str('dependsOnId'), status: str('status') as any
            } });
            if(changedTask.assigneeId&&changedTask.assigneeId!==current?.assigneeId)await notifyAssignment(tx,review.organizationId,changedTask,review.makerId);
            if(current && current.status!==changedTask.status)await tx.taskStatusEvent.create({data:{taskId:changedTask.id,previous:current.status,next:changedTask.status}});
            await captureActiveSprint(tx,project!);
          } else if (review.kind === 'RISK_CREATE') {
            await tx.risk.create({ data: { projectId, title: str('title')!,
              description: str('description'), severity: str('severity') as any,
              ownerName: str('ownerName'), mitigation: str('mitigation'), targetDate: date('targetDate') } });
          } else if (review.kind === 'RISK_UPDATE') {
            const current = await tx.risk.findFirst({ where: { id: targetId, projectId } });
            assertVersion(current);
            await tx.risk.update({ where: { id: targetId }, data: {
              title: str('title'), description: nullableText('description'),
              severity: str('severity') as any, status: str('status') as any,
              ownerName: nullableText('ownerName'), mitigation: nullableText('mitigation'), targetDate: nullableDate('targetDate')
            } });
          } else if (review.kind === 'ISSUE_CREATE') {
            await tx.issue.create({ data: { projectId, title: str('title')!,
              description: str('description'), severity: str('severity') as any,
              ownerName: str('ownerName'), resolution: str('resolution'), targetDate: date('targetDate') } });
          } else if (review.kind === 'ISSUE_UPDATE') {
            const current = await tx.issue.findFirst({ where: { id: targetId, projectId } });
            assertVersion(current);
            await tx.issue.update({ where: { id: targetId }, data: {
              title: str('title'), description: nullableText('description'),
              severity: str('severity') as any, status: str('status') as any,
              ownerName: nullableText('ownerName'), resolution: nullableText('resolution'), targetDate: nullableDate('targetDate')
            } });
          } else if (review.kind === 'ACTION_CREATE') {
            await tx.actionItem.create({ data: { projectId, title: str('title')!,
              ownerName: str('ownerName'), dueDate: date('dueDate') } });
          } else if (review.kind === 'ACTION_UPDATE') {
            const current = await tx.actionItem.findFirst({ where: { id: targetId, projectId } });
            assertVersion(current);
            await tx.actionItem.update({ where: { id: targetId }, data: {
              title: str('title'), ownerName: nullableText('ownerName'),
              dueDate: nullableDate('dueDate'), status: str('status') as any
            } });
          } else if (review.kind === 'DECISION_CREATE') {
            await tx.decision.create({ data: { projectId, title: str('title')!,
              rationale: str('rationale'), decidedBy: str('decidedBy') } });
          } else if (review.kind === 'TIMESHEET_CREATE') {
            if (!review.makerId) throw new BadRequestException('Time entry maker missing');
            const workDate=date('workDate')!;
            await tx.$queryRaw`SELECT id FROM "Membership" WHERE "organizationId"=${review.organizationId} AND "userId"=${review.makerId} FOR UPDATE`;
            const start=new Date(workDate.toISOString().slice(0,10)),end=new Date(start.getTime()+86400000);
            const logged=await tx.timesheetEntry.aggregate({where:{project:{organizationId:review.organizationId},userId:review.makerId,workDate:{gte:start,lt:end}},_sum:{hours:true}});
            if(Number(logged._sum.hours??0)+Number(values.hours)>24)throw new ConflictException('Approved time cannot exceed 24 hours per UTC date across projects');
            await tx.timesheetEntry.create({ data: { projectId, userId: review.makerId,
              workDate, hours: Number(values.hours), description: str('description') } });
          } else if (review.kind === 'REPORT_PUBLISH') {
            // Approval of the versioned snapshot is recorded in ReviewRequest and AuditEvent.
          }
        } else if (review.kind === 'PROJECT_UPDATE') {
          await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${review.entityId||''} AND "organizationId"=${review.organizationId} FOR UPDATE`;
          const project = await tx.project.findFirst({ where: { id: review.entityId || '', organizationId: review.organizationId } });
          if (!project) throw new NotFoundException('Target project not found');
          if (project.status !== payload.previousStatus || project.health !== payload.previousHealth ||
            project.updatedAt.toISOString() !== payload.previousUpdatedAt) {
            throw new ConflictException('The source project changed. A new approval must be submitted');
          }
          const status = payload.status as ProjectStatus | undefined;
          const health = payload.health as HealthStatus | undefined;
          const config=payload.workflowConfig===undefined?undefined:await validateWorkflowAmendment(tx,project,payload.workflowConfig);
          // Conditional update is atomic even when two independent reviews race.
          const changed = await tx.project.updateMany({ where: { id: project.id, organizationId: review.organizationId, updatedAt: project.updatedAt, status: project.status, health: project.health }, data: { status, health,
            name: typeof payload.name === 'string' ? payload.name : undefined,
            client: payload.client===null?null:typeof payload.client === 'string' ? payload.client : undefined,
            description: payload.description===null?null:typeof payload.description === 'string' ? payload.description : undefined,
            workflowConfig:config===undefined?undefined:config===null?Prisma.DbNull:config,
            planningApproach: payload.planningApproach === undefined ? undefined : projectPlanningApproach(project.deliveryMethod,payload.planningApproach)
          } });
          if (changed.count !== 1) throw new ConflictException('The source project changed. A new approval must be submitted');
        } else if (review.kind === 'MEMBERSHIP_UPDATE') {
          if (req.principal.role !== 'ADMIN') {
            throw new ForbiddenException('Administrator checker required for role changes');
          }
          await lockRoleAssignments(tx, review.organizationId);
          const membership = await tx.membership.findFirst({
            where: { id: String(payload.membershipId), organizationId: review.organizationId }
          });
          if (!membership || membership.role !== payload.previousRole) {
            throw new ConflictException('Membership changed; submit a new role proposal');
          }
          const nextRole = payload.direct === true && payload.newRole === unassignedRole
            ? { permissions: [], suspended: false }
            : typeof payload.newRole === 'string' ? await lookupRole(tx, review.organizationId, payload.newRole) : null;
          if (!nextRole || nextRole.suspended) {
            throw new ConflictException('The proposed role is unavailable');
          }
          if (payload.previousStatus !== undefined && membership.status !== payload.previousStatus) {
            throw new ConflictException('User status changed; submit a new access proposal');
          }
          const nextStatus = Object.values(MembershipStatus).find(status => status === payload.nextStatus) ?? membership.status;
          if (!canChangeMembershipStatus(membership.status, nextStatus)) {
            throw new ConflictException('This user status transition is unavailable.');
          }
          if (membership.role === 'ADMIN' && membership.status === 'ACTIVE' &&
              (payload.newRole !== 'ADMIN' || nextStatus !== 'ACTIVE')) {
            const count = await tx.membership.count({
              where: { organizationId: review.organizationId, role: 'ADMIN', status: 'ACTIVE' }
            });
            if (count <= 2) throw new ConflictException('At least two active administrators must remain');
          }
          // Older requests can contain actions retired from the two navigation-only workflows.
          const withoutRetiredActions = (value: Prisma.JsonValue | undefined) => Array.isArray(value)
            ? value.filter(key => typeof key !== 'string' || !/^(home|mywork)\.(create|edit|approve|import|export)$/.test(key)) : value;
          if (payload.previousPermissions !== undefined &&
              JSON.stringify(permissionOverride(membership.permissionOverride)) !== JSON.stringify(withoutRetiredActions(payload.previousPermissions))) {
            throw new ConflictException('User permissions changed; submit a new access proposal');
          }
          if (payload.direct === true && JSON.stringify([...membershipPermissions(nextRole.permissions, membership.permissionOverride)].sort()) !==
              JSON.stringify(withoutRetiredActions(payload.previousEffectivePermissions))) {
            throw new ConflictException('Effective access changed; submit a new access proposal');
          }
          const nextPermissions = permissionOverride(payload.nextPermissions);
          if (payload.direct === true && membership.role !== payload.newRole) {
            throw new ConflictException('The proposed user permissions are unavailable');
          }
          await assertAdminContinuity(tx,review.organizationId,membership,{role:String(payload.newRole),status:nextStatus,permissionOverride:nextPermissions});
          await tx.membership.update({
            where: { id: membership.id },
            data: { role: String(payload.newRole), status: nextStatus, permissionOverride: nextPermissions ?? Prisma.DbNull }
          });
          // Role changes immediately revoke previously issued access tokens.
          await tx.user.update({ where: { id: membership.userId },
            data: { sessionVersion: { increment: 1 } } });
        } else if (review.kind === 'PARAMETER_UPDATE') {
          if (req.principal.role !== 'ADMIN') {
            throw new ForbiddenException('Administrator checker required for parameter changes');
          }
          await lockRoleAssignments(tx,review.organizationId);
          const key = String(payload.key);
          const current = await tx.organizationParameter.findUnique({
            where: { organizationId_key: { organizationId: review.organizationId, key } }
          });
          if (JSON.stringify(current?.value ?? null) !== JSON.stringify(payload.previousValue ?? null)) {
            throw new ConflictException('This parameter has changed; re-submit an updated proposal');
          }
          await tx.organizationParameter.upsert({
            where: { organizationId_key: { organizationId: review.organizationId, key } },
            create: { organizationId: review.organizationId, key, value: String(payload.value), updatedBy: req.principal.userId },
            update: { value: String(payload.value), updatedBy: req.principal.userId }
          });
        } else if (review.kind === 'LEAVE_REQUEST') {
          // Revalidate against all effective absences at approval time. Pending requests do not consume balance.
          if (!review.makerId) throw new BadRequestException('Leave requester missing');
          await tx.$queryRaw`SELECT id FROM "Membership" WHERE "organizationId"=${review.organizationId} AND "userId"=${review.makerId} FOR UPDATE`;
          const start = String(payload.startDate), end = String(payload.endDate);
          const dayType = String(payload.dayType || 'FULL');
          const holidaySetting = await tx.organizationParameter.findUnique({
            where: { organizationId_key: { organizationId: review.organizationId, key: 'leavePublicHolidays' } }
          });
          const holidays = parseHolidays(holidaySetting?.value);
          if (workdays(start,end,dayType,holidays)===0) throw new ConflictException('Leave no longer includes a working day under the approved holiday policy');
          const approved = await tx.reviewRequest.findMany({ where: {
            organizationId: review.organizationId, kind: 'LEAVE_REQUEST',
            makerId: review.makerId, status: 'APPROVED', id: { not: review.id }
          } });
          for (const r of approved) {
            const p = r.payload as Prisma.JsonObject;
            if (String(p.startDate) > end || String(p.endDate) < start) continue;
            if (start === end && String(p.startDate) === String(p.endDate) &&
              dayType !== 'FULL' && String(p.dayType || 'FULL') !== 'FULL' &&
              dayType !== String(p.dayType)) continue;
            throw new ConflictException('Leave overlaps an existing approved absence');
          }
          const leaveType = String(payload.type);
          if (leaveType === 'ANNUAL' || leaveType === 'MEDICAL') {
            const key = leaveType === 'ANNUAL' ? 'leaveAnnualEntitlement' : 'leaveMedicalEntitlement';
            const policy = await tx.organizationParameter.findUnique({
              where: { organizationId_key: { organizationId: review.organizationId, key } }
            });
            const configured = Number(policy?.value ?? (leaveType === 'ANNUAL' ? 18 : 14));
            const entitlement = Number.isFinite(configured) && configured >= 0
              ? configured : leaveType === 'ANNUAL' ? 18 : 14;
            for (let year = Number(start.slice(0,4)); year <= Number(end.slice(0,4)); year++) {
              const lower = start < year + '-01-01' ? year + '-01-01' : start;
              const upper = end > year + '-12-31' ? year + '-12-31' : end;
              const requestedDays = workdays(lower, upper, dayType, holidays);
              const alreadyUsed = approved.reduce((total, r) => {
                const p = r.payload as Prisma.JsonObject;
                if (String(p.type) !== leaveType) return total;
                const a = String(p.startDate), b = String(p.endDate);
                const first = a < year + '-01-01' ? year + '-01-01' : a;
                const last = b > year + '-12-31' ? year + '-12-31' : b;
                return total + (first <= last ? workdays(first,last,String(p.dayType || 'FULL'), holidays) : 0);
              }, 0);
              if (alreadyUsed + requestedDays > entitlement) {
                throw new ConflictException('Insufficient leave entitlement at approval time');
              }
            }
          }
        } else if (review.kind === 'CLAIM_REQUEST') {
          // The approved request itself is the expense claim. Payment is handled outside this workflow.
        } else if (review.kind === 'REGISTRATION') {
          this.emailTokens.assertConfigured();
          const email = String(payload.email);
          const already = await tx.user.findUnique({ where: { email } });
          if (already) throw new ConflictException('Account already exists');
          const user = await tx.user.create({
            data: { email, name: String(payload.name), passwordHash: String(payload.passwordHash) }
          });
          await lockRoleAssignments(tx, review.organizationId);
          const defaultRole = await lookupRole(tx, review.organizationId, 'MEMBER');
          const role = defaultRole && !defaultRole.suspended ? 'MEMBER' : unassignedRole;
          await tx.membership.create({ data: { userId: user.id, organizationId: review.organizationId, role } });
        } else {
          throw new BadRequestException('Unsupported review type');
        }
      }
      const updated = await tx.reviewRequest.update({
        where: { id },
        data: {
          status: body.decision as ReviewStatus,
          checkerId: req.principal.userId,
          comment: body.comment?.trim() || null,
          reviewedAt: new Date(),
          // Never retain the password hash after registration is reviewed.
          ...(review.kind === 'REGISTRATION' ? { payload: { email: payload.email, name: payload.name } as Prisma.InputJsonValue } : {})
        }
      });
      await recordActivity(tx, { organizationId: review.organizationId, actorId: req.principal.userId,
          action: 'REVIEW_' + body.decision, entityType: review.kind, entityId: review.id });
      if (review.makerId && review.makerId !== req.principal.userId) {
        await tx.notification.create({ data: {
          organizationId: review.organizationId,
          recipientId: review.makerId,
          kind: 'REVIEW_DECISION',
          title: 'Request ' + body.decision.toLowerCase(),
          body: review.summary.slice(0, 350),
          link: reviewApprovalPath(review.kind, review.id, payload.key)
        } });
      }
      return updated;
    });
    if (result.kind === 'REGISTRATION' && body.decision === 'APPROVED') {
      const payload = result.payload as Prisma.JsonObject;
      const user = await this.prisma.user.findUnique({ where: { email: String(payload.email) } });
      if (user) {
        try {
          await this.emailTokens.issue(user.id, user.email, user.name, 'VERIFY');
        } catch (error) {
          // The account remains unverified and cannot sign in; the user can request a new link.
          console.warn('Registration approved but verification email delivery failed');
        }
      }
    }
    return { success: true, data: safeRequest(result) };
  }
}
