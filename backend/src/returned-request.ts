import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthenticatedRequest } from './auth.guard';

// Serialize successor creation on the original request, within the same transaction.
// The previous request remains immutable for audit purposes.
export async function assertReturnedRequest(
  tx: Prisma.TransactionClient,
  principal: AuthenticatedRequest['principal'],
  id: string,
  kind: 'PROJECT_CREATE' | 'LEAVE_REQUEST',
) {
  const originals = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "ReviewRequest" WHERE id=${id} AND "organizationId"=${principal.organizationId} AND "makerId"=${principal.userId} AND kind=${kind} AND status='RETURNED' FOR UPDATE`;
  if (!originals.length) throw new BadRequestException('This returned request is unavailable for revision');
  const successor = await tx.reviewRequest.findFirst({
    where: { organizationId: principal.organizationId, makerId: principal.userId, kind, payload: { path: ['revisesRequestId'], equals: id } },
    select: { id: true },
  });
  if (successor) throw new ConflictException('This returned request has already been revised');
}
