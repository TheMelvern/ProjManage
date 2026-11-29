import { lazy, Suspense, type ReactNode } from 'react';
import type { TeamAllocation, TimelineItem } from './ProjectPlan';

export interface ScheduleProps {
  tasks: TimelineItem[];
  team: TeamAllocation[];
  actions?: ReactNode;
  projectName?: string;
  start?: string;
  end?: string;
  view: 'List' | 'Kanban' | 'Gantt';
  change?: (index:number,change:Partial<TimelineItem>)=>void;
  edit?: (index: number) => void;
}

const Board = lazy(() => import('./SvarSchedule'));
const Chart = lazy(() => import('./DhtmlxSchedule'));

export function ScheduleGrid(props: ScheduleProps) {
  const Schedule = props.view === 'Kanban' ? Board : Chart;
  return <Suspense fallback={<p role="status">Loading schedule…</p>}>{props.view==='Kanban' && props.actions && <div className="plan-tools">{props.actions}</div>}<Schedule {...props}/></Suspense>;
}
