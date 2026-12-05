import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { captureSprintMetric } from './delivery-metrics';

type Project = {id:string; deliveryMethod:string; startDate:Date|null;workflowConfig?:unknown};
type Database = Pick<Prisma.TransactionClient,'sprint'>;

export function numberedSprint(project:Project, number:number) {
  const offset = (number-1)*14;
  const day = (days:number) => project.startDate ? new Date(Date.parse(project.startDate.toISOString().slice(0,10)) + days*86400000) : null;
  return {projectId:project.id,number,name:'Sprint '+number,startDate:day(offset),endDate:day(offset+13)};
}

export async function validateSprint(db:Database, project:Project, kind:string, values:Record<string,unknown>) {
  if (project.deliveryMethod==='WATERFALL') throw new BadRequestException('Choose an Agile project');
  if (kind==='SPRINT_CREATE' || kind==='SPRINT_EDIT') {
    if (typeof values.name!=='string' || values.name.trim().length<2) throw new BadRequestException('Enter a sprint name');
    const dates = [values.startDate,values.dueDate].filter(v=>v!=null);
    if (dates.some(v=>typeof v!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0,10)!==v) ||
      (values.startDate && values.dueDate && String(values.startDate)>String(values.dueDate)))
      throw new BadRequestException('Check the sprint dates');
    if (kind==='SPRINT_CREATE') return;
  }
  const number = values.sprintNumber;
  if (typeof number !== 'number') throw new BadRequestException('Select a sprint');
  const sprint = await db.sprint.findUnique({where:{projectId_number:{projectId:project.id,number}}});
  if (!sprint || sprint.status==='COMPLETED') throw new BadRequestException('Choose an open sprint in this project');
  if (kind==='SPRINT_EDIT') return JSON.stringify([sprint.name,sprint.startDate,sprint.endDate]);
  if (kind==='SPRINT_START' && (sprint.status!=='PLANNED' || await db.sprint.count({where:{projectId:project.id,status:'ACTIVE'}})))
    throw new ConflictException('Complete the active sprint before starting another');
  if (kind==='SPRINT_COMPLETE' && sprint.status!=='ACTIVE') throw new ConflictException('Only an active sprint can be completed');
}

export async function applySprint(tx:Prisma.TransactionClient,project:Project,kind:string,values:Prisma.JsonObject,previous:unknown) {
  const snapshot = await validateSprint(tx,project,kind,values);
  const details = {name:String(values.name),startDate:values.startDate ? new Date(String(values.startDate)) : null,
    endDate:values.dueDate ? new Date(String(values.dueDate)) : null};
  if (kind==='SPRINT_EDIT') {
    if (snapshot!==previous) throw new ConflictException('Sprint details changed. Submit a new request');
    await tx.sprint.update({where:{projectId_number:{projectId:project.id,number:Number(values.sprintNumber)}},data:details});
    return;
  }
  if (kind==='SPRINT_CREATE') {
    const last = await tx.sprint.aggregate({where:{projectId:project.id},_max:{number:true}});
    const number = (last._max.number ?? 0)+1;
    if (number>999) throw new BadRequestException('Sprint number limit reached');
    await tx.sprint.create({data:{projectId:project.id,number,...details}});
    return;
  }
  const number = Number(values.sprintNumber);
  const completing = kind==='SPRINT_COMPLETE';
  if(completing)await captureSprintMetric(tx,project,number,'COMPLETE');
  await tx.sprint.update({where:{projectId_number:{projectId:project.id,number}},data:{status:completing?'COMPLETED':'ACTIVE'}});
  if(!completing)await captureSprintMetric(tx,project,number,'START');
  if (completing) await tx.task.updateMany({where:{projectId:project.id,sprintNumber:number,status:{not:'DONE'}},data:{sprintNumber:null}});
}
