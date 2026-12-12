import { InlineNotice, LoadingState, StatusBadge } from '../../../components/Feedback';
import { SprintBacklog, type Sprint, type PendingReview } from './SprintBacklog';
import { ActionButton } from '../../../components/ActionButton';
import { AgileBacklog, StoryEstimate, type AgileItem } from './AgileBacklog';
import {TeamPlan, type TeamAllocation} from './ProjectPlan';
import { deliveryMethodLabel, normalizePlanningApproach, planningApproachLabel, type PlanningApproach } from './deliveryMethod';
import { PlanningApproachPicker } from './PlanningApproachPicker';
import { usePortalProfile } from '../../../App';
import { Icon } from '../../../components/Icon';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { SmartDatePicker } from '../../../components/SmartDatePicker';
import { SmartSelect } from '../../../components/SmartSelect';
import { statusLabel, statusChoices, workflowError, type WorkflowConfig } from './workflowConfig';
import { WorkflowSettings, WorkflowSummary } from './WorkflowSettings';
import { DeliveryAnalytics } from './DeliveryAnalytics';
import { ResourceCapacity } from './ResourceCapacity';
import './ProjectHub.css';

const types = ['EPIC', 'STORY', 'TASK', 'BUG', 'MILESTONE'];
const priorities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const statuses = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE'];
const tabs = [
  ['info', 'Project info'], ['timesheets', 'Timesheets'], ['capacity','Capacity'], ['analytics','Analytics'], ['timeline', 'Timeline'],
  ['backlog', 'Backlog'], ['waterfall', 'Waterfall'],
] as const;
const empty = { itemType: 'STORY', priority: 'MEDIUM', title: '', description: '', phase: '', status: 'TODO',
  startDate: '', dueDate: '', parentId: '', dependsOnId: '', storyPoints:'', sprintNumber:'', plannedHours:'', queueRank:'', assigneeId:'' };
type Draft = typeof empty;
type Task = Pick<Draft, 'title' | 'status'> & Partial<Omit<Draft,'storyPoints'|'sprintNumber'|'plannedHours'|'queueRank'|'assigneeId'>> & { storyPoints?:number|null; sprintNumber?:number|null; id: string; assigneeId?: string|null; plannedHours?: number|null; queueRank?:number|null; durationDays?: number };
interface Project {
  workflowConfig?: WorkflowConfig|null;
  sprints:Sprint[];
  tasks:Task[];
  teamPlan?:TeamAllocation[];
  id: string; name: string; status: string; health: string;
  description?: string; deliveryMethod?: string; planningApproach?:string|null; priority?: string; country?: string; client?: string; startDate?: string; targetEndDate?: string;
}
interface Entry { id: string; workDate: string; hours: number; userName?: string; description?: string }
interface Props {
  projectId: string;
  viewQuery?: string;
  workItemQuery?: string;
  onlyOverdue: boolean;
  create: boolean;
  link: (path: string) => string;
  patchQuery: (query: { view?: string; work?: string | undefined; workItem?: string | undefined }) => void;
}
const pretty = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
const statusOptions = statuses.map(value => ({ value, label: pretty(value) }));
const date = (value?: string | number) => value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not set';
const stamp = (value?: string) => value ? new Date(value).getTime() : 0;
const dateKey = (value?: string) => value?.slice(0, 10) ?? '';
const day = 86400000;
const iso = (value: string) => new Date(value + 'T12:00:00').toISOString();

function describe(failure: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (failure instanceof Error ? failure.message : 'Operation failed');
}

function taskDraft(task: Task): Draft {
  return {
    title: task.title, description: task.description || '', itemType: task.itemType || 'TASK',
    priority: task.priority || 'MEDIUM', phase: task.phase || '', status: task.status,
    startDate: dateKey(task.startDate), dueDate: dateKey(task.dueDate), parentId: task.parentId || '',
    dependsOnId: task.dependsOnId || '', storyPoints:String(task.storyPoints ?? ''), sprintNumber:String(task.sprintNumber ?? ''), plannedHours:String(task.plannedHours??''), queueRank:String(task.queueRank??''), assigneeId:task.assigneeId??'',
  };
}

function changeWorkField(draft: Draft, key: keyof Draft, value: string, agile: boolean): Draft {
  if (agile && key==='itemType' && value!==draft.itemType) return {...draft,itemType:value,parentId:'',storyPoints:'',sprintNumber:'',plannedHours:''};
  return {...draft,[key]:value};
}

function WorkFields({ draft, tasks, selected, update, agile, sprints, config, team }: {
  team:TeamAllocation[];
  config?:WorkflowConfig|null;
  sprints:Sprint[];
  agile: boolean;
  draft: Draft; tasks: Task[]; selected?: string; update: (key: keyof Draft, value: string) => void;
}) {
  const agileStory = agile && draft.itemType === 'STORY';
  const agileWork = agileStory || (agile && draft.itemType === 'EPIC');
  const choices = tasks.filter(task => task.id !== selected);
  const options = (items: Task[]) => items.map(item => ({ value: item.id, label: item.title }));
  return <div className="field-grid task-composer">
    <label className="wide">Title<input value={draft.title} onChange={event => update('title', event.target.value)}
      required minLength={2} maxLength={200} placeholder="Task name" /></label>
    <label className="wide">{agileStory ? 'User story and acceptance criteria' : 'Description'}<textarea value={draft.description} onChange={event => update('description', event.target.value)}
      maxLength={1500} rows={selected ? 4 : 3} placeholder={selected ? undefined : 'Requirements, acceptance criteria, context'} /></label>

    <label>{selected ? 'Type' : 'Work type'}<SmartSelect modelValue={draft.itemType} ariaLabel={selected ? 'Detail work type' : 'Work item type'}
      options={types.filter(type=>!config||config.workTypes.includes(type))} onChange={value => update('itemType', String(value))} /></label>
    <label>Priority<SmartSelect modelValue={draft.priority} ariaLabel={selected ? 'Detail priority' : 'Work priority'}
      options={priorities} onChange={value => update('priority', String(value))} /></label>
    {agileStory && <StoryEstimate mode={config?.estimateMode} hours={draft.plannedHours} setHours={value=>update('plannedHours',value)} sprintOptions={[{value:'',label:'Backlog'},...sprints.filter(s=>s.status!=='COMPLETED'||String(s.number)===draft.sprintNumber).map(s=>({value:String(s.number),label:s.name}))]} points={draft.storyPoints} sprint={draft.sprintNumber}
      setPoints={value=>update('storyPoints',value)} setSprint={value=>update('sprintNumber',value)}/>}
    {draft.itemType!=='EPIC'&&<label>Assignee<SmartSelect ariaLabel="Work assignee" modelValue={draft.assigneeId} options={[{value:'',label:'Unassigned'},...team.map(member=>({value:member.userId,label:member.name}))]} onChange={value=>update('assigneeId',String(value))}/></label>}
    {!agileStory&&draft.itemType!=='EPIC'&&<label>Planned hours<input aria-label="Planned hours" type="number" min={0} max={100000} step={.25} value={draft.plannedHours} onChange={event=>update('plannedHours',event.target.value)}/></label>}
    {draft.itemType!=='EPIC'&&<label>Queue rank<input aria-label="Queue rank" type="number" min={1} max={1000000000} step={1} value={draft.queueRank} onChange={event=>update('queueRank',event.target.value)} placeholder="Automatic priority order"/></label>}
    {!agileWork && <label>{selected ? 'Phase' : 'Phase / stage'}<input value={draft.phase} onChange={event => update('phase', event.target.value)}
      maxLength={100} placeholder={selected ? undefined : 'e.g. Design, Build, Test'} /></label>}
    {selected && <label>Status<SmartSelect modelValue={draft.status} ariaLabel="Detail status" options={config?statusChoices(config):statusOptions}
      onChange={value => update('status', String(value))} /></label>}
    {!agileWork && <><label>{selected ? 'Start' : 'Start date'}<SmartDatePicker modelValue={draft.startDate} ariaLabel={selected ? 'Detail start date' : 'Work start date'}
      onChange={value => update('startDate', value)} /></label>
    <label>{selected ? 'Due' : 'Due date'}<SmartDatePicker modelValue={draft.dueDate} ariaLabel={selected ? 'Detail due date' : 'Work due date'}
      min={draft.startDate} onChange={value => update('dueDate', value)} /></label></>}
    {(!agile || draft.itemType !== 'EPIC') && <label>{agileStory ? 'Epic' : selected ? 'Parent' : 'Parent story / epic'}<SmartSelect modelValue={draft.parentId}
      ariaLabel={selected ? 'Detail parent work item' : 'Parent work item'}
      options={[{ value: '', label: 'No parent' }, ...options(choices.filter(task => agileStory ? task.itemType==='EPIC' : ['EPIC', 'STORY', 'TASK'].includes(task.itemType ?? '')))]}
      onChange={value => update('parentId', String(value))} /></label>}
    <label>Depends on<SmartSelect modelValue={draft.dependsOnId} ariaLabel={selected ? 'Detail dependency' : 'Dependency work item'}
      options={[{ value: '', label: 'No dependency' }, ...options(choices)]} onChange={value => update('dependsOnId', String(value))} /></label>
  </div>;
}

export function ProjectHub({ projectId, viewQuery, workItemQuery, onlyOverdue, create, link, patchQuery }: Props) {
  const { permissions } = usePortalProfile();
  const can = (key: string) => permissions?.includes(key) ?? true;
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending,setPending]=useState<PendingReview[]>([]);
  const [refresh,setRefresh]=useState(0);
  const [storySprint,setStorySprint]=useState<number|null>(null);
  const [storyTitle,setStoryTitle] = useState<string|null>(null);
  const [showCreate, setShowCreate] = useState(create);
  const [draft, setDraft] = useState(empty);
  const [selected, setSelected] = useState<Task | null>(null);
  const [detail, setDetail] = useState(empty);
  const [approachDraft,setApproachDraft]=useState<PlanningApproach|null>(null);
  const [workflowOpen,setWorkflowOpen]=useState(false);
  const [workflowDraft,setWorkflowDraft]=useState<WorkflowConfig|undefined>();
  const [scale, setScale] = useState('month');
  const submitting = useRef(false);
  const agile = project?.deliveryMethod !== 'WATERFALL';
  const hybrid = project?.deliveryMethod === 'HYBRID';
  const config=project?.workflowConfig;
  const canAddStory=!config||config.workTypes.includes('STORY');
  const canCapacity=can('timesheets.team')&&can('leave.calendar');
  const workspaceTabs = tabs.filter(([key])=>(key!=='capacity'||canCapacity)&&(!agile || hybrid || (key!=='waterfall' && key!=='timeline')));
  const view = workspaceTabs.find(([key]) => key === viewQuery)?.[0] ?? (agile ? 'backlog' : 'waterfall');
  const agileBacklog = agile && view === 'backlog';
  const approach=normalizePlanningApproach(project?.planningApproach);
  const pendingApproach=pending.find(request=>request.kind==='PROJECT_UPDATE' && request.proposed.planningApproach);
  const pendingWorkflow=pending.find(request=>request.kind==='PROJECT_UPDATE'&&'workflowConfig' in request.proposed);
  const configError=workflowError(workflowDraft,project?.deliveryMethod??'KANBAN',tasks.map(task=>({...task,itemType:task.itemType??'TASK'}))) || ((workflowDraft?.estimateMode??'POINTS')!==(config?.estimateMode??'POINTS')&&project?.sprints.some(sprint=>sprint.status==='ACTIVE')?'Complete the active sprint before changing its estimation unit.':'');
  const hours = entries.reduce((sum, entry) => sum + Number(entry.hours), 0);
  const progressItems = agile ? tasks.filter(task=>task.itemType!=='EPIC') : tasks;
  const progress = progressItems.length ? Math.round(100 * progressItems.filter(task=>task.status==='DONE').length/progressItems.length) : 0;
  const phases = [...new Set(tasks.map(task => task.phase || 'Unassigned'))];
  const visible = onlyOverdue ? tasks.filter(task => task.dueDate && stamp(task.dueDate) < Date.now() && task.status !== 'DONE') : tasks;
  const agileItems: AgileItem[] = tasks.flatMap(task => types.includes(task.itemType??'TASK') ? [{
    id:task.id, title:task.title, itemType:(task.itemType??'TASK') as AgileItem['itemType'], description:task.description || '', priority:task.priority || 'MEDIUM',
    parentId:task.parentId ?? null, storyPoints:task.storyPoints ?? null, plannedHours:task.plannedHours??null, queueRank:task.queueRank??null, sprintNumber:task.sprintNumber ?? null, status:task.status,
    dueDate:task.dueDate, assigneeName:task.assigneeId ? project?.teamPlan?.find(member=>member.userId===task.assigneeId)?.name || 'Assigned team member' : undefined
  }] : []);
  const dated: Task[] = [
    ...(project && (project.startDate || project.targetEndDate) ? [{
      id: 'project-charter', title: project.name + ' · Project plan', status: project.status, itemType: 'PROJECT',
      phase: 'Overall project', startDate: project.startDate, dueDate: project.targetEndDate,
    }] : []),
    ...tasks.filter(task => task.startDate || task.dueDate),
  ].sort((a, b) => stamp(a.startDate || a.dueDate) - stamp(b.startDate || b.dueDate));
  const first = new Date(Math.min(...dated.map(task => stamp(task.startDate || task.dueDate))));
  const scaleMonth = (month: number) => scale === 'year' ? 0 : scale === 'quarter' ? Math.floor(month / 3) * 3 : month;
  const timelineMin = new Date(first.getFullYear(), scaleMonth(first.getMonth()), 1).getTime();
  const last = new Date(Math.max(...dated.map(task => stamp(task.dueDate || task.startDate)), timelineMin + day));
  const timelineMax = new Date(last.getFullYear(), scaleMonth(last.getMonth()) + (scale === 'year' ? 12 : scale === 'quarter' ? 3 : 1), 1).getTime();
  const timelineSpan = Math.max(day, timelineMax - timelineMin);
  const context = '?projectId=' + encodeURIComponent(projectId);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const path = '/projects/' + encodeURIComponent(projectId);

    setError('');
    void Promise.all([
      api.get<{ data: Project }>(path, { signal }),
      api.get<{ data: Entry[] }>(path + '/timesheets', { signal }),
    ]).then(async ([record, time]) => {
      const reviews = (await api.get<{data:PendingReview[]}>('/reviews',{params:{module:'projects',pendingProject:projectId},signal})).data.data;
      if (signal.aborted) return;
      setPending(reviews);
      setProject(record.data.data);
      setTasks(record.data.data.tasks);
      setEntries(time.data.data);
    }).catch(failure => { if (!signal.aborted) setError(describe(failure)); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [projectId,refresh]);

  useEffect(()=>{
    const reload=()=>setRefresh(value=>value+1);
    window.addEventListener('focus',reload);
    return ()=>window.removeEventListener('focus',reload);
  },[]);

  useEffect(() => { if (create) setShowCreate(true); }, [create, projectId]);
  useEffect(()=>{if(config)setDraft(current=>config.workTypes.includes(current.itemType)?current:{...empty,itemType:config.workTypes[0]||'TASK'});},[config]);

  const openedLink = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!workItemQuery) { openedLink.current = undefined; return; }
    if (!project || loading || openedLink.current === workItemQuery) return;
    const task = tasks.find(item => item.id === workItemQuery);
    openedLink.current = workItemQuery;
    if (task) {
      setSelected(task);
      setDetail(taskDraft(task));
      setError('');
      setNotice('');
    } else setNotice('This work item is not available in the current project.');
  }, [workItemQuery, project, tasks, loading]);

  function closeDetails() {
    setSelected(null);
    if (workItemQuery) patchQuery({ workItem: undefined });
  }

  function openDetails(task: Task) {
    if (task.id === 'project-charter') return;
    setSelected(task);
    setDetail(taskDraft(task));
    setError('');
    setNotice('');
  }

  async function propose(kind: string, summary: string, values: object, message: string, targetId?: string) {
    if (submitting.current) return false;
    submitting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.post('/reviews/operations', { kind, projectId, summary, values, ...(targetId ? { targetId } : {}) });
      setNotice(message);
      setRefresh(value=>value+1);
      return true;
    } catch (failure) {
      setError(describe(failure));
      return false;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function submitPlanningApproach() {
    if (!project || !agile || !can('projects.update') || !approachDraft || approachDraft===approach || pendingApproach || submitting.current) return;
    submitting.current=true;setBusy(true);setError('');setNotice('');
    try {
      await api.post('/reviews/projects',{projectId,planningApproach:approachDraft,summary:'Change planning approach to '+planningApproachLabel(approachDraft)});
      setApproachDraft(null);setNotice('Planning approach submitted for independent approval.');setRefresh(value=>value+1);
    } catch(failure) {setError(describe(failure));}
    finally {submitting.current=false;setBusy(false);}
  }

  async function submitWorkflow(){
    if(!project||!can('projects.update')||configError||pendingWorkflow||submitting.current||JSON.stringify(workflowDraft??null)===JSON.stringify(config??null))return;
    submitting.current=true;setBusy(true);setError('');setNotice('');
    try{
      await api.post('/reviews/projects',{projectId,workflowConfig:workflowDraft??null,summary:'Change workflow settings for '+project.name});
      setWorkflowOpen(false);setNotice('Workflow settings submitted for independent approval.');setRefresh(value=>value+1);
    }catch(failure){setError(describe(failure));}finally{submitting.current=false;setBusy(false);}
  }

  async function submitStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = storyTitle?.trim();
    if (!canAddStory || !title || title.length < 2) return;
    if (await propose('TASK_CREATE','Create story '+title,{itemType:'STORY',title,sprintNumber:storySprint},
      'Story submitted for independent approval.')) setStoryTitle(null);
  }

  async function createItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { title, description, itemType, priority, phase, parentId, dependsOnId, startDate, dueDate } = draft;
    if (title.trim().length < 2) return;
    if(config&&!config.workTypes.includes(itemType)){setError('This work item type is not enabled for the project.');return;}
    if (startDate && dueDate && dueDate < startDate) {
      setError('End date must follow start date.');
      return;
    }
    if (await propose('TASK_CREATE', 'Create ' + itemType.toLowerCase() + ' ' + title.trim(), {
      title: title.trim(), description: description.trim(), itemType, priority, ...(phase.trim() ? { phase: phase.trim() } : {}),
      ...(agile && itemType==='STORY' ? {sprintNumber:draft.sprintNumber==='' ? null : Number(draft.sprintNumber), ...(config?.estimateMode==='HOURS'?{plannedHours:draft.plannedHours===''?null:Number(draft.plannedHours)}:config?.estimateMode==='NONE'?{}:{storyPoints:draft.storyPoints===''?null:Number(draft.storyPoints)})} : {}),
      ...(draft.queueRank!==''&&itemType!=='EPIC'?{queueRank:Number(draft.queueRank)}:{}),
      ...(draft.assigneeId&&itemType!=='EPIC'?{assigneeId:draft.assigneeId}:{}),
      ...(!(agile&&itemType==='STORY')&&itemType!=='EPIC'&&draft.plannedHours!==''?{plannedHours:Number(draft.plannedHours)}:{}),
      ...(parentId && !(agile && itemType==='EPIC') ? { parentId } : {}), ...(dependsOnId ? { dependsOnId } : {}),
      ...(startDate ? { startDate: iso(startDate) } : {}), ...(dueDate ? { dueDate: iso(dueDate) } : {}),
    }, 'Work item submitted for independent approval.')) {
      setDraft({ ...empty, itemType, priority });
      setShowCreate(false);
    }
  }

  function updateStatus(task: Task, status: string) {
    if (!can('tasks.update')) return;
    if (status !== task.status) void propose('TASK_UPDATE', 'Update work item ' + task.title, { status },
      'Status update submitted for independent approval.', task.id);
  }

  function saveDetails() {
    if (!can('tasks.update')) return;
    if (!selected || detail.title.trim().length < 2) return;
    if (detail.startDate && detail.dueDate && detail.dueDate < detail.startDate) {
      setError('Due date must not precede the start date.');
      return;
    }
    const changes: Partial<Record<keyof Draft, string | number | null>> = {};
    for (const key of Object.keys(detail) as (keyof Draft)[]) {
      const value = detail[key].trim();
      if(key==='queueRank'){
        if(detail.itemType!=='EPIC'&&value!==String(selected.queueRank??''))changes[key]=value===''?null:Number(value);
        continue;
      }
      if (key === 'plannedHours') {
        if(detail.itemType!=='EPIC'&&(!(agile&&detail.itemType==='STORY')||config?.estimateMode==='HOURS')&&value!==String(selected.plannedHours??'')) changes[key]=value===''?null:Number(value);
        continue;
      }
      if (key === 'storyPoints' || key === 'sprintNumber') {
        if (agile && detail.itemType === 'STORY' && (key!=='storyPoints'||!config||config.estimateMode==='POINTS') && value !== String(selected[key] ?? '')) {
          if (key === 'sprintNumber' && value && (!Number.isInteger(Number(value)) || Number(value)<1 || Number(value)>999)) {
            setError('Enter a whole sprint number from 1 to 999.');
            return;
          }
          changes[key] = value === '' ? null : Number(value);
        }
        continue;
      }
      const isDate = key === 'startDate' || key === 'dueDate';
      const initial = isDate ? dateKey(selected[key]) : selected[key] || '';
      if (initial === value) continue;
      changes[key] = isDate ? (value ? iso(value) : null) :
        ['parentId', 'dependsOnId', 'phase', 'description','assigneeId'].includes(key) ? value || null : value;
    }
    if (!Object.keys(changes).length) {
      setError('');
      setNotice('No changes to submit.');
      return;
    }
    void propose('TASK_UPDATE', 'Edit work item ' + selected.title, changes, 'Changes submitted for independent approval.', selected.id);
  }

  function statusSelect(task: Task, prefix: string) {
    return <SmartSelect modelValue={task.status} ariaLabel={prefix + task.title} options={config?statusChoices(config):statusOptions}
      disabled={busy} onChange={value => updateStatus(task, String(value))} />;
  }
  function workRow(task: Task, subtitle: string) {
    return <article className="work-row" key={task.id}>
      <span className="type">{task.itemType || 'TASK'}</span><div>
        <button className="task-title" type="button" onClick={() => openDetails(task)}>{task.title}</button><small>{subtitle}</small>
      </div>{statusSelect(task, 'Status for ')}
    </article>;
  }

  const overdueFilter = <ActionButton size="compact" aria-pressed={onlyOverdue} onClick={()=>patchQuery({work:onlyOverdue ? undefined : 'overdue'})}><Icon name="tune"/>Overdue only</ActionButton>;
  return <main className="hub operational-page">
    <header className="hub-header operational-heading">
      <div><a href={link('/projects')} className="pmo-control quiet"><Icon name="arrow_back" purpose="action" /> Project Delivery</a>
        <h1>{project?.name || 'Project workspace'}</h1>{project?.description && <p>{project.description}</p>}
      </div>
      {project && <>
        <a className="pmo-control quiet" href={link('/raid' + context)}>Project RAID</a>
        <StatusBadge tone={project.health==='GREEN'?'success':project.health==='AMBER'?'warning':project.health==='RED'?'danger':'neutral'}>{pretty(project.status)} · {({ GREEN: 'On track', AMBER: 'At risk', RED: 'Critical' } as Record<string, string>)[project.health] || pretty(project.health)}</StatusBadge>
      </>}
    </header>
    {error && <InlineNotice tone="danger">{error}</InlineNotice>}
    {notice && <InlineNotice tone="success" action={<a className="pmo-control quiet" href={link('/projects/approvals?scope=MINE')}>Track submitted changes</a>}>{notice}</InlineNotice>}
    {loading ? <LoadingState label="Loading project workspace…"/> : project && <>
      {!agileBacklog && <section className="hub-summary pmo-metrics pmo-metrics-four" aria-label="Project workspace summary">
        <article className="pmo-metric"><small>Delivery method</small><strong>{deliveryMethodLabel(project.deliveryMethod)}</strong></article>
        <article className="pmo-metric"><small>Work items</small><strong>{tasks.length}</strong></article>
        <article className="pmo-metric"><small>{agile?'Work completed':'Completed'}</small><strong>{progressItems.length ? progress+'%' : '—'}</strong><progress aria-label={agile?'Work completed':'Tasks completed'} value={progress} max={100}/></article>
        <article className="pmo-metric"><small>Approved time</small><strong>{hours.toFixed(1)} h</strong></article>
      </section>}
      <nav className="hub-tabs pmo-view-controls" data-treatment="underline" aria-label="Project workspace views">{workspaceTabs.map(([key, label]) => <button key={key} type="button"
        className={view === key ? 'active' : undefined} aria-pressed={view === key} onClick={() => patchQuery({ view: key })}>{hybrid && key==='waterfall' ? 'Delivery phases' : label}</button>)}</nav>
      {view === 'info' && <section className="panel">
        <div className="section-title"><h2>Project information</h2><span>Approved project charter</span></div>
        <div className="information">{[
          ['Project name', project.name], ['Client / business unit', project.client || 'Not specified'],
          ['Status', project.status], ['Health', project.health], ['Planned start', date(project.startDate)],
          ['Priority', pretty(project.priority || 'MEDIUM')], ['Country', project.country || '—'], ['Target completion', date(project.targetEndDate)], ['Delivery approach', deliveryMethodLabel(project.deliveryMethod)],
          ...(agile ? [['Planning approach',planningApproachLabel(approach)]] : []),
        ].map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
        {config&&<WorkflowSummary value={config}/>}
        <div className="planning-approach-summary"><span>{pendingWorkflow?<a href={link('/projects/approvals/'+pendingWorkflow.id)}>Workflow settings change · Pending approval</a>:config?'Custom workflow in use.':'Default workflow in use.'}</span>{can('projects.update')&&<ActionButton disabled={busy||!!pendingWorkflow} onClick={()=>{setWorkflowDraft(config??undefined);setError('');setWorkflowOpen(true);}}>Change workflow settings</ActionButton>}</div>
        {workflowOpen&&<PremiumComposeDialog open title="Change workflow settings" eyebrow="PROJECTS / WORKFLOW" error={error} onClose={()=>{if(!busy)setWorkflowOpen(false);}} footer={<><ActionButton disabled={busy} onClick={()=>setWorkflowOpen(false)}>Cancel</ActionButton><ActionButton variant="primary" disabled={busy||!!configError||!!pendingWorkflow||JSON.stringify(workflowDraft??null)===JSON.stringify(config??null)} onClick={()=>void submitWorkflow()}>Submit workflow for approval</ActionButton></>}><WorkflowSettings value={workflowDraft} onChange={setWorkflowDraft} method={project.deliveryMethod??'KANBAN'} error={configError}/><p className="hint">Existing work is preserved. The approved configuration remains effective until an independent checker accepts the change.</p></PremiumComposeDialog>}
        {Boolean(project.teamPlan?.length) && <><h3>Project team</h3><TeamPlan team={project.teamPlan!} hours={!agile || project.teamPlan!.some(member=>member.plannedHours>0)} /></>}
        <div className="overview"><h3>Overview</h3><p>{project.description || 'No project overview has been provided.'}</p></div>
        {agile && <div className="planning-approach-summary">
          {pendingApproach ? <a href={link('/projects/approvals/'+pendingApproach.id)}>Planning approach change · Pending approval</a> : <span>Change the planning approach without deleting any work.</span>}
          {can('projects.update') && <ActionButton disabled={busy || !!pendingApproach} onClick={()=>{setError('');setApproachDraft(approach);}}>Change planning approach</ActionButton>}
        </div>}
        {approachDraft && <PremiumComposeDialog open title="Change planning approach" eyebrow="PROJECTS / PLANNING" error={error} onClose={()=>{if(!busy)setApproachDraft(null);}} footer={<>
          <ActionButton disabled={busy} onClick={()=>setApproachDraft(null)}>Cancel</ActionButton>
          <ActionButton variant="primary" disabled={busy || approachDraft===approach || !!pendingApproach} onClick={()=>void submitPlanningApproach()}>Submit approach for approval</ActionButton>
        </>}>
          <PlanningApproachPicker value={approachDraft} disabled={busy} onChange={setApproachDraft}/>
          <p className="hint">The approved approach stays in effect until independent approval.</p>
        </PremiumComposeDialog>}
        <a href={link('/projects/detail' + context)} className="pmo-control quiet">Submit project amendments for approval</a>
      </section>}
      {view === 'timesheets' && <section className="panel">
        <div className="section-title"><h2>Project timesheet</h2><a href={link('/timesheets' + context)} className="pmo-control quiet">Submit time entry</a></div>
        {Boolean(project.teamPlan?.length) && <><h3>Planned hours</h3><TeamPlan team={project.teamPlan!} hours={!agile || project.teamPlan!.some(member=>member.plannedHours>0)} /></>}
        <h3>Approved time entries</h3>
        <div className="pmo-table-region" tabIndex={0} role="region" aria-label="Project timesheet table"><table className="pmo-data-table">
          <thead><tr>{['Date', 'Team member', 'Hours', 'Work description'].map(column => <th scope="col" key={column} className={column==='Hours'?'pmo-data-numeric':undefined}>{column}</th>)}</tr></thead>
          <tbody>{entries.map(row => <tr key={row.id}><td>{date(row.workDate)}</td><td>{row.userName || 'Team member'}</td>
            <td className="pmo-data-numeric">{Number(row.hours).toFixed(2)}</td><td>{row.description || '—'}</td></tr>)}
            {entries.length === 0 && <tr><td colSpan={4}>No approved time entries yet.</td></tr>}</tbody>
        </table></div>
      </section>}
      {view==='analytics'&&<DeliveryAnalytics projectId={projectId} config={config} revision={refresh}/>}
      {view==='capacity'&&canCapacity&&<ResourceCapacity projectId={projectId} revision={refresh}/>}
      {view === 'timeline' && <section className="panel">
        <div className="section-title"><h2>Project timeline</h2><div className="timeline-controls">
          <label htmlFor="timeline-scale">Scale</label><SmartSelect id="timeline-scale" modelValue={scale} ariaLabel="Timeline scale"
            options={['month', 'quarter', 'year'].map(value => ({ value, label: pretty(value) }))} onChange={value => setScale(String(value))} />
          <span>{tasks.length} work items</span></div></div>
        <p className="hint">Milestones, project dates and task dependencies share one schedule. Select a bar to inspect a work item.</p>
        {dated.length === 0 ? <div className="empty">No scheduled work yet. Add project dates or plan work-item dates to see the timeline.</div>
          : <div className="timeline-scroll" tabIndex={0} role="region" aria-label="Project delivery timeline">
            <div className="timeline-head"><span>Work item</span><span>{date(timelineMin)}</span><span>{date(timelineMax)}</span></div>
            {dated.map(task => {
              const start = stamp(task.startDate || task.dueDate);
              const end = stamp(task.dueDate || task.startDate);
              return <div className="timeline-row" key={task.id}><strong>{task.title}</strong>
                <div className="timeline-track"><button type="button" className={'timeline-bar ' + task.status.toLowerCase() + (task.itemType === 'MILESTONE' ? ' milestone' : '')}
                  style={{ left: Math.max(0, (start - timelineMin) / timelineSpan * 100) + '%',
                    width: Math.max(2, Math.min(100, (Math.max(end, start) - start + day) / timelineSpan * 100)) + '%' }}
                  title={task.title + ' · ' + date(task.startDate || task.dueDate) + ' → ' + date(task.dueDate || task.startDate)}
                  disabled={task.id === 'project-charter'} onClick={() => openDetails(task)}><span className="sr-only">Inspect {task.title}</span></button>
                </div><small>{task.phase || task.itemType}</small></div>;
            })}
          </div>}
      </section>}
      {(view === 'backlog' || view === 'waterfall') && <section className={agileBacklog ? "sprint-workspace" : "panel"}>
        {!agileBacklog && <div className="section-title"><div>
          <h2>{view === 'backlog' ? 'Work item backlog' : hybrid ? 'Scheduled delivery phases' : 'Waterfall delivery phases'}</h2>
          <p className="hint">Epics, stories, tasks, bugs and milestones use one approved work-item register.</p>
        </div><ActionButton variant="primary" disabled={!can('tasks.create')} onClick={() => setShowCreate(current => !current)}>{showCreate ? 'Close creation' : '+ New work item'}</ActionButton></div>}
        <PremiumComposeDialog open={showCreate && can('tasks.create')} title="Create a work item" eyebrow="PROJECTS / NEW WORK"
          description="Describe the outcome, set delivery details, and submit it for independent approval." error={error}
          onClose={() => { if (!busy) setShowCreate(false); }}>
          <form className="item-form" onSubmit={createItem}>
            <WorkFields team={project.teamPlan??[]} config={config} sprints={project.sprints} agile={agile} draft={draft} tasks={tasks} update={(key, value) => setDraft(current => changeWorkField(current,key,value,agile))} />
            <ActionButton variant="primary" disabled={busy || draft.title.trim().length < 2} type="submit">{busy ? 'Submitting…' : 'Submit work item for approval'}</ActionButton>
          </form>
        </PremiumComposeDialog>
        {view === 'backlog' ? <div className="backlog">
          {!agile && <div className="work-actions"><ActionButton aria-pressed={onlyOverdue}
            onClick={() => patchQuery({ work: onlyOverdue ? undefined : 'overdue' })}>Overdue only</ActionButton></div>}
          {agile && storyTitle !== null && <PremiumComposeDialog open title="Add story" eyebrow={project.sprints.find(s=>s.number===storySprint)?.name ?? 'Backlog'} error={error}
            onClose={()=>{if (!busy) setStoryTitle(null);}}>
            <form className="item-form" onSubmit={submitStory}>
              <div className="field-grid task-composer"><label className="wide">Story title
                <input autoFocus required minLength={2} maxLength={200} value={storyTitle} onChange={e=>setStoryTitle(e.target.value)}/>
              </label></div>
              <ActionButton variant="primary" disabled={busy || storyTitle.trim().length<2} type="submit">Submit story for approval</ActionButton>
            </form>
          </PremiumComposeDialog>}
          {agile && <AgileBacklog key={project.id+':'+approach} approach={approach} config={config} teamView={<TeamPlan team={project.teamPlan ?? []} hours={false}/>} pendingView={pending.length>0 ? <div className="agile-pending-list" aria-label="Pending project changes">{pending.map(request=><a className="sprint-pending" key={request.id} href={link('/projects/approvals/'+request.id)}>{request.summary} · Pending approval</a>)}</div> : undefined} changeStatus={can('tasks.update') && !busy ? (story,status)=>{const task=tasks.find(item=>item.id===story.id);if(task)updateStatus(task,status);} : undefined} items={onlyOverdue ? agileItems.filter(item=>visible.some(task=>task.id===item.id)) : agileItems} records={project.sprints} start={project.startDate}
            otherWork={visible.filter(task=>task.itemType!=='EPIC'&&task.itemType!=='STORY').map(task=>workRow(task,(task.phase||'Unassigned phase')+' · '+(task.priority||'MEDIUM')+' priority · '+date(task.dueDate)))} filter={overdueFilter} actions={<ActionButton size="compact" variant="primary" disabled={!can('tasks.create')} onClick={()=>setShowCreate(true)}><Icon name="add"/>New work item</ActionButton>}
            edit={item=>{const task=tasks.find(task=>task.id===item.id);if(task)openDetails(task);}}
            sprintView={<SprintBacklog config={config} filter={overdueFilter} visibleIds={onlyOverdue ? new Set(visible.map(task=>task.id)) : undefined} sprints={project.sprints} items={agileItems} busy={busy} canCreate={can('tasks.create')}
              workflow={{pending, error, link, canUpdate:can('tasks.update'), propose}}
              edit={item=>{const task=tasks.find(task=>task.id===item.id);if(task)openDetails(task);}}
              addStory={canAddStory?number=>{setError('');setNotice('');setStorySprint(number);setStoryTitle('');}:undefined}/>}/>}
          {!agile&&visible.map(task => workRow(task, (task.phase || 'Unassigned phase') + ' · ' + (task.priority || 'MEDIUM') + ' priority · ' + date(task.dueDate)))}
          {!agile && visible.length === 0 && <div className="empty">{onlyOverdue ? 'No overdue work items.' : 'No approved work items yet. Create an epic, story or task to start the backlog.'}</div>}
        </div> : <div className="phases">
          {phases.map(phase => {
            const items = tasks.filter(task => (task.phase || 'Unassigned') === phase);
            return <div className="phase" key={phase}><h3>{phase} <span>{items.length} items</span></h3>
              {items.map(task => workRow(task, date(task.startDate) + ' → ' + date(task.dueDate)))}</div>;
          })}
          {phases.length === 0 && <div className="empty">No phases yet. Add work items with a phase name.</div>}
        </div>}
      </section>}
      {selected && <PremiumComposeDialog open title={selected.title}
        eyebrow={pretty(selected.itemType || 'TASK') + ' · ' + pretty(selected.priority || 'MEDIUM')}
        error={error} onClose={() => { if (!busy) closeDetails(); }} footer={<>
          <ActionButton disabled={busy} onClick={closeDetails}>Cancel</ActionButton>
          <ActionButton variant="primary" disabled={busy || !can('tasks.update') || detail.title.trim().length < 2} onClick={saveDetails}>{busy ? 'Submitting…' : 'Submit changes for approval'}</ActionButton>
        </>}>
        {notice && <InlineNotice tone="success">{notice}</InlineNotice>}
        <div className="work-item-fields">
          {selected.durationDays!=null&&<dl><dt>Stored planned duration</dt><dd>{selected.durationDays} calendar days</dd></dl>}
          <WorkFields team={project.teamPlan??[]} config={config} sprints={project.sprints} agile={agile} draft={detail} tasks={tasks} selected={selected.id} update={(key, value) => setDetail(current => changeWorkField(current,key,value,agile))} />
          {tasks.some(task => task.parentId === selected.id) && <div className="related-items"><strong>{selected.itemType==='EPIC' && agile ? 'Stories' : 'Subtasks'}</strong>
            {tasks.filter(task => task.parentId === selected.id).map(task => <button key={task.id} type="button" onClick={() => openDetails(task)}>
              {task.title} · {config?statusLabel(task.status,config):pretty(task.status)}</button>)}
          </div>}
          <p className="hint">Edits, dependency changes and status moves require independent approval before appearing on the board.</p>
        </div>
      </PremiumComposeDialog>}
    </>}
  </main>;
}
