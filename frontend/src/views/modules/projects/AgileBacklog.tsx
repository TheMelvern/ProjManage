import { useId, useState, type ReactNode } from 'react';
import { FieldError, fieldErrorProps } from '../../../components/FieldError';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartSelect } from '../../../components/SmartSelect';
import './AgileBacklog.css';

export interface AgileItem {
  id: string;
  itemType: 'EPIC' | 'STORY';
  title: string;
  description: string;
  priority: string;
  parentId: string | null;
  storyPoints: number | null;
  sprintNumber: number | null;
  status?: string;
}
const priorities = ['CRITICAL','HIGH','MEDIUM','LOW'];
const priorityLabel = (value: string) => value.slice(0,1) + value.slice(1).toLowerCase();
const sprintLabel = (sprint: number | null) => sprint === null ? 'Backlog' : 'Sprint ' + sprint;

function sprintDates(start: string | undefined, sprint: number) {
  const time = Date.parse((start || '').slice(0,10));
  if (!Number.isFinite(time)) return '';
  const format = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  const first = time + (sprint-1)*14*86400000;
  return format.format(first) + ' – ' + format.format(first+13*86400000);
}

function estimate(items: AgileItem[]) {
  const total = items.reduce((sum,item) => sum + (item.storyPoints ?? 0),0);
  const unsized = items.filter(item => item.storyPoints === null).length;
  const completed = items.filter(item=>item.status==='DONE').reduce((sum,item)=>sum+(item.storyPoints ?? 0),0);
  const delivered = items.some(item=>item.status) ? ' · '+completed+' pts done' : '';
  return total + ' pts' + (unsized ? ' · ' + unsized + ' unestimated' : '') + delivered;
}

export function AgileBacklog({items, start, edit, actions}: {
  items: AgileItem[]; start?: string; edit?: (item: AgileItem) => void; actions?: ReactNode;
}) {
  const [timeline,setTimeline] = useState(false);
  const epics = items.filter(item => item.itemType === 'EPIC');
  const stories = items.filter(item => item.itemType === 'STORY')
    .sort((a,b) => priorities.indexOf(a.priority)-priorities.indexOf(b.priority));
  const groups = epics.map(epic => ({epic, stories:stories.filter(story => story.parentId === epic.id)}));
  const standalone = stories.filter(story => !epics.some(epic => epic.id === story.parentId));
  const rows = [...groups,...(standalone.length ? [{epic:null,stories:standalone}] : [])];
  const sprints = [...new Set([1,...stories.flatMap(story => story.sprintNumber === null ? [] : [story.sprintNumber])])].sort((a,b)=>a-b);
  function title(item: AgileItem) {
    if (!edit && item.description) return <details className="agile-description"><summary>{item.title}</summary><p>{item.description}</p></details>;
    return edit ? <button type="button" className="agile-title" onClick={()=>edit(item)}>{item.title}</button> : item.title;
  }
  return <section className="agile-plan" aria-label="Agile planning">
    <div className="agile-tools"><nav className="schedule-views" aria-label="Agile views">
      <button type="button" aria-pressed={!timeline} onClick={()=>setTimeline(false)}>Backlog</button>
      <button type="button" aria-pressed={timeline} onClick={()=>setTimeline(true)}>Sprint timeline</button>
    </nav>{actions}</div>
    {rows.length === 0 ? <p className="agile-empty">No epics or stories yet.</p> :
    timeline ? <div className="agile-scroll" tabIndex={0} role="region" aria-label="Epic and sprint timeline">
      <table className="agile-matrix"><thead><tr><th scope="col">Epic</th>{[null,...sprints].map(n=>
        <th key={n ?? 'backlog'} scope="col">{sprintLabel(n)}<small>{n && sprintDates(start,n)}</small>
          <small>{estimate(stories.filter(story=>story.sprintNumber===n))}</small></th>)}</tr></thead>
        <tbody>{rows.map(group=><tr key={group.epic?.id ?? 'standalone'}><th scope="row">{group.epic ? title(group.epic) : 'No epic'}</th>
          {[null,...sprints].map(n=><td key={n ?? 'backlog'}>{group.stories.filter(story=>story.sprintNumber===n).map(story=>
            <div className="agile-card" key={story.id}>{title(story)}<small>{story.storyPoints === null ? 'Unestimated' : story.storyPoints+' pts'}</small></div>)}</td>)}
        </tr>)}</tbody></table>
    </div> : rows.map(group=><section className="agile-group" key={group.epic?.id ?? 'standalone'}>
      <header><h3>{group.epic ? title(group.epic) : 'Stories without an epic'}</h3><small>{group.stories.length} {group.stories.length===1?'story':'stories'} · {estimate(group.stories)}</small></header>
      {group.stories.length ? <ul>{group.stories.map(story=><li key={story.id}>
        <div>{title(story)}{story.status && <small>{priorityLabel(story.status.replaceAll('_',' '))}</small>}</div>
        <span>{priorityLabel(story.priority)}</span><span>{sprintLabel(story.sprintNumber)}</span>
        <strong>{story.storyPoints === null ? 'Unestimated' : story.storyPoints+' pts'}</strong>
      </li>)}</ul> : <p>No stories in this epic yet.</p>}
    </section>)}
  </section>;
}

export function StoryEstimate({points,sprint,setPoints,setSprint,sprintId,sprintError}:{
  sprintId?: string; sprintError?: string; points:string; sprint:string; setPoints:(value:string)=>void; setSprint:(value:string)=>void;
}) {
  const estimates = [...new Set([0,1,2,3,5,8,13,21,34,55,89,...(points ? [Number(points)] : [])])].sort((a,b)=>a-b);
  return <><label>Story points<SmartSelect ariaLabel="Story points" modelValue={points}
    options={[{value:'',label:'Unestimated'},...estimates.map(value=>({value:String(value),label:String(value)}))]}
    onChange={value=>setPoints(String(value))}/></label>
    <label>Sprint number<input {...(sprintId ? fieldErrorProps(sprintId,sprintError) : {})} type="number" min={1} max={999} step={1} placeholder="Backlog" value={sprint}
      onChange={e=>setSprint(e.target.value)}/>{sprintId && <FieldError fieldId={sprintId} message={sprintError}/>}</label></>;
}

export function AgileCharter({items,start,onChange}:{items:AgileItem[];start:string;onChange:(items:AgileItem[])=>void}) {
  const [draft,setDraft] = useState<AgileItem|null>(null);
  const [invalid,setInvalid] = useState(false);
  const fieldId = useId();
  const story = draft?.itemType === 'STORY';
  const existing = items.some(item=>item.id===draft?.id);
  function open(item: AgileItem) {setInvalid(false);setDraft({...item});}
  function add(itemType: AgileItem['itemType']) {
    open({id:crypto.randomUUID(),itemType,title:'',description:'',priority:'MEDIUM',parentId:null,storyPoints:null,sprintNumber:null});
  }
  function update(change: Partial<AgileItem>) {if (draft) setDraft({...draft,...change});}
  function save() {
    if (!draft) return;
    if (draft.title.trim().length < 2 || (draft.sprintNumber !== null && (!Number.isInteger(draft.sprintNumber) || draft.sprintNumber<1 || draft.sprintNumber>999))) {
      setInvalid(true);
      document.getElementById(fieldId + (draft.title.trim().length<2 ? '-title' : '-sprint'))?.focus();
      return;
    }
    const item = {...draft,title:draft.title.trim()};
    onChange(existing ? items.map(other=>other.id===item.id ? item : other) : [...items,item]);
    setDraft(null);
  }
  const nameError = invalid && (draft?.title.trim().length ?? 0)<2 ? 'Enter a title with at least 2 characters.' : undefined;
  const sprintError = invalid && draft?.sprintNumber != null && (!Number.isInteger(draft.sprintNumber) || draft.sprintNumber<1 || draft.sprintNumber>999) ? 'Enter a whole sprint number from 1 to 999.' : undefined;
  return <><AgileBacklog items={items} start={start} edit={open} actions={<div className="agile-actions">
    <button type="button" className="pmo-control quiet" onClick={()=>add('EPIC')}>Add epic</button>
    <button type="button" className="pmo-control primary" onClick={()=>add('STORY')}>Add story</button></div>}/>
    {draft && <PremiumComposeDialog open placement="end" title={(existing?'Edit ':'Add ')+(story?'story':'epic')} eyebrow="" onClose={()=>setDraft(null)}
      footer={<>{existing && <button type="button" className="pmo-control quiet" onClick={()=>{
        onChange(items.filter(item=>item.id!==draft.id).map(item=>item.parentId===draft.id ? {...item,parentId:null} : item));setDraft(null);
      }}>Remove {story?'story':'epic'}</button>}<button type="button" className="pmo-control primary" onClick={save}>Save {story?'story':'epic'}</button></>}>
      <div className="field-grid agile-fields" onKeyDown={e=>{if(e.key==='Enter' && e.target instanceof HTMLInputElement){e.preventDefault();save();}}}>
        <label className="wide">{story?'Story title':'Epic title'}<input value={draft.title} maxLength={200}
          {...fieldErrorProps(fieldId+'-title',nameError)} onChange={e=>update({title:e.target.value})}/><FieldError fieldId={fieldId+'-title'} message={nameError}/></label>
        <label className="wide">{story?'User story and acceptance criteria':'Epic outcome'}<textarea rows={4} maxLength={1500} value={draft.description} onChange={e=>update({description:e.target.value})}/></label>
        {story && <><label>Epic<SmartSelect ariaLabel="Parent epic" modelValue={draft.parentId ?? ''}
          options={[{value:'',label:'No epic'},...items.filter(item=>item.itemType==='EPIC').map(item=>({value:item.id,label:item.title}))]} onChange={value=>update({parentId:String(value)||null})}/></label>
          <label>Priority<SmartSelect ariaLabel="Story priority" modelValue={draft.priority} options={priorities.map(value=>({value,label:priorityLabel(value)}))}
            onChange={value=>update({priority:String(value)})}/></label>
          <StoryEstimate points={String(draft.storyPoints ?? '')} sprint={String(draft.sprintNumber ?? '')}
            setPoints={value=>update({storyPoints:value==='' ? null : Number(value)})} setSprint={value=>update({sprintNumber:value==='' ? null : Number(value)})}
            sprintId={fieldId+'-sprint'} sprintError={sprintError}/></>}
      </div></PremiumComposeDialog>}</>;
}
