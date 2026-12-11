import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { usePortalLink, usePortalProfile } from '../../App';
import { canViewWorkflow } from '../../workplaceNavigation';
import { ModuleTabsContext } from './ModuleTabs';
import type { ReviewModule } from './administration/ReviewCenter';
import './ModuleWorkspace.css';

const labels: Record<ReviewModule, string> = {
  users: 'Users', parameters: 'Parameters', audit: 'Audit & Security', hr: 'HR Policies', projects: 'Project Delivery', raid: 'RAID Register', timesheets: 'Timesheets',
  leave: 'Leave Tracker', claims: 'Claims', reports: 'Executive Reports',
};
export const modulePaths: Partial<Record<ReviewModule, string>> = {hr:'/people/setup',users:'/admin/users',audit:'/admin/audit',parameters:'/admin/parameters'};

/** Navigation and permission-filtered tabs, independent of any module's data or view code. */
export function ModuleFrame({ module, children }: { module: ReviewModule; children: ReactNode }) {
  const link = usePortalLink();
  const { role, permissions } = usePortalProfile();
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  const approval = pathname.split('/').includes('approvals');
  const section = approval ? 'approvals' : module === 'leave' && pathname === '/leave/team' ? 'calendar' : 'overview';
  const calendarAllowed = permissions?.includes('leave.calendar') ?? ['ADMIN', 'PMO', 'PROJECT_MANAGER'].includes(role ?? '');
  const home = modulePaths[module] || '/' + module;
  const base = home + '/approvals';
  const tabs = [
    {key:'overview', label:module === 'leave' ? 'My leave' : labels[module], to:home},
    ...(module === 'leave' && calendarAllowed ? [{key:'calendar',label:'Team calendar',to:'/leave/team'}] : []),
    {key:'approvals',label:'Approvals',to:base}
  ];
  const visibleTabs = tabs.filter(tab => canViewWorkflow(tab.to, permissions));
  const navigation = visibleTabs.length > 0 && <nav className="module-tabs" aria-label={(module === 'hr' ? 'HR Policies' : labels[module]) + ' tabs'}>
      <div className="module-tabs-track">{visibleTabs.map(tab => <a key={tab.to} href={link(tab.to + (query.has('projectId') && (module === 'raid' || module === 'timesheets')
        ? '?projectId=' + encodeURIComponent(query.get('projectId')!) : ''))}
        className={section === tab.key ? 'selected' : undefined} aria-current={section === tab.key ? 'page' : undefined}>{tab.label}</a>)}</div>
    </nav>;
  return <div className="module-space"><ModuleTabsContext.Provider value={navigation}>{children}</ModuleTabsContext.Provider></div>;
}
