import { useState } from 'react';
import { SearchField } from '../../../components/SearchField';
import { durationDays } from './ProjectPlan';
import type { ScheduleProps } from './ScheduleGrid';
import { ScheduleToolbar } from './ScheduleToolbar';
import './ScheduleList.css';

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function scheduleDates(start: string, end: string) {
  const from = new Date(start + 'T12:00:00');
  const to = new Date(end + 'T12:00:00');
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || to < from) return 'Unscheduled';
  if (start === end) return fullDate.format(from);
  return (from.getFullYear() === to.getFullYear() ? shortDate : fullDate).format(from) + ' – ' + fullDate.format(to);
}

export default function ScheduleList({ tasks, team, edit, views, actions }: ScheduleProps) {
  const [query, setQuery] = useState('');
  const names = new Map(team.map(member => [member.userId, member.name]));
  const filter = query.trim().toLowerCase();
  const rows = tasks.map((task,index) => ({ task, index, title: task.title || 'Untitled task',
    assignee: names.get(task.assigneeId ?? '') || 'Unassigned' }))
    .filter(row => !filter || [row.title, row.assignee, row.task.milestone ? 'milestone' : 'task']
      .some(value => value.toLowerCase().includes(filter)));

  return <>
    <ScheduleToolbar views={views} actions={actions}>
      {tasks.length>0 && <SearchField aria-label="Filter schedule" placeholder="Find work or assignee" value={query} onChange={event => setQuery(event.target.value)} />}
    </ScheduleToolbar>
    {rows.length ? <div className="schedule-list-panel pmo-table-region" role="region" aria-label="Scheduled work list" tabIndex={0}>
      <table className="schedule-list pmo-data-table" aria-label="Scheduled work" role="table">
        <thead role="rowgroup"><tr role="row">
          <th scope="col" role="columnheader">Work item</th><th scope="col" role="columnheader">Assignee</th>
          <th scope="col" role="columnheader">Dates</th><th scope="col" role="columnheader" className="pmo-data-numeric">Estimate</th>
        </tr></thead>
        <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row.index}>
          <th scope="row" role="rowheader">
            {edit ? <button type="button" className="schedule-work-title" onClick={() => edit(row.index)}>{row.title}</button> : row.title}
            {row.task.milestone && <small className="schedule-list-meta">Milestone</small>}
          </th>
          <td role="cell"><span className="schedule-mobile-label" aria-hidden="true">Assignee</span>{row.assignee}</td>
          <td role="cell">
            <span className="schedule-mobile-label" aria-hidden="true">Dates</span>{scheduleDates(row.task.start,row.task.end)}
            {!row.task.milestone && <small className="schedule-list-meta">{durationDays(row.task)} calendar days</small>}
          </td>
          <td role="cell" className="pmo-data-numeric"><span className="schedule-mobile-label" aria-hidden="true">Estimate</span>{row.task.milestone ? '—' : (row.task.plannedHours ?? 0) + ' h'}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="schedule-list-empty" role="status">{filter ? 'No work matches your search.' : 'No work scheduled yet.'}</p>}
  </>;
}
