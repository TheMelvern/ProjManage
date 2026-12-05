import { Prisma } from '@prisma/client';
import { projectWorkflow } from './project-workflow';

type MetricProject={id:string;deliveryMethod:string;workflowConfig?:unknown};
export async function captureSprintMetric(tx:Prisma.TransactionClient,project:MetricProject,number:number,kind:'START'|'UPDATE'|'COMPLETE'){
  const sprint=await tx.sprint.findUnique({where:{projectId_number:{projectId:project.id,number}}});
  if(!sprint||sprint.status!=='ACTIVE')return;
  const tasks=await tx.task.findMany({where:{projectId:project.id,sprintNumber:number,itemType:'STORY'},select:{status:true,storyPoints:true,plannedHours:true}});
  const mode=projectWorkflow(project.workflowConfig,project.deliveryMethod)?.estimateMode??'POINTS';
  const unit=mode==='NONE'?'COUNT':mode;
  const amount=(task:typeof tasks[number])=>unit==='COUNT'?1:unit==='HOURS'?task.plannedHours:task.storyPoints;
  const total=tasks.reduce((sum,task)=>sum+(amount(task)??0),0);
  const completed=tasks.filter(task=>task.status==='DONE').reduce((sum,task)=>sum+(amount(task)??0),0);
  const unestimated=tasks.filter(task=>amount(task)===null).length;
  const prior=await tx.sprintMetric.findFirst({where:{projectId:project.id,sprintNumber:number},orderBy:{recordedAt:'desc'}});
  if(kind==='UPDATE'&&prior&&prior.unit===unit&&prior.total===total&&prior.completed===completed&&prior.storyCount===tasks.length&&prior.unestimated===unestimated)return;
  await tx.sprintMetric.create({data:{projectId:project.id,sprintNumber:number,kind,unit,total,completed,remaining:total-completed,storyCount:tasks.length,unestimated}});
}
export async function captureActiveSprint(tx:Prisma.TransactionClient,project:MetricProject){
  const sprint=await tx.sprint.findFirst({where:{projectId:project.id,status:'ACTIVE'},select:{number:true}});
  if(sprint)await captureSprintMetric(tx,project,sprint.number,'UPDATE');
}
export function measuredCycles(events:{taskId:string;recordedAt:Date;previous:string;next:string}[],since:Date){
  const starts=new Map<string,number>(),samples:number[]=[];
  for(const event of events){
    const t=event.recordedAt.getTime();
    if(event.next==='TODO'){starts.delete(event.taskId);continue;}
    if(event.next==='IN_PROGRESS'&&!starts.has(event.taskId))starts.set(event.taskId,t);
    if(event.next==='DONE'){
      const start=starts.get(event.taskId);
      if(start!==undefined&&event.recordedAt>=since&&t>=start)samples.push((t-start)/3600000);
      starts.delete(event.taskId);
    }
  }
  const round=(n:number)=>Math.round(n*100)/100;
  samples.sort((a,b)=>a-b);
  const middle=Math.floor(samples.length/2);
  return {count:samples.length,averageHours:samples.length?round(samples.reduce((sum,n)=>sum+n,0)/samples.length):null,medianHours:samples.length?round(samples.length%2?samples[middle]:(samples[middle-1]+samples[middle])/2):null};
}
