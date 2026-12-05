const allowedLinks = new Set(['/approvals','/projects/approvals','/raid/approvals','/timesheets/approvals','/leave/approvals','/claims/approvals','/reports/approvals','/admin/approvals','/leave','/projects','/reports','/timesheets','/admin/users']);
const requestLink = /^\/(projects|raid|timesheets|leave|reports|admin|admin\/(?:parameters|users|audit)|people\/setup|claims)\/approvals\/[0-9a-f-]{36}$/i;

const assignmentLink=/^\/projects\/[0-9a-f-]{36}\/workspace\?workItem=[0-9a-f-]{36}$/i;

export function notificationLink(path?: string | null): path is string {
  return Boolean(path && (allowedLinks.has(path) || requestLink.test(path) || assignmentLink.test(path)));
}
