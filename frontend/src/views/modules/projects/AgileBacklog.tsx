import { ActionButton } from '../../../components/ActionButton';
import { useId, useState, type ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { SearchField } from '../../../components/SearchField';
import { FieldError, fieldErrorProps } from '../../../components/FieldError';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartSelect } from '../../../components/SmartSelect';
import { SprintBacklog, type Sprint } from './SprintBacklog';
import { planningDefaultView, type PlanningApproach } from './deliveryMethod';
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
  dueDate?: string;
  assigneeName?: string;
}
const priorities = ['CRITICAL','HIGH','MEDIUM','LOW'];
const priorityLabel = (value: string) => value.slice(0,1) + value.slice(1).toLowerCase();
const sprintLabel = (sprint: number | null) => sprint === null ? 'Backlog' : 'Sprint ' + sprint;

function sprintDates(start: string | undefined, sprint: number) {
  const time = Date.parse((start || '').slice(0,10));
  if (!Number.isFinite(time)) return '';
  const format = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  const first = time + (sprint-1)*14*86400000;
  return format.format(first);
}

function estimate(items: AgileItem[]) {
  const total = items.reduce((sum,item) => sum + (item.storyPoints ?? 0),0);
  const unsized = items.filter(item => item.storyPoints === null).length;
  const completed = items.filter(item=>item.status==='DONE').reduce((sum,item)=>sum+(item.storyPoints ?? 0),0);
  const delivered = items.some(item=>item.status) ? ' · '+completed+' pts done' : '';
  return total + ' pts' + (unsized ? ' · ' + unsized + ' unestimated' : '') + delivered;
}

const flowStatuses = [{value:'TODO',label:'To do'},{value:'IN_PROGRESS',label:'In progress'},{value:'BLOCKED',label:'Blocked'},{value:'DONE',label:'Done'}];
type AgileView = 'backlog'|'epics'|'timeline'|'team'|'queue'|'board';
const agileTabs: {value:AgileView;label:string}[] = [
  {value:'backlog',label:'Sprints'},{value:'epics',label:'Epics'},{value:'queue',label:'Work queue'},
  {value:'board',label:'Board'},{value:'timeline',label:'Timeline'},{value:'team',label:'Team'}
];

export function AgileBacklog({items, start, edit, actions, backlogActions, filter, teamView, sprintView, records, initiallyTimeline=false, approach, pendingView, changeStatus}: {
  items: AgileItem[]; start?: string; edit?: (item: AgileItem) => void; actions?: ReactNode; backlogActions?: ReactNode; filter?: ReactNode; teamView?: ReactNode; sprintView?:ReactNode; records?:{number:number;name:string;startDate?:string|null}[]; initiallyTimeline?: boolean; approach?:PlanningApproach; pendingView?:ReactNode; changeStatus?:(story:AgileItem,status:string)=>void;
}) {
  const defaultView:AgileView = approach ? planningDefaultView(approach) : sprintView ? 'backlog' : initiallyTimeline ? 'timeline' : 'epics';
  const [view,setView] = useState<AgileView>(defaultView);
  const availableTabs = agileTabs.filter(tab=>(tab.value!=='backlog'||sprintView) && (tab.value!=='team'||teamView))
    .sort((a,b)=>Number(b.value===defaultView)-Number(a.value===defaultView));
  const [query,setQuery] = useState('');
  const [priority,setPriority] = useState('');
  const [collapsed,setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [firstSprint,setFirstSprint] = useState(1);
  const epics = items.filter(item => item.itemType === 'EPIC');
  const stories = items.filter(item => item.itemType === 'STORY')
    .sort((a,b) => priorities.indexOf(a.priority)-priorities.indexOf(b.priority));
  const groups = epics.map(epic => ({epic, stories:stories.filter(story => story.parentId === epic.id)}));
  const standalone = stories.filter(story => !epics.some(epic => epic.id === story.parentId));
  const rows = [...groups,...(standalone.length ? [{epic:null,stories:standalone}] : [])];
  const sprints = records ? records.slice(firstSprint-1,firstSprint+7).map(s=>s.number) : Array.from({length:8},(_,i)=>firstSprint+i);
  const showUnscheduled = sprints.length===0 || Boolean(approach && approach!=='SPRINT');
  const lastSprint = records?.length ?? Math.max(8,...stories.map(story=>story.sprintNumber ?? 0));
  const search = query.trim().toLowerCase();
  const epicKey = (item: AgileItem) => item.id.slice(0,8).toUpperCase();
  const filtered = rows.map(group=>{
    const matchesEpic = group.epic && (group.epic.title+' '+epicKey(group.epic)).toLowerCase().includes(search);
    const matches = group.stories.filter(story=>(!priority || priority===story.priority) &&
      (matchesEpic || story.title.toLowerCase().includes(search)));
    return {...group,stories:matches,visible:matches.length>0 || (!priority && (!search || matchesEpic))};
  }).filter(group=>group.visible);
  function title(item: AgileItem) {
    if (!edit && item.description) return <details className="agile-description"><summary>{item.title}</summary><p>{item.description}</p></details>;
    return edit ? <button type="button" className="agile-title" onClick={()=>edit(item)}>{item.title}</button> : item.title;
  }
  return <section className="agile-plan" aria-label="Agile planning">
    <div className="agile-tools"><nav className="agile-tabs" aria-label="Agile views">
      {availableTabs.map(tab=><button key={tab.value} type="button" aria-pressed={view===tab.value} onClick={()=>setView(tab.value)}>{tab.label}</button>)}
    </nav>{(sprintView || view==='team') && (view==='backlog' ? backlogActions ?? actions : actions)}</div>
    {view==='backlog' ? sprintView : view==='team' ? teamView : <>
    <div className="agile-filters"><SearchField aria-label="Search epics and stories" placeholder="Search" value={query} onChange={e=>setQuery(e.target.value)}/>
      <SmartSelect ariaLabel="Filter by priority" modelValue={priority} options={[{value:'',label:'Priority'},...priorities.map(value=>({value,label:priorityLabel(value)}))]} onChange={v=>setPriority(String(v))}/>
      {view==='timeline' && lastSprint>8 && <div className="agile-paging">
        <ActionButton disabled={firstSprint===1} onClick={()=>setFirstSprint(firstSprint-8)}>Previous sprints</ActionButton>
        <ActionButton disabled={firstSprint+8>lastSprint} onClick={()=>setFirstSprint(firstSprint+8)}>Next sprints</ActionButton></div>}
      {filter}
      {actions && !sprintView && <div className="agile-filter-actions">{actions}</div>}
    </div>
    {pendingView}
    {(view==='queue'||view==='board') ? <section className={view==='board'?'agile-flow-board':'agile-flow-queue'} aria-label={view==='board'?'Continuous flow board':'Work queue'}>
      {(view==='board'?flowStatuses:[{value:'ALL',label:'Prioritized stories'}]).map(column=>{
        const work=filtered.flatMap(group=>group.stories).sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority))
          .filter(story=>column.value==='ALL'||(story.status||'TODO')===column.value);
        return <section className="agile-flow-column" key={column.value} aria-label={column.label}>
          <header><h3>{column.label}</h3><small>{work.length}</small></header>
          {!work.length && <p className="agile-empty">No stories</p>}
          {work.map(story=><article key={story.id} className="agile-flow-story">
            <div className="agile-flow-story-title"><span className="sprint-story-mark" aria-hidden="true"/>{title(story)}</div>
            <small>{epics.find(epic=>epic.id===story.parentId)?.title || 'No epic'} · {priorityLabel(story.priority)} priority</small>
            <small>{story.storyPoints===null?'Unestimated':story.storyPoints+' pts'} · {records?.find(s=>s.number===story.sprintNumber)?.name ?? sprintLabel(story.sprintNumber)}</small>
            {changeStatus ? <SmartSelect ariaLabel={'Status for '+story.title} modelValue={story.status||'TODO'} options={flowStatuses} onChange={value=>changeStatus(story,String(value))}/> : <small>{flowStatuses.find(s=>s.value===(story.status||'TODO'))?.label}</small>}
          </article>)}
        </section>;
      })}
    </section> : view==='timeline' ? <div className="agile-scroll" tabIndex={0} role="region" aria-label="Epic and sprint timeline">
      <table className="agile-matrix"><thead><tr><th scope="col">Epic ID</th><th scope="col">Summary</th>{showUnscheduled && <th scope="col">Unscheduled</th>}{sprints.map(n=>
        <th key={n} scope="col" title={estimate(stories.filter(story=>story.sprintNumber===n))}>{records?.find(s=>s.number===n)?.name ?? 'Sprint '+n}<small>{records ? sprintDates(records.find(s=>s.number===n)?.startDate ?? '',1) : sprintDates(start,n)}</small></th>)}</tr></thead>
        <tbody>{filtered.map(group=><tr key={group.epic?.id ?? 'standalone'}><td>{group.epic ? epicKey(group.epic) : '—'}</td>
          <th scope="row">{group.epic ? title(group.epic) : 'No epic'}</th>
          {showUnscheduled && <td><div className="agile-lane">{group.stories.filter(story=>story.sprintNumber===null).map(story=><div className="agile-card" data-priority={story.priority} key={story.id}>{title(story)}{story.storyPoints!==null && <small>{story.storyPoints} pts</small>}</div>)}</div></td>}
          {sprints.map(n=><td key={n}><div className="agile-lane">{group.stories.filter(story=>story.sprintNumber===n).map(story=>
            <div className="agile-card" data-priority={story.priority} key={story.id}>{title(story)}{story.storyPoints!==null && <small>{story.storyPoints} pts</small>}</div>)}</div></td>)}
        </tr>)}</tbody></table>
    </div> : filtered.length>0 && <table className="agile-register" aria-label="Epic backlog">
      <colgroup><col className="agile-name-column"/><col/><col/><col/></colgroup>
      <thead><tr>{['Epic / Story','Priority','Sprint','Points'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      {filtered.map(group=>{
        const key = group.epic?.id ?? 'standalone';
        const name = group.epic?.title ?? 'Stories without an epic';
        const expanded = !collapsed.has(key) || Boolean(search || priority);
        const count = group.stories.length;
        const sizing = group.stories.some(story=>story.storyPoints!==null) ? ' · '+estimate(group.stories) : '';
        function toggle() {
          setCollapsed(current=>{
            const next = new Set(current);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
          });
        }
        return <tbody key={key} aria-label={name}>
          <tr className="agile-epic-row"><th scope="rowgroup" colSpan={4}><div className="agile-epic-heading">
            {count>0 && !search && !priority ? <button type="button" className="agile-disclosure" onClick={toggle}
              aria-expanded={expanded} aria-label={(expanded?'Collapse ':'Expand ')+name}><Icon name="expand_more"/></button>
              : <span className="agile-disclosure-space" aria-hidden="true"/>}
            {group.epic ? title(group.epic) : name}
            <small>{count} {count===1?'story':'stories'}{sizing}</small>
          </div></th></tr>
          {expanded && group.stories.map(story=><tr className="agile-story-row" key={story.id}>
            <th scope="row"><div className="agile-story-name">{title(story)}{story.status && <small>{priorityLabel(story.status.replaceAll('_',' '))}</small>}</div></th>
            <td data-label="Priority">{priorityLabel(story.priority)}</td>
            <td data-label="Sprint">{records?.find(s=>s.number===story.sprintNumber)?.name ?? sprintLabel(story.sprintNumber)}</td>
            <td data-label="Points">{story.storyPoints===null ? 'Unestimated' : story.storyPoints+' pts'}</td>
          </tr>)}
        </tbody>;
      })}
    </table>}
    {view!=='queue' && view!=='board' && !filtered.length && <p className="agile-empty">{rows.length ? 'No matching epics or stories.' : 'No epics or stories yet.'}</p>}
    </>}
  </section>;
}

export function StoryEstimate({points,sprint,setPoints,setSprint,sprintId,sprintError,sprintOptions}:{
  sprintOptions?:{value:string;label:string}[]; sprintId?: string; sprintError?: string; points:string; sprint:string; setPoints:(value:string)=>void; setSprint:(value:string)=>void;
}) {
  const estimates = [...new Set([0,1,2,3,5,8,13,21,34,55,89,...(points ? [Number(points)] : [])])].sort((a,b)=>a-b);
  return <><label>Story points<SmartSelect ariaLabel="Story points" modelValue={points}
    options={[{value:'',label:'Unestimated'},...estimates.map(value=>({value:String(value),label:String(value)}))]}
    onChange={value=>setPoints(String(value))}/></label>
    {sprintOptions ? <label>Sprint<SmartSelect ariaLabel="Story sprint" modelValue={sprint} options={sprintOptions} onChange={v=>setSprint(String(v))}/></label> :
    <label>Sprint number<input {...(sprintId ? fieldErrorProps(sprintId,sprintError) : {})} type="number" min={1} max={999} step={1} placeholder="Backlog" value={sprint}
      onChange={e=>setSprint(e.target.value)}/>{sprintId && <FieldError fieldId={sprintId} message={sprintError}/>}</label>}</>;
}

export function charterSprints(items:AgileItem[], start:string):Sprint[] {
  const numbers = new Set(items.flatMap(item=>item.itemType==='STORY' && item.sprintNumber!=null ? [item.sprintNumber] : []));
  const firstDay = Date.parse(start.slice(0,10));
  return [...numbers].sort((a,b)=>a-b).map(number=>{
    const sprintStart = firstDay + (number-1)*14*86400000;
    return {number, name:'Sprint '+number, status:'PLANNED',
      startDate:Number.isFinite(sprintStart) ? new Date(sprintStart).toISOString() : null,
      endDate:Number.isFinite(sprintStart) ? new Date(sprintStart+13*86400000).toISOString() : null};
  });
}

export function CharterBacklogReview({items,start,sprints,approach}:{items:AgileItem[];start:string;sprints:Sprint[];approach?:PlanningApproach}) {
  return <div className="sprint-workspace"><AgileBacklog key={approach} approach={approach} items={items} start={start} records={sprints}
    sprintView={<SprintBacklog items={items} sprints={sprints}/>}/></div>;
}

export function AgileCharter({items,start,onChange,teamView,sprints,onSprintsChange,onSprintRemove,approach}:{approach:PlanningApproach;teamView:ReactNode;items:AgileItem[];start:string;onChange:(items:AgileItem[])=>void;sprints:Sprint[];onSprintsChange:(sprints:Sprint[])=>void;onSprintRemove:(number:number)=>void}) {
  const [draft,setDraft] = useState<AgileItem|null>(null);
  const [invalid,setInvalid] = useState(false);
  const fieldId = useId();
  const story = draft?.itemType === 'STORY';
  const existing = items.some(item=>item.id===draft?.id);
  function open(item: AgileItem) {setInvalid(false);setDraft({...item});}
  function add(itemType: AgileItem['itemType'], sprintNumber:number|null=null) {
    open({id:crypto.randomUUID(),itemType,title:'',description:'',priority:'MEDIUM',parentId:null,storyPoints:null,sprintNumber});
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
  const addEpic = <ActionButton onClick={()=>add('EPIC')}>Add epic</ActionButton>;
  return <><div className="sprint-workspace"><AgileBacklog key={approach} approach={approach} teamView={teamView} items={items} start={start} records={sprints} edit={open}
    sprintView={<SprintBacklog items={items} sprints={sprints} draftChange={onSprintsChange} draftRemove={onSprintRemove} edit={open} addStory={number=>add('STORY',number)}/>}
    backlogActions={addEpic} actions={<div className="agile-actions">
    {addEpic}
    <ActionButton variant="primary" onClick={()=>add('STORY')}>Add story</ActionButton></div>}/></div>
    {draft && <PremiumComposeDialog open placement="end" title={(existing?'Edit ':'Add ')+(story?'story':'epic')} eyebrow="" onClose={()=>setDraft(null)}
      footer={<>{existing && <ActionButton variant="danger" onClick={()=>{
        onChange(items.filter(item=>item.id!==draft.id).map(item=>item.parentId===draft.id ? {...item,parentId:null} : item));setDraft(null);
      }}>Remove {story?'story':'epic'}</ActionButton>}<ActionButton variant="primary" onClick={save}>Save {story?'story':'epic'}</ActionButton></>}>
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
            sprintOptions={[{value:'',label:'Backlog'},...sprints.map(s=>({value:String(s.number),label:s.name}))]} sprintId={fieldId+'-sprint'} sprintError={sprintError}/></>}
      </div></PremiumComposeDialog>}</>;
}
