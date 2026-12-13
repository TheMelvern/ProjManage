import { useId, type ReactNode } from 'react';
import { useCalendarDays, useCalendarNavigation, type CalendarDay } from '@astryxdesign/core/Calendar';
import { ActionButton } from './ActionButton';
import { Icon } from './Icon';
import '../styles/shared/calendar.css';

/** One visible-month owner for a calendar and its related summaries. */
export function useCalendarMonthView() {
  const navigation = useCalendarNavigation({ numberOfMonths: 1 });
  const grid = useCalendarDays({
    year: navigation.baseMonth.year,
    month: navigation.baseMonth.month,
    weekStartsOn: 1,
    hasVariableRowCount: false,
  });
  return { ...navigation, ...grid };
}

type CalendarMonth = ReturnType<typeof useCalendarMonthView>;

interface Props {
  calendar: CalendarMonth;
  ariaLabel: string;
  renderDay: (day: CalendarDay) => ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  showGrid?: boolean;
  scrollClassName?: string;
}

/** Read-only month presentation; date selection belongs to SmartDatePicker. */
export function CalendarMonthView({ calendar, ariaLabel, renderDay, actions, children, showGrid = true, scrollClassName = '' }: Props) {
  const headingId = useId();
  const today = new Date();
  return <div className="pmo-calendar pmo-calendar-scope pmo-calendar-frame">
    <div className="pmo-calendar-toolbar">
      <h2 id={headingId} className="pmo-calendar-title" aria-live="polite" aria-atomic="true">{calendar.monthYearLabel}</h2>
      <div className="pmo-calendar-navigation">
        <ActionButton aria-label="Previous month" title="Previous month" onClick={() => calendar.navigateMonth(-1)}><Icon name="chevron_left" /></ActionButton>
        <ActionButton aria-label="Next month" title="Next month" onClick={() => calendar.navigateMonth(1)}><Icon name="chevron_right" /></ActionButton>
        {actions}
      </div>
    </div>
    {children}
    {showGrid && <div className={('pmo-calendar-scroll ' + scrollClassName).trim()} tabIndex={0} role="region" aria-label={ariaLabel}>
      <div className="pmo-calendar-month-grid" role="table" aria-labelledby={headingId}>
        <div className="pmo-calendar-weekdays" role="row">
          {calendar.dayNames.map((name, index) => <span key={index} role="columnheader">{name}</span>)}
        </div>
        {calendar.weeks.map(week => <div key={week[0].iso} className="pmo-calendar-week" role="row">
          {week.map(day => {
            const isToday = day.date.year === today.getFullYear() && day.date.month === today.getMonth() + 1 && day.date.day === today.getDate();
            return <div key={day.iso} className="pmo-calendar-cell" role="cell" data-date={day.iso}
              data-outside={day.isOutside || undefined} data-today={isToday || undefined}>
              <time className="pmo-calendar-day-label" dateTime={day.iso} aria-current={isToday ? 'date' : undefined}
                aria-label={new Date(day.iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>{day.dayNumber}</time>
              {renderDay(day)}
            </div>;
          })}
        </div>)}
      </div>
    </div>}
  </div>;
}
