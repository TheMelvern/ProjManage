import type { ReactNode } from 'react';
import './ScheduleToolbar.css';

export function ScheduleToolbar({ views, actions, children }: {
  views?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  if (!views && !actions && !children) return null;

  return <div className="schedule-controls">
    {views && <div className="schedule-controls-views">{views}</div>}
    {children && <div className="schedule-utilities" role="group" aria-label="Schedule tools">{children}</div>}
    {actions && <div className="schedule-controls-actions">{actions}</div>}
  </div>;
}
