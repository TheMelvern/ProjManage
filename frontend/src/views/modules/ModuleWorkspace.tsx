import { ModuleFrame, modulePaths } from './ModuleFrame';
import type { ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { usePortalLink, usePortalProfile } from '../../App';
import { ReviewCenter, type ReviewModule } from './administration/ReviewCenter';
import { Parameters } from './administration/Parameters';
import { UserAdmin } from './administration/UserAdmin';
import { AuditLog } from './administration/AuditLog';
import { LeaveTracker } from './people/LeaveTracker';
import { TeamAvailability } from './people/TeamAvailability';
import { ClaimsWorkspace } from './people/ClaimsWorkspace';
import { RaidWorkspace } from './projects/RaidWorkspace';
import { TimesheetWorkspace } from './projects/TimesheetWorkspace';
import { ReportsView } from './projects/reports/ReportsView';


export function ModuleWorkspace({ module }: { module: ReviewModule }) {
  const link = usePortalLink();
  const { role, id: userId } = usePortalProfile();
  const { pathname, search } = useLocation();
  const { requestId } = useParams();
  const navigate = useNavigate();
  const query = new URLSearchParams(search);
  const isAdmin = role === 'ADMIN';
  const approval = pathname.split('/').includes('approvals');
  const section = approval ? 'approvals' : module === 'leave' && pathname === '/leave/team' ? 'calendar' : 'overview';
  const home = modulePaths[module] || '/' + module;
  const base = home + '/approvals';


  function changeProject(projectId: string) {
    if (projectId) query.set('projectId', projectId);
    else query.delete('projectId');
    query.delete('create');
    const next = query.toString();
    void navigate(pathname + (next ? '?' + next : ''), { replace: true, preventScrollReset: true });
  }

  let content: ReactNode;
  if (approval) {
    content = <ReviewCenter key={module} module={module} base={base} requestedId={requestId} scopeQuery={query.get('scope') ?? undefined} statusQuery={query.get('status') ?? undefined} projectContext={query.get('projectId') ?? undefined}
      userId={userId} role={role} link={link} onReviewed={filters => { void navigate(base + filters, { replace: true }); }} />;
  } else if (modulePaths[module]) {
    content = module === 'users' ? <UserAdmin /> : module === 'audit' ? <AuditLog reference={query.get('ref') ?? undefined} /> : <Parameters key={module} hr={module === 'hr'} />;
  } else if (module === 'leave') {
    content = section === 'calendar' ? <TeamAvailability /> : <LeaveTracker request={query.get('request') ?? undefined}
      revise={query.get('revise') ?? undefined} isAdmin={isAdmin} link={link} />;
  } else if (module === 'claims') {
    content = <ClaimsWorkspace request={query.get('request') ?? undefined} link={link} clearRequest={() => {
      if (!query.has('request')) return;
      query.delete('request');
      const next = query.toString();
      void navigate(pathname + (next ? '?' + next : ''), { replace: true });
    }} />;
  } else if (module === 'raid') {
    content = <RaidWorkspace requestedProject={query.get('projectId') ?? undefined} onProjectChange={changeProject} link={link} />;
  } else if (module === 'timesheets') {
    content = <TimesheetWorkspace requestedProject={query.get('projectId') ?? undefined} create={query.get('create') === '1'} onProjectChange={changeProject} link={link} />;
  } else {
    content = <ReportsView link={link} />;
  }

  return <ModuleFrame module={module}>{content}</ModuleFrame>;
}
