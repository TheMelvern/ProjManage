import { useState, type ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { ActionButton } from '../../../components/ActionButton';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartDatePicker } from '../../../components/SmartDatePicker';
import { SearchField } from '../../../components/SearchField';
import type { AgileItem } from './AgileBacklog';
import { estimateValue,estimateLabel,estimateUnit,statusLabel,type WorkflowConfig } from './workflowConfig';
import './SprintBacklog.css';

export interface Sprint { number:number; name:string; status:'PLANNED'|'ACTIVE'|'COMPLETED'; startDate?:string|null; endDate?:string|null }
export interface PendingReview {
  id:string; kind:string; summary:string;
  proposed:{targetId?:string; planningApproach?:string; values:{itemType?:string; title?:string; name?:string; sprintNumber?:number|null}};
}
interface Props {
  config?:WorkflowConfig|null;
  filter?:ReactNode;
  visibleIds?:ReadonlySet<string>;
  sprints:Sprint[]; items:AgileItem[];
  busy?:boolean; canCreate?:boolean;
  addStory?:(number:number|null)=>void; edit?:(item:AgileItem)=>void;
  draftChange?:(sprints:Sprint[])=>void;
  draftRemove?:(number:number)=>void;
  workflow?:{
    pending:PendingReview[]; canUpdate:boolean; error:string;
    propose:(kind:string,summary:string,values:object,message:string)=>Promise<boolean>;
    link:(path:string)=>string;
  };
}


const lifecycle = {ACTIVE:'Active',PLANNED:'Planned',COMPLETED:'Completed'};
const order = {ACTIVE:0,PLANNED:1,COMPLETED:2};
const shortDate = (value:string) => new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});

export function SprintBacklog({filter,visibleIds,sprints,items,workflow,busy=false,canCreate=true,addStory,edit,draftChange,draftRemove,config}:Props) {
  const pending = workflow?.pending ?? [];
  const unit=estimateUnit(config);
  const unitLabel=unit==='h'?'hours':'points';
  const [query,setQuery]=useState('');
  const [collapsed,setCollapsed] = useState<ReadonlySet<number|null>>(new Set());
  function toggleGroup(number:number|null) {
    setCollapsed(current=>{
      const next=new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  }
  const [creating,setCreating]=useState(false);
  const [confirmRemove,setConfirmRemove]=useState(false);
  const [editing,setEditing]=useState<Sprint|null>(null);
  function openForm(sprint:Sprint|null) {
    setConfirmRemove(false);setEditing(sprint);setName(sprint?.name ?? '');setStart(sprint?.startDate?.slice(0,10) ?? '');
    setEnd(sprint?.endDate?.slice(0,10) ?? '');setCreating(true);
  }
  const [name,setName]=useState('');
  const [start,setStart]=useState('');
  const [end,setEnd]=useState('');
  async function saveSprint() {
    if (busy || name.trim().length<2 || (start && end && end<start)) return;
    if(draftChange) {
      const number=editing?.number ?? Math.max(0,...sprints.map(s=>s.number))+1;
      if(number>999)return;
      const record:Sprint={number,name:name.trim(),startDate:start || null,endDate:end || null,status:'PLANNED'};
      draftChange(editing?sprints.map(s=>s.number===number?record:s):[...sprints,record]);setCreating(false);return;
    }
    if(workflow && await workflow.propose(editing?'SPRINT_EDIT':'SPRINT_CREATE',(editing?'Edit sprint ':'Create sprint ')+name.trim(),{name:name.trim(),...(editing?{sprintNumber:editing.number}:{}),startDate:start || null,dueDate:end || null},'Sprint submitted for approval.'))setCreating(false);
  }
  const sorted=[...sprints].sort((a,b)=>order[a.status]-order[b.status] || a.number-b.number);
  const stories=items.filter(item=>item.itemType==='STORY');
  const label=(number:number|null|undefined)=>sprints.find(s=>s.number===number)?.name ?? 'Backlog';
  const matches=(title:string)=>title.toLowerCase().includes(query.trim().toLowerCase());
  const pendingLink=(review:PendingReview,text:string)=>workflow && <a key={review.id} className="sprint-pending" href={workflow.link('/projects/approvals/'+review.id)}>{text} · Pending approval</a>;
  return <section className="sprint-backlog" aria-label="Sprint backlog">
    <div className="sprint-tools"><SearchField aria-label="Search sprint backlog" placeholder="Search backlog" value={query} onChange={e=>setQuery(e.target.value)}/>
      {filter}
    </div>
    {pending.filter(r=>r.kind==='SPRINT_CREATE').map(r=>pendingLink(r,r.summary))}
    {[...sorted.filter(s=>s.status!=='COMPLETED'),null,...sorted.filter(s=>s.status==='COMPLETED')].map(sprint=>{
      const number=sprint?.number ?? null;
      const assigned=stories.filter(story=>story.sprintNumber===number);
      const shown=assigned.filter(story=>(!visibleIds || visibleIds.has(story.id)) && matches(story.title));
      const additions=pending.filter(r=>r.kind==='TASK_CREATE' && r.proposed.values.itemType==='STORY' && (r.proposed.values.sprintNumber ?? null)===number);
      const transition=pending.filter(r=>r.kind.startsWith('SPRINT_') && r.proposed.values.sprintNumber===number);
      const estimates = [
        {label:'To do', tone:'TODO', points:0},
        {label:'In progress or blocked', tone:'IN_PROGRESS', points:0},
        {label:'Done', tone:'DONE', points:0},
      ];
      for (const story of assigned) {
        const bucket = story.status==='DONE' ? 2 : story.status==='IN_PROGRESS' || story.status==='BLOCKED' ? 1 : 0;
        estimates[bucket].points += estimateValue(story,config) ?? 0;
      }
      const unestimated = assigned.filter(story=>estimateValue(story,config)===null).length;
      const expanded = !collapsed.has(number);
      const pendingStories = additions.length + pending.filter(review=>review.kind==='TASK_UPDATE' && assigned.some(story=>story.id===review.proposed.targetId)).length;
      const visibleAdditions = visibleIds ? [] : additions.filter(r=>matches(r.proposed.values.title ?? ''));
      const sectionName=sprint?.name ?? 'Backlog';
      return <section key={number ?? 'backlog'} className="sprint-group" aria-label={sectionName}>
        <header className="sprint-heading">
          <h3><button type="button" aria-expanded={expanded} onClick={()=>toggleGroup(number)}>
            <Icon name={expanded?'expand_more':'chevron_right'}/>{sectionName}
          </button></h3>
          {sprint && <span className="sprint-dates">{[sprint.startDate,sprint.endDate].filter((v):v is string=>Boolean(v)).map(shortDate).join(' – ')}</span>}
          <span className="sprint-count" title={unestimated+' unestimated'}>{sprint && lifecycle[sprint.status]+' · '}{assigned.length} {assigned.length===1?'story':'stories'}</span>
          {!expanded && pendingStories>0 && <span className="sprint-count">{pendingStories} pending approval</span>}
          <div className="sprint-actions">
            {config?.estimateMode!=='NONE'&&<div className="sprint-estimates" role="group" aria-label={workflow?'Approved story '+unitLabel:'Story '+unitLabel}>{estimates.map(({label,tone,points})=>
              <span key={tone} className="sprint-estimate" data-tone={tone} title={label+' · '+points+' '+unit} role="img" aria-label={label+' · '+points+' '+unitLabel}><span aria-hidden="true">{tone==='IN_PROGRESS'?'Active / blocked':label}</span><strong className="sprint-estimate-value" aria-hidden="true">{points}</strong></span>)}</div>}
            {(workflow || draftChange) && !sprint && <ActionButton size="compact" disabled={!canCreate || busy || Math.max(0,...sprints.map(s=>s.number))>=999} onClick={()=>openForm(null)}>Create sprint</ActionButton>}
            {workflow && sprint && sprint.status!=='COMPLETED' && <>
              <ActionButton size="compact" disabled={busy || !workflow.canUpdate || transition.length>0 || (sprint.status==='PLANNED' && sprints.some(s=>s.status==='ACTIVE'))}
                title={sprint.status==='ACTIVE'?'After approval, unfinished stories return to the backlog.':undefined}
                onClick={()=>void workflow.propose(sprint.status==='ACTIVE'?'SPRINT_COMPLETE':'SPRINT_START',(sprint.status==='ACTIVE'?'Complete ':'Start ')+sectionName+(sprint.status==='ACTIVE'?' and return unfinished stories to backlog':''),{sprintNumber:number},'Sprint change submitted for approval.')}>
                {sprint.status==='ACTIVE'?'Complete sprint':'Start sprint'}</ActionButton>
              <ActionButton size="compact" aria-label="Edit sprint" title="Edit sprint" disabled={busy || !workflow.canUpdate || transition.length>0} onClick={()=>openForm(sprint)}><Icon name="edit"/></ActionButton>
            </>}
            {draftChange && sprint && <ActionButton size="compact" aria-label="Edit sprint" onClick={()=>openForm(sprint)}><Icon name="edit"/></ActionButton>}
          </div>
        </header>
        {transition.map(r=>pendingLink(r,r.summary))}
        {expanded && <>
          {shown.length>0 && <div className="sprint-rows">{shown.map(story=>{
            const epic=items.find(item=>item.itemType==='EPIC' && item.id===story.parentId);
            const assignee=story.assigneeName;
            const titleContent = <><Icon name="bookmark" className="sprint-story-mark" /><span className="sprint-key" title={story.id}>{story.id.slice(0,8).toUpperCase()}</span><span>{story.title}</span></>;
            return <div className="sprint-story" key={story.id}>
              {edit ? <button type="button" className="sprint-story-title" aria-label={story.title} onClick={()=>edit(story)}>{titleContent}</button>
                : <span className="sprint-story-title">{titleContent}</span>}
              {epic && <span className="sprint-epic" title={epic.title}>{epic.title}</span>}
              <span className="sprint-status record-state" data-tone={story.status==='DONE'?'success':story.status==='IN_PROGRESS'?'info':story.status==='BLOCKED'?'danger':'neutral'}>{statusLabel(story.status,config)}</span>
              <span className="sprint-due">{story.dueDate && shortDate(story.dueDate)}</span>
              <span className="sprint-points" title={estimateLabel(story,config)}>{estimateValue(story,config) ?? '–'}</span>
              <span className="sprint-avatar" role="img" title={assignee ?? 'Unassigned'} aria-label={assignee ?? 'Unassigned'}>{assignee ? assignee.split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase() : <Icon name="person_outline"/>}</span>
              {pending.filter(r=>r.kind==='TASK_UPDATE' && r.proposed.targetId===story.id).map(r=>pendingLink(r,'sprintNumber' in r.proposed.values?'Move to '+label(r.proposed.values.sprintNumber):'Story change'))}
            </div>;
          })}</div>}
          {!shown.length && !visibleAdditions.length && <p className="sprint-empty">{query.trim() || visibleIds ? 'No matching stories.' : 'No stories in '+(sprint?'this sprint.':'the backlog.')}</p>}
          {visibleAdditions.map(r=>pendingLink(r,r.proposed.values.title || r.summary))}
          {addStory && sprint?.status!=='COMPLETED' && <button type="button" className="sprint-create" aria-label="Add story" disabled={busy || !canCreate} onClick={()=>addStory(number)}><Icon name="add"/>Add story</button>}
        </>}
      </section>;
    })}
    {(workflow || draftChange) && creating && <PremiumComposeDialog open title={editing?'Edit sprint':'Create sprint'} eyebrow="" error={workflow?.error} onClose={()=>{if(!busy)setCreating(false);}}>
      <div className="item-form" onKeyDown={e=>{
        if(e.key==='Enter' && e.target instanceof HTMLInputElement && e.target.type==='text') {
          e.preventDefault();e.stopPropagation();void saveSprint();
        }
      }}>
        <div className="field-grid"><label className="wide">Sprint name<input required maxLength={200} minLength={2} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Start date<SmartDatePicker ariaLabel="Sprint start date" modelValue={start} onChange={setStart}/></label>
        <label>End date<SmartDatePicker ariaLabel="Sprint end date" modelValue={end} min={start} onChange={setEnd}/></label></div>
        {draftRemove && editing && (confirmRemove ? <div>
          <p>Remove this sprint? Any assigned stories will move to the backlog.</p>
          <ActionButton onClick={()=>setConfirmRemove(false)}>Keep sprint</ActionButton>
          <ActionButton variant="danger" onClick={()=>{draftRemove(editing.number);setCreating(false);}}>Confirm removal</ActionButton>
        </div> : <ActionButton variant="danger" onClick={()=>setConfirmRemove(true)}>Remove sprint</ActionButton>)}
        <ActionButton variant="primary" onClick={()=>void saveSprint()} disabled={busy || name.trim().length<2 || Boolean(start && end && end<start)}>{workflow?'Submit sprint for approval':'Save sprint'}</ActionButton>
      </div></PremiumComposeDialog>}
  </section>;
}
