interface WorkplaceLink {
  to: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
}

interface WorkplaceGroup {
  title: string;
  description: string;
  icon: string;
  adminOnly?: boolean;
  items: WorkplaceLink[];
}

export const workplaceGroups: WorkplaceGroup[] = [
  {
    title: 'Delivery',
    description: 'Track project health, manage commitments and review delivery risks.',
    icon: 'dashboard',
    items: [
      { to: '/portfolio', label: 'Portfolio Overview', icon: 'dashboard' },
      { to: '/projects', label: 'Project Delivery', icon: 'task_alt' },
      { to: '/raid', label: 'RAID Register', icon: 'warning_amber' },
      { to: '/timesheets', label: 'Timesheets', icon: 'schedule' },
      { to: '/reports', label: 'Executive Reports', icon: 'summarize' }
    ]
  },
  {
    title: 'People',
    description: 'Request leave, review your balance and find your leave records.',
    icon: 'groups',
    items: [{ to: '/leave', label: 'Leave Tracker', icon: 'event_available' },
      { to: '/claims', label: 'Claims', icon: 'receipt_long' },
      { to: '/people/setup', label: 'HR Policies', icon: 'badge', adminOnly: true }]
  },
  {
    title: 'Administration',
    description: 'Manage organization parameters, user access and audit records.',
    icon: 'admin_panel_settings',
    adminOnly: true,
    items: [{ to: '/admin/parameters', label: 'Parameters', icon: 'tune' },
      { to: '/admin/users', label: 'Users', icon: 'groups' },
      { to: '/admin/audit', label: 'Audit & Security', icon: 'shield_lock' },
      { to: '/admin/design-system', label: 'Design system', icon: 'tune' },
    ]
  }
];

export const workplaceHome: WorkplaceLink = { to: '/workplace', label: 'Workplace', icon: 'home' };

export const workplaceRootLinks: WorkplaceLink[] = [
  { ...workplaceHome, label: 'Home' },
  { to: '/my-work', label: 'My work', icon: 'assignment_ind' },
];

const viewPermissions: Record<string, string> = {
  '/workplace': 'home.view', '/my-work': 'mywork.view', '/portfolio': 'portfolio.view',
  '/people/setup': 'hr.view', '/admin/parameters': 'parameters.view', '/admin/users': 'users.view',
  '/admin/audit': 'audit.view', '/admin/design-system': 'users.view', '/admin/approvals': 'adminreviews.view',
};
export function canViewWorkflow(path: string, permissions?: string[]) {
  const owner = path.match(/^(\/admin\/(?:users|parameters|audit)|\/people\/setup)\/approvals(?:\/|$)/)?.[1];
  if (owner) return Boolean(permissions?.includes('adminreviews.view') && permissions.includes(viewPermissions[owner]));
  // Personal and checker approval routes remain accessible through their independently filtered API.
  for (const [root, permission] of [['/projects','projects.view'], ['/raid','raid.view'], ['/reports','reports.view']]) {
    if (path === root || path.startsWith(root + '/')) {
      if (path === root + '/approvals' || path.startsWith(root + '/approvals/')) return true;
      if (path === '/projects/new') return Boolean(permissions?.includes('projects.create'));
      return Boolean(permissions?.includes(permission));
    }
  }
  const key = viewPermissions[path.startsWith('/admin/approvals/') ? '/admin/approvals' : path];
  return !key || Boolean(permissions?.includes(key));
}
export function allowedWorkplaceGroups(role?: string | null, permissions?: string[]) {
  const isAdmin = role === 'ADMIN';
  return workplaceGroups.map(group => ({
    ...group,
    items: group.items.filter(item => permissions ? canViewWorkflow(item.to, permissions) :
      isAdmin || (!group.adminOnly && !item.adminOnly)),
  })).filter(group => group.items.length > 0);
}

export const adminApprovalWorkflow = { to: '/admin/approvals', label: 'Admin approvals', icon: 'fact_check' };
