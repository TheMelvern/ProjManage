import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedRequest } from './auth.guard';

/** Authentication and tenant filtering do not replace workflow read authorization. */
export function requireReadAccess(req: AuthenticatedRequest, ...permissions: string[]) {
  if (!permissions.some(permission => req.principal.permissions.includes(permission))) {
    throw new ForbiddenException('Permission to view these records is required');
  }
}
