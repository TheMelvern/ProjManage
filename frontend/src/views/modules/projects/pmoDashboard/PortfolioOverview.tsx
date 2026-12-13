import { InlineNotice, LoadingState } from '../../../../components/Feedback';
import { EmptyState } from '../../../../components/EmptyState';
import { Icon } from '../../../../components/Icon';
import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import api from '../../../../api/axiosConfig';
import './PortfolioOverview.css';

const liveMode = import.meta.env.VITE_USE_LIVE_API === 'true';
const healthOptions = [
  { label: 'Active projects', tone: 'blue', health: '' },
  { label: 'On track', tone: 'green', health: 'GREEN' },
  { label: 'At risk', tone: 'amber', health: 'AMBER' },
  { label: 'Critical', tone: 'red', health: 'RED' },
];
interface Project {
  id: string;
  name: string;
  client?: string;
  health: string;
  progressPercent: number;
  overdueTasks: number;
  openRisks?: number;
  highRisks: number;
  escalatedRisks?:number;
  openIssues: number;
}
interface Portfolio {
  generatedAt?: string;
  riskEscalationThreshold?:string;
  summary?: { activeProjects?: number };
  projects?: Project[];
}
function healthLabel(health: string) {
  return healthOptions.find(item => item.health === health && health)?.label ?? 'Unrated';
}
function projectLink(id: string) {
  return '/projects/' + encodeURIComponent(id) + '/workspace';
}
function rankPriorities(projects: Project[],threshold='HIGH') {
  const risks=(project:Project)=>project.escalatedRisks??project.highRisks;
  const label=threshold==='HIGH'?'high-severity risk':'escalated risk';
  const ranked = projects
    .filter(project => project.overdueTasks > 0 || risks(project) > 0 ||
      project.openIssues > 0 || ['AMBER', 'RED'].includes(project.health))
    .map(project => ({
      id: project.id,
      health: project.health,
      order: project.health === 'RED' || risks(project) > 0 ? 0 :
        project.overdueTasks > 0 || project.openIssues > 0 ? 1 : 2,
      title: risks(project) > 0
        ? 'Mitigate ' + risks(project) + ' ' + label + (risks(project) === 1 ? '' : 's')
        : project.overdueTasks > 0
          ? 'Resolve ' + project.overdueTasks + ' overdue task' + (project.overdueTasks === 1 ? '' : 's')
          : project.openIssues > 0
            ? 'Resolve ' + project.openIssues + ' open issue' + (project.openIssues === 1 ? '' : 's')
            : 'Review project health',
      subtitle: project.name,
      overdue: !risks(project) && project.overdueTasks > 0
    }))
    .sort((a, b) => a.order - b.order);
  return ranked.slice(0, 4);
}

export function PortfolioOverview({ canCreateProject, link }: { canCreateProject: boolean; link: (path: string) => string }) {
  const [report, setReport] = useState<Portfolio | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(liveMode);
  const [error, setError] = useState('');
  const [healthFilter, setHealthFilter] = useState('');
  const projects = report?.projects ?? [];
  const visibleProjects = healthFilter ? projects.filter(project => project.health === healthFilter) : projects;
  const priorities = rankPriorities(projects,report?.riskEscalationThreshold);
  const generatedAt = report?.generatedAt;
  const date = generatedAt ? new Date(generatedAt) : undefined;
  const updated = date && new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);

  useEffect(() => {
    if (!liveMode) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError('');
    void api.get<{ data: Portfolio }>('/reports/portfolio', { signal }).then(({ data }) => {
      if (!signal.aborted) setReport(data.data);
    }).catch(failure => {
      if (signal.aborted) return;
      const message = isAxiosError<{ message?: string }>(failure) ? failure.response?.data?.message : undefined;
      setError(message || 'Unable to retrieve portfolio data. Check your session and API.');
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  return (
    <main className="portfolio-page">
      <header className="portfolio-header">
        <div><h1>Portfolio Overview</h1><p>Project health, delivery progress and executive priorities.</p></div>
        <div className="header-actions">
          {date && <time className="portfolio-date" dateTime={generatedAt} title={date.toLocaleString()}>Updated {updated}</time>}
          <button type="button" className="pmo-control quiet" disabled={loading} onClick={() => setRevision(current => current + 1)}>
            <Icon name="refresh" />Refresh
          </button>
        </div>
      </header>
      {!liveMode ? <InlineNotice tone="info">Connect your local API and enable VITE_USE_LIVE_API=true to see real portfolio data.</InlineNotice>
        : loading ? <LoadingState label={report ? 'Refreshing portfolio…' : 'Loading portfolio metrics…'} />
        : error && <InlineNotice tone="danger">{error} {report && 'Showing the last available portfolio.'}</InlineNotice>}
      {report && (projects.length === 0 ? <EmptyState icon="folder_open" title="No active projects yet" description="Approved projects appear here with delivery health and progress.">
          {canCreateProject && <a className="pmo-control primary" href={link('/projects/new')}>Create project</a>}
            <a className={canCreateProject ? 'pmo-control quiet' : 'pmo-control primary'} href={link('/projects')}>View projects and requests</a>
        </EmptyState> : <>
        {priorities.length > 0 && <section className="portfolio-panel portfolio-attention">
          <div className="panel-heading"><h2>Needs attention</h2><p>Highest-priority items across your portfolio</p></div>
          <ol className="priority-list">{priorities.map(item => <li key={item.id}>
            <a className="portfolio-priority-link" href={link(projectLink(item.id) + (item.overdue ? '?view=backlog&work=overdue' : ''))}>
              <span className="record-state" data-state={item.health}>{healthLabel(item.health)}</span>
              <strong>{item.title}</strong><small>{item.subtitle}</small>
            </a>
          </li>)}</ol>
        </section>}
        <section className="pmo-metrics pmo-metrics-four" aria-label="Portfolio metrics">
          {healthOptions.map(item => <button key={item.label} className="pmo-metric pmo-metric-filter" type="button"
            aria-pressed={healthFilter === item.health} onClick={() => setHealthFilter(healthFilter === item.health ? '' : item.health)}>
            <span>{item.label}</span>
            <strong data-tone={item.tone}>{item.health ? projects.filter(project => project.health === item.health).length : report.summary?.activeProjects ?? '—'}</strong>
            <small>{item.health ? 'Of ' + projects.length + (projects.length === 1 ? ' project' : ' projects') : 'All project health statuses'}</small>
          </button>)}
        </section>
        <section className="portfolio-panel portfolio-health">
          <div className="panel-heading"><h2>Portfolio health</h2><p>{healthFilter
            ? visibleProjects.length + ' of ' + projects.length + ' projects · ' + healthLabel(healthFilter)
            : 'Open a project to inspect delivery health and outstanding work.'}</p></div>
          <div className="portfolio-table-wrap pmo-table-region" tabIndex={0} role="region" aria-label="Portfolio health table">
            <table className="pmo-data-table">
              <thead><tr>{['Project', 'Health', 'Progress', 'Overdue', 'Open risks'].map(column => <th key={column} scope="col" className={['Progress','Overdue','Open risks'].includes(column)?'pmo-data-numeric':undefined}>{column}</th>)}</tr></thead>
              <tbody>{visibleProjects.map(project => <tr key={project.id}>
                <td><a className="queue-record" href={link(projectLink(project.id))}>{project.name}</a>{project.client && <small>{project.client}</small>}</td>
                <td><span className="record-state" data-state={project.health}>{healthLabel(project.health)}</span></td>
                <td className="pmo-data-numeric"><div className="portfolio-progress"><progress value={project.progressPercent} max={100} aria-label={'Progress for ' + project.name} /><span>{project.progressPercent}%</span></div></td>
                <td className="pmo-data-numeric">{project.overdueTasks}</td><td className="pmo-data-numeric">{project.openRisks ?? 0}</td>
              </tr>)}
                {visibleProjects.length === 0 && <tr><td colSpan={5} className="empty-cell">No projects match this status.</td></tr>}
              </tbody>
            </table>
          </div>
          <a className="panel-link pmo-control quiet" href={link('/reports')}>View executive reports</a>
        </section>
      </>)}
    </main>
  );
}
