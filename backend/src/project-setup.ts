import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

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

export async function projectSetup(db: Pick<Prisma.TransactionClient,'membership'>, organizationId: string, input: unknown) {
  const setup = object(input);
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
  return {team:team.map(m=>({...m,name:names.get(m.userId)!,plannedHours:timeline.some(t=>t.assigneeId) ? timeline.reduce((sum,t)=>sum+(t.assigneeId===m.userId ? t.plannedHours ?? 0 : 0),0) : m.plannedHours})), timeline};
}
