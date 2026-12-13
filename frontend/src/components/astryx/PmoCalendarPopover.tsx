import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Calendar, useCalendarConstraints, type ISODateString } from '@astryxdesign/core/Calendar';
import { parseISO } from '@astryxdesign/core/Calendar/utils';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { ActionButton } from '../ActionButton';
import { isCalendarDate, localCalendarDate, type CalendarDateConstraint } from '../calendarDate';
import '@astryxdesign/core/astryx.css';

interface Props {
  modelValue: string;
  min?: string;
  max?: string;
  required?: boolean;
  dateConstraints?: ReadonlyArray<CalendarDateConstraint>;
  onChange: (value: string) => void;
  onReady: () => void;
}
const unavailable: ReadonlyArray<CalendarDateConstraint> = [() => false];

function clampDate(value: ISODateString, min?: ISODateString, max?: ISODateString) {
  if (min && value < min) return min;
  if (max && value > max) return max;
  return value;
}

/** Lazily loaded public Astryx Calendar; no portal-wide theme provider. */
export default function PmoCalendarPopover({
  modelValue, min, max, required, dateConstraints, onChange, onReady,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const didFocus = useRef(false);
  const pendingFocusMonth = useRef<string | null>(null);
  const value = isCalendarDate(modelValue) ? modelValue : null;
  const lower = isCalendarDate(min) ? min : undefined;
  const upper = isCalendarDate(max) ? max : undefined;
  const invalidBounds = (!!min && !lower) || (!!max && !upper) || (!!lower && !!upper && lower > upper);
  const constraints = useMemo(
    () => invalidBounds ? unavailable : dateConstraints,
    [invalidBounds, dateConstraints],
  );
  const today = localCalendarDate();
  const [focusDate, setFocusDate] = useState<ISODateString>(() => clampDate(value || today, lower, upper));
  const { isDateDisabled } = useCalendarConstraints({ min: lower, max: upper, dateConstraints: constraints });

  useLayoutEffect(() => {
    // A bounds change may move the visible month, but must never rewrite the
    // caller's selected value. Keep a still-available month where possible.
    if (lower && upper && lower > upper) return;
    const bounded = clampDate(focusDate, lower, upper);
    if (bounded.slice(0, 7) !== focusDate.slice(0, 7)) {
      if (root.current?.contains(document.activeElement)) pendingFocusMonth.current = bounded.slice(0, 7);
      setFocusDate(bounded);
    }
  }, [focusDate, lower, upper]);

  useEffect(onReady, [onReady]);

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    // A layout-state update can flush an old passive effect. Recover focus only
    // after the target month has committed, never into the disappearing grid.
    const pending = pendingFocusMonth.current;
    if (pending && pending !== focusDate.slice(0, 7)) return;
    const active = document.activeElement;
    const ownsFocus = container.contains(active) || active === document.body;
    const disabledFocus = active instanceof HTMLElement && container.contains(active)
      && active.matches('button[data-date][aria-disabled="true"]');
    if (didFocus.current && !disabledFocus && !(pending && ownsFocus)) {
      pendingFocusMonth.current = null;
      return;
    }
    pendingFocusMonth.current = null;
    didFocus.current = true;
    const target = container.querySelector<HTMLElement>('button[data-date][tabindex="0"]:not([aria-disabled="true"])')
      || container.querySelector<HTMLElement>('button[data-date]:not([aria-disabled="true"])')
      || container.querySelector<HTMLElement>('button:not(:disabled):not([aria-disabled="true"])')
      || container.closest<HTMLElement>('[role="dialog"]');
    target?.focus();
  }, [focusDate, lower, upper, constraints]);

  const pick = (next: ISODateString) => {
    // The footer and day activation share the released constraints hook.
    if (!isDateDisabled(parseISO(next))) onChange(next);
  };

  return <InternationalizationProvider locale="en-GB" calendar="gregory">
    <div ref={root} className="pmo-calendar-content">
      <Calendar mode="single" value={value} min={lower} max={upper}
        dateConstraints={constraints} focusDate={focusDate} onFocusDateChange={setFocusDate}
        weekStartsOn={1} hasOutsideDays={false} hasVariableRowCount={false}
        className="pmo-calendar-picker" data-pmo-calendar="astryx" onChange={pick} />
      {invalidBounds && <p className="pmo-calendar-message" role="status">Date limits are unavailable.</p>}
      <div className="date-footer">
        <ActionButton variant="tertiary" size="compact" disabled={required}
          onClick={() => { if (!required) onChange(''); }}>Clear</ActionButton>
        <ActionButton variant="tertiary" size="compact" disabled={isDateDisabled(parseISO(today))}
          onClick={() => pick(today)}>Today</ActionButton>
      </div>
    </div>
  </InternationalizationProvider>;
}
