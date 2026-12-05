import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { projectWorkflow, checkWorkflowWork, plannedEstimate } from './project-workflow';

function invalid(message: string): never { throw new BadRequestException(message); }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Invalid project setup');
  return value as Record<string, unknown>;
}

function day(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) invalid('Enter a valid timeline date');
  return value;
}

export function planningNumber(key: string, value: unknown) {
  if (value == null) return null;
  const sprint = key === 'sprintNumber';
  if (typeof value !== 'number' || !Number.isInteger(value) || value < (sprint ? 1 : 0) || value > (sprint ? 999 : 100))
    invalid(sprint ? 'Enter a sprint number from 1 to 999' : 'Enter a story point estimate from 0 to 100');
  return value;
}

export async function checkAgileWorkChange(db: Pick<Prisma.TransactionClient,'task'>, project: {id:string;deliveryMethod:string;workflowConfig?:unknown},
  values: Record<string,unknown>, targetId?: string) {
  const config=projectWorkflow(project.workflowConfig,project.deliveryMethod);
  const hasEstimate = values.storyPoints != null || values.sprintNumber != null;
  const changesHierarchy = 'itemType' in values || 'parentId' in values;
  if (!hasEstimate && !changesHierarchy && !config && !('plannedHours' in values)) return;
  const agile = project.deliveryMethod !== 'WATERFALL';
  if (!agile && !hasEstimate && !config && !('plannedHours' in values)) return;
  const current = targetId ? await db.task.findFirst({where:{id:targetId,projectId:project.id},select:{itemType:true,parentId:true}}) : null;
  const type = values.itemType ?? current?.itemType ?? 'TASK';
  checkWorkflowWork(config,type,values);
  if (values.plannedHours!=null && type==='EPIC') invalid('Estimate executable work instead of the epic');
  if (hasEstimate && (!agile || type !== 'STORY')) invalid('Only Agile stories have story points and a sprint');
  if (!agile || !changesHierarchy) return;
  const parentId = 'parentId' in values ? values.parentId : current?.parentId;
  if (type === 'EPIC' && parentId) invalid('An epic cannot have a parent');
  if (type === 'STORY' && typeof parentId === 'string') {
    const epic = await db.task.findFirst({where:{id:parentId,projectId:project.id,itemType:'EPIC'},select:{id:true}});
    if (!epic) invalid('Choose an epic from this project for the story');
  }
  if (targetId && current?.itemType === 'EPIC' && type !== 'EPIC' &&
      await db.task.count({where:{projectId:project.id,parentId:targetId,itemType:'STORY'}}))
    invalid('Move this epic’s stories before changing its type');
}

function agileBacklog(input: unknown) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 200) invalid('A charter can contain up to 200 Agile work items');
  const ids = new Set<string>();
  const items = input.map(value => {
    const item = object(value);
    const {id, title, description, itemType, parentId, priority} = item;
    if (typeof id !== 'string' || !isUUID(id) || ids.has(id)) invalid('Invalid or duplicate backlog item');
    ids.add(id);
    if (itemType !== 'EPIC' && itemType !== 'STORY') invalid('Choose an epic or story');
    if (typeof title !== 'string' || title.trim().length < 2 || title.trim().length > 200) invalid('Enter a title of 2 to 200 characters');
    if (typeof description !== 'string' || description.length > 1500) invalid('Enter a description of up to 1500 characters');
    if (parentId != null && (typeof parentId !== 'string' || !isUUID(parentId))) invalid('Choose a valid epic');
    if (typeof priority !== 'string' || !['LOW','MEDIUM','HIGH','CRITICAL'].includes(priority)) invalid('Choose a valid priority');
    const storyPoints = planningNumber('storyPoints', item.storyPoints);
    const sprintNumber = planningNumber('sprintNumber', item.sprintNumber);
    const plannedHours = plannedEstimate(item.plannedHours);
    if (itemType === 'EPIC' && (parentId || storyPoints !== null || sprintNumber !== null || plannedHours !== null)) invalid('Only stories can have an epic, points or sprint');
    return {id,title:title.trim(),description:description.trim(),itemType,parentId:parentId ?? null,priority,storyPoints,sprintNumber,...(plannedHours===null?{}:{plannedHours})};
  });
  const epics = new Set(items.filter(item => item.itemType === 'EPIC').map(item => item.id));
  if (items.some(item => item.parentId && !epics.has(item.parentId))) invalid('Choose an epic in this charter');
  return items;
}

// Older charters omit sprint records; preserve their numbered assignments on approval.
function charterSprints(input: unknown, backlog: ReturnType<typeof agileBacklog>) {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 999) invalid('Invalid project sprints');
  const numbers = new Set<number>();
  const sprints = input.map(value => {
    const item = object(value);
    const number = planningNumber('sprintNumber', item.number);
    if (number === null || numbers.has(number)) invalid('Invalid or duplicate sprint number');
    numbers.add(number);
    if (typeof item.name !== 'string' || item.name.trim().length < 2 || item.name.trim().length > 200)
      invalid('Enter a sprint name of 2 to 200 characters');
    const startDate = item.startDate == null ? null : day(item.startDate);
    const endDate = item.endDate == null ? null : day(item.endDate);
    if (startDate && endDate && endDate < startDate) invalid('Check the sprint dates');
    return {number, name:item.name.trim(), startDate, endDate};
  });
  if (backlog.some(item => item.sprintNumber !== null && !numbers.has(item.sprintNumber)))
    invalid('Choose a sprint in this charter');
  return sprints;
}

export async function projectSetup(db: Pick<Prisma.TransactionClient,'membership'>, organizationId: string, input: unknown, method: unknown) {
  const setup = object(input);
  const workflowConfig = projectWorkflow(setup.workflowConfig,method);
  const backlog = agileBacklog(setup.backlog);
  for (const item of backlog) checkWorkflowWork(workflowConfig,item.itemType,item);
  const sprints = charterSprints(setup.sprints, backlog);
  if ((backlog.length || sprints?.length) && method === 'WATERFALL') invalid('Agile backlog items require Agile delivery');
  if (!Array.isArray(setup.team) || !Array.isArray(setup.timeline) || setup.team.length > 2000 || setup.timeline.length > 200)
    invalid('Invalid project team or timeline');
  const team = setup.team.map(value => {
    const {userId, plannedHours} = object(value);
    if (typeof userId !== 'string' || !isUUID(userId) || typeof plannedHours !== 'number' || !Number.isFinite(plannedHours) ||
        plannedHours < 0 || plannedHours > 100000 || !Number.isInteger(plannedHours * 4)) invalid('Enter valid team members and quarter-hour allocations');
    const role = object(value).projectRole;
    if (role !== undefined && (typeof role !== 'string' || role.trim().length > 80)) invalid('Enter a project role of up to 80 characters');
    return { userId, plannedHours, projectRole: role?.trim() || 'Team member' };
  });
  const members = await db.membership.findMany({where:{organizationId, status:'ACTIVE',userId:{in:team.map(x=>x.userId)}},select:{userId:true,user:{select:{name:true}}}});
  if (members.length !== team.length) invalid('A selected team member is duplicated or no longer available');
  const names = new Map(members.map(m=>[m.userId,m.user.name]));
  const setupTimeline = setup.timeline;
  const timeline = setupTimeline.map((value,index) => {
    const item = object(value);
    const start = day(item.start), end = day(item.end);
    if (typeof item.title !== 'string' || !item.title.trim() || item.title.trim().length > 200 || end < start) invalid('Check timeline activity names and dates');
    const milestone = item.milestone === true;
    if (milestone && (start !== end || item.plannedHours !== 0 || item.duration !== 0)) invalid('Milestones require a single date and zero hours');
    const duration = milestone ? 0 : (Date.parse(end)-Date.parse(start))/86400000+1;
    const predecessor = item.predecessor ?? null;
    if (predecessor !== null && (typeof predecessor !== 'number' || !Number.isInteger(predecessor) || predecessor<0 || predecessor>=index ||
        day(object(setupTimeline[predecessor]).end) !== new Date(Date.parse(start)-86400000).toISOString().slice(0,10))) invalid('Invalid predecessor or successor start');
    const assigneeId = item.assigneeId;
    const plannedHours = item.plannedHours;
    if (assigneeId !== undefined || plannedHours !== undefined || item.duration !== undefined) {
      if (typeof assigneeId !== 'string' || !names.has(assigneeId)) invalid('Choose an active project team member');
      if (typeof plannedHours !== 'number' || plannedHours<0 || plannedHours>100000 || !Number.isInteger(plannedHours*4)) invalid('Invalid task hours');
      if (duration!==item.duration || duration>3650) invalid('Invalid task duration');
      return {title:item.title.trim(),start,end,milestone,duration,assigneeId,plannedHours,predecessor};
    }
    return {title:item.title.trim(),start,end};
  });
  return {team:team.map(m=>({...m,name:names.get(m.userId)!,plannedHours:timeline.some(t=>t.assigneeId) ? timeline.reduce((sum,t)=>sum+(t.assigneeId===m.userId ? t.plannedHours ?? 0 : 0),0) : m.plannedHours})), timeline, backlog, ...(workflowConfig ? {workflowConfig} : {}), ...(sprints === undefined ? {} : {sprints})};
}
