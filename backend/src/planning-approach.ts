import { BadRequestException } from '@nestjs/common';

export const planningApproaches = ['SPRINT','EPIC','FLOW','FLEXIBLE'] as const;
type PlanningApproach = typeof planningApproaches[number];

export function projectPlanningApproach(method: unknown, value: unknown): PlanningApproach | null {
  if (method === 'WATERFALL') {
    if (value !== undefined && value !== null) throw new BadRequestException('Planning approach is available for Agile projects only');
    return null;
  }
  if (value === undefined) return 'SPRINT'; // Older clients and pending charters retain their existing experience.
  if (!planningApproaches.includes(value as PlanningApproach)) throw new BadRequestException('Choose a valid Agile planning approach');
  return value as PlanningApproach;
}
