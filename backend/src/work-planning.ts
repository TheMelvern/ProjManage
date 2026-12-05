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
