import { recordActivity } from './portal-activity';
import { capability } from './role-permissions';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, MinLength, IsUUID, IsInt, Min, Max } from 'class-validator';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';
import { assertReturnedRequest } from './returned-request';
import { notifyReviewers } from './review-notifications';

class LeaveDto {
  @IsIn(['ANNUAL', 'MEDICAL', 'EMERGENCY', 'UNPAID']) type!: string;
  @IsDateString() startDate!: string;
  @IsDateString() endDate!: string;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  @IsOptional() @IsIn(['FULL', 'AM', 'PM']) dayType?: string;
  @IsOptional() @IsUUID() revisesRequestId?: string;
}

const claimCategories = ['TRAVEL', 'MEALS', 'SUPPLIES', 'OTHER'] as const;
const claimCurrencies = ['MYR', 'SGD', 'USD', 'EUR', 'GBP', 'AUD'];

class ClaimDto {
  @IsIn(claimCategories) category!: string;
  @IsDateString({ strict: true }) expenseDate!: string;
  @IsInt() @Min(1) @Max(99999999) amountMinor!: number;
  @IsString() @MinLength(3) @MaxLength(500) description!: string;
  @IsOptional() @IsString() @MaxLength(120) receiptReference?: string;
}

@Controller('claims')
@UseGuards(AuthGuard)
export class ClaimsController {
  constructor(private readonly prisma: PrismaService) {}

  private async policy(organizationId: string) {
    const rows = await this.prisma.organizationParameter.findMany({
      where: { organizationId, key: { in: ['claimCurrency', 'claimMaximum'] } }
    });
    const currency = String(rows.find(row => row.key === 'claimCurrency')?.value || 'MYR');
    const maximum = Number(rows.find(row => row.key === 'claimMaximum')?.value);
    return { currency: claimCurrencies.includes(currency) ? currency : 'MYR',
      maxMinor: Number.isFinite(maximum) && maximum > 0 ? Math.round(maximum * 100) : null,
      categories: claimCategories };
  }

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const { organizationId, userId } = req.principal;
    const [policy, rows] = await Promise.all([
      this.policy(organizationId),
      this.prisma.reviewRequest.findMany({
        where: { organizationId, makerId: userId, kind: 'CLAIM_REQUEST' },
        orderBy: { createdAt: 'desc' }, take: 150,
        select: { id: true, summary: true, status: true, createdAt: true, payload: true }
      })
    ]);
    return { success: true, data: { policy, claims: rows.map(({ payload, ...row }) => ({ ...row, expense: payload })) } };
  }

  @Post()
  async submit(@Req() req: AuthenticatedRequest, @Body() body: ClaimDto) {
    const { organizationId, userId } = req.principal;
    if (!req.principal.permissions.includes(capability.claimsSubmit)) throw new ForbiddenException('Claim submission permission required');
    const description = body.description.trim();
    if (description.length < 3) throw new BadRequestException('Enter an expense description.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.expenseDate) || body.expenseDate > new Date().toISOString().slice(0, 10)) {
      throw new BadRequestException('Enter an expense date on or before today.');
    }
    const policy = await this.policy(organizationId);
    if (policy.maxMinor !== null && body.amountMinor > policy.maxMinor) {
      throw new BadRequestException('This claim exceeds the approved per-claim limit.');
    }
    const request = await this.prisma.$transaction(async tx => {
      const created = await tx.reviewRequest.create({
        data: { organizationId, makerId: userId, kind: 'CLAIM_REQUEST',
          summary: 'Expense claim · ' + description.slice(0, 100),
          payload: { category: body.category, expenseDate: body.expenseDate, amountMinor: body.amountMinor,
            amount: (body.amountMinor / 100).toFixed(2) + ' ' + policy.currency,
            currency: policy.currency, description, receiptReference: body.receiptReference?.trim() || '' } }
      });
      await recordActivity(tx, { organizationId, actorId: userId,
        action: 'REVIEW_SUBMITTED', entityType: created.kind, entityId: created.id });
      return created;
    });
    await notifyReviewers(this.prisma, organizationId, userId, 'Expense claim awaiting review', request.kind, request.id);
    return { success: true, data: { id: request.id, status: request.status } };
  }
}

class ParameterDto {
  @IsIn(['timezone', 'currency', 'dateFormat', 'fiscalYearStart', 'leaveApprovalSlaDays', 'leaveAnnualEntitlement', 'leaveMedicalEntitlement', 'leavePublicHolidays', 'claimCurrency', 'claimMaximum', 'riskEscalationThreshold', 'sessionTimeoutMinutes', 'weeklyCapacityHours', 'deliveryApprovalSlaDays'])
  key!: string;
  @IsString() @MinLength(1) @MaxLength(2000) value!: string;
  @IsOptional() @IsString() @MaxLength(400) summary?: string;
}


export function parseHolidays(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const input = raw.split(',').map(s => s.trim()).filter(Boolean);
  if (input.length > 500) throw new BadRequestException('Holiday calendar exceeds 500 dates');
  for (const date of input) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date + 'T00:00:00.000Z')) ||
      new Date(date + 'T00:00:00.000Z').toISOString().slice(0,10) !== date) {
      throw new BadRequestException('Holiday dates must use YYYY-MM-DD');
    }
  }
  return [...new Set(input)];
}
export function workdays(start: string, end: string, dayType = 'FULL', holidays: readonly string[] = []) {
  const first = new Date(start + 'T00:00:00.000Z');
  const last = new Date(end + 'T00:00:00.000Z');
  if (!Number.isFinite(first.valueOf()) || !Number.isFinite(last.valueOf())) return 0;
  let count = 0;
  const excluded = new Set(holidays);
  for (let day = first.getTime(); day <= last.getTime() && count < 260; day += 86400000) {
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !excluded.has(new Date(day).toISOString().slice(0,10))) count++;
  }
  return dayType !== 'FULL' && start === end ? count / 2 : count;
}

@Controller('leave')
@UseGuards(AuthGuard)
export class LeaveController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('mine')
  async mine(@Req() req: AuthenticatedRequest) {
    const records = await this.prisma.reviewRequest.findMany({
      where: { organizationId: req.principal.organizationId, makerId: req.principal.userId, kind: 'LEAVE_REQUEST' },
      orderBy: { createdAt: 'desc' }, take: 100
    });
    return { success: true, data: records.map(r => ({
      id: r.id, type: (r.payload as Prisma.JsonObject).type, startDate: (r.payload as Prisma.JsonObject).startDate,
      endDate: (r.payload as Prisma.JsonObject).endDate, reason: (r.payload as Prisma.JsonObject).reason,
      dayType: (r.payload as Prisma.JsonObject).dayType || 'FULL',
      status: r.status, checkerId: r.checkerId, createdAt: r.createdAt
    })) };
  }

  @Get('balances')
  async balances(@Req() req: AuthenticatedRequest) {
    const [records, parameters] = await Promise.all([
      this.prisma.reviewRequest.findMany({
        where: { organizationId: req.principal.organizationId, makerId: req.principal.userId,
          kind: 'LEAVE_REQUEST', status: 'APPROVED' }
      }),
      this.prisma.organizationParameter.findMany({
        where: { organizationId: req.principal.organizationId,
          key: { in: ['leaveAnnualEntitlement', 'leaveMedicalEntitlement', 'leavePublicHolidays'] } }
      })
    ]);
    const configured = Object.fromEntries(parameters.map(p => [p.key, Number(p.value)]));
    const holidays = parseHolidays(parameters.find(p => p.key === 'leavePublicHolidays')?.value);
    const entitlements = {
      ANNUAL: Number.isFinite(configured.leaveAnnualEntitlement) && configured.leaveAnnualEntitlement >= 0
        ? configured.leaveAnnualEntitlement : 18,
      MEDICAL: Number.isFinite(configured.leaveMedicalEntitlement) && configured.leaveMedicalEntitlement >= 0
        ? configured.leaveMedicalEntitlement : 14
    };
    const used = { ANNUAL: 0, MEDICAL: 0 };
    const year = new Date().getUTCFullYear();
    for (const item of records) {
      const p = item.payload as Prisma.JsonObject;
      const type = String(p.type) as keyof typeof used;
      if (!(type in used)) continue;
      const from = String(p.startDate), to = String(p.endDate);
      const lower = from < year + '-01-01' ? year + '-01-01' : from;
      const upper = to > year + '-12-31' ? year + '-12-31' : to;
      if (lower <= upper) used[type] += workdays(lower, upper, String(p.dayType || 'FULL'), holidays);
    }
    const remaining = {
      ANNUAL: Math.max(0, entitlements.ANNUAL - used.ANNUAL),
      MEDICAL: Math.max(0, entitlements.MEDICAL - used.MEDICAL)
    };
    return { success: true, data: { year, entitlement: entitlements, used, remaining,
      holidays, note: 'Weekdays excluding configured organization holidays. Hire-date prorating and accrual require HR policy.' } };
  }

  @Get('team')
  async team(@Req() req: AuthenticatedRequest) {
    if (!req.principal.permissions.includes(capability.leave)) {
      throw new ForbiddenException('Team availability permission required');
    }
    const records = await this.prisma.reviewRequest.findMany({
      where: { organizationId: req.principal.organizationId,
        kind: 'LEAVE_REQUEST', status: 'APPROVED' },
      orderBy: { createdAt: 'desc' }, take: 200
    });
    const people = await this.prisma.user.findMany({
      where: { memberships: { some: { organizationId: req.principal.organizationId } } },
      select: { id: true, name: true }
    });
    const names = new Map(people.map(p => [p.id, p.name]));
    return { success: true, data: records.map(r => ({
      id: r.id, employeeId: r.makerId, employeeName: names.get(r.makerId || '') || 'Unknown',
      type: (r.payload as Prisma.JsonObject).type,
      startDate: (r.payload as Prisma.JsonObject).startDate,
      endDate: (r.payload as Prisma.JsonObject).endDate
    })) };
  }

  @Post(':id/cancel')
  async cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    if (!req.principal.permissions.includes(capability.leaveSubmit)) throw new ForbiddenException('Leave submission permission required');
    const updated = await this.prisma.$transaction(async tx => {
      const existing = await tx.reviewRequest.findFirst({
        where: { id, organizationId: req.principal.organizationId,
          makerId: req.principal.userId, kind: 'LEAVE_REQUEST' }
      });
      if (!existing) throw new NotFoundException('Leave request not found');
      if (existing.status !== 'PENDING') {
        throw new ConflictException('Only pending leave requests can be cancelled');
      }
      const result = await tx.reviewRequest.updateMany({
        where: { id: existing.id, status: 'PENDING' },
        data: { status: 'CANCELLED', comment: 'Cancelled by applicant', reviewedAt: new Date() }
      });
      if (result.count !== 1) throw new ConflictException('Request has already changed');
      await recordActivity(tx, { organizationId: req.principal.organizationId, actorId: req.principal.userId,
          action: 'REVIEW_CANCELLED', entityType: 'LEAVE_REQUEST', entityId: existing.id });
      return existing.id;
    });
    return { success: true, data: { id: updated, status: 'CANCELLED' } };
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() body: LeaveDto) {
    if (!req.principal.permissions.includes(capability.leaveSubmit)) throw new ForbiddenException('Leave submission permission required');
    if (body.revisesRequestId) await assertReturnedRequest(this.prisma, req.principal, body.revisesRequestId, 'LEAVE_REQUEST');
    const start = new Date(body.startDate), end = new Date(body.endDate);
    if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) || end < start) {
      throw new BadRequestException('End date must be on or after start date');
    }
    if ((end.getTime() - start.getTime()) / 86400000 > 60) {
      throw new BadRequestException('Requests longer than 60 days must be handled by HR');
    }
    const dayType = body.dayType || 'FULL';
    const policy = await this.prisma.organizationParameter.findUnique({
      where: { organizationId_key: { organizationId: req.principal.organizationId, key: 'leavePublicHolidays' } }
    });
    const holidays = parseHolidays(policy?.value);
    if (dayType !== 'FULL' && body.startDate !== body.endDate) {
      throw new BadRequestException('Half-day leave must start and end on the same day');
    }
    if (workdays(body.startDate, body.endDate, dayType, holidays) === 0) {
      throw new BadRequestException('A leave request must include at least one weekday');
    }
    const overlapping = await this.prisma.reviewRequest.findMany({
      where: { organizationId: req.principal.organizationId, makerId: req.principal.userId,
        kind: 'LEAVE_REQUEST', status: { in: ['PENDING', 'APPROVED'] } }
    });
    if (overlapping.some(r => {
      const p = r.payload as Prisma.JsonObject;
      if (String(p.startDate) > body.endDate || String(p.endDate) < body.startDate) return false;
      // Opposite AM/PM sessions on a single date may coexist.
      if (body.startDate === body.endDate && String(p.startDate) === String(p.endDate) &&
        dayType !== 'FULL' && String(p.dayType || 'FULL') !== 'FULL' &&
        dayType !== String(p.dayType)) return false;
      return true;
    })) throw new BadRequestException('This request overlaps an existing pending or approved absence');
    const balances = await this.balances(req);
    const remaining = balances.data.remaining as Record<string, number>;
    if (['ANNUAL', 'MEDICAL'].includes(body.type) &&
      workdays(body.startDate, body.endDate, dayType, holidays) > (remaining[body.type] ?? 0)) {
      throw new BadRequestException('Insufficient approved leave balance');
    }
    const request = await this.prisma.reviewRequest.create({
      data: { organizationId: req.principal.organizationId, makerId: req.principal.userId,
        kind: 'LEAVE_REQUEST', summary: body.type + ' leave: ' + body.startDate + ' to ' + body.endDate,
        payload: { type: body.type, startDate: body.startDate, endDate: body.endDate, reason: body.reason, dayType,
          ...(body.revisesRequestId ? { revisesRequestId: body.revisesRequestId } : {}) } }
    });
    await recordActivity(this.prisma, {
      organizationId: req.principal.organizationId, actorId: req.principal.userId,
      action: 'REVIEW_SUBMITTED', entityType: 'LEAVE_REQUEST', entityId: request.id
    });
    await notifyReviewers(this.prisma, req.principal.organizationId, req.principal.userId, request.summary, 'LEAVE_REQUEST', request.id);
    return { success: true, data: { id: request.id, status: request.status } };
  }
}

@Controller('admin/parameters')
@UseGuards(AuthGuard)
export class ParametersController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const permissions = req.principal.permissions;
    if (!permissions.includes('parameters.view') && !permissions.includes('hr.view')) throw new ForbiddenException('Settings access required');
    const rows = await this.prisma.organizationParameter.findMany({
      where: { organizationId: req.principal.organizationId }, orderBy: { key: 'asc' } });
    return { success: true, data: rows.filter(row => permissions.includes(/^(leave|claim)/.test(row.key) ? 'hr.view' : 'parameters.view')) };
  }
  @Post('proposals')
  async propose(@Req() req: AuthenticatedRequest, @Body() body: ParameterDto) {
    const permission = /^(leave|claim)/.test(body.key) ? 'hr.edit' : 'parameters.edit';
    if (!req.principal.permissions.includes(permission)) throw new ForbiddenException('Settings edit permission required');
    const value = body.value.trim();
    const summary = body.summary?.trim();
    if (!value) throw new BadRequestException('Proposed value is required');
    if (!summary) throw new BadRequestException('Change rationale is required');
    if (body.key === 'timezone') {
      if (!/^(UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+)$/i.test(value)) {
        throw new BadRequestException('Enter a valid IANA time zone');
      }
      try { new Intl.DateTimeFormat('en', { timeZone: value }); }
      catch { throw new BadRequestException('Enter a valid IANA time zone'); }
    }
    if(body.key==='weeklyCapacityHours'&&(!/^\d{1,2}(?:\.\d{1,2})?$/.test(value)||Number(value)<5||Number(value)>80||!Number.isInteger(Number(value)*4)))throw new BadRequestException('Weekly capacity must be 5 to 80 hours in quarter-hour increments');
    if(body.key==='deliveryApprovalSlaDays'&&(!/^\d{1,2}$/.test(value)||Number(value)<1||Number(value)>90))throw new BadRequestException('Delivery approval SLA must be 1 to 90 days');
    if (body.key === 'leavePublicHolidays') parseHolidays(value);
    if (['leaveAnnualEntitlement', 'leaveMedicalEntitlement', 'leaveApprovalSlaDays'].includes(body.key) &&
        (!/^\d{1,3}$/.test(value) || Number(value) > 366)) {
      throw new BadRequestException('Enter a whole number from 0 to 366.');
    }
    if (body.key === 'claimCurrency' && !claimCurrencies.includes(value)) {
      throw new BadRequestException('Choose a supported claim currency.');
    }
    if (body.key === 'claimMaximum' && !/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) {
      throw new BadRequestException('Enter a non-negative amount with up to two decimal places.');
    }
    const current = await this.prisma.organizationParameter.findUnique({
      where: { organizationId_key: { organizationId: req.principal.organizationId, key: body.key } }
    });
    const review = await this.prisma.reviewRequest.create({
      data: { organizationId: req.principal.organizationId, makerId: req.principal.userId,
        kind: 'PARAMETER_UPDATE', entityId: current?.id, summary,
        payload: { key: body.key, value, previousValue: current?.value ?? null } }
    });
    await recordActivity(this.prisma, {
      organizationId: req.principal.organizationId, actorId: req.principal.userId,
      action: 'REVIEW_SUBMITTED', entityType: 'PARAMETER_UPDATE', entityId: review.id
    });
    await notifyReviewers(this.prisma, req.principal.organizationId, req.principal.userId, review.summary, 'PARAMETER_UPDATE', review.id, body.key);
    return { success: true, data: { id: review.id, status: review.status } };
  }
}
