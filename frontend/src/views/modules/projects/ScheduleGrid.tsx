import { LoadingState } from '../../../components/Feedback';
import { lazy, Suspense, type ReactNode } from 'react';
import type { TeamAllocation, TimelineItem } from './ProjectPlan';
import { ScheduleToolbar } from './ScheduleToolbar';

export interface ScheduleProps {
  tasks: TimelineItem[];
  team: TeamAllocation[];
  actions?: ReactNode;
  views?: ReactNode;
  projectName?: string;
  start?: string;
  end?: string;
  view: 'List' | 'Sprints' | 'Gantt';
  change?: (index:number,change:Partial<TimelineItem>)=>void;
  edit?: (index: number) => void;
}

const List = lazy(() => import('./ScheduleList'));
const Chart = lazy(() => import('./DhtmlxSchedule'));

export function ScheduleGrid(props: ScheduleProps) {
  const toolbar = <ScheduleToolbar views={props.views} actions={props.actions} />;
  return <div className="schedule-workspace">
    <Suspense fallback={<>{toolbar}<LoadingState label="Loading schedule…"/></>}>
      {props.view === 'List' ? <List {...props} /> : <Chart key={props.view} {...props} />}
    </Suspense>
  </div>;
}
