import { checkerPermission, listWorkspaceRoles, membershipPermissions, unassignedRole } from './role-permissions';
import { PrismaService } from './prisma.service';

/** Return the module-owned approval tab for a review category. */
export function reviewApprovalPath(kind?: string, requestId?: string, parameterKey?: unknown): string {
  const path = reviewQueuePath(kind, parameterKey);
  return requestId ? path + '/' + encodeURIComponent(requestId) : path;
}

function reviewQueuePath(kind?: string, parameterKey?: unknown): string {
  if (!kind) return '/projects/approvals';
  if (kind === 'PARAMETER_UPDATE') return typeof parameterKey !== 'string' ? '/admin/approvals'
    : /^(leave|claim)/.test(parameterKey) ? '/people/setup/approvals' : '/admin/parameters/approvals';
  if (kind === 'REGISTRATION' || kind === 'MEMBERSHIP_UPDATE') return '/admin/users/approvals';
  if (kind === 'CLAIM_REQUEST') return '/claims/approvals';
  if (kind === 'LEAVE_REQUEST') return '/leave/approvals';
  if (kind === 'TIMESHEET_CREATE') return '/timesheets/approvals';
  if (kind === 'REPORT_PUBLISH') return '/reports/approvals';
  if (/^(RISK|ISSUE|DECISION|ACTION)_/.test(kind)) return '/raid/approvals';
  return '/projects/approvals';
}

/**
 * In-app notification fanout. Only actual organization members can receive events.
 * Failure to deliver an in-app notification must not grant, bypass or reverse approval.
 */
export async function notifyReviewers(
  prisma: Pick<PrismaService, 'customRole' | 'membership' | 'notification'>,
  organizationId: string,
  makerId: string | null,
  summary: string,
  kind: string,
  requestId?: string,
  parameterKey?: string
) {
  const required = checkerPermission[kind];
  const roles = await listWorkspaceRoles(prisma, organizationId);
  const eligibleRoles=new Map(roles.filter(role=>!role.suspended).map(role=>[role.id,role]));
  const reviewers = await prisma.membership.findMany({
    where: {
      organizationId,
      status:'ACTIVE', role:{in:[...eligibleRoles.keys(),unassignedRole]},
      ...(makerId ? { userId: { not: makerId } } : {})
    },
    select: { userId: true,role:true,permissionOverride:true }
  });
  const eligible=reviewers.filter(member=>{
    const role=eligibleRoles.get(member.role);
    if(!role&&member.role!==unassignedRole)return false;
    const effective=membershipPermissions(role?.permissions??[],member.permissionOverride);
    return required==='workspace.check'?member.role==='ADMIN'&&effective.includes('adminreviews.approve'):effective.includes(required);
  });
  if (!eligible.length) return 0;
  const result = await prisma.notification.createMany({ data: eligible.map(({ userId }) => ({
    organizationId, recipientId: userId,
    kind: 'REVIEW_PENDING', title: 'New approval request',
    body: summary.slice(0, 350), link: reviewApprovalPath(kind, requestId, parameterKey)
  })) });
  return result.count;
}
