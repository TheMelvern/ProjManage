import type { WorkflowConfig } from '../projects/workflowConfig';
import { WorkflowSummary } from '../projects/WorkflowSettings';
import { CharterBacklogReview, charterSprints } from '../projects/AgileBacklog';
import { TaskPlan, TeamPlan, TimelinePreview, type ProjectSetup } from '../projects/ProjectPlan';
import { deliveryMethodLabel, normalizePlanningApproach, planningApproachLabel } from '../projects/deliveryMethod';
import { EmptyState } from '../../../components/EmptyState';
import { InlineNotice, LoadingState } from '../../../components/Feedback';
import { ModuleTabs } from '../ModuleTabs';
import { Icon } from '../../../components/Icon';
import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { FilterSummary } from '../../../components/FilterSummary';
import { PortfolioSnapshot } from '../../../components/PortfolioSnapshot';
import { SmartSelect } from '../../../components/SmartSelect';
import type { Snapshot } from '../../../utils/portfolioSnapshot';
import './ReviewCenter.css';

const kindGroups={
  projects:['PROJECT_CREATE','PROJECT_UPDATE','TASK_CREATE','TASK_UPDATE','SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE'],
  raid:['RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE','DECISION_CREATE','ACTION_CREATE','ACTION_UPDATE'],
  timesheets:['TIMESHEET_CREATE'],reports:['REPORT_PUBLISH'],leave:['LEAVE_REQUEST'],claims:['CLAIM_REQUEST'],
  users:['REGISTRATION','MEMBERSHIP_UPDATE'],parameters:['PARAMETER_UPDATE'],hr:['PARAMETER_UPDATE'],audit:[] as string[]
};

export type ReviewModule = keyof typeof kindGroups;
const moduleLabels: Record<ReviewModule, string> = {
  projects: 'Project', raid: 'RAID', timesheets: 'Timesheet', reports: 'Report',
  leave: 'Leave', claims: 'Claim', users:'User',parameters:'Parameter',hr:'HR policy',audit:'Audit & Security',
};
interface Review {
  revisedByRequestId?: string | null;
  canDecide?: boolean;
  approvalDueAt?:string|null;
  approvalOverdue?:boolean;
  id: string;
  kind: string;
  status: string;
  summary: string;
  makerId?: string;
  makerName?: string;
  checkerName?: string;
  comment?: string;
  entityId?: string;
  createdAt?: string;
  reviewedAt?: string;
  proposed?: {
    values?: Record<string, unknown>;
    setup?: ProjectSetup;
    projectId?: string;
    targetId?: string;
    revisesRequestId?: string;
    snapshot?: Snapshot;
    workflowConfig?:WorkflowConfig|null;
    [key: string]: unknown;
  };
}
interface QueuePage {total:number;filtered:number;counts:Record<string,number>;nextCursor:string|null}
interface QueueResponse {data:Review[];pageInfo:QueuePage}
interface Props {
  module: ReviewModule;
  base: string;
  requestedId?: string;
  scopeQuery?: string;
  statusQuery?: string;
  projectContext?: string;
  userId?: string;
  role?: string;
  link: (path: string) => string;
  onReviewed: (query: string) => void;
}
const statuses = [
  { value: 'PENDING', label: 'Pending review' }, { value: 'RETURNED', label: 'Returned' },
  { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' },
];
const scopes = [
  { value: 'ALL', label: 'All requests' }, { value: 'MINE', label: 'My requests' }, { value: 'CHECK', label: 'Needs my review' },
];
const fields: Partial<Record<string, string>> = {
  name: 'Project name', client: 'Client / business unit', startDate: 'Planned start', targetEndDate: 'Target completion',
  country: 'Country', description: 'Overview and outcome', deliveryMethod: 'Delivery method', planningApproach:'Planning approach',
  previousRole: 'Current role', newRole: 'Proposed role',
};
const ignored = new Set(['snapshot', 'targetId', 'projectId', 'previousUpdatedAt', 'revisesRequestId', 'amountMinor']);
const labelKind = (value: unknown) => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
const timeLabel = (value?: string) => value ? new Date(value).toLocaleString() : 'Date unavailable';

function valueLabel(key: string, value: unknown) {
  if (value == null && key === 'storyPoints') return 'Unestimated';
  if (value == null && key === 'sprintNumber') return 'Backlog';
  if (key === 'sprintNumber' && typeof value === 'number') return 'Sprint '+value;
  if (value == null || value === '') return '—';
  if (key === 'planningApproach') return planningApproachLabel(value);
  if (key === 'deliveryMethod' && (value === 'KANBAN' || value === 'WATERFALL' || value === 'HYBRID')) return deliveryMethodLabel(value);
  const text = String(value);
  return /date$/i.test(key) && /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : text;
}

function describe(failure: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (failure instanceof Error ? failure.message : 'Request failed');
}

export function ReviewCenter({ module, base, requestedId, scopeQuery, statusQuery, projectContext, userId, role, link, onReviewed }: Props) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [pageInfo,setPageInfo]=useState<QueuePage|null>(null);
  const [loadingMore,setLoadingMore]=useState(false);
  const pageRequest=useRef<AbortController|null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [comment, setComment] = useState('');
  const [scope, setScope] = useState(scopeQuery === 'MINE' || scopeQuery === 'CHECK' ? scopeQuery : 'ALL');
  const [filter, setFilter] = useState(statuses.some(item => item.value === statusQuery) ? statusQuery! : 'ALL');
  const [revision, refresh] = useState(0);
  const [current, setCurrent] = useState<Record<string, unknown> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const updating = useRef(false);
  const selected = reviews.find(review => review.id === requestedId);
  const selectedId = selected?.id;
  const selectedKind = selected?.kind;
  const selectedStatus = selected?.status;
  const targetId = selected?.proposed?.targetId;
  const projectId = selected?.proposed?.projectId || (selectedKind === 'PROJECT_UPDATE' ? selected?.entityId : undefined);
  const proposed = selected?.proposed;
  const values = selectedKind === 'MEMBERSHIP_UPDATE'
    ? proposed?.direct ? { permissionsAdded: proposed.permissionsAdded, permissionsRemoved: proposed.permissionsRemoved,
      ...(proposed.previousStatus !== proposed.nextStatus ? { previousStatus: proposed.previousStatus, newStatus: proposed.nextStatus } : {}) }
      : { previousRole: proposed?.previousRoleName ?? proposed?.previousRole, newRole: proposed?.newRoleName ?? proposed?.newRole }
    : proposed?.values ?? Object.fromEntries(Object.entries(proposed ?? {}).filter(([key]) => !ignored.has(key)));
  const details = Object.entries(values).filter(([, value]) =>
    value !== '' && ['string', 'number', 'boolean'].includes(typeof value));
  const name = selected?.proposed?.values?.name;
  const requestTitle = selectedKind === 'REPORT_PUBLISH' ? 'Executive snapshot request'
    : (selectedKind === 'PROJECT_CREATE' || selectedKind === 'PROJECT_UPDATE') && typeof name === 'string' && name
      ? name + ' · Project request' : selected?.summary || 'Approval request';

  const filters = new URLSearchParams();
  if (scope !== 'ALL') filters.set('scope', scope);
  if (filter !== 'ALL') filters.set('status', filter);
  if (projectContext) filters.set('projectId', projectContext);
  const queueQuery = filters.size ? '?' + filters.toString() : '';
  const reviewable = (review?: Review) => Boolean(review?.canDecide);
  const scoped = reviews.filter(review => scope === 'ALL' || (scope === 'MINE' ? review.makerId === userId : reviewable(review)));
  const visible = scoped.filter(review => filter === 'ALL' || review.status === filter).sort((a,b)=>Number(!!b.approvalOverdue)-Number(!!a.approvalOverdue));
  const revisionPath = selectedStatus === 'RETURNED' && selected?.makerId === userId && !selected?.revisedByRequestId ?
    (selectedKind === 'PROJECT_CREATE' ? '/projects/new' : selectedKind === 'LEAVE_REQUEST' ? '/leave' : '') : '';
  const chips = [
    ...(scope === 'ALL' ? [] : [{ key: 'scope', label: 'Request scope', value: scope === 'MINE' ? 'My requests' : 'Needs my review' }]),
    ...(filter === 'ALL' ? [] : [{ key: 'status', label: 'Status', value: labelKind(filter) }]),
  ];

  useEffect(() => {
    if (scopeQuery && scopes.some(item => item.value === scopeQuery)) setScope(scopeQuery);
  }, [scopeQuery]);

  useEffect(() => {
    setComment('');
    setNotice('');
  }, [requestedId, module]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    pageRequest.current?.abort();
    pageRequest.current=null;
    setLoadingMore(false);
    setPageInfo(null);
    setLoading(true);
    setError('');
    async function load() {
      try {
        const { data } = await api.get<QueueResponse>('/reviews', { params: { module,scope,status:filter,pageSize:100 }, signal });
        const rows = data.data.filter(row => kindGroups[module].includes(row.kind));
        if (requestedId && !rows.some(row => row.id === requestedId)) {
          const response = await api.get<{ data: Review[] }>('/reviews', { params: { module, id: requestedId }, signal });
          const detail = response.data.data[0];
          if (detail && kindGroups[module].includes(detail.kind)) rows.push(detail);
        }
        if (!signal.aborted) {setReviews(rows);setPageInfo(data.pageInfo);}
      } catch (failure) {
        if (!signal.aborted) setError(describe(failure));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => {controller.abort();pageRequest.current?.abort();};
  }, [module, requestedId, revision,scope,filter]);

  async function loadMore(){
    if(!pageInfo?.nextCursor||pageRequest.current||loading)return;
    const controller=new AbortController();pageRequest.current=controller;setLoadingMore(true);setError('');
    try{
      const {data}=await api.get<QueueResponse>('/reviews',{params:{module,scope,status:filter,pageSize:100,cursor:pageInfo.nextCursor},signal:controller.signal});
      if(controller.signal.aborted)return;
      setReviews(current=>Array.from(new Map([...current,...data.data].map(row=>[row.id,row])).values()));
      setPageInfo(data.pageInfo);
    }catch(failure){if(!controller.signal.aborted)setError(describe(failure));}
    finally{if(pageRequest.current===controller){pageRequest.current=null;setLoadingMore(false);}}
  }

  useEffect(() => {
    setCurrent(null);
    if (selectedId) heading.current?.focus();
    if (!projectId || selectedStatus !== 'PENDING' || !['PROJECT_UPDATE', 'TASK_UPDATE'].includes(selectedKind ?? '')) return;
    const controller = new AbortController();
    const { signal } = controller;
    const path = '/projects/' + encodeURIComponent(projectId);
    if (selectedKind === 'TASK_UPDATE') {
      void api.get<{ data: (Record<string, unknown> & { id: string })[] }>(path + '/tasks', { signal }).then(({ data }) => {
        if (!signal.aborted) setCurrent(data.data.find(task => task.id === targetId) ?? null);
      }).catch(() => { /* Proposed values remain available. */ });
    } else {
      void api.get<{ data: Record<string, unknown> }>(path, { signal }).then(({ data }) => {
        if (!signal.aborted) setCurrent(data.data);
      }).catch(() => { /* Proposed values remain available. */ });
    }
    return () => controller.abort();
  }, [selectedId, selectedStatus, selectedKind, projectId, targetId]);

  async function decide(decision: 'APPROVED' | 'RETURNED' | 'REJECTED') {
    if (!selected || !reviewable(selected) || updating.current) return;
    if (decision !== 'APPROVED' && !comment.trim()) {
      setError('A comment is required for rejection or return.');
      return;
    }
    updating.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post('/reviews/' + encodeURIComponent(selected.id) + '/decision', { decision, comment: comment.trim() });
      setNotice('Review marked ' + decision.toLowerCase() + '.');
      setComment('');
      setCurrent(null);
      setReviews(rows => rows.map(review => review.id === selected.id ? { ...review, status: decision } : review));
      refresh(value => value + 1);
      if (requestedId) onReviewed(queueQuery);
    } catch (failure) {
      setError(describe(failure));
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  return <main className={requestedId ? 'review-page operational-page with-request' : 'review-page operational-page'}>
    <header className="review-heading operational-heading">
      <div>
        {requestedId && <a className="approval-back" href={link(base + queueQuery)}>
          <Icon name="arrow_back" /> Back to approvals</a>}
        <h1 ref={heading} tabIndex={-1}>{requestedId ? requestTitle : moduleLabels[module] + ' approvals'}</h1>
        {selected && <div className="request-context"><span className="record-state" data-state={selected.status}>{labelKind(selected.status)}</span>
          {selected.status === 'PENDING' && <span>Awaiting independent review</span>}</div>}
      </div>
      <button type="button" className="pmo-control quiet" disabled={loading} onClick={() => refresh(value => value + 1)}>{requestedId ? 'Refresh request' : 'Refresh queue'}</button>
    </header>
      <ModuleTabs />
    {error && <InlineNotice tone="danger">{error}</InlineNotice>}
    {notice && <InlineNotice tone="info">{notice}</InlineNotice>}
    {!requestedId && <section className="pmo-metrics pmo-metrics-four" aria-label="Filter by approval status">
      {statuses.map(item => <button key={item.value} type="button" className="pmo-metric pmo-metric-filter"
        aria-pressed={filter === item.value} onClick={() => setFilter(filter === item.value ? 'ALL' : item.value)}>
        <span>{item.label}</span><strong>{(loading || error) && reviews.length === 0 ? '—' : (pageInfo ? (pageInfo.counts[item.value] ?? 0) : scoped.filter(review => review.status === item.value).length)}</strong>
      </button>)}
    </section>}
    <section className={requestedId ? 'review-card queue adjacent-queue' : 'review-card queue'}>
      <div className="section-title"><h2>Requests</h2></div>
      <div className="filter-toolbar" role="group" aria-label="Request filters">
        <SmartSelect modelValue={scope} filterLabel="View" ariaLabel="Request scope" options={scopes} onChange={value => setScope(String(value))} />
        <SmartSelect modelValue={filter} filterLabel="Status" ariaLabel="Approval status filter"
          options={[{ value: 'ALL', label: 'All statuses' }, ...statuses.map(item => ({ value: item.value, label: labelKind(item.value) }))]}
          onChange={value => setFilter(String(value))} />
      </div>
      {!loading && (!error || reviews.length > 0) && <FilterSummary chips={chips} count={pageInfo?.filtered ?? visible.length} total={pageInfo?.total ?? reviews.length}
        noun="requests" onRemove={key => key === 'scope' ? setScope('ALL') : setFilter('ALL')}
        onClear={() => { setScope('ALL'); setFilter('ALL'); }} />}
      {loading ? <LoadingState label="Loading review requests…"/>
        : error && reviews.length === 0 ? <div className="empty">Use Refresh queue to try again.</div>
        : visible.length === 0 ? <EmptyState icon="fact_check" title={scope === 'CHECK' && filter === 'ALL' ? 'No requests need your review.'
          : scope === 'MINE' && filter === 'ALL' ? 'You have no requests in this queue.' : 'No requests match this view.'} />
        : <div role="region" aria-label="Approval requests"><ul className="approval-list record-list">
          {visible.map(review => <li key={review.id}><a className="approval-row record-row" aria-current={requestedId === review.id ? 'page' : undefined}
            href={link(base + '/' + encodeURIComponent(review.id) + queueQuery)}>
            <span className="approval-avatar" aria-hidden="true">{review.makerName?.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('') || 'RQ'}</span>
            <span className="approval-record"><strong>{review.summary}</strong>
              <small>{labelKind(review.kind)} · {review.makerName || 'Applicant'} · {review.id.slice(0, 8)}</small>
              {review.approvalDueAt&&<small className={review.approvalOverdue?'approval-overdue':undefined}>{review.approvalOverdue?'SLA overdue':'Review due'} · {timeLabel(review.approvalDueAt)}</small>}
              {review.checkerName && <small>Reviewed by {review.checkerName}</small>}
            </span>
            <span className="record-state" data-state={review.status}>{labelKind(review.status)}</span>
            <span className="approval-open">{reviewable(review) ? 'Review' : 'View request'}</span>
            <Icon name="chevron_right" className="approval-arrow" />
          </a></li>)}
        </ul></div>}
      {!loading&&pageInfo?.nextCursor&&<div className="work-actions"><button type="button" className="pmo-control quiet" disabled={loadingMore} onClick={()=>void loadMore()}>{loadingMore?'Loading more…':'Load more requests'}</button><span role="status">Showing {visible.length} of {pageInfo.filtered} matching requests</span></div>}
    </section>
    {!requestedId && <details className="review-policy"><summary>How approvals work</summary>
      <p>An authorized checker reviews each request independently. Decisions are recorded in the audit history.</p></details>}
    {requestedId && loading && <LoadingState label="Loading request…"/>}
    {requestedId && !loading && !error && !selected && <p role="status">This request is unavailable. <a href={link(base + queueQuery)}>Back to approvals</a></p>}
    {requestedId && selected && <div className="approval-detail-stack">
      <section id="review-detail" className="review-card approval-detail" aria-labelledby="review-title">
        <div className="section-title"><h2 id="review-title">Request details <small>· {selected.id.slice(0, 8)}</small></h2></div>
        {selected.summary !== requestTitle && <p>{selected.summary}</p>}
        {selected.comment && <p className="decision-note"><strong>Checker comment</strong><br />{selected.comment}</p>}
        {selected.proposed?.revisesRequestId && <a className="pmo-control quiet" href={link(base + '/' + encodeURIComponent(selected.proposed.revisesRequestId))}>View original request</a>}
        {revisionPath && <a className="pmo-control primary" href={link(revisionPath + '?revise=' + encodeURIComponent(selected.id))}>Revise and resubmit</a>}
                {selected.revisedByRequestId && <a className="pmo-control quiet" href={link(base+'/'+selected.revisedByRequestId)}>View revised request</a>}
        <div className="approval-record-links">
          {projectId && <a className="pmo-control quiet" href={link('/projects/' + encodeURIComponent(projectId) + '/workspace')}>Open project</a>}
          {role === 'ADMIN' && <a className="pmo-control quiet" href={link('/admin/audit?ref=' + encodeURIComponent(selected.id))}>View audit history</a>}
        </div>
        <p className="approval-participants">Submitted by {selected.makerName || 'Applicant'} · {timeLabel(selected.createdAt)}
          {selected.reviewedAt && <><br />Reviewed by {selected.checkerName || 'Checker'} · {timeLabel(selected.reviewedAt)}</>}</p>
        {details.length > 0 && (current ? <section className="approval-comparison" aria-label="Proposed versus current values">
          <h3>Compare changes</h3><dl>{details.map(([key, value]) => <div key={key}>
            <dt>{fields[key] || labelKind(key.replace(/([a-z])([A-Z])/g, '$1 $2'))}</dt>
            <dd><small>Current approved value</small>{valueLabel(key, current[key])}</dd>
            <dd><small>Proposed value</small>{valueLabel(key, value)}</dd>
          </div>)}</dl>
        </section> : <dl className="review-details">{details.map(([key, value]) => <div key={key}>
          <dt>{fields[key] || labelKind(key.replace(/([a-z])([A-Z])/g, '$1 $2'))}</dt><dd>{valueLabel(key, value)}</dd>
        </div>)}</dl>)}
        {selected.approvalDueAt&&<p className={selected.approvalOverdue?'approval-overdue':'hint'}>{selected.approvalOverdue?'Approval SLA overdue':'Approval due'} · {timeLabel(selected.approvalDueAt)}</p>}
        {selectedKind==='PROJECT_UPDATE'&&selected.proposed&&'workflowConfig' in selected.proposed&&<section aria-label="Proposed workflow configuration"><h3>Proposed workflow configuration</h3>{selected.proposed.workflowConfig?<WorkflowSummary value={selected.proposed.workflowConfig}/>:<p>Restore the default workflow.</p>}<p className="hint">Existing work items and estimate history remain intact.</p></section>}
        {selectedKind === 'PROJECT_CREATE' && selected.proposed?.setup && <section>
          {selected.proposed.setup.team.length>0 && <><h3>Project team</h3><TeamPlan team={selected.proposed.setup.team} hours={selected.proposed.values?.deliveryMethod==='WATERFALL' || selected.proposed.setup.timeline.length>0}/></>}
          {selected.proposed.setup.timeline.length>0 && <TaskPlan items={selected.proposed.setup.timeline} team={selected.proposed.setup.team}/>}
          {selected.proposed.setup.workflowConfig && <><h3>Workflow configuration</h3><WorkflowSummary value={selected.proposed.setup.workflowConfig}/></>}
           {selected.proposed.setup.backlog && selected.proposed.values?.deliveryMethod!=='WATERFALL' && <CharterBacklogReview config={selected.proposed.setup.workflowConfig} approach={normalizePlanningApproach(selected.proposed.values?.planningApproach)} items={selected.proposed.setup.backlog} start={String(selected.proposed.values?.startDate || '')} sprints={selected.proposed.setup.sprints?.map(sprint=>({...sprint,status:'PLANNED'})) ?? charterSprints(selected.proposed.setup.backlog,String(selected.proposed.values?.startDate || ''))}/>}
          <TimelinePreview projectName={String(selected.proposed.values?.name || 'Project schedule')} start={String(selected.proposed.values?.startDate || '').slice(0,10)} end={String(selected.proposed.values?.targetEndDate || '').slice(0,10)} team={selected.proposed.setup.team} method={selected.proposed.values?.deliveryMethod ?? "KANBAN"} items={selected.proposed.setup.timeline}/></section>}
        {selectedKind === 'REPORT_PUBLISH' && (selected.proposed?.snapshot
          ? <PortfolioSnapshot data={selected.proposed.snapshot} title="Frozen executive snapshot" />
          : <p role="alert">The submitted snapshot is unavailable.</p>)}
        {selectedKind === 'REGISTRATION' && <p className="info">Registration details are redacted until account approval. Password hashes are never returned by this API.</p>}
      </section>
      {reviewable(selected) ? <section className="review-card decision" aria-labelledby="decision-title">
        <h2 id="decision-title">Review request</h2><p>Include a reason when returning or rejecting a request.</p>
        <label htmlFor="review-comment">Comment</label>
        <textarea id="review-comment" value={comment} onChange={event => setComment(event.target.value)} rows={3} maxLength={1000}
          placeholder="Reason for rejection / return or review notes" />
        <div className="review-actions">
          <button type="button" className="pmo-control primary" disabled={busy} onClick={() => decide('APPROVED')}>Approve</button>
          <button type="button" className="pmo-control" disabled={busy} onClick={() => decide('RETURNED')}>Return to maker</button>
          <button type="button" className="pmo-control danger" disabled={busy} onClick={() => decide('REJECTED')}>Reject</button>
        </div>
      </section> : selected.makerId && selected.makerId === userId && <p className="approval-guidance">
        You submitted this change. Another authorized checker must review it.</p>}
    </div>}
  </main>;
}
