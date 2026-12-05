import { projectPlanningApproach } from './planning-approach';
import { validateSprint } from './project-sprints';
import { checkAgileWorkChange, planningNumber, projectSetup } from './project-setup';
import { plannedEstimate } from './project-workflow';
import { validateWorkDates, validateWorkAssignee, validateWorkRelationshipPair } from './work-planning';
import { recordActivity } from './portal-activity';
import { makerPermission } from './role-permissions';
import { riskThreshold, escalatedRiskCount } from './report-metrics';
import { BadRequestException, Body, Controller, ForbiddenException, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsObject, IsOptional, IsString, Max, Min, MaxLength, MinLength, IsUUID, ValidateIf, isISO8601 } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';
import { assertReturnedRequest } from './returned-request';
import { notifyReviewers } from './review-notifications';

const kinds = [
  'SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE','PROJECT_CREATE','TASK_CREATE','TASK_UPDATE','RISK_CREATE','RISK_UPDATE',
  'ISSUE_CREATE','ISSUE_UPDATE','DECISION_CREATE','ACTION_CREATE','ACTION_UPDATE',
  'TIMESHEET_CREATE','REPORT_PUBLISH'
] as const;
type Kind = typeof kinds[number];
class OperationDto {
  @IsIn(kinds) kind!: Kind;
  @IsOptional() @IsString() projectId?: string;
  @IsOptional() @IsString() targetId?: string;
  @IsOptional() @IsUUID() revisesRequestId?: string;
  @ValidateIf((_object,value)=>value!==undefined) @IsInt() @Min(1) @Max(2147483646) draftVersion?: number;
  @IsOptional() @IsObject() setup?: Record<string, unknown>;
  @IsObject() values!: Record<string, unknown>;
  @IsString() @MinLength(5) @MaxLength(400) summary!: string;
}

const writable: Record<Kind, string[]> = {
  SPRINT_CREATE: ['name','startDate','dueDate'], SPRINT_EDIT:['name','sprintNumber','startDate','dueDate'], SPRINT_START:['sprintNumber'], SPRINT_COMPLETE:['sprintNumber'],
  PROJECT_CREATE: ['status','priority','name','country','client','description','startDate','targetEndDate','deliveryMethod','planningApproach'],
  TASK_CREATE: ['title','description','dueDate','startDate','itemType','priority','phase','parentId','dependsOnId','storyPoints','sprintNumber','plannedHours','queueRank','assigneeId'],
  TASK_UPDATE: ['title','description','dueDate','startDate','itemType','priority','phase','parentId','dependsOnId','storyPoints','sprintNumber','plannedHours','queueRank','assigneeId','status'],
  RISK_CREATE: ['title','description','severity','ownerName','mitigation','targetDate'],
  RISK_UPDATE: ['title','description','severity','ownerName','mitigation','targetDate','status'],
  ISSUE_CREATE: ['title','description','severity','ownerName','resolution','targetDate'],
  ISSUE_UPDATE: ['title','description','severity','ownerName','resolution','targetDate','status'],
  DECISION_CREATE: ['title','rationale','decidedBy'],
  ACTION_CREATE: ['title','ownerName','dueDate'],
  ACTION_UPDATE: ['title','ownerName','dueDate','status'],
  TIMESHEET_CREATE: ['workDate','hours','description'],
  REPORT_PUBLISH: []
};
const statusValues = ['OPEN','IN_PROGRESS','CLOSED'] as const;
const severityValues = ['LOW','MEDIUM','HIGH','CRITICAL'];

function validateValues(kind: Kind, values: Record<string, unknown>): Record<string, string | number | null> {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new BadRequestException('A valid values object is required');
  const keys = Object.keys(values);
  if (keys.some(key => !writable[kind].includes(key))) throw new BadRequestException('Unsupported field in proposed change');
  if (kind === 'REPORT_PUBLISH') return {};
  if (kind.endsWith('_UPDATE') && !keys.length) throw new BadRequestException('Provide at least one proposed change');
  if (kind.endsWith('_CREATE') && !['TIMESHEET_CREATE'].includes(kind)) {
    if (typeof values.title !== 'string' && typeof values.name !== 'string') {
      throw new BadRequestException('A name or title is required');
    }
  }
  const checked: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(values)) {
    if (key === 'queueRank') {
      if(value!==null&&(typeof value!=='number'||!Number.isInteger(value)||value<1||value>1000000000)) throw new BadRequestException('Queue rank must be a whole number from 1 to 1000000000');
      checked[key]=value as number|null;continue;
    }
    if (key === 'plannedHours') { checked[key]=plannedEstimate(value); continue; }
    if (key === 'storyPoints' || key === 'sprintNumber') {
      checked[key] = planningNumber(key, value);
      continue;
    }
    if (value === null) {
      if (!['dueDate','targetDate','startDate','targetEndDate','phase','description','parentId','dependsOnId','assigneeId','client','ownerName','resolution','mitigation'].includes(key)) {
        throw new BadRequestException('This field cannot be null');
      }
      checked[key] = null;
      continue;
    }
    if (key === 'hours') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 24 ||
        Math.round(value * 4) !== value * 4) throw new BadRequestException('Hours must be 0.25 to 24 in quarter-hour increments');
      checked[key] = value; continue;
    }
    if (typeof value !== 'string') throw new BadRequestException('Field ' + key + ' must be text');
    const clean = value.trim();
    if (clean.length > 1500) throw new BadRequestException('Field exceeds maximum size');
    if (['name','title'].includes(key) && (clean.length < 2 || clean.length > 200)) throw new BadRequestException('Name/title must have 2–200 characters');
    if (key === 'country' && clean.length > 100) throw new BadRequestException('Country exceeds 100 characters');
    if (key === 'deliveryMethod' && !['KANBAN','WATERFALL','HYBRID'].includes(clean)) throw new BadRequestException('Invalid delivery method');
    if (key === 'itemType' && !['EPIC','STORY','TASK','BUG','MILESTONE'].includes(clean)) throw new BadRequestException('Invalid work item type');
    if (key === 'priority' && !['LOW','MEDIUM','HIGH','CRITICAL'].includes(clean)) throw new BadRequestException('Invalid priority');
    if (key==='assigneeId' && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(clean)) throw new BadRequestException('Invalid assignee');
    if (['parentId','dependsOnId'].includes(key) && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(clean)) throw new BadRequestException('Invalid task reference');
    if (key === 'status' && (kind === 'TASK_UPDATE' ? !['TODO','IN_PROGRESS','BLOCKED','DONE'].includes(clean) : !(kind === 'PROJECT_CREATE' ? ['PLANNING','ACTIVE','ON_HOLD','COMPLETED','CANCELLED'].includes(clean) : statusValues.includes(clean as typeof statusValues[number])))) throw new BadRequestException('Invalid status');
    if (key === 'severity' && !severityValues.includes(clean)) throw new BadRequestException('Invalid severity');
    if (['dueDate','targetDate','startDate','targetEndDate','workDate'].includes(key) && (!isISO8601(clean,{strict:true,strictSeparator:true}) || !Number.isFinite(Date.parse(clean)))) {
      throw new BadRequestException('Invalid date');
    }
    checked[key] = clean;
  }
  if (kind === 'PROJECT_CREATE' && typeof checked.startDate === 'string' &&
      typeof checked.targetEndDate === 'string' && Date.parse(checked.targetEndDate) < Date.parse(checked.startDate)) {
    throw new BadRequestException('Project end must be on or after the planned start');
  }
  if ((kind === 'TASK_CREATE' || kind === 'TASK_UPDATE') && typeof checked.startDate === 'string' &&
      typeof checked.dueDate === 'string' && Date.parse(checked.dueDate) < Date.parse(checked.startDate)) {
    throw new BadRequestException('Work item due date must be on or after its start');
  }
  if (kind === 'TIMESHEET_CREATE') {
    if (typeof checked.workDate !== 'string' || typeof checked.hours !== 'number') {
      throw new BadRequestException('Work date and hours are required');
    }
    // Daily timesheet aggregation is defined in UTC. Permit any time on today's UTC date, never tomorrow.
    if (new Date(checked.workDate).toISOString().slice(0,10) > new Date().toISOString().slice(0,10)) {
      throw new BadRequestException('Future time entries are not permitted');
    }
  }
  return checked;
}

@Controller('reviews')
@UseGuards(AuthGuard)
export class OperationProposalsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('operations')
  async submit(@Req() req: AuthenticatedRequest, @Body() input: OperationDto) {
    const { kind } = input;
    if(input.summary.trim().length<5)throw new BadRequestException('Provide a meaningful change rationale');
    if (!req.principal.permissions.includes(makerPermission[kind])) throw new ForbiddenException('Maker permissions required');
    if (input.revisesRequestId) {
      if (kind !== 'PROJECT_CREATE') throw new BadRequestException('This request type does not support revisions');
    }
    if(input.draftVersion!==undefined&&(kind!=='PROJECT_CREATE'||input.revisesRequestId)) throw new BadRequestException('Draft versions apply only to new project charters');
    if (input.setup && kind !== 'PROJECT_CREATE') throw new BadRequestException('Project setup is only available for a new project');
    const setup = input.setup ? await projectSetup(this.prisma, req.principal.organizationId, input.setup, input.values.deliveryMethod) : undefined;
    const values = validateValues(kind, input.values);
    let previousSprint: string | undefined;
    if (kind === 'PROJECT_CREATE') {
      projectPlanningApproach(values.deliveryMethod, values.planningApproach);
      if (typeof values.name !== 'string') throw new BadRequestException('Project name is required');
    } else {
      if (kind !== 'REPORT_PUBLISH' && !input.projectId) throw new BadRequestException('Project required');
      if (input.projectId) {
        const project = await this.prisma.project.findFirst({
          where: { id: input.projectId, organizationId: req.principal.organizationId }
        });
        if (!project) throw new NotFoundException('Project not found');
        if (kind.startsWith('SPRINT_') || values.sprintNumber!=null)
          previousSprint = await validateSprint(this.prisma,project,kind,values);
        if (kind === 'TASK_CREATE' || kind === 'TASK_UPDATE')
          await checkAgileWorkChange(this.prisma,project,values,kind === 'TASK_UPDATE' ? input.targetId : undefined);
        if(kind==='TASK_CREATE'||kind==='TASK_UPDATE') {await validateWorkDates(this.prisma,project.id,values,kind==='TASK_UPDATE'?input.targetId:undefined);await validateWorkAssignee(this.prisma,project,values);}
      }
    }
    if (kind === 'TASK_CREATE' || kind === 'TASK_UPDATE') {
      await validateWorkRelationshipPair(this.prisma,input.projectId!,values,kind==='TASK_UPDATE'?input.targetId:undefined);
      const parentId = values.parentId;
      const dependsOnId = values.dependsOnId;
      if (parentId && dependsOnId && parentId === dependsOnId) throw new BadRequestException('A parent cannot also be a dependency');
      const refs = [parentId, dependsOnId].filter((id): id is string => typeof id === 'string');
      if (refs.length) {
        const related = await this.prisma.task.findMany({
          where: { id: { in: refs }, projectId: input.projectId },
          select: { id: true, parentId: true, dependsOnId: true }
        });
        if (new Set(refs).size !== related.length) throw new BadRequestException('Related work items must belong to this project');
        if (input.targetId && refs.includes(input.targetId)) throw new BadRequestException('Work items cannot reference themselves');
        if (input.targetId) {
          // Reject direct and transitive cycles in both hierarchy and dependency graph.
          const graph = await this.prisma.task.findMany({
            where: { projectId: input.projectId }, select: { id: true, parentId: true, dependsOnId: true }
          });
          for (const id of refs) {
            const seen = new Set<string>();
            const queue = [id];
            while (queue.length) {
              const current = queue.pop()!;
              if (current === input.targetId) throw new BadRequestException('Circular work item relationship');
              if (seen.has(current)) continue;
              seen.add(current);
              const node = graph.find(t => t.id === current);
              if (node?.parentId) queue.push(node.parentId);
              if (node?.dependsOnId) queue.push(node.dependsOnId);
            }
          }
        }
      }
    }
    let previousUpdatedAt: string | undefined;
    if (kind.endsWith('_UPDATE')) {
      if (!input.targetId || !input.projectId) throw new BadRequestException('Target and project required');
      let record: { updatedAt: Date } | null = null;
      if (kind === 'TASK_UPDATE') record = await this.prisma.task.findFirst({ where: { id: input.targetId, projectId: input.projectId } });
      if (kind === 'RISK_UPDATE') record = await this.prisma.risk.findFirst({ where: { id: input.targetId, projectId: input.projectId } });
      if (kind === 'ISSUE_UPDATE') record = await this.prisma.issue.findFirst({ where: { id: input.targetId, projectId: input.projectId } });
      if (kind === 'ACTION_UPDATE') record = await this.prisma.actionItem.findFirst({ where: { id: input.targetId, projectId: input.projectId } });
      if (!record) throw new NotFoundException('Target record not found');
      previousUpdatedAt = record.updatedAt.toISOString();
    }
    const setting=kind==='REPORT_PUBLISH'?await this.prisma.organizationParameter.findUnique({where:{organizationId_key:{organizationId:req.principal.organizationId,key:'riskEscalationThreshold'}}}):null;
    const threshold=riskThreshold(setting?.value);
    const generatedAt=new Date();
    const snapshot = kind === 'REPORT_PUBLISH' ? await this.prisma.project.findMany({
      where: { organizationId: req.principal.organizationId },
      select: { id: true, name: true, status: true, health: true, client: true,
        tasks: { select: { status: true, dueDate: true } },
        risks: { select: { status: true, severity: true } },
        issues: { select: { status: true } },
        actions: { select: { status: true, dueDate: true } },
        timesheets: { select: { hours: true } } },
      orderBy: { name: 'asc' }
    }).then(projects => ({
      generatedAt: generatedAt.toISOString(),
      riskEscalationThreshold:threshold,
      projects: projects.map(p => ({
        id: p.id, name: p.name, client: p.client, status: p.status, health: p.health,
        totalTasks: p.tasks.length, completedTasks: p.tasks.filter(t => t.status === 'DONE').length,
        progressPercent: p.tasks.length ? Math.round(p.tasks.filter(t => t.status === 'DONE').length / p.tasks.length * 100) : 0,
        overdueTasks: p.tasks.filter(t => t.status !== 'DONE' && t.dueDate && t.dueDate < generatedAt).length,
        highRisks: p.risks.filter(r => r.status !== 'CLOSED' && ['HIGH','CRITICAL'].includes(r.severity)).length,
        escalatedRisks:escalatedRiskCount(p.risks,threshold),
        openRisks: p.risks.filter(r => r.status !== 'CLOSED').length,
        openIssues: p.issues.filter(i => i.status !== 'CLOSED').length,
        overdueActions: p.actions.filter(a => a.status !== 'CLOSED' && a.dueDate && a.dueDate < generatedAt).length,
        approvedHours: p.timesheets.reduce((sum,t) => sum + Number(t.hours),0)
      }))
    })) : null;
    const review = await this.prisma.$transaction(async tx => {
      if(input.revisesRequestId && kind==='PROJECT_CREATE') await assertReturnedRequest(tx,req.principal,input.revisesRequestId,kind);
      const created = await tx.reviewRequest.create({
        data: {
          organizationId: req.principal.organizationId, makerId: req.principal.userId,
          kind, entityId: input.targetId || input.projectId || null,
          summary: input.summary.trim(),
          payload: { projectId: input.projectId || null, targetId: input.targetId || null,
            ...(setup ? { setup } : {}), ...(previousSprint ? {previousSprint} : {}), values: values as Prisma.InputJsonValue, snapshot, previousUpdatedAt: previousUpdatedAt || null,
            ...(input.revisesRequestId ? { revisesRequestId: input.revisesRequestId } : {}) }
        }
      });
      await recordActivity(tx, {
        organizationId: req.principal.organizationId, actorId: req.principal.userId,
        action: 'REVIEW_SUBMITTED', entityType: kind, entityId: created.id
      });
      await notifyReviewers(tx, req.principal.organizationId, req.principal.userId,
        input.summary, kind, created.id);
      // Preserve a newer draft saved in another tab/device. A matching draft is
      // cleared atomically only once its review request and audit exist.
      if(input.draftVersion!==undefined) await tx.projectDraft.updateMany({where:{organizationId:req.principal.organizationId,userId:req.principal.userId,version:input.draftVersion},data:{content:Prisma.DbNull,version:{increment:1}}});
      return created;
    });
    return { success: true, data: { id: review.id, kind: review.kind, status: review.status } };
  }
}
