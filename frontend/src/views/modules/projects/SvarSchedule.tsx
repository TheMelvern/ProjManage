import { useMemo } from 'react';
import { Kanban, Willow as BoardTheme, WillowDark as DarkBoardTheme } from '@svar-ui/react-kanban';
import '@svar-ui/react-kanban/all.css';
import type { ScheduleProps } from './ScheduleGrid';

const boardColumns = ['To do', 'In progress', 'Blocked', 'Done'].map(label=>({ id:label, label, addCard:false }));
function localDate(value?:string) { return value ? new Date(value+'T00:00:00') : undefined; }
const dayLabel = new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric'});

export default function SvarSchedule({tasks,team,edit}:ScheduleProps) {
  const dark = document.documentElement.dataset.theme === 'dark';
  const Board = dark ? DarkBoardTheme : BoardTheme;
  const rows = useMemo(()=>tasks.map((task,index)=>{
    const from=localDate(task.start), to=localDate(task.end);
    return { id:index+1, text:task.title || 'Untitled task', assignee:team.find(m=>m.userId===task.assigneeId)?.name || 'Unassigned',
      effort:task.plannedHours ?? 0, range:from && to ? dayLabel.format(from)+' – '+dayLabel.format(to) : 'Unscheduled',
      start:from, duration:task.duration ?? (from && to ? Math.round((to.getTime()-from.getTime())/86400000)+1 : 1) };
  }),[tasks,team]);
  function openCard(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const card = target.closest<HTMLElement>('[data-kanban-card-id]');
    if (card && edit) edit(Number(card.dataset.kanbanCardId)-1);
  }
  return <div className="portal-svar board-view" onClick={e=>openCard(e.target)}
    onKeyDown={e=>{if(edit && (e.key==='Enter' || e.key===' ') && (e.target as Element).closest('[data-kanban-card-id]')){e.preventDefault();openCard(e.target);}}}><Board><Kanban readonly columns={boardColumns}
    cards={rows.map(row=>({...row,label:row.text,column:'To do'}))}
    
    cardContent={({card})=><div className="svar-card-content"><strong>{card.label}</strong><small>{card.assignee} · {card.effort} h</small><small>{card.range}</small></div>}/></Board></div>;
}
