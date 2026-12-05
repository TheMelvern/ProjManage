import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// Partial edits must also be validated against the stored opposite date.
export async function validateWorkDates(db:Pick<Prisma.TransactionClient,'task'>,projectId:string,values:Record<string,unknown>,targetId?:string){
  if(!('startDate' in values)&&!('dueDate' in values))return;
  const current=targetId?await db.task.findFirst({where:{projectId,id:targetId},select:{startDate:true,dueDate:true}}):null;
  const value=(key:'startDate'|'dueDate')=>key in values ? values[key]===null?null:new Date(String(values[key])) : current?.[key]??null;
  const start=value('startDate'),end=value('dueDate');
  if(start&&!Number.isFinite(start.getTime())||end&&!Number.isFinite(end.getTime()))throw new BadRequestException('Invalid work item date');
  if(start&&end&&end<start)throw new BadRequestException('Work item due date must be on or after its start');
}

export async function validateWorkAssignee(db:Pick<Prisma.TransactionClient,'membership'>,project:{organizationId:string;teamPlan:unknown},values:Record<string,unknown>){
  if(!('assigneeId' in values)||values.assigneeId===null)return;
  const id=values.assigneeId;
  const team=Array.isArray(project.teamPlan)?project.teamPlan:[];
  if(typeof id!=='string'||!team.some(item=>item&&typeof item==='object'&&item.userId===id))
    throw new BadRequestException('Choose a member of the approved project team');
  if(!await db.membership.findFirst({where:{organizationId:project.organizationId,userId:id,status:'ACTIVE'},select:{id:true}}))
    throw new BadRequestException('The project team member is no longer active');
}

/** Validate the effective pair, including an unchanged link on a partial amendment. */
export async function validateWorkRelationshipPair(db:Pick<Prisma.TransactionClient,'task'>,projectId:string,values:Record<string,unknown>,targetId?:string){
  if(!('parentId' in values)&&!('dependsOnId' in values))return;
  const current=targetId?await db.task.findFirst({where:{projectId,id:targetId},select:{parentId:true,dependsOnId:true}}):null;
  const parent='parentId' in values?values.parentId:current?.parentId;
  const dependency='dependsOnId' in values?values.dependsOnId:current?.dependsOnId;
  if(parent&&dependency&&parent===dependency)throw new BadRequestException('A parent cannot also be a dependency');
}
