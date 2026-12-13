import type { ISODateString } from '@astryxdesign/core/Calendar';

/** PMO fields exchange Gregorian dates, never UTC timestamps. */
export type CalendarDateConstraint = (date: Date) => boolean;

export function isCalendarDate(value: string | undefined): value is ISODateString {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

export function localCalendarDate(date = new Date()): ISODateString {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-') as ISODateString;
}

export function displayCalendarDate(value: string): string {
  if (!isCalendarDate(value)) return value || 'Select date';
  // UTC is only a formatting frame: the original date-only value is unchanged.
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
}
