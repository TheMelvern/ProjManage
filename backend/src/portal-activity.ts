import type { AuditEvent, Prisma } from '@prisma/client';
import { reviewApprovalPath } from './review-notifications';

type ActivityWriter = Pick<Prisma.TransactionClient, 'auditEvent' | 'notification'>;
type ActivityEvent = Pick<AuditEvent, 'organizationId' | 'actorId' | 'action' | 'entityType' | 'entityId'>;

const titles: Record<string, string> = {
  ROLE_CREATED: 'Role created',
  ROLE_PERMISSIONS_UPDATED: 'Role permissions updated',
  ROLE_RENAMED: 'Role renamed',
  ROLE_DESCRIPTION_UPDATED: 'Role description updated',
  ROLE_SUSPENDED: 'Role suspended',
  ROLE_RESUMED: 'Role resumed',
  ROLE_DELETED: 'Role deleted',
  REVIEW_SUBMITTED: 'Request submitted',
  REVIEW_APPROVED: 'Request approved',
  REVIEW_REJECTED: 'Request rejected',
  REVIEW_RETURNED: 'Request returned',
  REVIEW_CANCELLED: 'Request cancelled',
  PROFILE_UPDATED: 'Profile updated',
  APPEARANCE_UPDATED: 'Appearance updated',
  PROFILE_AVATAR_UPDATED: 'Profile photo updated',
  PASSWORD_CHANGED: 'Password changed',
  MFA_ENABLED: 'Authenticator protection enabled',
  MFA_DISABLED: 'Authenticator protection disabled',
};

const requestLabels: Record<string, string> = {
  REGISTRATION: 'Account registration', MEMBERSHIP_UPDATE: 'Role change', PARAMETER_UPDATE: 'Workspace setting',
  PROJECT_CREATE: 'New project', PROJECT_UPDATE: 'Project update',
  TASK_CREATE: 'New work item', TASK_UPDATE: 'Work item update',
  TIMESHEET_CREATE: 'Timesheet entry', REPORT_PUBLISH: 'Executive snapshot',
  LEAVE_REQUEST: 'Leave request', CLAIM_REQUEST: 'Expense claim',
};

export async function recordActivity(db: ActivityWriter, event: ActivityEvent, description?: string) {
  const audit = await db.auditEvent.create({ data: event });
  const title = titles[event.action];
  if (!title) return;
  const role = event.action.startsWith('ROLE_');
  const review = event.action.startsWith('REVIEW_');
  await db.notification.create({ data: {
    organizationId: event.organizationId,
    recipientId: event.actorId,
    kind: 'ACTIVITY',
    title,
    body: description?.slice(0, 350) ?? (review
      ? requestLabels[event.entityType] ?? event.entityType.toLowerCase().replaceAll('_', ' ')
      : 'Your account'),
    link: role ? '/admin/users' : review ? reviewApprovalPath(event.entityType, event.entityId) : null,
    // The person who performed the activity already saw it on the originating screen.
    readAt: audit.createdAt,
  } });
}
