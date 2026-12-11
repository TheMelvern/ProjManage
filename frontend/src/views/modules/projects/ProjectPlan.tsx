import type { WorkflowConfig } from './workflowConfig';
import type { Sprint } from './SprintBacklog';
import type { AgileItem } from './AgileBacklog';
import { ScheduleGrid } from './ScheduleGrid';
import { deliveryScheduleView } from './deliveryMethod';
export interface TeamAllocation { userId: string; name: string; projectRole?: string; plannedHours: number }
export interface TimelineItem { milestone?: boolean; title: string; start: string; end: string; assigneeId?: string; plannedHours?: number; duration?: number; predecessor?: number | null }
export interface ProjectSetup { workflowConfig?:WorkflowConfig; backlog?: AgileItem[]; sprints?: Omit<Sprint,'status'>[]; team: TeamAllocation[]; timeline: TimelineItem[] }

const dayMs = 86400000;
export function durationDays(item: TimelineItem) {
  return item.duration ?? (Math.round((Date.parse(item.end)-Date.parse(item.start))/dayMs)+1 || 1);
}

export function scheduleTasks(items: TimelineItem[], projectStart: string) {
  const result: TimelineItem[] = [];
  for (const item of items) {
    const previous = item.predecessor == null ? undefined : result[item.predecessor];
    const start = previous?.end ? shiftDay(previous.end,1) : item.start || projectStart;
    const duration = item.milestone ? 0 : durationDays(item);
    result.push({...item,plannedHours:item.plannedHours ?? 0,start,duration,end:item.milestone ? start : start && duration >= 1 ? shiftDay(start,duration-1) : ''});
  }
  return result;
}

function shiftDay(day: string, count: number) {
  const time = Date.parse(day) + count * dayMs;
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0,10) : '';
}

export function TaskPlan({items,team}:{items:TimelineItem[];team:TeamAllocation[]}) {
  return <div className="pmo-table-region" role="region" aria-label="Planned tasks table" tabIndex={0}><table className="pmo-data-table"><thead><tr>{['Task','Assignee','Planned hours','Duration','Predecessor'].map(label=><th scope="col" key={label} className={['Planned hours','Duration'].includes(label)?'pmo-data-numeric':undefined}>{label}</th>)}</tr></thead>
    <tbody>{items.map((item,index)=><tr key={index}><td>{item.title}</td><td>{team.find(member=>member.userId===item.assigneeId)?.name || '—'}</td>
      <td className="pmo-data-numeric">{item.plannedHours ?? '—'}</td><td className="pmo-data-numeric">{durationDays(item)} d</td><td>{item.predecessor == null ? '—' : items[item.predecessor]?.title}</td></tr>)}</tbody></table></div>;
}

export function totalHours(team: TeamAllocation[]) {
  return team.reduce((sum, member) => sum + member.plannedHours, 0);
}

export function TeamPlan({ team, hours=true }: { team: TeamAllocation[]; hours?: boolean }) {
  return <div className="pmo-table-region" role="region" aria-label="Project team table" tabIndex={0}><table className="pmo-data-table"><thead><tr><th scope="col">Team member</th><th scope="col">Project role</th>{hours && <th scope="col" className="pmo-data-numeric">Planned hours</th>}</tr></thead>
    <tbody>{team.map(member => <tr key={member.userId}><td>{member.name}</td><td>{member.projectRole || "Team member"}</td>{hours && <td className="pmo-data-numeric">{member.plannedHours}</td>}</tr>)}</tbody>{hours && <tfoot><tr><th colSpan={2} scope="row">Total planned time</th><td className="pmo-data-numeric">{totalHours(team)} h</td></tr></tfoot>}
  </table></div>;
}

export function TimelinePreview({items, method, team,projectName,start,end}:{projectName?:string;start?:string;end?:string;items:TimelineItem[]; method:unknown; team:TeamAllocation[]}) {
  return items.length ? <ScheduleGrid projectName={projectName} start={start} end={end} tasks={items} team={team} view={deliveryScheduleView(method)}/> : null;
}
