export const workTypes=['EPIC','STORY','TASK','BUG','MILESTONE'] as const;
export const statusDefaults={TODO:'To do',IN_PROGRESS:'In progress',BLOCKED:'Blocked',DONE:'Done'};
export const planningViews=[['backlog','Sprints'],['epics','Epics'],['queue','Work queue'],['board','Board'],['timeline','Timeline'],['team','Team']] as const;
export type WorkflowConfig={workTypes:string[];statusLabels:Record<string,string>;estimateMode:'POINTS'|'HOURS'|'NONE';views:string[]};
export function defaultWorkflow():WorkflowConfig {return {workTypes:[...workTypes],statusLabels:{...statusDefaults},estimateMode:'POINTS',views:planningViews.map(([key])=>key)};}
export function workflowError(config:WorkflowConfig|undefined,method:string,items:{itemType:string;storyPoints?:number|null;plannedHours?:number|null}[]=[]){
  if(!config)return items.some(item=>item.itemType==='STORY'&&item.plannedHours!=null)?'Keep hour-based estimation enabled or clear the story hours first.':'';
  if(!config.workTypes.some(type=>type!=='EPIC'))return 'Enable at least one executable work item type.';
  if((method==='HYBRID'||method==='WATERFALL')&&(!config.workTypes.includes('TASK')||!config.workTypes.includes('MILESTONE')))return 'Scheduled delivery requires tasks and milestones.';
  const labels=Object.keys(statusDefaults).map(key=>config.statusLabels[key]?.trim()||'');
  if(labels.some(label=>label.length<2||label.length>40))return 'Each status label needs 2 to 40 characters.';
  if(new Set(labels.map(label=>label.toLowerCase())).size!==labels.length)return 'Status labels must be distinct.';
  if(!config.views.some(view=>['backlog','epics','queue','board'].includes(view)))return 'Enable at least one work planning view.';
  if(items.some(item=>!config.workTypes.includes(item.itemType)))return 'Keep the work types used by existing draft items enabled.';
  if(items.some(item=>(item.storyPoints!=null&&config.estimateMode!=='POINTS')||(item.itemType==='STORY'&&item.plannedHours!=null&&config.estimateMode!=='HOURS')))return 'Clear incompatible story estimates before changing the estimation method.';
  return '';
}
export function statusLabel(status:string|undefined,config?:WorkflowConfig|null){const key=status||'TODO';return config?.statusLabels[key]??statusDefaults[key as keyof typeof statusDefaults]??key;}
export function statusChoices(config?:WorkflowConfig|null){return Object.keys(statusDefaults).map(value=>({value,label:statusLabel(value,config)}));}
export function estimateValue(item:{storyPoints:number|null;plannedHours?:number|null},config?:WorkflowConfig|null){return config?.estimateMode==='HOURS'?item.plannedHours??null:config?.estimateMode==='NONE'?null:item.storyPoints;}
export function estimateUnit(config?:WorkflowConfig|null){return config?.estimateMode==='HOURS'?'h':'pts';}
export function estimateLabel(item:{storyPoints:number|null;plannedHours?:number|null},config?:WorkflowConfig|null){const value=estimateValue(item,config);return config?.estimateMode==='NONE'?'Not estimated':value===null?'Unestimated':value+' '+estimateUnit(config);}
