import { InlineNotice, LoadingState } from '../../../components/Feedback';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import { EmptyState } from '../../../components/EmptyState';
import { ModuleTabs } from '../ModuleTabs';
import { ModuleFrame } from '../ModuleFrame';
import { usePortalLink, usePortalProfile } from '../../../App';
import { Icon } from '../../../components/Icon';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../api/axiosConfig';
import { FilterSummary } from '../../../components/FilterSummary';
import { SmartDatePicker } from '../../../components/SmartDatePicker';
import { Table, pixel, proportional, useTableSortable, type TableColumn, type TableSortState } from '@astryxdesign/core/Table';
import {
  PmoAstryxProvider, PmoAstryxButton, PmoAstryxTextInput, PmoAstryxSelector, PmoAstryxDialog,
} from '../../../components/astryx/PmoAstryx';
import './ProjectWorkspace.css';

const liveMode = import.meta.env.VITE_USE_LIVE_API === 'true';
const selectionKey = 'pmo-selected-project';
const healthOptions = [
  { value: '', label: 'All health statuses' }, { value: 'GREEN', label: 'On track' },
  { value: 'AMBER', label: 'At risk' }, { value: 'RED', label: 'Critical' },
];
type Project = { id: string; name: string; client?: string; description?: string; health: string; status: string; targetEndDate?: string; _count?: { tasks?: number } };
interface Task { id: string; title: string; status: string; dueDate?: string }
interface ProjectRequest {
  id: string; kind: string; makerId: string; status: string; summary: string; updatedAt?: string; createdAt?: string;
  proposed?: { values?: { name?: string } };
}
const projectStatuses = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
const projectHealthOptions = ['UNKNOWN', 'GREEN', 'AMBER', 'RED'];
const taskStatuses = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE'];
const projectPageSize = 10;
const projectNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const requestDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function formatLabel(value: string) {
  return String(value).toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}
const displayOptions = (values: string[]) => values.map(value => ({ value, label: formatLabel(value) }));
const projectPath = (id: string) => '/projects/' + encodeURIComponent(id) + '/workspace';

function describe(failure: unknown) {
  const message = isAxiosError<{ message?: string | string[] }>(failure) ? failure.response?.data?.message : undefined;
  return (Array.isArray(message) ? message.join(', ') : message) ||
    (failure instanceof Error ? failure.message : 'The operation failed.');
}

// The data router loads this directory and its styles before committing navigation.
export function ProjectWorkspaceRoute() {
  const link = usePortalLink();
  return <ModuleFrame module="projects"><ProjectWorkspace link={link} /></ModuleFrame>;
}

export function ProjectWorkspace({ link }: { link: (path: string) => string }) {
  const { permissions } = usePortalProfile();
  const can = (key: string) => permissions?.includes(key) ?? true;
  const [projects, setProjects] = useState<Project[]>([]);
  const [requests, setRequests] = useState<ProjectRequest[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedId, setSelectedId] = useState(() => sessionStorage.getItem(selectionKey) || '');
  const [status, setStatus] = useState('PLANNING');
  const [health, setHealth] = useState('UNKNOWN');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const [quickViewOpen, setQuickViewOpen] = useState(false);
  const [loading, setLoading] = useState(liveMode);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [requestsLoading, setRequestsLoading] = useState(liveMode);
  const [requestsError, setRequestsError] = useState(false);
  const [requestRevision, refreshRequests] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<TableSortState<'name'>>([]);
  const updating = useRef(false);
  const selected = projects.find(project => project.id === selectedId);
  const disabled = !liveMode || busy;
  const taskTitleError = taskTitle.length > 0 && taskTitle.trim().length < 2
    ? 'Enter at least two characters for the task name.' : undefined;
  const term = query.trim();
  const filterLabel = healthOptions.find(option => option.value === healthFilter)?.label;
  const visible = projects.filter(project => (!healthFilter || project.health === healthFilter) &&
    [project.name, project.client].some(value => (value || '').toLowerCase().includes(term.toLowerCase())));
  const activeSort = sort[0];
  const ordered = activeSort ? [...visible].sort((left, right) => {
    const direction = activeSort.direction === 'ascending' ? 1 : -1;
    return direction * (projectNameOrder.compare(left.name, right.name) || left.id.localeCompare(right.id));
  }) : visible;
  const pageCount = Math.max(1, Math.ceil(visible.length / projectPageSize));
  const activePage = Math.min(page, pageCount);
  const pageStart = (activePage - 1) * projectPageSize;
  const pageProjects = ordered.slice(pageStart, pageStart + projectPageSize);
  const sortPlugin = useTableSortable<Project, 'name'>({
    sort,
    onSortChange: next => { setSort(next); setPage(1); },
  });

  function changeQuery(value: string) { setQuery(value); setPage(1); }
  function changeHealthFilter(value: string) { setHealthFilter(value); setPage(1); }
  function clearFilters() { setQuery(''); setHealthFilter(''); setPage(1); }

  const chips = [
    ...(term ? [{ key: 'name', label: 'Search', value: term }] : []),
    ...(healthFilter && filterLabel ? [{ key: 'health', label: 'Health', value: filterLabel }] : []),
  ];
  const progress = tasks.length ? Math.round(tasks.filter(task => task.status === 'DONE').length / tasks.length * 100) : 0;

  useEffect(() => {
    if (!liveMode) return;
    const controller = new AbortController();
    const { signal } = controller;
    void api.get<{ data: Project[] }>('/projects', { signal }).then(({ data }) => {
      if (signal.aborted) return;
      setProjects(data.data);
      setSelectedId(current => data.data.some(item => item.id === current) ? current : data.data[0]?.id ?? '');
    }).catch(failure => { if (!signal.aborted) setError(describe(failure)); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!liveMode) return;
    const controller = new AbortController();
    const { signal } = controller;
    setRequestsLoading(true);
    setRequestsError(false);
    void api.get<{ data: ProjectRequest[] }>('/reviews', { params: { module: 'projects' }, signal }).then(({ data }) => {
      if (signal.aborted) return;
      const userId = JSON.parse(localStorage.getItem('user') || '{}').id;
      setRequests(data.data.filter(request => request.kind === 'PROJECT_CREATE' && request.makerId === userId));
    }).catch(() => { if (!signal.aborted) setRequestsError(true); })
      .finally(() => { if (!signal.aborted) setRequestsLoading(false); });
    return () => controller.abort();
  }, [requestRevision]);

  useEffect(() => {
    if (loading) return;
    if (selectedId) sessionStorage.setItem(selectionKey, selectedId);
    else sessionStorage.removeItem(selectionKey);
  }, [loading, selectedId]);

  useEffect(() => {
    setStatus(selected?.status || 'PLANNING');
    setHealth(selected?.health || 'UNKNOWN');
    setTasks([]);
    if (!selected) {
      setTasksLoading(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setTasksLoading(true);
    void api.get<{ data: Task[] }>('/projects/' + encodeURIComponent(selected.id) + '/tasks', { signal }).then(({ data }) => {
      if (!signal.aborted) setTasks(data.data);
    }).catch(failure => { if (!signal.aborted) setError(describe(failure)); })
      .finally(() => { if (!signal.aborted) setTasksLoading(false); });
    return () => controller.abort();
  }, [selected]);

  async function propose(endpoint: string, data: object, message: string) {
    if (!liveMode || !selectedId || updating.current) return false;
    updating.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api.post(endpoint, { projectId: selectedId, ...data });
      setSuccess(message);
      return true;
    } catch (failure) {
      setError(describe(failure));
      return false;
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected) void propose('/reviews/projects', { status, health, summary: 'Review delivery status for ' + selected.name },
      'Project change submitted for independent approval. It will not affect reports until approved.');
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = taskTitle.trim();
    if (title.length < 2) return;
    if (await propose('/reviews/operations', {
      kind: 'TASK_CREATE', summary: 'Create task ' + title,
      values: { title, ...(taskDue ? { dueDate: new Date(taskDue + 'T12:00:00').toISOString() } : {}) },
    }, 'Task proposal submitted for independent approval.')) {
      setTaskTitle('');
      setTaskDue('');
      setComposeOpen(false);
    }
  }

  // Keep cells readable; Table owns the named scroll viewport on narrow screens.
  const columns: TableColumn<Project>[] = [
    {
      key: 'name', header: 'Project', sortable: true, width: proportional(1, { minWidth: 248 }),
      renderCell: item => <div className="project-directory-identity">
        <a href={link(projectPath(item.id))} aria-label={item.name}
          data-testid={'project-workspace-link-' + item.id}>{item.name}</a>
        {item.client && <span>{item.client}</span>}
        <span>Status: {formatLabel(item.status)}</span>
      </div>,
    },
    {
      key: 'health', header: 'Health', width: pixel(120),
      renderCell: item => <span className="record-state" data-state={item.health}>
        {healthOptions.find(option => option.value === item.health && item.health)?.label ?? formatLabel(item.health || 'UNKNOWN')}
      </span>,
    },
    {
      key: 'targetEndDate', header: 'Target date', width: pixel(136),
      renderCell: item => item.targetEndDate
        ? <time dateTime={item.targetEndDate}>{requestDate.format(new Date(item.targetEndDate))}</time>
        : 'Not set',
    },
    {
      key: 'tasks', header: 'Work items', align: 'end', width: pixel(104),
      renderCell: item => <span className="project-directory-number">{item._count?.tasks ?? 0}</span>,
    },
    {
      key: 'actions', header: 'Actions', width: pixel(128),
      renderCell: item => <PmoAstryxButton label="Quick view" variant="tertiary"
        aria-label={'Quick view ' + item.name} aria-haspopup="dialog"
        aria-expanded={quickViewOpen && item.id === selectedId}
        aria-controls={quickViewOpen && item.id === selectedId ? 'project-quick-details' : undefined}
        data-testid={'project-quick-view-' + item.id} disabled={busy}
        onClick={() => { setSelectedId(item.id); setQuickViewOpen(true); }} />,
    },
  ];

  return (
    <PmoAstryxProvider>
    <main className="workspace operational-page project-delivery">
      <header className="workspace-header operational-heading">
        <div><h1>Project Delivery</h1></div>
        {can('projects.create') && <a href={link('/projects/new')} className="create-project-action"><Icon name="add" />Create project</a>}
      </header>
      <ModuleTabs />
      {!liveMode && <InlineNotice tone="info">Connect your local API and set VITE_USE_LIVE_API=true to use the persistent workspace.</InlineNotice>}
      {error && !quickViewOpen && <InlineNotice tone="danger">{error}</InlineNotice>}
      {success && !quickViewOpen && <InlineNotice tone="success">{success}</InlineNotice>}
      <section className="delivery-snapshot pmo-metrics pmo-metrics-four" aria-label="Project delivery summary">
        {[
          {label:'Projects',value:projects.length,icon:'folder',tone:'blue'},
          {label:'On track',value:projects.filter(p=>p.health==='GREEN').length,icon:'task_alt',tone:'green'},
          {label:'At risk or critical',value:projects.filter(p=>['AMBER','RED'].includes(p.health)).length,icon:'flag',tone:'amber'},
          {label:'Work items',value:projects.reduce((n,p)=>n+(p._count?.tasks ?? 0),0),icon:'assignment_ind',tone:'violet'},
        ].map(metric=><article key={metric.label} className="pmo-metric" data-tone={metric.tone}>
          <small className="pmo-metric-label"><Icon name={metric.icon} purpose="status"/>{metric.label}</small>
          <strong>{loading || error ? '—' : metric.value}</strong></article>)}
      </section>
      <div className="project-overview"><section className="workspace-card project-list">
        <div className="delivery-toolbar">
          <h2>Active projects</h2>
          <div className="project-directory-tools" role="group" aria-label="Project filters">
            <div className="project-directory-search">
              <PmoAstryxTextInput label="Search projects" isLabelHidden value={query}
                onChange={changeQuery} placeholder="Project or client" type="search" />
            </div>
            {!loading && projects.length > 0 && <div className="project-directory-filters">
              <PmoAstryxSelector id="project-health-filter" label="Project health filter" isLabelHidden
                value={healthFilter} options={healthOptions} onChange={changeHealthFilter} />
            </div>}
          </div>
        </div>
        {loading ? <LoadingState label="Loading projects…" />
          : projects.length === 0 ? !error && <EmptyState icon="folder_open" title="No active projects yet" description="Projects appear here after approval. Open an approved project to manage its work items and milestones.">
            {can('projects.create') && <a className="pmo-control primary" href={link('/projects/new')}>Create project</a>}
            <a className="pmo-control quiet" href={link('/projects/approvals')}>View approvals</a>
          </EmptyState> : <>
            <FilterSummary chips={chips} count={visible.length} total={projects.length} noun="projects"
              onRemove={key => key === 'name' ? changeQuery('') : changeHealthFilter('')}
              onClear={clearFilters} />
            {visible.length === 0 ? <EmptyState icon="search" title="No matching projects" description="Try another project name, client, or health status.">
              <PmoAstryxButton label="Clear filters" variant="tertiary" onClick={clearFilters} />
            </EmptyState> : <>
              <div className="project-directory-table" data-testid="project-directory-table">
                <Table aria-label="Active projects" data={pageProjects} columns={columns} idKey="id"
                  rowIndexStart={pageStart + 1} rowCount={visible.length}
                  plugins={{ sort: sortPlugin }} density="balanced" textOverflow="wrap" hasHover />
              </div>
              {visible.length > projectPageSize && <nav className="project-directory-pagination" aria-label="Project pages">
                <p role="status">Showing {pageStart + 1}–{Math.min(pageStart + projectPageSize, visible.length)} of {visible.length} projects</p>
                <div className="project-directory-page-actions">
                  <PmoAstryxButton label="Previous projects" disabled={activePage === 1}
                    onClick={() => setPage(activePage - 1)} />
                  <span>Page {activePage} of {pageCount}</span>
                  <PmoAstryxButton label="Next projects" disabled={activePage === pageCount}
                    onClick={() => setPage(activePage + 1)} />
                </div>
              </nav>}
            </>}
          </>}
      </section></div>
      {selected && <PmoAstryxDialog open={quickViewOpen} title={selected.name}
        description={selected.description || 'Project delivery and milestone tracking.'}
        error={error} busy={busy} onClose={() => { if (!busy && !composeOpen) setQuickViewOpen(false); }}
        footer={<PmoAstryxButton label="Close quick view" disabled={busy || composeOpen}
          onClick={() => setQuickViewOpen(false)} />}>
        <div id="project-quick-details" className="project-quick-content">
          <a className="project-quick-workspace-link" href={link(projectPath(selected.id))}>Open project workspace <Icon name="arrow_forward" /></a>
          {success && <InlineNotice tone="success">{success}</InlineNotice>}
          {can('projects.update') && <form className="detail-settings" onSubmit={saveProject} aria-busy={busy}>
            <PmoAstryxSelector id="project-status" label="Status" value={status}
              disabled={disabled} options={displayOptions(projectStatuses)} onChange={setStatus} />
            <PmoAstryxSelector id="project-health" label="Health" value={health}
              disabled={disabled} options={displayOptions(projectHealthOptions)} onChange={setHealth} />
            <PmoAstryxButton type="submit" variant="primary" label="Submit for check" disabled={disabled} loading={busy} />
          </form>}
          <div className="task-header"><h3>Delivery tasks</h3><span>{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'} · {progress}% complete</span></div>
          <div className="progress-track" aria-label={progress + '% of tasks completed'} role="progressbar"
            aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-fill" style={{ width: progress + '%' }} />
          </div>
          <div className="project-task-action">
            <PmoAstryxButton label="Add delivery task" disabled={!can('tasks.create') || busy}
              aria-haspopup="dialog" aria-expanded={composeOpen} onClick={() => setComposeOpen(true)} />
          </div>
          {tasksLoading ? <LoadingState label="Loading delivery tasks…" /> : <ul className="tasks">
            {tasks.map(task => <li key={task.id}>
              <div className="task-details"><strong>{task.title}</strong>
                <small>{task.dueDate ? 'Due ' + new Date(task.dueDate).toLocaleDateString() : 'No due date'}</small></div>
              <PmoAstryxSelector id={'task-status-' + task.id} label="Status" value={task.status}
                disabled={disabled || !can('tasks.update')} options={displayOptions(taskStatuses)}
                onChange={value => { void propose('/reviews/operations', {
                  kind: 'TASK_UPDATE', targetId: task.id, summary: 'Update task status for ' + task.title, values: { status: value },
                }, 'Task change submitted for independent approval.'); }} />
            </li>)}
            {tasks.length === 0 && <li className="task-empty">No tasks logged yet. Add a delivery task to measure progress.</li>}
          </ul>}
        </div>
      </PmoAstryxDialog>}
      {selected && <PmoAstryxDialog open={composeOpen && can('tasks.create')} title="New delivery task"
        error={error} busy={busy} onClose={() => { if (!busy) setComposeOpen(false); }}>
        <form className="project-task-compose" onSubmit={createTask} aria-busy={busy}>
          <PmoAstryxTextInput id="task-title" label="New task" value={taskTitle} onChange={setTaskTitle}
            placeholder="Task or deliverable name" minLength={2} maxLength={200} required disabled={disabled} error={taskTitleError} />
          <div className="project-task-due">
            <label htmlFor="task-due">Due date (optional)</label>
            <SmartDatePicker id="task-due" modelValue={taskDue} ariaLabel="Due date (optional)" disabled={disabled} onChange={setTaskDue} />
          </div>
          <PmoAstryxButton type="submit" variant="primary" label="Submit task" disabled={disabled || taskTitle.trim().length < 2} loading={busy} />
        </form>
      </PmoAstryxDialog>}
      {liveMode && <section className="workspace-card requests" aria-labelledby="my-project-requests">
        <h2 id="my-project-requests">My project requests</h2>
        {requestsLoading ? <LoadingState label="Loading your requests…" />
          : requestsError ? <InlineNotice tone="danger" action={<PmoAstryxButton label="Retry" onClick={() => refreshRequests(value => value + 1)} />}>Could not load requests.</InlineNotice>
          : requests.length === 0 ? <p>You have no project creation requests.</p>
          : <ul>{requests.map(item => {
            const updated = item.updatedAt || item.createdAt;
            return <li key={item.id}><a className="request-row" href={link('/projects/approvals/' + encodeURIComponent(item.id))}>
              <Icon name="description" className="record-icon" />
              <strong>{item.proposed?.values?.name || item.summary}</strong>
              <span className="record-state" data-state={item.status}>{item.status === 'PENDING' ? 'Pending review' : formatLabel(item.status)}</span>
              {updated && <time dateTime={updated}>Updated {requestDate.format(new Date(updated))}</time>}
              <Icon name="chevron_right" className="row-arrow" />
            </a></li>;
          })}</ul>}
      </section>}
    </main>
    </PmoAstryxProvider>
  );
}
