import { MembershipStatus, Prisma } from '@prisma/client';
import { ConflictException } from '@nestjs/common';

export function canChangeMembershipStatus(current: MembershipStatus, next: MembershipStatus) {
  return current === next || (current === 'ACTIVE' ? next === 'SUSPENDED' : next === 'ACTIVE');
}

export const capability = {
  projectCreate: 'projects.create', projectUpdate: 'projects.update',
  taskCreate: 'tasks.create', taskUpdate: 'tasks.update',
  riskCreate: 'risks.create', riskUpdate: 'risks.update',
  issueCreate: 'issues.create', issueUpdate: 'issues.update',
  decisionCreate: 'decisions.create', actionCreate: 'actions.create', actionUpdate: 'actions.update',
  reports: 'reports.submit', release: 'reports.release',
  leave: 'leave.calendar', time: 'timesheets.team',
  projectCheck: 'projects.check', taskCheck: 'tasks.check', raidCheck: 'raid.check',
  timeCheck: 'timesheets.check', leaveCheck: 'leave.check',
  timeSubmit: 'timesheets.submit', leaveSubmit: 'leave.submit', claimsSubmit: 'claims.submit',
  claimsCheck: 'claims.check',
  accessImport: 'users.import', accessExport: 'users.export',
  leaveExport: 'leave.export', reportsExport: 'reports.export',
  admin: 'workspace.admin', adminCheck: 'workspace.check',
} as const;

const c = capability;
export const reviewViewPermission: Record<string, string> = {
  [c.projectCheck]: 'projects.review.view',
  [c.taskCheck]: 'tasks.review.view',
  [c.raidCheck]: 'raid.review.view',
  [c.timeCheck]: 'timesheets.review.view',
  [c.release]: 'reports.review.view',
  [c.leaveCheck]: 'leave.review.view',
  [c.claimsCheck]: 'claims.review.view',
};

const reviewActions = (approval: string, subject: string) => [
  { key: reviewViewPermission[approval], name: 'View ' + subject, impliedBy: approval },
  { key: approval, name: 'Approve ' + subject },
] as const;

const items = (group: string, values: (readonly [string, string] | { key: string; name: string; impliedBy?: string })[], configurable = true) =>
  values.map(value => ('key' in value
    ? { ...value, group, configurable }
    : { key: value[0], name: value[1], group, configurable }));

const existingCapabilities = [
  ...items('Project Delivery', [['projects.view', 'View project records'], [c.projectCreate, 'Create project'], [c.projectUpdate, 'Update project'],
    [c.taskCreate, 'Create work item'], [c.taskUpdate, 'Update work item'],
    ...reviewActions(c.projectCheck, 'project requests'), ...reviewActions(c.taskCheck, 'work item requests')]),
  ...items('RAID Register', [['raid.view', 'View RAID records'], [c.riskCreate, 'Add risk'], [c.riskUpdate, 'Update risk'],
    [c.issueCreate, 'Add issue'], [c.issueUpdate, 'Update issue'], [c.decisionCreate, 'Add decision'],
    [c.actionCreate, 'Add action'], [c.actionUpdate, 'Update action'], ...reviewActions(c.raidCheck, 'RAID requests')]),
  ...items('Timesheets', [[c.timeSubmit, 'Log own time'], [c.time, 'View team timesheets'], ...reviewActions(c.timeCheck, 'time entries')]),
  ...items('Executive Reports', [['reports.view', 'View executive reports'], [c.reports, 'Submit executive snapshot'], [c.reportsExport, 'Export published reports'], ...reviewActions(c.release, 'snapshot requests')]),
  ...items('Leave Tracker', [[c.leaveSubmit, 'Request own leave'], [c.leave, 'View team calendar'], [c.leaveExport, 'Export leave records'], ...reviewActions(c.leaveCheck, 'leave requests')]),
  ...items('Claims', [[c.claimsSubmit, 'Submit expense claim'], ...reviewActions(c.claimsCheck, 'expense claims')]),
  ...items('Users', [[c.accessImport, 'Import user access'], [c.accessExport, 'Export user access']]),
  ...items('Administration', [[c.admin, 'Manage workspace access'], [c.adminCheck, 'Approve admin requests']], false),
];

const workflowIds: Record<string, string> = {
  Home: 'home', 'My work': 'mywork', 'Portfolio Overview': 'portfolio', 'Project Delivery': 'projects',
  'RAID Register': 'raid', Timesheets: 'timesheets', 'Executive Reports': 'reports', 'Leave Tracker': 'leave',
  Claims: 'claims', 'HR Policies': 'hr', Parameters: 'parameters', Users: 'users',
  'Audit & Security': 'audit', 'Admin approvals': 'adminreviews',
};
const workflowActions = ['View', 'Create', 'Edit', 'Approve', 'Import', 'Export'] as const;
function actionFor(name: string) {
  if (/^(Update|Manage|Edit) /.test(name)) return 'Edit';
  return workflowActions.find(action => name.startsWith(action + ' ')) ?? 'Create';
}
const additionalCapabilities = Object.entries(workflowIds).flatMap(([group, id]) =>
  workflowActions.filter(action => action === 'View' || (id !== 'home' && id !== 'mywork'))
    .filter(action => !existingCapabilities.some(item => item.group === group && actionFor(item.name) === action))
    .map(action => ({ group, key: id + '.' + action.toLowerCase(), name: action + ' ' + group, configurable: true })));
export const permissionCatalog = [...existingCapabilities, ...additionalCapabilities];
const defaultWorkspaceViews = ['home.view', 'mywork.view', 'portfolio.view'];

const delivery = [c.projectCreate,c.projectUpdate,c.taskCreate,c.taskUpdate,c.riskCreate,c.riskUpdate,c.issueCreate,c.issueUpdate,c.decisionCreate,c.actionCreate,c.actionUpdate];
const operationalChecks = [c.projectCheck,c.taskCheck,c.raidCheck,c.timeCheck,c.leaveCheck];
const personal = [c.timeSubmit,c.leaveSubmit,c.claimsSubmit];
const team = [c.leave,c.time];
const editor = [...delivery,c.reports,...operationalChecks,...personal,...team];

const legacyDeliveryViews = ['projects.view', 'raid.view', 'reports.view'];
export const systemRoles = [
  { id: 'ADMIN', name: 'Administrator', description: 'Manage workspace access and administrative approvals.', permissions: permissionCatalog.map(item => item.key) },
  { id: 'CHECKER', name: 'Checker', description: 'Handle operational approvals.', permissions: [...legacyDeliveryViews,...operationalChecks,...personal] },
  { id: 'PMO', name: 'PMO', description: 'Oversee delivery and executive reporting.', permissions: [...legacyDeliveryViews,...editor,c.release] },
  { id: 'PROJECT_MANAGER', name: 'Project manager', description: 'Manage project delivery and operational requests.', permissions: [...legacyDeliveryViews,...editor] },
  { id: 'MEMBER', name: 'Member', description: 'Submit personal requests and work in the portal.', permissions: [...legacyDeliveryViews,...personal] },
  { id: 'PMO_MAKER', name: 'PMO Maker', description: 'Submit delivery and reporting requests.', permissions: [...legacyDeliveryViews,...delivery,c.reports,...personal,...team] },
  { id: 'PMO_CHECKER', name: 'PMO Checker', description: 'Review delivery requests and executive snapshots.', permissions: [...legacyDeliveryViews,...operationalChecks,c.release,...personal,...team] },
];

export const makerPermission = {
  SPRINT_CREATE:c.taskCreate, SPRINT_EDIT:c.taskUpdate, SPRINT_START:c.taskUpdate, SPRINT_COMPLETE:c.taskUpdate,
  PROJECT_CREATE:c.projectCreate, PROJECT_UPDATE:c.projectUpdate, TASK_CREATE:c.taskCreate, TASK_UPDATE:c.taskUpdate,
  RISK_CREATE:c.riskCreate, RISK_UPDATE:c.riskUpdate, ISSUE_CREATE:c.issueCreate, ISSUE_UPDATE:c.issueUpdate,
  DECISION_CREATE:c.decisionCreate, ACTION_CREATE:c.actionCreate, ACTION_UPDATE:c.actionUpdate,
  TIMESHEET_CREATE:c.timeSubmit, REPORT_PUBLISH:c.reports,
};

export const checkerPermission: Record<string, string> = {
  SPRINT_CREATE:c.taskCheck, SPRINT_EDIT:c.taskCheck, SPRINT_START:c.taskCheck, SPRINT_COMPLETE:c.taskCheck,
  PROJECT_CREATE:c.projectCheck, PROJECT_UPDATE:c.projectCheck, TASK_CREATE:c.taskCheck, TASK_UPDATE:c.taskCheck,
  RISK_CREATE:c.raidCheck, RISK_UPDATE:c.raidCheck, ISSUE_CREATE:c.raidCheck, ISSUE_UPDATE:c.raidCheck,
  DECISION_CREATE:c.raidCheck, ACTION_CREATE:c.raidCheck, ACTION_UPDATE:c.raidCheck,
  TIMESHEET_CREATE:c.timeCheck, REPORT_PUBLISH:c.release, LEAVE_REQUEST:c.leaveCheck, CLAIM_REQUEST:c.claimsCheck,
  REGISTRATION:c.adminCheck, MEMBERSHIP_UPDATE:c.adminCheck, PARAMETER_UPDATE:c.adminCheck,
};

export const configurablePermissions = permissionCatalog.filter(item => item.configurable).map(item => item.key);
export function permissionOverride(value: unknown): string[] | null {
  return Array.isArray(value) ? configurablePermissions.filter(key => value.includes(key)) : null;
}

export function membershipPermissions(base: string[], value: unknown) {
  const override = permissionOverride(value);
  return override === null ? [...new Set([...base, ...defaultWorkspaceViews])] : [...base.filter(key => !configurablePermissions.includes(key)), ...override];
}

export const customRoleCode = (id: string) => 'CUSTOM:' + id;
export const deletedRoleMarker = 'role.deleted';
export const suspendedRoleMarker = 'role.suspended';
export const unassignedRole = 'UNASSIGNED';
export const overridePrefix = '@system:';
export const overrideKey = (code: string) => overridePrefix + code.toLowerCase();
type RoleStore = Pick<Prisma.TransactionClient, 'customRole'>;
type RoleRecord = { id: string; name: string; nameKey: string; description: string; permissions: string[] };

export function customPermissions(permissions: string[]) {
  const expanded = [...permissions, ...(permissions.includes('delivery.submit') ? delivery : [])];
  return configurablePermissions.filter(key => expanded.includes(key));
}

export function effectiveSystemRole(role: typeof systemRoles[number], override?: RoleRecord) {
  const fixed = role.permissions.filter(key => !configurablePermissions.includes(key));
  return { id: role.id, name: role.name, description: override?.description ?? role.description, system: true, suspended: Boolean(override?.permissions.includes(suspendedRoleMarker)), permissions: override && role.id !== 'ADMIN' ? [...fixed, ...customPermissions(override.permissions)] : role.permissions };
}

export function effectiveCustomRole(role: RoleRecord) {
  // Existing custom roles predate configurable personal actions.
  const permissions = role.permissions.includes('work.self') ? role.permissions : [...personal, ...role.permissions];
  return { id: customRoleCode(role.id), name: role.name, description: role.description, system: false, suspended: role.permissions.includes(suspendedRoleMarker), permissions: customPermissions(permissions) };
}

export async function listWorkspaceRoles(db: RoleStore, organizationId: string) {
  const rows = await db.customRole.findMany({ where: { organizationId }, orderBy: { nameKey: 'asc' } });
  return [
    ...systemRoles.flatMap(role => {
      const override = rows.find(row => row.nameKey === overrideKey(role.id));
      return override?.permissions.includes(deletedRoleMarker) ? [] : [effectiveSystemRole(role, override)];
    }),
    ...rows.filter(row => !row.nameKey.startsWith(overridePrefix)).map(effectiveCustomRole),
  ];
}

export async function lookupRole(db: RoleStore, organizationId: string, code: string) {
  const system = systemRoles.find(role => role.id === code);
  if (system) {
    const override = await db.customRole.findUnique({ where: { organizationId_nameKey: { organizationId, nameKey: overrideKey(code) } } });
    return override?.permissions.includes(deletedRoleMarker) ? null : effectiveSystemRole(system, override ?? undefined);
  }
  if (!code.startsWith('CUSTOM:')) return null;
  const role = await db.customRole.findFirst({ where: { id: code.slice(7), organizationId, NOT: { nameKey: { startsWith: overridePrefix } } } });
  return role ? effectiveCustomRole(role) : null;
}

export async function lockRoleAssignments(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR NO KEY UPDATE
  `;
}


// An active role label alone is not enough to preserve independent access governance.
const adminGovernancePermissions=['users.view','users.edit','adminreviews.view','adminreviews.approve'];
const administratorBase=systemRoles.find(role=>role.id==='ADMIN')!.permissions;
function effectiveAdministrator(role:string,status:MembershipStatus,override:unknown){
  return role==='ADMIN'&&status==='ACTIVE'&&adminGovernancePermissions.every(key=>membershipPermissions(administratorBase,override).includes(key));
}
export async function assertAdminContinuity(tx:Prisma.TransactionClient,organizationId:string,
  current:{id:string;role:string;status:MembershipStatus;permissionOverride:unknown},
  next:{role:string;status:MembershipStatus;permissionOverride:unknown}){
  if(!effectiveAdministrator(current.role,current.status,current.permissionOverride)||
      effectiveAdministrator(next.role,next.status,next.permissionOverride))return;
  const others=await tx.membership.findMany({where:{organizationId,role:'ADMIN',status:'ACTIVE',id:{not:current.id}},
    select:{role:true,status:true,permissionOverride:true}});
  if(others.filter(member=>effectiveAdministrator(member.role,member.status,member.permissionOverride)).length<2)
    throw new ConflictException('At least two active administrators with independent access approval and management permissions must remain');
}
