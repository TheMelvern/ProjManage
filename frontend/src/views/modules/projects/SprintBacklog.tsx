import { useState } from 'react';
import { ActionButton } from '../../../components/ActionButton';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartDatePicker } from '../../../components/SmartDatePicker';
import { SearchField } from '../../../components/SearchField';
import type { AgileItem } from './AgileBacklog';
import './SprintBacklog.css';

export interface Sprint { number:number; name:string; status:'PLANNED'|'ACTIVE'|'COMPLETED'; startDate?:string|null; endDate?:string|null }
export interface PendingReview {
  id:string; kind:string; summary:string;
  proposed:{targetId?:string; values:{itemType?:string; title?:string; name?:string; sprintNumber?:number|null}};
}
interface Props {
  visibleIds?:ReadonlySet<string>;
  sprints:Sprint[]; items:AgileItem[]; pending:PendingReview[]; busy:boolean;
  canCreate:boolean; canUpdate:boolean; error:string;
  addStory:(number:number|null)=>void; edit:(item:AgileItem)=>void;
  propose:(kind:string,summary:string,values:object,message:string)=>Promise<boolean>;
  link:(path:string)=>string;
}

const lifecycle = {ACTIVE:'Active',PLANNED:'Planned',COMPLETED:'Completed'};
const order = {ACTIVE:0,PLANNED:1,COMPLETED:2};
const shortDate = (value:string) => new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});

export function SprintBacklog({visibleIds,sprints,items,pending,busy,canCreate,canUpdate,error,addStory,edit,propose,link}:Props) {
  const [query,setQuery]=useState('');
  const [creating,setCreating]=useState(false);
  const [editing,setEditing]=useState<Sprint|null>(null);
  function openForm(sprint:Sprint|null) {
    setEditing(sprint);setName(sprint?.name ?? '');setStart(sprint?.startDate?.slice(0,10) ?? '');
    setEnd(sprint?.endDate?.slice(0,10) ?? '');setCreating(true);
  }
  const [name,setName]=useState('');
  const [start,setStart]=useState('');
  const [end,setEnd]=useState('');
  const sorted=[...sprints].sort((a,b)=>order[a.status]-order[b.status] || a.number-b.number);
  const stories=items.filter(item=>item.itemType==='STORY');
  const label=(number:number|null|undefined)=>sprints.find(s=>s.number===number)?.name ?? 'Backlog';
  const matches=(title:string)=>title.toLowerCase().includes(query.trim().toLowerCase());
  const pendingLink=(review:PendingReview,text:string)=><a key={review.id} className="sprint-pending" href={link('/projects/approvals/'+review.id)}>{text} · Pending approval</a>;
  return <section className="sprint-backlog" aria-label="Sprint backlog">
    <div className="sprint-tools"><SearchField aria-label="Search sprint backlog" placeholder="Search stories" value={query} onChange={e=>setQuery(e.target.value)}/>
      <ActionButton disabled={!canCreate || busy} onClick={()=>openForm(null)}>Create sprint</ActionButton></div>
    {pending.filter(r=>r.kind==='SPRINT_CREATE').map(r=>pendingLink(r,r.summary))}
    {[...sorted.filter(s=>s.status!=='COMPLETED'),null,...sorted.filter(s=>s.status==='COMPLETED')].map(sprint=>{
      const number=sprint?.number ?? null;
      const assigned=stories.filter(story=>story.sprintNumber===number);
      const shown=assigned.filter(story=>(!visibleIds || visibleIds.has(story.id)) && matches(story.title));
      const additions=pending.filter(r=>r.kind==='TASK_CREATE' && r.proposed.values.itemType==='STORY' && (r.proposed.values.sprintNumber ?? null)===number);
      const transition=pending.filter(r=>r.kind.startsWith('SPRINT_') && r.proposed.values.sprintNumber===number);
      const points=assigned.reduce((sum,s)=>sum+(s.storyPoints ?? 0),0);
      const unestimated=assigned.filter(s=>s.storyPoints===null).length;
      const sectionName=sprint?.name ?? 'Backlog';
      return <section key={number ?? 'backlog'} className="sprint-group" aria-label={sectionName}>
        <header><div><h3>{sectionName}</h3><small>{sprint && lifecycle[sprint.status]+' · '}{assigned.length} {assigned.length===1?'story':'stories'} · {points} pts{unestimated>0 && ' · '+unestimated+' unestimated'}</small>
          {sprint && (sprint.startDate || sprint.endDate) && <small>{sprint.startDate && shortDate(sprint.startDate)}{sprint.startDate && sprint.endDate && ' – '}{sprint.endDate && shortDate(sprint.endDate)}</small>}</div>
          {sprint && sprint.status!=='COMPLETED' && <div className="sprint-actions"><ActionButton disabled={busy || !canUpdate || transition.length>0} onClick={()=>openForm(sprint)}>Edit sprint</ActionButton><ActionButton disabled={busy || !canUpdate || transition.length>0 || (sprint.status==='PLANNED' && sprints.some(s=>s.status==='ACTIVE'))}
            onClick={()=>void propose(sprint.status==='ACTIVE'?'SPRINT_COMPLETE':'SPRINT_START',(sprint.status==='ACTIVE'?'Complete ':'Start ')+sectionName+(sprint.status==='ACTIVE'?' and return unfinished stories to backlog':''),{sprintNumber:number},'Sprint change submitted for approval.')}>
            {sprint.status==='ACTIVE'?'Complete sprint':'Start sprint'}</ActionButton></div>}</header>
        {sprint?.status==='ACTIVE' && <small className="sprint-completion-note">Completing this sprint returns unfinished stories to the backlog after approval.</small>}
        {transition.map(r=>pendingLink(r,r.summary))}
        {shown.map(story=><div className="sprint-story" key={story.id}><button type="button" className="agile-title" onClick={()=>edit(story)}>{story.title}</button>
          <span>{story.status?.replaceAll('_',' ').toLowerCase()}</span><span>{story.storyPoints===null?'Unestimated':story.storyPoints+' pts'}</span>
          {pending.filter(r=>r.kind==='TASK_UPDATE' && r.proposed.targetId===story.id).map(r=>pendingLink(r,'sprintNumber' in r.proposed.values?'Move to '+label(r.proposed.values.sprintNumber):'Story change'))}</div>)}
        {!visibleIds && additions.filter(r=>matches(r.proposed.values.title ?? '')).map(r=>pendingLink(r,r.proposed.values.title || r.summary))}
        {sprint?.status!=='COMPLETED' && <footer><ActionButton disabled={busy || !canCreate} onClick={()=>addStory(number)}>Add story</ActionButton></footer>}
      </section>;
    })}
    {creating && <PremiumComposeDialog open title={editing?'Edit sprint':'Create sprint'} eyebrow="" error={error} onClose={()=>{if(!busy)setCreating(false);}}>
      <form className="item-form" onSubmit={async e=>{e.preventDefault();if(name.trim().length<2 || (start && end && end<start))return;
        if(await propose(editing?'SPRINT_EDIT':'SPRINT_CREATE',(editing?'Edit sprint ':'Create sprint ')+name.trim(),{name:name.trim(),...(editing?{sprintNumber:editing.number}:{}),startDate:start || null,dueDate:end || null},'Sprint submitted for approval.'))setCreating(false);}}>
        <div className="field-grid"><label className="wide">Sprint name<input required maxLength={200} minLength={2} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Start date<SmartDatePicker ariaLabel="Sprint start date" modelValue={start} onChange={setStart}/></label>
        <label>End date<SmartDatePicker ariaLabel="Sprint end date" modelValue={end} min={start} onChange={setEnd}/></label></div>
        <ActionButton variant="primary" type="submit" disabled={busy || name.trim().length<2 || Boolean(start && end && end<start)}>Submit sprint for approval</ActionButton>
      </form></PremiumComposeDialog>}
  </section>;
}
