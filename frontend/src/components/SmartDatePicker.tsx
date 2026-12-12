import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type CalendarRenderer from './astryx/PmoCalendarPopover';
import { Icon } from './Icon';
import { displayCalendarDate, isCalendarDate, type CalendarDateConstraint } from './calendarDate';
import '../styles/shared/calendar.css';

type CalendarComponent = typeof CalendarRenderer;
type CalendarLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; Component: CalendarComponent }
  | { status: 'failed'; error: unknown };
let loadedCalendar: CalendarComponent | undefined;
let calendarImport: Promise<CalendarComponent> | undefined;

// Keep the JS/CSS boundary deferred until opening. Explicit loaded state avoids
// React's Suspense retry throttle after a visible loading fallback.
function loadCalendar() {
  return calendarImport ??= import('./astryx/PmoCalendarPopover').then(module => {
    loadedCalendar = module.default;
    return loadedCalendar;
  });
}

export interface SmartDatePickerProps {
  modelValue?: string;
  id?: string;
  ariaLabel?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  dateConstraints?: ReadonlyArray<CalendarDateConstraint>;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  onChange: (value: string) => void;
}

/** Shared date-only facade. Calendar behavior and CSS have one owner. */
export function SmartDatePicker({
  modelValue = '', id, ariaLabel, min, max, disabled, required, dateConstraints,
  onChange, 'aria-invalid': invalid, 'aria-describedby': describedBy,
}: SmartDatePickerProps) {
  const requiredHint = useId();
  const popupId = useId();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [calendar, setCalendar] = useState<CalendarLoadState>(() => loadedCalendar
    ? { status: 'loaded', Component: loadedCalendar }
    : { status: 'loading' });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const onReady = useCallback(() => setReady(true), []);

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open || disabled || calendar.status !== 'loading') return;
    let cancelled = false;
    loadCalendar().then(Component => {
      if (!cancelled) setCalendar({ status: 'loaded', Component });
    }, error => {
      // Active load failures still reach the existing route error boundary.
      if (!cancelled) setCalendar({ status: 'failed', error });
    });
    // A closed, disabled or unmounted field must not acquire focus on resolution.
    return () => { cancelled = true; };
  }, [open, disabled, calendar.status]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !popup.current || !trigger.current) return;
    const panel = popup.current;
    const anchor = trigger.current;
    // The native top layer keeps nested form calendars out of clipping ancestors,
    // while the DOM ancestry keeps the current PMO appearance and dialog focus scope.
    panel.showPopover();
    const viewport = window.visualViewport;
    let frame = 0;
    const place = () => {
      const styles = getComputedStyle(panel);
      const gutter = parseFloat(styles.getPropertyValue('--pmo-space-4')) || 16;
      const gap = parseFloat(styles.getPropertyValue('--pmo-space-2')) || 8;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const leftEdge = (viewport?.offsetLeft ?? 0) + gutter;
      const topEdge = (viewport?.offsetTop ?? 0) + gutter;
      const rightEdge = leftEdge + width - gutter * 2;
      const bottomEdge = topEdge + height - gutter * 2;
      panel.style.maxWidth = Math.max(0, width - gutter * 2) + 'px';
      panel.style.maxHeight = Math.max(0, height - gutter * 2) + 'px';
      const anchorRect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const below = anchorRect.bottom + gap;
      const above = anchorRect.top - gap - panelRect.height;
      const preferredTop = below + panelRect.height <= bottomEdge ? below : above;
      const preferredLeft = styles.direction === 'rtl' ? anchorRect.right - panelRect.width : anchorRect.left;
      panel.style.left = Math.max(leftEdge, Math.min(preferredLeft, rightEdge - panelRect.width)) + 'px';
      panel.style.top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - panelRect.height)) + 'px';
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    observer.observe(anchor);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
    };
  }, [open]);

  if (open && !disabled && calendar.status === 'failed') throw calendar.error;
  const PmoCalendarPopover = calendar.status === 'loaded' ? calendar.Component : null;

  return <div ref={root} className={disabled ? 'date-select disabled' : 'date-select'}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
    <button id={id} ref={trigger} type="button" className="date-trigger" disabled={disabled}
      aria-label={ariaLabel || 'Choose date'} aria-expanded={open} aria-haspopup="dialog"
      aria-controls={open ? popupId : undefined}
      aria-invalid={invalid || (!!modelValue && !isCalendarDate(modelValue)) || undefined}
      aria-describedby={[describedBy, required ? requiredHint : undefined].filter(Boolean).join(' ') || undefined}
      onClick={() => {
        if (open) close();
        else { setReady(false); setOpen(true); }
      }}>
      <span>{displayCalendarDate(modelValue)}</span>
      <Icon name="calendar_month" purpose="action" selected={open} />
    </button>
    {required && <span id={requiredHint} className="date-required-hint">Required</span>}
    {open && <div ref={popup} id={popupId} popover="manual" tabIndex={-1}
      className="date-popover pmo-calendar pmo-calendar-scope"
      role="dialog" aria-label={ariaLabel || 'Date picker'} aria-busy={!ready}>
      {PmoCalendarPopover
        ? <PmoCalendarPopover modelValue={modelValue} min={min} max={max}
            required={required} dateConstraints={dateConstraints} onReady={onReady}
            onChange={value => { onChange(value); close(); }} />
        : <p className="pmo-calendar-loading" role="status">Loading calendar…</p>}
    </div>}
  </div>;
}
