import { InlineNotice, LoadingState } from '../../components/Feedback';
import { useEffect, useState } from 'react';
import api from '../../api/axiosConfig';
import { useWorkRequests } from './useWorkRequests';
import { reviewPath } from '../../utils/reviewNavigation';
import { Icon } from '../../components/Icon';
import { allowedWorkplaceGroups } from '../../workplaceNavigation';
import './WorkplaceHome.css';

const shortcutLabels = new Map([
  ['/portfolio', 'Portfolio'],
  ['/projects', 'Projects'],
  ['/timesheets', 'Timesheets'],
  ['/leave', 'Leave'],
]);

interface Props {
  role?: string;
  userId?: string;
  permissions?: string[];
  link: (path: string) => string;
}

export function WorkplaceHome({ role, userId, permissions, link }: Props) {
  const work = useWorkRequests(userId);
  const nextItems = [...work.returned, ...work.checking].slice(0, 4);
  const [projects, setProjects] = useState<{ id: string; name: string; health: string }[] | null>(null);
  const canSeePortfolio = Boolean(permissions?.some(key => key === 'portfolio.view' || key === 'reports.view'));
  useEffect(() => {
    if (!userId || !canSeePortfolio) { setProjects(null); return; }
    const controller = new AbortController();
    void api.get<{ data: { projects: typeof projects } }>('/reports/portfolio', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setProjects(data.data.projects); })
      .catch(() => { /* Requests and navigation remain available while portfolio data is unavailable. */ });
    return () => controller.abort();
  }, [userId, canSeePortfolio]);
  const atRisk = projects?.filter(project => ['AMBER', 'RED'].includes(project.health)).slice(0, 3) ?? [];
  const groups = allowedWorkplaceGroups(role, permissions);
  const shortcuts = groups.flatMap(group => group.items).flatMap(item => {
    const label = shortcutLabels.get(item.to);
    return label ? [{ ...item, label }] : [];
  });
  shortcuts.push({ to: '/notifications', label: 'Notifications', icon: 'notifications' });

  return (
    <main className="workplace-home">
      <header className="workplace-intro">
        <div><h1>Workplace</h1><p>Projects, people and approvals in one place.</p></div>
        <a className="pmo-control quiet" href={link('/demo')}>Explore sample workflow</a>
      </header>

      <section className="workplace-attention" aria-labelledby="workplace-attention">
        <header><h2 id="workplace-attention">Needs attention</h2><a className="pmo-control quiet" href={link('/my-work')}>My work</a></header>
        {work.loading ? <LoadingState label="Loading your requests…" /> : work.error
          ? <InlineNotice tone="danger" action={<button type="button" className="pmo-control quiet" onClick={work.refresh}>Retry</button>}>Could not load your requests.</InlineNotice>
          : nextItems.length === 0 ? <p>No requests need your attention.</p>
          : <ul>{nextItems.map(item => <li key={item.id}>
            <a href={link(reviewPath(item) + '?scope=' + (item.canDecide ? 'CHECK' : 'MINE'))}>
              <strong>{item.summary}</strong><span>{item.canDecide ? 'Review' : 'Returned'}</span>
            </a>
          </li>)}</ul>}
      </section>

      {atRisk.length > 0 && <section className="workplace-attention" aria-label="Projects to watch">
        <header><h2>Projects to watch</h2><a className="pmo-control quiet" href={link(permissions?.includes('portfolio.view') ? '/portfolio' : '/reports')}>Portfolio</a></header>
        <ul>{atRisk.map(project => <li key={project.id}><a href={link(permissions?.includes('projects.view') ? '/projects/' + encodeURIComponent(project.id) + '/workspace' : permissions?.includes('reports.view') ? '/reports/detail?projectId=' + encodeURIComponent(project.id) : '/portfolio')}>
          <strong>{project.name}</strong><span>{project.health === 'RED' ? 'Critical' : 'At risk'}</span>
        </a></li>)}</ul>
      </section>}
      <nav className="destination-shelf" aria-label="Workspace shortcuts">
        {shortcuts.map(item => (
          <a key={item.to} href={link(item.to)}>
            <Icon name={item.icon} purpose="shortcut" className="destination-icon" />
            <span>{item.label}</span>
          </a>
        ))}
      </nav>

      {role === 'ADMIN' && (
        <details className="workplace-setup">
          <summary>Set up your workspace</summary>
          <ol>
            <li><a href={link('/admin/users')}>Review users and checker access</a></li>
            {permissions?.includes('projects.create') && <li><a href={link('/projects/new')}>{projects?.length ? 'Create another project' : 'Submit your first project'}</a>{Boolean(projects?.length) && <span> · First project approved</span>}</li>}
            <li><a href={link('/projects/approvals')}>Track independent approval</a></li>
          </ol>
        </details>
      )}

      <section className="workplace-section" aria-labelledby="workspace-areas">
        <h2 id="workspace-areas">Explore your workspace</h2>
        <div className="area-grid">
          {groups.map(group => (
            <section key={group.title} className={group.title === 'Delivery' ? 'area-card area-card-main' : 'area-card'}>
              <div className="area-intro">
                <Icon name={group.icon} purpose="shortcut" className="destination-icon" />
                <h3>{group.title}</h3>
                <p>{group.description}</p>
              </div>
              <ul className="area-links">
                {group.items.map(item => (
                  <li key={item.to}>
                    <a href={link(item.to)}>
                      <span>{item.label}</span>
                      <Icon name="chevron_right" purpose="disclosure" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section className="area-card inbox-card">
            <div className="area-intro">
              <Icon name="notifications" purpose="shortcut" className="destination-icon" />
              <h3>Notification inbox</h3>
              <p>Check approval requests and decisions addressed to you.</p>
            </div>
            <a className="pmo-control quiet" href={link('/notifications')}>Open notification inbox</a>
          </section>
        </div>
      </section>
    </main>
  );
}
