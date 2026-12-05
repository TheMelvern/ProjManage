import { BadRequestException } from '@nestjs/common';

// Composer drafts may be incomplete, but must be bounded and safe to hydrate.
const textFields=['name','client','reference','description','country','priority','status','method','planningApproach','startDate','endDate'];
const allowed=new Set([...textFields,'team','timeline','backlog','sprints','legacyTimeline','workflowConfig']);
const record=(v:unknown):v is Record<string,unknown> => Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=(v:unknown) => typeof v==='string'&&v.length<=10000;
const number=(v:unknown) => typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e9;
const optional=(v:unknown,predicate:(value:unknown)=>boolean)=>v===undefined||v===null||predicate(v);
const rows=(v:unknown,predicate:(row:Record<string,unknown>)=>boolean)=>Array.isArray(v)&&v.length<=3000&&v.every(row=>record(row)&&predicate(row));
const hasText=(v:Record<string,unknown>,fields:string[])=>fields.every(key=>text(v[key]));
const primitives=(v:Record<string,unknown>)=>Object.values(v).every(value=>value===null||typeof value==='boolean'||text(value)||number(value));
export function validateProjectDraft(content:Record<string,unknown>|null) {
  if (content===null) return;
  const fail=()=>{throw new BadRequestException('Invalid project draft structure or size');};
  if (!record(content)||Buffer.byteLength(JSON.stringify(content),'utf8')>2*1024*1024||
    Object.keys(content).some(key=>!allowed.has(key))||!hasText(content,textFields)||
    !['KANBAN','WATERFALL','HYBRID'].includes(String(content.method))||
    !['PLANNING','ACTIVE','ON_HOLD','COMPLETED','CANCELLED'].includes(String(content.status))||
    !['LOW','MEDIUM','HIGH','CRITICAL'].includes(String(content.priority))||
    typeof content.legacyTimeline!=='boolean') fail();
  if (!rows(content.team,r=>primitives(r)&&hasText(r,['userId','name'])&&number(r.plannedHours)&&optional(r.projectRole,text))||
    !rows(content.timeline,r=>primitives(r)&&hasText(r,['title','start','end'])&&optional(r.assigneeId,text)&&['plannedHours','duration','predecessor'].every(k=>optional(r[k],number)))||
    !rows(content.backlog,r=>primitives(r)&&hasText(r,['id','itemType','title','description','priority'])&&optional(r.parentId,text)&&['storyPoints','plannedHours','queueRank','sprintNumber'].every(k=>optional(r[k],number)))||
    (content.sprints!==undefined&&!rows(content.sprints,r=>primitives(r)&&hasText(r,['name','status'])&&number(r.number)&&optional(r.startDate,text)&&optional(r.endDate,text)))) fail();
  const config=content.workflowConfig;
  if(config!==undefined&&(!record(config)||!Array.isArray(config.workTypes)||!config.workTypes.every(text)||
    !Array.isArray(config.views)||!config.views.every(text)||!record(config.statusLabels)||
    !Object.values(config.statusLabels).every(text)||!['POINTS','HOURS','NONE'].includes(String(config.estimateMode)))) fail();
}
