import './styles/shared/layers.css';
import '@astryxdesign/core/reset.css';
import api from './api/axiosConfig';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  createHashRouter, Navigate, Outlet, useBlocker, useLocation, useNavigate, useParams,
} from 'react-router';
import { RouterProvider } from 'react-router/dom';
import './styles/shared/tailwind.css';
import './styles/shared/tokens.css';
import './styles/shared/themes.css';
import './styles/shared/app.css';
import './styles/shared/typography.css';
import './styles/shared/adaptive-premium.css';
import './styles/shared/product-design.css';
import './styles/shared/workplace-layout.css';
import './styles/shared/field-controls.css';
import './styles/shared/auth-layout.css';
import './styles/shared/feedback.css';
import './styles/shared/overlays.css';
import './styles/shared/data-tables.css';
import { App, usePortalLink, usePortalProfile } from './App';
import { initializeAppearance } from './utils/appearance';
import { ModuleWorkspace } from './views/modules/ModuleWorkspace';
import { Login } from './views/modules/authentication/Login';
import { Signup } from './views/modules/authentication/Signup';
import { AccountAccess, type Mode } from './views/modules/authentication/AccountAccess';
import { DetailWorkspace, type DetailArea } from './views/modules/projects/DetailWorkspace';
import { ProjectCreate } from './views/modules/projects/ProjectCreate';
import { ProjectHub } from './views/modules/projects/ProjectHub';
import { NotificationCenter } from './views/modules/administration/NotificationCenter';
import { PortfolioOverview } from './views/modules/projects/pmoDashboard/PortfolioOverview';
import { MyWork } from './views/modules/MyWork';
import { DemoJourney } from './views/modules/DemoJourney';
import { WorkplaceHome } from './views/modules/WorkplaceHome';
import { DesignSystem } from './views/modules/administration/DesignSystem';
import { SystemErrorBoundary } from './components/SystemErrorBoundary';

function PublicLayout() {
  if (localStorage.getItem('access_token')) return <Navigate to="/portfolio" replace />;
  return <div className="app-shell-login"><Outlet /></div>;
}

function LoginRoute() {
  const link = usePortalLink();
  const navigate = useNavigate();
  return <Login link={link} afterSignIn={() => { void navigate('/portfolio', { replace: true }); }} />;
}

function SignupRoute() {
  return <Signup link={usePortalLink()} />;
}

function LegacyApproval() {
  const {requestId} = useParams();
  const [target,setTarget] = useState('');
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    if (!requestId) return;
    const controller = new AbortController();
    api.get('/reviews',{params:{module:'admin',id:requestId},signal:controller.signal}).then(({data})=>{
      const path = data.data[0]?.approvalPath;
      if (path) setTarget(path); else setFailed(true);
    }).catch(()=>{if (!controller.signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[requestId]);
  if (!requestId || target) return <Navigate replace to={target || '/admin/users/approvals'} />;
  return <p role="status">{failed ? 'Approval request unavailable.' : 'Opening approval request…'}</p>;
}

function AccountRoute({ mode }: { mode: Mode }) {
  const link = usePortalLink();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return <AccountAccess key={mode} mode={mode} token={new URLSearchParams(search).get('token') ?? ''}
    link={link} removeToken={() => { void navigate(pathname, { replace: true }); }} />;
}

function ProjectCreateRoute() {
  const { permissions, organizationId, id } = usePortalProfile();
  const link = usePortalLink();
  const { search } = useLocation();
  const guard = useRef<(() => boolean) | undefined>(undefined);
  const setLeaveGuard = useCallback((value: (() => boolean) | undefined) => { guard.current = value; }, []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    Boolean(localStorage.getItem('access_token')) &&
    currentLocation.pathname !== nextLocation.pathname && guard.current?.() === false);
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker]);

  if (permissions && !permissions.includes('projects.create')) {
    return <main className="operational-page"><h1>Create project</h1><p>Your assigned role cannot submit project creation requests.</p></main>;
  }

  return <ProjectCreate key={search + (id ?? '') + (organizationId ?? '')} draftIdentity={id && organizationId ? organizationId + ':' + id : undefined} revise={new URLSearchParams(search).get('revise') ?? undefined} link={link} setLeaveGuard={setLeaveGuard} />;
}

function ProjectHubRoute() {
  const link = usePortalLink();
  const navigate = useNavigate();
  const { id = '' } = useParams();
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  return <ProjectHub key={id} projectId={id} viewQuery={query.get('view') ?? undefined} workItemQuery={query.get('workItem') ?? undefined}
    onlyOverdue={query.get('work') === 'overdue'} create={query.get('create') === '1'} link={link}
    patchQuery={updates => {
      for (const [key, value] of Object.entries(updates)) {
        if (value == null) query.delete(key);
        else query.set(key, value);
      }
      const next = query.toString();
      void navigate(pathname + (next ? '?' + next : ''), { replace: true });
    }} />;
}

function DetailRoute({ area }: { area: DetailArea }) {
  const { search } = useLocation();
  return <DetailWorkspace key={area} area={area} requestedProject={new URLSearchParams(search).get('projectId') ?? undefined}
    link={usePortalLink()} />;
}

function WorkplaceRoute() {
  const { role, id, permissions } = usePortalProfile();
  return <WorkplaceHome userId={id} permissions={permissions} role={role || 'MEMBER'} link={usePortalLink()} />;
}

function PortfolioRoute() {
  const { role, permissions } = usePortalProfile();
  const canCreateProject = permissions?.includes('projects.create') ?? ['ADMIN', 'PMO', 'PROJECT_MANAGER'].includes(role ?? '');
  return <PortfolioOverview canCreateProject={canCreateProject} link={usePortalLink()} />;
}

function MyWorkRoute() {
  const link = usePortalLink();
  const { id } = usePortalProfile();
  return <MyWork userId={id} resolveLink={(path, scope) => link(path + '?scope=' + encodeURIComponent(scope))} />;
}

function DemoRoute() {
  return <DemoJourney link={usePortalLink()} />;
}

function NotificationRoute() {
  return <NotificationCenter link={usePortalLink()} />;
}

initializeAppearance();
const modules = ['projects', 'raid', 'timesheets', 'reports', 'leave', 'claims'] as const;
const aliases = {
  '/': '/workplace', '/approvals': '/projects/approvals', '/approvals/detail': '/projects/approvals',
  '/leave/records': '/leave', '/admin/hr': '/people/setup', '/admin': '/admin/parameters',
  '/admin/workflows': '/admin/parameters', '/admin/access': '/admin/users', '/workspace': '/projects',
};
const router = createHashRouter([
  { element: <PublicLayout />, errorElement: <SystemErrorBoundary />, children: [
    { path: '/login', element: <LoginRoute /> },
    { path: '/signup', element: <SignupRoute /> },
    { path: '/verify-email', element: <AccountRoute mode="verify" /> },
    { path: '/resend-verification', element: <AccountRoute mode="resend" /> },
    { path: '/forgot-password', element: <AccountRoute mode="forgot" /> },
    { path: '/accept-invitation', element: <AccountRoute mode="invite" /> },
    { path: '/reset-password', element: <AccountRoute mode="reset" /> },
  ] },
  { element: <App />, errorElement: <SystemErrorBoundary />, children: [
    ...Object.entries(aliases).map(([path, to]) => ({ path, element: <Navigate replace to={to} /> })),
    { path: '/admin/design-system', element: <DesignSystem /> },
    { path: '/notifications', element: <NotificationRoute /> },
    { path: '/workplace', element: <WorkplaceRoute /> },
    { path: '/my-work', element: <MyWorkRoute /> },
    { path: '/demo', element: <DemoRoute /> },
    { path: '/portfolio', element: <PortfolioRoute /> },
    { path: '/projects/new', element: <ProjectCreateRoute /> },
    { path: '/projects/:id/workspace', element: <ProjectHubRoute /> },
    { path: '/leave/team', element: <ModuleWorkspace module="leave" /> },
    ...([['hr','/people/setup'],['users','/admin/users'],['parameters','/admin/parameters'],['audit','/admin/audit']] as const)
      .flatMap(([module,path])=>[path,path+'/approvals/:requestId?'].map(route=>({path:route,element:<ModuleWorkspace module={module} />}))),
    { path: '/admin/approvals/:requestId?', element: <LegacyApproval /> },
    ...(['projects', 'raid', 'timesheets', 'reports'] as const).map(area => ({
      path: '/' + area + '/detail', element: <DetailRoute area={area} />,
    })),
    ...modules.flatMap(module => [
      module === 'projects' ? {
        path: '/projects',
        lazy: async () => {
          const { ProjectWorkspaceRoute } = await import('./views/modules/projects/ProjectWorkspace');
          return { Component: ProjectWorkspaceRoute };
        },
      } : { path: '/' + module, element: <ModuleWorkspace key={module} module={module} /> },
      { path: '/' + module + '/approvals/:requestId?', element: <ModuleWorkspace key={module} module={module} /> },
    ]),
    { path: '*', element: <Navigate replace to="/portfolio" /> },
  ] },
]);

const root = document.getElementById('app');
if (!root) throw new Error('Missing portal root');
createRoot(root).render(<RouterProvider router={router} />);
