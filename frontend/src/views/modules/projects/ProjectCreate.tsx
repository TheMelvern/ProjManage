import { InlineNotice, LoadingState } from '../../../components/Feedback';
import { ActionButton } from '../../../components/ActionButton';
import { CharterBacklogReview, AgileCharter, charterSprints, type AgileItem } from './AgileBacklog';
import { WorkflowSettings, WorkflowSummary } from './WorkflowSettings';
import { workflowError, type WorkflowConfig } from './workflowConfig';
import type { Sprint } from './SprintBacklog';
import { ScheduleGrid } from './ScheduleGrid';
import { SmartSelect } from '../../../components/SmartSelect';
import { SearchField } from '../../../components/SearchField';
import { ErrorPromptDialog } from '../../../components/ErrorPromptDialog';
import { FieldError, fieldErrorProps } from '../../../components/FieldError';
import { PremiumComposeDialog } from '../../../components/PremiumComposeDialog';
import { PlanningApproachPicker } from './PlanningApproachPicker';
import { deliveryMethodLabel, deliveryMethods, deliveryScheduleView, isPlanningApproach, normalizePlanningApproach, planningApproachLabel, type PlanningApproach } from './deliveryMethod';
import { TaskPlan, scheduleTasks, durationDays, TeamPlan, totalHours, type ProjectSetup, type TeamAllocation, type TimelineItem } from './ProjectPlan';
import { Icon } from '../../../components/Icon';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { SmartDatePicker } from '../../../components/SmartDatePicker';
import './ProjectCreate.css';

const liveMode = import.meta.env.VITE_USE_LIVE_API === 'true';
const steps = ['Project info', 'Workflow & schedule', 'Review'];
interface Member { id:string; name:string; department?:string; status:string }
interface ProjectError { message: string; items?: string[]; title?: string }
const blank = { workflowConfig:undefined as WorkflowConfig|undefined, planningApproach:'' as PlanningApproach|'', backlog: [] as AgileItem[], sprints: undefined as Sprint[] | undefined, legacyTimeline:false, team: [] as TeamAllocation[], timeline: [] as TimelineItem[], priority:'MEDIUM', status:'PLANNING', name: '', country: '', client: '', reference: '', description: '', method: 'KANBAN', startDate: '', endDate: '' };
interface Revision {
  revisedByRequestId?: string | null;
  id: string;
  kind: string;
  status: string;
  makerId: string;
  comment?: string;
  proposed?: { setup?: ProjectSetup; values?: { name?: string; country?: string; priority?: string; status?: string; client?: string; description?: string; deliveryMethod?: string; planningApproach?:string; startDate?: string; targetEndDate?: string } };
}
interface Props {
  revise?: string;
  draftIdentity?: string;
  link: (path: string) => string;
  setLeaveGuard: (guard: (() => boolean) | undefined) => void;
}
function normalizeDraft(value:unknown) {
  try {
    const cached = value as Record<string, unknown> | null;
    if (cached && Object.entries(blank).every(([key,value])=>(['country','priority','status','planningApproach'].includes(key) && cached[key] === undefined) || typeof value !== 'string' || typeof cached[key] === 'string')) {
      const team = Array.isArray(cached.team) ? cached.team.filter((item): item is TeamAllocation=>item && typeof item.userId==='string' && typeof item.name==='string' && Number.isFinite(item.plannedHours)) : [];
      const timeline = Array.isArray(cached.timeline) ? cached.timeline.filter((item): item is TimelineItem=>item && ['title','start','end'].every(key=>typeof item[key]==='string')) : [];
      const backlog = Array.isArray(cached.backlog) ? cached.backlog as AgileItem[] : [];
      const legacyTimeline = cached.legacyTimeline === true || (!cached.backlog && cached.method !== 'WATERFALL' && timeline.length > 0);
      return {...blank,...cached,team,timeline,backlog,legacyTimeline,planningApproach:isPlanningApproach(cached.planningApproach)?cached.planningApproach:'' as const};
    }
  } catch { /* The form still works when browser storage is unavailable. */ }
  return blank;
}
function restoreDraft(key:string) {
  try {return normalizeDraft(JSON.parse(sessionStorage.getItem(key)??'null'));} catch {return blank;}
}

function taskFieldErrors(item: TimelineItem, team: readonly TeamAllocation[]) {
  const hours = item.plannedHours ?? NaN;
  const duration = durationDays(item);
  return {
    taskName: !item.title.trim() ? 'Enter a task name.' : undefined,
    assignee: !team.some(member => member.userId === item.assigneeId) ? 'Select a project team member.' : undefined,
    hours: !item.milestone && (hours < 0 || hours > 100000 || !Number.isInteger(hours * 4))
      ? 'Enter 0 to 100,000 hours in quarter-hour increments.' : undefined,
    duration: !item.milestone && (duration < 1 || duration > 3650 || !Number.isInteger(duration))
      ? 'Enter a whole number from 1 to 3,650 days.' : undefined,
    taskStart: !Number.isFinite(Date.parse(item.start)) || (item.end ? item.end < item.start : item.milestone || (duration >= 1 && duration <= 3650))
      ? 'Enter a valid start date.' : undefined,
  };
}

function firstInvalidField(errors: Record<string, string | undefined>) {
  return Object.entries(errors).find(([, message]) => message)?.[0];
}

export function ProjectCreate({ revise, draftIdentity, link, setLeaveGuard }: Props) {
  const draftKey = !revise && draftIdentity ? 'pmo:project-draft:' + draftIdentity : '';
  const [draft, setDraft] = useState(() => draftKey ? restoreDraft(draftKey) : blank);
  const [draftSaved, setDraftSaved] = useState(draft !== blank);
  const [workspaceVersion,setWorkspaceVersion]=useState<number|null>(null);
  const [workspaceBusy,setWorkspaceBusy]=useState(false);
  const [workspaceNotice,setWorkspaceNotice]=useState('');
  const [workspacePanelOpen,setWorkspacePanelOpen]=useState(false);
  const workspaceOperation=useRef(false);
  const currentDraft=useRef(draft);
  currentDraft.current=draft;
  const { name, client, reference, description, method, startDate, endDate } = draft;
  const [chooseApproach,setChooseApproach]=useState(false);
  const [approachChoice,setApproachChoice]=useState<PlanningApproach|''>('');
  const [showList,setShowList] = useState(false);
  const agile = method !== 'WATERFALL';
  const hybrid = method === 'HYBRID';
  const configError=workflowError(draft.workflowConfig,method,draft.backlog);
  const includeTimeline = !agile || hybrid || draft.legacyTimeline;
  const methodView = deliveryScheduleView(method);
  const scheduleView = showList ? 'List' : methodView;
  const [editing,setEditing] = useState<number | null>(null);
  const [memberSearch,setMemberSearch] = useState('');
  const [memberPickerOpen,setMemberPickerOpen] = useState(false);
  const memberPickerRef = useRef<HTMLDivElement>(null);
  const memberPickerBodyRef = useRef<HTMLDivElement>(null);
  const [step,setStep] = useState(0);
  const formId = useId();
  const [showInfoErrors, setShowInfoErrors] = useState(false);
  const [validatedTask, setValidatedTask] = useState<number | null>(null);
  const pendingFieldFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!pendingFieldFocus.current) return;
    document.getElementById(pendingFieldFocus.current)?.focus();
    pendingFieldFocus.current = null;
  });
  const [members,setMembers] = useState<Member[]>([]);
  const [teamState,setTeamState] = useState<'loading'|'ready'|'failed'>('loading');
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    setTeamState('loading');
    api.get<{data: Member[]}>('/projects/team-options',{signal:controller.signal}).then(({data})=>{
      if (!controller.signal.aborted) { setMembers(data.data); setTeamState('ready'); }
    }).catch(()=>{if(!controller.signal.aborted)setTeamState('failed');});
    return ()=>controller.abort();
  },[retry]);
  useEffect(()=>{
    if (!memberPickerOpen) return;
    function closeOnPointer(event: PointerEvent) {
      if (!memberPickerRef.current?.contains(event.target as Node)) setMemberPickerOpen(false);
    }
    function closeOnKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMemberPickerOpen(false);
      memberPickerRef.current?.querySelector<HTMLButtonElement>('.member-picker-trigger')?.focus();
    }
    document.addEventListener('pointerdown', closeOnPointer);
    document.addEventListener('keydown', closeOnKey);
    return ()=>{
      document.removeEventListener('pointerdown', closeOnPointer);
      document.removeEventListener('keydown', closeOnKey);
    };
  },[memberPickerOpen]);
  useLayoutEffect(()=>{
    const panel = memberPickerBodyRef.current;
    const anchor = memberPickerRef.current?.closest<HTMLElement>('.member-token-field');
    if (!memberPickerOpen || !panel || !anchor) return;
    // Keep the form's DOM/focus context while escaping clipping ancestors, as calendars do.
    panel.showPopover();
    const viewport = window.visualViewport;
    let frame = 0;
    const place = ()=>{
      const styles = getComputedStyle(panel);
      const gutter = parseFloat(styles.getPropertyValue('--pmo-space-3')) || 12;
      const gap = parseFloat(styles.getPropertyValue('--pmo-space-2')) || 8;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const leftEdge = (viewport?.offsetLeft ?? 0) + gutter;
      const topEdge = (viewport?.offsetTop ?? 0) + gutter;
      const rightEdge = leftEdge + width - gutter * 2;
      const bottomEdge = topEdge + height - gutter * 2;
      const narrow = window.matchMedia('(max-width:620px)').matches;
      const anchorRect = anchor.getBoundingClientRect();
      panel.style.width = Math.max(0, Math.min(width - gutter * 2, narrow ? width : anchorRect.width)) + 'px';
      panel.style.maxHeight = Math.max(0, Math.min(height - gutter * 2, narrow ? height * .7 : 420)) + 'px';
      const panelRect = panel.getBoundingClientRect();
      const below = anchorRect.bottom + gap;
      const above = anchorRect.top - gap - panelRect.height;
      const preferredTop = narrow ? bottomEdge - panelRect.height
        : below + panelRect.height <= bottomEdge ? below : above;
      const preferredLeft = narrow ? leftEdge
        : styles.direction === 'rtl' ? anchorRect.right - panelRect.width : anchorRect.left;
      panel.style.left = Math.max(leftEdge, Math.min(preferredLeft, rightEdge - panelRect.width)) + 'px';
      panel.style.top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - panelRect.height)) + 'px';
    };
    const schedule = ()=>{
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    panel.querySelector<HTMLInputElement>('input[type="search"]')?.focus({preventScroll:true});
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    observer.observe(anchor);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
    };
  },[memberPickerOpen]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProjectError | null>(null);
  const [success, setSuccess] = useState(false);
  const [submittedId, setSubmittedId] = useState('');
  const [original, setOriginal] = useState<Revision | null>(null);
  const [revisionLoading, setRevisionLoading] = useState(Boolean(revise));
  const submitting = useRef(false);

  useEffect(() => {
    if (!revise) return;
    const controller = new AbortController();
    const { signal } = controller;
    setRevisionLoading(true);
    setOriginal(null);
    setError(null);
    async function loadRevision() {
      try {
        const { data } = await api.get<{ data: Revision[] }>('/reviews', { params: { module: 'projects', id: revise }, signal });
        if (signal.aborted) return;
        const userId = JSON.parse(localStorage.getItem('user') || '{}').id;
        const request = data.data.find(item => item.kind === 'PROJECT_CREATE' && item.status === 'RETURNED' && !item.revisedByRequestId && item.makerId === userId);
        const values = request?.proposed?.values;
        if (!request || !values) throw new Error('The returned charter could not be loaded.');
        const description = values.description || '';
        const match = description.match(/^Reference: ([^\n]+)(?:\n|$)/);
        setOriginal(request);
        setDraft({
          workflowConfig:request.proposed?.setup?.workflowConfig,
          planningApproach:values.deliveryMethod==='WATERFALL'?'':normalizePlanningApproach(values.planningApproach),
          backlog:request.proposed?.setup?.backlog ?? [],
          sprints:request.proposed?.setup?.sprints?.map(sprint=>({...sprint,status:'PLANNED'})),
          legacyTimeline:values.deliveryMethod !== 'WATERFALL' && Boolean(request.proposed?.setup?.timeline.length),
          team:request.proposed?.setup?.team ?? [], timeline:request.proposed?.setup?.timeline ?? [],
          priority:values.priority || 'MEDIUM', status:values.status || 'PLANNING', country: values.country || '', name: values.name || '', client: values.client || '', reference: match?.[1] || '',
          description: description.slice(match?.[0].length ?? 0), method: values.deliveryMethod || 'KANBAN',
          startDate: values.startDate?.slice(0, 10) || '', endDate: values.targetEndDate?.slice(0, 10) || '',
        });
      } catch (failure) {
        if (!signal.aborted) setError({
          title: 'Couldn’t load the returned charter',
          message: failure instanceof Error ? failure.message : 'Go back to projects and try opening the request again.',
        });
      } finally {
        if (!signal.aborted) setRevisionLoading(false);
      }
    }
    void loadRevision();
    return () => controller.abort();
  }, [revise]);

  useEffect(() => {
    const dirty = [name, draft.country, client, reference, description].some(value => value.trim()) || startDate || endDate || method !== 'KANBAN' || draft.team.length || draft.timeline.length || draft.backlog.length || draft.sprints?.length;
    setLeaveGuard(() => !submitting.current && !workspaceOperation.current && (success || !dirty || draftSaved || window.confirm('Discard your unsaved project draft?')));
    return () => setLeaveGuard(undefined);
  }, [name, draft.country, client, reference, description, startDate, endDate, method, draft.team, draft.timeline, draft.backlog, draft.sprints, success, draftSaved, setLeaveGuard]);

  function update<K extends keyof typeof blank>(field: K, value: typeof blank[K]) {
    const next = { ...draft, [field]: value };
    if (field === 'startDate') {
      next.timeline = scheduleTasks(next.timeline.map(task=>task.start===startDate ? {...task,start:next.startDate} : task),next.startDate);
    }
    persistDraft(next);
  }

  function persistDraft(next:typeof blank) {
    setDraft(next);
    if (!draftKey) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(next));
      setDraftSaved(true);
    } catch {
      setDraftSaved(false);
    }
  }

  async function workspaceDraft(action:'save'|'load'|'clear') {
    if(!draftKey||workspaceOperation.current||submitting.current) return;
    workspaceOperation.current=true;setWorkspaceBusy(true);setWorkspaceNotice('');
    try {
      const {data:{data:saved}}=await api.get<{data:{version:number;content:unknown}}>('/projects/draft');
      if(action==='load'){
        if(saved.content===null){setWorkspaceNotice('No workspace draft is saved.');return;}
        if(currentDraft.current!==draft){setWorkspaceNotice('The current tab changed while loading. Try again when ready.');return;}
        if(currentDraft.current!==blank&&!window.confirm('Replace the current tab draft with the saved workspace draft?'))return;
        const next=normalizeDraft(saved.content);
        if(next===blank){setWorkspaceNotice('The workspace draft could not be loaded. Your current draft is unchanged.');return;}
        persistDraft(next);setWorkspaceVersion(saved.version);setStep(0);setEditing(null);setShowInfoErrors(false);setValidatedTask(null);setChooseApproach(false);
        setWorkspaceNotice('Workspace draft loaded.');
      }else{
        if(action==='clear'){
          if(saved.content===null){setWorkspaceNotice('No workspace draft is saved.');return;}
          if(!window.confirm('Clear the saved workspace draft? Your current tab remains unchanged.'))return;
        }else if(saved.content!==null&&workspaceVersion!==saved.version&&!window.confirm('Replace the workspace draft saved in another session?'))return;
        const {data:{data:result}}=await api.put<{data:{version:number}}>('/projects/draft',{version:saved.version,content:action==='clear'?null:draft});
        setWorkspaceVersion(action==='clear'?null:result.version);
        setWorkspaceNotice(action==='clear'?'Workspace draft cleared.':currentDraft.current!==draft?'Workspace snapshot saved. Your newer tab edits have not been saved to the workspace.':'Workspace draft saved. You can load it on another device.');
      }
    }catch(failure){
      setWorkspaceNotice(isAxiosError(failure)&&failure.response?.status===409?'Workspace draft changed. Load the latest version before saving again.':'Workspace draft action failed. Your current tab is unchanged.');
    }finally{workspaceOperation.current=false;setWorkspaceBusy(false);}
  }

  const team = draft.team.map(member=>({...member,plannedHours:!includeTimeline ? 0 : draft.timeline.reduce((hours,task)=>hours+(task.assigneeId===member.userId ? task.plannedHours || 0 : 0),0)}));
  const infoProblems = {
    name: name.trim().length < 2 ? 'Enter a project name with at least 2 characters.' : undefined,
    startDate: !startDate ? 'Select a planned start date.' : undefined,
    endDate: endDate && startDate && endDate < startDate ? 'Select an end date on or after the planned start.' : undefined,
    client: !client.trim() ? 'Enter a client or business unit.' : undefined,
    country: !draft.country.trim() ? 'Enter a country.' : undefined,
    team: !draft.team.length ? 'Add at least one project member.' :
      teamState !== 'ready' ? 'Open Add project members to check whether the team list has loaded.' :
      draft.team.some(member => !members.some(option => option.id === member.userId && option.status === 'ACTIVE'))
        ? 'Remove unavailable members and select at least one active team member.' : undefined,
  };
  const infoErrors = showInfoErrors ? infoProblems : undefined;
  const fieldId = (field: string) => formId + '-' + field;
  function focusField(field: string) {
    const control = document.getElementById(fieldId(field));
    if (control?.getAttribute('aria-invalid') === 'true' && !control.matches(':disabled')) {
      control.focus();
    } else {
      pendingFieldFocus.current = fieldId(field);
    }
  }
  function changeTasks(tasks: TimelineItem[]) {
    update('timeline',scheduleTasks(tasks,startDate));
  }
  function editTask(index: number, change: Partial<TimelineItem>) {
    changeTasks(draft.timeline.map((task,i)=>i===index ? {...task,...change} : task));
  }
  function openTaskEditor(index: number) {
    pendingFieldFocus.current = fieldId('taskName-' + index);
    setEditing(index);
  }
  function finishTaskEditor(index: number) {
    const invalidField = firstInvalidField(taskFieldErrors(draft.timeline[index],team));
    if (invalidField) {
      focusField(invalidField+'-'+index);
      setValidatedTask(index);
      return;
    }
    setEditing(null);
  }
  function removeTask(index: number) {
    setEditing(null);
    setValidatedTask(null);
    changeTasks(draft.timeline.filter((_,i)=>i!==index).map(task=>({...task,
      predecessor:task.predecessor===index ? null : task.predecessor!=null && task.predecessor>index ? task.predecessor-1 : task.predecessor})));
  }

  const matchingMembers = members.filter(member=>(member.name+' '+(member.department || '')).toLowerCase().includes(memberSearch.trim().toLowerCase()));
  function addWork(milestone:boolean) {
    openTaskEditor(draft.timeline.length);
    changeTasks([...draft.timeline,{title:'',milestone,start:startDate,end:startDate,duration:milestone?0:1,plannedHours:0,assigneeId:team.length===1?team[0].userId:''}]);
  }
  const workActions=<div className="work-split">
    <ActionButton variant="primary" className="work-primary" aria-label="Add task" onClick={()=>addWork(false)}><Icon name="add"/>Add work</ActionButton>
    <details><summary aria-label="More work types" title="More work types"><Icon name="expand_more"/></summary>
      <button type="button" onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');addWork(true);}}>Add milestone</button></details></div>;

  function discardDraft() {
    if (!draftKey) return;
    try { sessionStorage.removeItem(draftKey); } catch { /* No stored draft to clear. */ }
    setStep(0);
    setShowList(false);
    setChooseApproach(false);
    setApproachChoice('');
    setShowInfoErrors(false);
    setValidatedTask(null);
    setDraft(blank);
    setDraftSaved(false);
    setWorkspaceVersion(null);
  }

  async function submitWizard() {
    if (submitting.current || workspaceOperation.current || !liveMode || revisionLoading || (revise && !original)) return;
    setError(null);
    const invalidInfo = firstInvalidField(infoProblems);
    if (invalidInfo) {
      focusField(invalidInfo);
      setShowInfoErrors(true);
      setStep(0);
      return;
    }
    if (step>=1 && agile && (!draft.planningApproach || chooseApproach)) { setStep(1); setChooseApproach(true); return; }
    if (step>=1 && configError) { setStep(1); setError({title:'Check workflow settings',message:configError}); return; }
    if (step >= 1 && includeTimeline) {
      const invalidFields = draft.timeline.map(item => firstInvalidField(taskFieldErrors(item, team)));
      const invalidActivity = invalidFields.findIndex(Boolean);
      if (invalidActivity >= 0) {
        focusField(invalidFields[invalidActivity] + '-' + invalidActivity);
        setStep(1);
        setEditing(invalidActivity);
        setValidatedTask(invalidActivity);
        return;
      }
    }
    if (step < steps.length - 1) { setStep(step + 1); return; }
    submitting.current = true;
    setBusy(true);
    try {
      const result = await api.post<{ data?: { id: string } }>('/reviews/operations', {
        kind: 'PROJECT_CREATE',
        setup:{...(draft.workflowConfig?{workflowConfig:draft.workflowConfig}:{}),team:team.map(({userId,plannedHours,projectRole})=>({userId,plannedHours,projectRole})),timeline:includeTimeline ? draft.timeline : [], ...(agile ? {backlog:draft.backlog,sprints:(draft.sprints ?? charterSprints(draft.backlog,startDate)).map(({number,name,startDate,endDate})=>({number,name,startDate:startDate?.slice(0,10) ?? null,endDate:endDate?.slice(0,10) ?? null}))} : {})},
        ...(original ? { revisesRequestId: original.id } : {}),
        ...(!original&&workspaceVersion!==null?{draftVersion:workspaceVersion}:{}),
        summary: 'Create project ' + name.trim(),
        values: {
          priority:draft.priority, status:draft.status, name: name.trim(), ...(draft.country.trim() ? {country:draft.country.trim()} : {}), client: client.trim(),
          description: [reference.trim() && 'Reference: ' + reference.trim(), description.trim()].filter(Boolean).join('\n'),
          deliveryMethod: method,
          ...(agile && draft.planningApproach ? {planningApproach:draft.planningApproach} : {}),
          ...(startDate ? { startDate: new Date(startDate + 'T12:00:00').toISOString() } : {}),
          ...(endDate ? { targetEndDate: new Date(endDate + 'T12:00:00').toISOString() } : {}),
        },
      });
      setSubmittedId(result.data.data?.id || '');
      setSuccess(true);
      if (draftKey) {
        try { sessionStorage.removeItem(draftKey); } catch { /* The request was already submitted. */ }
      }
    } catch (failure) {
      const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
      setError({
        title: 'Couldn’t submit the project',
        message: typeof message === 'string' && message ? message : 'Check the project details and try again.',
        items: Array.isArray(message) ? [...new Set(message)] : undefined,
      });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
  <main className="create-page operational-page setup-studio">
    <header className="page-top operational-heading">
      <div><h1>Create a project</h1></div>
      <div className="workspace-draft-header-actions">
        {!revise&&!success&&liveMode&&draftKey&&<ActionButton aria-expanded={workspacePanelOpen} aria-controls={formId+'-workspace-draft'} disabled={busy||workspaceBusy} onClick={()=>setWorkspacePanelOpen(open=>!open)}><Icon name="save"/><span>Workspace draft</span><Icon name={workspacePanelOpen?'expand_less':'expand_more'}/></ActionButton>}
        <a className="pmo-control quiet" href={link("/projects")}>Back to projects</a>
      </div>
    </header>
    {!revise&&!success&&liveMode&&draftKey&&<section id={formId+'-workspace-draft'} className="workspace-draft-panel" aria-labelledby={formId+'-workspace-draft-heading'} aria-busy={workspaceBusy} hidden={!workspacePanelOpen}>
      <div className="workspace-draft-copy"><h2 id={formId+'-workspace-draft-heading'}>Saved workspace draft</h2><p>Private to you. Resume the charter on another device without submitting it for approval.</p></div>
      <div className="workspace-draft-actions">
        <ActionButton variant="primary" disabled={busy||workspaceBusy} onClick={()=>void workspaceDraft('save')}>Save to workspace</ActionButton>
        <ActionButton disabled={busy||workspaceBusy} onClick={()=>void workspaceDraft('load')}>Load saved draft</ActionButton>
        <ActionButton variant="danger" disabled={busy||workspaceBusy} onClick={()=>void workspaceDraft('clear')}>Clear saved draft</ActionButton>
      </div>
      <p className="workspace-draft-notice" role="status">{workspaceBusy?'Updating workspace draft…':workspaceNotice}</p>
    </section>}
    {revisionLoading && <LoadingState label="Loading the returned charter…"/>}
    {original && <InlineNotice tone="warning" announce={false}>Revising a returned request. {original.comment && <strong>Checker: {original.comment}</strong>}</InlineNotice>}
    <div className={success ? undefined : "project-setup-layout"}>
    {!success && <ol className="charter-steps" aria-label="Project creation steps">{steps.map((label,index)=>
      <li key={label} aria-current={index===step?'step':undefined}><button type="button" disabled={index>=step || busy}
        onClick={()=>{setError(null);setStep(index);}}><span>{index<step ? <Icon name="check"/> : index+1}</span>{label}</button></li>)}</ol>}
    <div className="setup-content">
    {error && <ErrorPromptDialog title={error.title ?? 'Action needed'} message={error.message} items={error.items}
      onDismiss={()=>setError(null)} actions={
        <ActionButton variant="primary" onClick={()=>setError(null)}>Close</ActionButton>
      } />}
    {success ? <section className="success-card" role="status"><Icon name="task_alt" /><h2>Project submitted for approval</h2><p>Your project charter is pending independent review. Once approved, its Project Workspace will appear among the project cards.</p><div className="pmo-action-group"><a className="pmo-control quiet" href={link(submittedId ? "/projects/approvals/" + encodeURIComponent(submittedId) : "/projects/approvals")}>Track approval</a><a className="pmo-control quiet" href={link("/projects")}>Back to projects</a></div></section>
    : <form id="project-charter-form" noValidate onSubmit={event=>{
      event.preventDefault();
      if (step===1 && editing!==null) finishTaskEditor(editing);
      else void submitWizard();
    }} className="charter-wizard">
      <div className="main-fields">
        {step === 0 &&
        <section className="project-composer" aria-labelledby="project-info-title">
          <header className="project-composer-head">
            <div>
              <h2 id="project-info-title">Project information</h2>
            </div>
          </header>

          <div className="composer-body">
            <div className="composer-field composer-span-all">
              <label className="composer-label-line" htmlFor={fieldId('name')}>Project name <span className="required-asterisk" aria-hidden="true">*</span></label>
              <input {...fieldErrorProps(fieldId('name'), infoErrors?.name)} value={name} onChange={event => update("name", event.target.value)} required minLength={2} maxLength={140} placeholder="e.g. Customer self-service portal" />
              <FieldError fieldId={fieldId('name')} message={infoErrors?.name} />
            </div>

            <div className="composer-grid composer-grid-two">
              <div className="composer-field">
                <label className="composer-label-line" htmlFor={fieldId('startDate')}>Planned start <span className="required-asterisk" aria-hidden="true">*</span></label>
                <SmartDatePicker {...fieldErrorProps(fieldId('startDate'), infoErrors?.startDate)} modelValue={startDate} ariaLabel="Planned start date" required onChange={value => update("startDate", value)} />
                <FieldError fieldId={fieldId('startDate')} message={infoErrors?.startDate} />
              </div>
              <div className="composer-field">
                <label htmlFor={fieldId('endDate')}>Planned end</label>
                <SmartDatePicker {...fieldErrorProps(fieldId('endDate'), infoErrors?.endDate)} modelValue={endDate} ariaLabel="Planned end date" onChange={value => update("endDate", value)} min={startDate} />
                <FieldError fieldId={fieldId('endDate')} message={infoErrors?.endDate} />
              </div>
            </div>

            <div className="composer-grid composer-grid-three">
              <label className="composer-field">Priority
                <SmartSelect ariaLabel="Project priority" modelValue={draft.priority} options={['LOW','MEDIUM','HIGH','CRITICAL'].map(value=>({value,label:value[0]+value.slice(1).toLowerCase()}))} onChange={v=>update('priority',String(v))}/>
              </label>
              <label className="composer-field">Status
                <SmartSelect ariaLabel="Project status" modelValue={draft.status} options={['PLANNING','ACTIVE','ON_HOLD','COMPLETED','CANCELLED'].map(value=>({value,label:value[0]+value.slice(1).toLowerCase().replace('_',' ')}))} onChange={v=>update('status',String(v))}/>
              </label>
              <div className="composer-field">
                <label htmlFor={fieldId('method')}>Delivery method</label>
                <SmartSelect id={fieldId('method')} ariaLabel="Delivery method" modelValue={method} options={deliveryMethods}
                  onChange={value=>{update('method',String(value));setShowList(false);}} />
              </div>
            </div>

            <div className="composer-grid composer-grid-three composer-secondary-fields">
              <div className="composer-field">
                <label className="composer-label-line" htmlFor={fieldId('client')}>Client / business unit <span className="required-asterisk" aria-hidden="true">*</span></label>
                <input {...fieldErrorProps(fieldId('client'), infoErrors?.client)} value={client} onChange={event => update("client", event.target.value)} required maxLength={140} placeholder="Internal or external customer" />
                <FieldError fieldId={fieldId('client')} message={infoErrors?.client} />
              </div>
              <div className="composer-field">
                <label className="composer-label-line" htmlFor={fieldId('country')}>Country <span className="required-asterisk" aria-hidden="true">*</span></label>
                <input {...fieldErrorProps(fieldId('country'), infoErrors?.country)} autoComplete="country-name" required maxLength={100} value={draft.country} onChange={event=>update("country",event.target.value)} placeholder="e.g. Malaysia" />
                <FieldError fieldId={fieldId('country')} message={infoErrors?.country} />
              </div>
              <label className="composer-field">Project reference
                <input value={reference} onChange={event => update("reference", event.target.value)} maxLength={40} placeholder="Internal reference" />
              </label>
            </div>

            <div className="composer-field composer-members">
              <span className="composer-label composer-label-line">Project members <span className="required-asterisk" aria-hidden="true">*</span></span>
              <div className="member-token-field" data-field-invalid={infoErrors?.team ? '' : undefined}>
                <div className="member-token-list">
                  {team.map(member=><span className="member-token" key={member.userId}>
                    <i className="member-avatar" aria-hidden="true">{member.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</i>
                    <span>{member.name}</span>
                    <button type="button" aria-label={'Remove '+member.name+' from project team'} onClick={()=>update('team',draft.team.filter(item=>item.userId!==member.userId))}><Icon name="close" purpose="action"/></button>
                  </span>)}
                  {!team.length && !infoErrors?.team && <span className="member-token-placeholder">Add at least one project member</span>}
                </div>
                <div className="member-picker compact-member-picker" ref={memberPickerRef}>
                  <button {...fieldErrorProps(fieldId('team'), infoErrors?.team)} type="button" className="member-picker-trigger" aria-label="Add or manage project members" aria-expanded={memberPickerOpen}
                    aria-haspopup="dialog" aria-controls={memberPickerOpen ? formId+'-member-picker' : undefined}
                    onClick={()=>setMemberPickerOpen(open=>!open)}><Icon name="person_add" purpose="action" selected={memberPickerOpen} /></button>
                  {memberPickerOpen && <div ref={memberPickerBodyRef} id={formId+'-member-picker'} className="member-picker-body" popover="manual" role="dialog" aria-label="Add project members">
                    <div className="member-picker-head">
                      <div><strong>Add project members</strong><span>Select people and set their project role.</span></div>
                    </div>
                    <div className="member-search"><SearchField aria-label="Find team members" placeholder="Search people or department" value={memberSearch} onChange={e=>setMemberSearch(e.target.value)} /></div>
                    {teamState === 'loading' && <LoadingState label="Loading workspace users…"/>}
                    {teamState === 'failed' && <InlineNotice tone="danger" action={<ActionButton onClick={()=>setRetry(retry+1)}>Retry</ActionButton>}>Could not load workspace users.</InlineNotice>}
                    {teamState==='ready' && !matchingMembers.length && <p>No matching members.</p>}
                    {matchingMembers.map(member=>{
                      const selected = draft.team.some(item=>item.userId===member.id);
                      return <div key={member.id} className={selected ? "plan-member selected" : "plan-member"}><label className="team-option pmo-native-option"><input type="checkbox" checked={selected} disabled={!selected && member.status!=='ACTIVE'}
                        onChange={()=>update('team', selected ? draft.team.filter(item=>item.userId!==member.id) : [...draft.team,{userId:member.id,name:member.name,projectRole:"Team member",plannedHours:0}])} />
                        <i className="member-avatar" aria-hidden="true">{member.name.split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</i><span className="member-option-copy"><strong>{member.name}</strong><small>{member.status==='ACTIVE'?(member.department || 'Workspace member'):member.status.toLowerCase()}</small></span></label>
                        {selected && <label className="plan-role"><span className="plan-role-label">Role</span><span className="plan-role-control" data-field-focus><Icon name="person_add" purpose="utility" /><input maxLength={80} aria-label={'Project role for '+member.name} value={draft.team.find(item=>item.userId===member.id)?.projectRole ?? 'Team member'}
                          onChange={event=>update('team', draft.team.map(item=>item.userId===member.id ? {...item,projectRole:event.target.value} : item))} /></span></label>}
                      </div>;
                    })}
                    {teamState==='ready' && draft.team.filter(item=>!members.some(m=>m.id===item.userId)).map(item=><label key={item.userId} className="team-option pmo-native-option">
                      <input type="checkbox" checked onChange={()=>update('team',draft.team.filter(m=>m.userId!==item.userId))}/>{item.name} (unavailable)</label>)}
                  </div>}
                </div>
              </div>
              <FieldError fieldId={fieldId('team')} message={infoErrors?.team} />
            </div>

            <label className="composer-field composer-span-all">Overview and outcome
              <textarea value={description} onChange={event => update("description", event.target.value)} rows={5} maxLength={1500} placeholder="Business objective, scope, key deliverables and success criteria" />
            </label>
          </div>

        </section>}
        {step === 1 && <>
        <section className="studio-sheet planning-board" aria-labelledby="schedule-project-title"><header className="planning-identity">
          <div className="planning-title">
            <h2 id="schedule-project-title">{name}</h2>
            <span className="planning-status">{draft.status.replace('_',' ').toLowerCase()}</span>
          </div>
          <span className="planning-status" aria-label={'Delivery method: '+deliveryMethodLabel(method)}>{deliveryMethodLabel(method)}</span>
          </header>
          {agile && (!draft.planningApproach || chooseApproach) ? <>
            <PlanningApproachPicker value={approachChoice} onChange={setApproachChoice}/>
            <div className="planning-approach-confirm">
              {draft.planningApproach && <ActionButton onClick={()=>setChooseApproach(false)}>Cancel</ActionButton>}
              <ActionButton variant="primary" disabled={!approachChoice} onClick={()=>{if(approachChoice){update('planningApproach',approachChoice);setChooseApproach(false);}}}>Use selected approach</ActionButton>
            </div>
          </> : agile && <div className="planning-approach-summary"><span>Planning approach<strong>{planningApproachLabel(draft.planningApproach)}</strong></span><ActionButton onClick={()=>{setApproachChoice(draft.planningApproach);setChooseApproach(true);}}>Change planning approach</ActionButton></div>}
          {(!agile || (draft.planningApproach && !chooseApproach)) && <WorkflowSettings value={draft.workflowConfig} onChange={value=>update('workflowConfig',value)} method={method} error={configError}/>}
          {agile && draft.planningApproach && !chooseApproach && <AgileCharter config={draft.workflowConfig} approach={draft.planningApproach} teamView={<TeamPlan team={team} hours={hybrid}/>} items={draft.backlog} start={startDate} sprints={draft.sprints ?? charterSprints(draft.backlog,startDate)} onSprintsChange={sprints=>update('sprints',sprints)} onSprintRemove={number=>persistDraft({...draft,sprints:(draft.sprints ?? charterSprints(draft.backlog,startDate)).filter(s=>s.number!==number),backlog:draft.backlog.map(item=>item.sprintNumber===number?{...item,sprintNumber:null}:item)})} onChange={items=>update('backlog',items)}/>}
          {agile && !hybrid && includeTimeline && draft.timeline.length>0 && <details className="agile-legacy"><summary>Previously scheduled work ({draft.timeline.length})</summary>
            <ScheduleGrid projectName={name} tasks={draft.timeline} team={team} view="List" edit={openTaskEditor}/></details>}
          {hybrid && <div className="planning-approach-summary"><span>Scheduled work<strong>Milestones and phase commitments</strong></span></div>}
          {(!agile || hybrid) && <ScheduleGrid views={<nav className="schedule-views pmo-view-controls" data-treatment="segment" aria-label="Schedule views">
            <button type="button" aria-pressed={!showList} onClick={()=>setShowList(false)}>{methodView==='Sprints'?'Sprint timeline':'Gantt'}</button>
            <button type="button" aria-pressed={showList} onClick={()=>setShowList(true)}>List</button>
          </nav>} actions={workActions} projectName={name} tasks={draft.timeline} team={team}
            start={startDate} end={endDate} view={scheduleView} edit={openTaskEditor} change={editTask}/>}
          {draft.timeline.map((item,index)=>{
            if (editing !== index) return null;
            const issues = validatedTask === index ? taskFieldErrors(item, team) : undefined;
            const taskId = (field: string) => fieldId(field + '-' + index);
            return <PremiumComposeDialog key={index} open placement="end" className="schedule-task-editor"
              title="Edit work item" eyebrow="" onClose={()=>setEditing(null)}
              footer={<>
                <ActionButton variant="danger" className="schedule-remove-task" onClick={()=>removeTask(index)}>Remove</ActionButton>
                <ActionButton variant="primary" onClick={()=>finishTaskEditor(index)}>Done</ActionButton>
              </>}>
            <div className="schedule-editor-fields">
            <div className="schedule-picker schedule-editor-wide">
              <label htmlFor={taskId('taskName')}>Task name</label>
              <input {...fieldErrorProps(taskId('taskName'), issues?.taskName)} required maxLength={200} value={item.title} onChange={e=>editTask(index,{title:e.target.value})}/>
              <FieldError fieldId={taskId('taskName')} message={issues?.taskName} />
            </div>
            <label>Item type<SmartSelect ariaLabel="Schedule item type" modelValue={item.milestone?'Milestone':'Task'} options={['Task','Milestone']}
              onChange={value=>{
                const milestone=value==='Milestone';
                editTask(index,{milestone,duration:milestone?0:1,plannedHours:milestone?0:item.plannedHours});
              }}/></label>
            <div className="schedule-picker">
              <span>Assignee</span>
              <SmartSelect {...fieldErrorProps(taskId('assignee'), issues?.assignee)} ariaLabel={'Assignee for task '+(index+1)} modelValue={team.some(m=>m.userId===item.assigneeId)?item.assigneeId || '':''}
                options={team.map(m=>({value:m.userId,label:m.name}))} onChange={id=>editTask(index,{assigneeId:String(id)})}/>
              <FieldError fieldId={taskId('assignee')} message={issues?.assignee} />
            </div>
            <div className="schedule-picker">
              <label htmlFor={taskId('hours')}>Planned hours</label>
              <input {...fieldErrorProps(taskId('hours'), issues?.hours)} disabled={item.milestone} type="number" min="0" max="100000" step=".25" required value={item.plannedHours ?? 0} onChange={e=>editTask(index,{plannedHours:Number(e.target.value)})}/>
              <FieldError fieldId={taskId('hours')} message={issues?.hours} />
            </div>
            <div className="schedule-picker">
              <label htmlFor={taskId('duration')}>Duration (calendar days)</label>
              <input {...fieldErrorProps(taskId('duration'), issues?.duration)} disabled={item.milestone} type="number" min={item.milestone?0:1} max="3650" required value={durationDays(item)} onChange={e=>editTask(index,{duration:Number(e.target.value)})}/>
              <FieldError fieldId={taskId('duration')} message={issues?.duration} />
            </div>
            <div className="schedule-picker"><span>Predecessor</span><SmartSelect ariaLabel={'Predecessor for task '+(index+1)} modelValue={String(item.predecessor ?? '')}
              options={[{value:'',label:'None'},...draft.timeline.slice(0,index).map((task,i)=>({value:String(i),label:task.title || 'Task '+(i+1)}))]}
              onChange={value=>editTask(index,{predecessor:value===''?null:Number(value)})}/></div>
            <div className="schedule-picker">
              <label htmlFor={taskId('taskStart')}>Start date</label>
              <SmartDatePicker {...fieldErrorProps(taskId('taskStart'), issues?.taskStart)} ariaLabel="Start date" required disabled={item.predecessor!=null} modelValue={item.start} onChange={value=>editTask(index,{start:value})}/>
              <FieldError fieldId={taskId('taskStart')} message={issues?.taskStart} />
            </div>
            <label>Finish date<output>{item.end || '—'}</output></label>
            </div></PremiumComposeDialog>;
          })}
        </section>
        </>}
        {step === 2 && <section className="studio-sheet charter-review"><header className="sheet-head"><Icon name="fact_check"/><h2>Review project</h2></header>
          <div className="review-identity"><h3>{name}</h3><span>{team.length} team {team.length === 1 ? 'member' : 'members'} · {agile ? draft.backlog.filter(item=>item.itemType==='STORY').length+' stories'+(hybrid?' · '+draft.timeline.length+' scheduled items':'') : draft.timeline.length+(draft.timeline.length === 1 ? ' task · ' : ' tasks · ')+totalHours(team)+' h planned'}</span></div>
          <dl>{[['Priority',draft.priority],['Status',draft.status.replace('_',' ')],['Client / business unit',client],['Country',draft.country],['Project reference',reference],['Overview and outcome',description],
            ['Delivery method',deliveryMethodLabel(method)],['Planning approach',agile&&draft.planningApproach?planningApproachLabel(draft.planningApproach):''],['Planned start',startDate],['Target completion',endDate]]
            .filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <h3>Project team</h3>
          {draft.team.length ? <TeamPlan team={team} hours={includeTimeline}/> : <p>No team members assigned.</p>}
          {draft.workflowConfig && <><h3>Workflow configuration</h3><WorkflowSummary value={draft.workflowConfig}/></>}
          {agile && <CharterBacklogReview config={draft.workflowConfig} approach={normalizePlanningApproach(draft.planningApproach)} items={draft.backlog} start={startDate} sprints={draft.sprints ?? charterSprints(draft.backlog,startDate)}/>}
          {includeTimeline && <><h3>Scheduled work</h3>
          {draft.timeline.length ? <TaskPlan items={draft.timeline} team={team}/> : <p>No activities planned.</p>}</>}
        </section>}
      </div>
      <div className="charter-actions">
        <div className="charter-actions-start">
          {step>0 && <ActionButton disabled={busy} onClick={()=>{setStep(step-1);setError(null);}}>Back</ActionButton>}
        </div>
        <div className="charter-actions-end">
          {draftSaved && <ActionButton onClick={discardDraft} disabled={busy||workspaceBusy}>Discard draft</ActionButton>}
          <ActionButton variant="primary" type="submit" disabled={busy || workspaceBusy || !liveMode || revisionLoading || Boolean(revise && !original) || (step===1 && agile && (!draft.planningApproach || chooseApproach))}>
            {busy?'Submitting…':step===2?'Submit project for approval':'Next'}</ActionButton>
        </div>
      </div>
    </form>}
    </div></div>
  </main>
  );
}
