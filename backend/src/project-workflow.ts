import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';

export const workTypes = ['EPIC','STORY','TASK','BUG','MILESTONE'] as const;
export const statusKeys = ['TODO','IN_PROGRESS','BLOCKED','DONE'] as const;
export const estimateModes = ['POINTS','HOURS','NONE'] as const;
export const planningViews = ['backlog','epics','queue','board','timeline','team'] as const;
export type WorkflowConfig = {
  workTypes: string[];
  statusLabels: Record<string,string>;
  estimateMode: typeof estimateModes[number];
  views: string[];
};
function fail(message:string):never { throw new BadRequestException(message); }
function record(value:unknown):Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) fail('Invalid project workflow configuration');
  return value as Record<string,unknown>;
}
function choices(value:unknown, allowed:readonly string[], label:string) {
  if (!Array.isArray(value) || !value.length || value.some(item=>typeof item!=='string'||!allowed.includes(item)) || new Set(value).size!==value.length) fail('Choose valid '+label);
  return allowed.filter(item=>value.includes(item));
}
export function projectWorkflow(input:unknown, method:unknown):WorkflowConfig|undefined {
  if (input===undefined || input===null) return undefined;
  const config=record(input);
  if (Object.keys(config).some(key=>!['workTypes','statusLabels','estimateMode','views'].includes(key))) fail('Unsupported workflow configuration field');
  const types=choices(config.workTypes,workTypes,'work item types');
  if (!types.some(type=>type!=='EPIC')) fail('Enable at least one executable work item type');
  if ((method==='WATERFALL'||method==='HYBRID') && (!types.includes('TASK')||!types.includes('MILESTONE'))) fail('Scheduled delivery requires tasks and milestones');
  const labels=record(config.statusLabels);
  if (Object.keys(labels).length!==statusKeys.length) fail('Define labels for all four lifecycle categories');
  const statusLabels:Record<string,string>={};
  for (const key of statusKeys) {
    const label=labels[key];
    if (typeof label!=='string'||label.trim().length<2||label.trim().length>40) fail('Status labels must contain 2 to 40 characters');
    statusLabels[key]=label.trim();
  }
  if (new Set(Object.values(statusLabels).map(label=>label.toLowerCase())).size!==statusKeys.length) fail('Status labels must be distinct');
  if (!estimateModes.includes(config.estimateMode as typeof estimateModes[number])) fail('Choose a supported estimation method');
  const views=choices(config.views,planningViews,'planning views');
  if (!views.some(view=>['backlog','epics','queue','board'].includes(view))) fail('Enable at least one work planning view');
  if (types.includes('STORY') && !views.some(view=>['backlog','epics','queue','board'].includes(view))) fail('Stories need a planning view');
  return {workTypes:types,statusLabels,estimateMode:config.estimateMode as WorkflowConfig['estimateMode'],views};
}
export function plannedEstimate(value:unknown) {
  if (value==null) return null;
  if (typeof value!=='number'||!Number.isFinite(value)||value<0||value>100000||!Number.isInteger(value*4)) fail('Planned hours must be 0 to 100000 in quarter-hour increments');
  return value;
}
export function checkWorkflowWork(config:WorkflowConfig|undefined, itemType:unknown, values:Record<string,unknown>) {
  if (!config) return;
  if (!config.workTypes.includes(String(itemType))) fail('This work item type is not enabled for the project');
  if (values.storyPoints!=null && config.estimateMode!=='POINTS') fail('Story points are not enabled for this project');
  if (values.plannedHours!=null && itemType==='STORY' && config.estimateMode!=='HOURS') fail('Hour-based story estimation is not enabled for this project');
  if (values.plannedHours!=null && itemType==='EPIC') fail('Estimate executable work instead of the epic');
}

/** Validate the proposed workflow without rewriting any work item or estimate. */
export async function validateWorkflowAmendment(db:Pick<Prisma.TransactionClient,'task'|'sprint'>,project:{id:string;deliveryMethod:string;workflowConfig?:unknown},input:unknown){
  const config=projectWorkflow(input,project.deliveryMethod);
  const current=projectWorkflow(project.workflowConfig,project.deliveryMethod);
  if((config?.estimateMode??'POINTS')!==(current?.estimateMode??'POINTS')&&await db.sprint.count({where:{projectId:project.id,status:'ACTIVE'}})) fail('Complete the active sprint before changing its estimation unit');
  const tasks=await db.task.findMany({where:{projectId:project.id},select:{itemType:true,storyPoints:true,plannedHours:true}});
  for(const task of tasks){
    checkWorkflowWork(config,task.itemType,task);
    if(!config&&task.itemType==='STORY'&&task.plannedHours!==null)fail('Clear story hour estimates before reverting to the default workflow');
  }
  return config??null;
}
