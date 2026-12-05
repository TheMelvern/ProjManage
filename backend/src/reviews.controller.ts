import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { HealthStatus, Prisma, ProjectStatus, ReviewStatus } from '@prisma/client';
import { IsEnum, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';
import { approvalSla } from './approval-policy';
import { validateWorkflowAmendment } from './project-workflow';
import { planningApproaches, projectPlanningApproach } from './planning-approach';
import { recordActivity } from './portal-activity';
import { capability, checkerPermission, reviewViewPermission } from './role-permissions';
import { notifyReviewers, reviewApprovalPath } from './review-notifications';
import { safeRequest } from './review-response';
import { ReviewDecisionService } from './review-decisions.service';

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

@Controller('reviews')
@UseGuards(AuthGuard)
export class ReviewsController {
  constructor(private readonly prisma: PrismaService,
    private readonly decisions: ReviewDecisionService) {}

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
  decide(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:DecisionDto) {
    return this.decisions.decide(req.principal,id,body);
  }
}
