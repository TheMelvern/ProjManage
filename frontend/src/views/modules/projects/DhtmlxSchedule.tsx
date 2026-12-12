import { Icon } from '../../../components/Icon';
import { SearchField } from '../../../components/SearchField';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gantt, type GanttStatic } from 'dhtmlx-gantt';
import 'dhtmlx-gantt/codebase/dhtmlxgantt.css';
import './DhtmlxSchedule.css';
import type { ScheduleProps } from './ScheduleGrid';
import { ScheduleToolbar } from './ScheduleToolbar';

const localDate = (day:string) => new Date(day+'T00:00:00');
const formatDay = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});
const sprintDays = 14;
const dayMs = 86400000;

function htmlText(text:string) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

function gridWidth(width: number) {
  return Math.min(300,Math.max(112,width*.36));
}

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/dayMs;
}

function configureSprintScale(chart: GanttStatic, first: Date, last: Date) {
  const anchorDay = calendarDay(first);
  const sprintIndex = (date: Date) => Math.floor((calendarDay(date)-anchorDay)/sprintDays);
  const dates = chart.date as typeof chart.date & {
    sprint_start: (date: Date) => Date;
    add_sprint: (date: Date, increment: number) => Date;
  };
  dates.sprint_start = date => chart.date.add(first,sprintIndex(date)*sprintDays,'day');
  dates.add_sprint = (date,increment) => chart.date.add(date,increment*sprintDays,'day');
  chart.config.scales = [{
    unit:'sprint',step:1,
    format:(date: Date)=>'<span class="sprint-scale-label"><strong>Sprint '+(sprintIndex(date)+1)+'</strong><small>'+formatDay.format(date)+'</small></span>',
  }];
  chart.config.start_date = first;
  chart.config.end_date = dates.add_sprint(first,Math.max(1,Math.ceil((calendarDay(last)-anchorDay)/sprintDays)));
}

function installTodayIndicator(chart:GanttStatic,host:HTMLElement) {
  let indicator:HTMLDivElement|null=null;
  const sync=()=>{
    const timeline=host.querySelector<HTMLElement>('.gantt_task');
    if(!timeline)return;
    if(!indicator || !indicator.isConnected){
      indicator=document.createElement('div');
      indicator.className='schedule-today';
      indicator.setAttribute('aria-hidden','true');
      timeline.appendChild(indicator);
    }
    const position=chart.posFromDate(new Date());
    const scroll=chart.getScrollState();
    const visibleWidth=timeline.clientWidth;
    if(position == null || position<scroll.x || position>scroll.x+visibleWidth){
      indicator.hidden=true;
      return;
    }
    indicator.hidden=false;
    indicator.style.left=(position-scroll.x)+'px';
    indicator.style.top=(chart.config.scale_height ?? 0)+'px';
  };
  chart.attachEvent('onGanttRender',sync);
  chart.attachEvent('onGanttScroll',sync);
  return {sync,remove:()=>indicator?.remove()};
}

type ScheduleTreeIcon = {
  target: HTMLElement;
  name: 'expand_more' | 'chevron_right';
  key: number;
};

export default function DhtmlxSchedule({tasks,team,start,end,projectName,view,edit,change,views,actions}:ScheduleProps) {
  const container=useRef<HTMLDivElement>(null);
  const instance=useRef<GanttStatic|null>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState('');
  const [filterOpen,setFilterOpen]=useState(false);
  const [scale,setScale]=useState('Auto');
  const [expanded,setExpanded]=useState(false);
  const [message,setMessage]=useState('');
  const [treeIcons,setTreeIcons]=useState<ScheduleTreeIcon[]>([]);
  const live=useRef({tasks,change,query});
  live.current={tasks,change,query};
  const writable=Boolean(change);
  const agile=view==='Sprints';
  const rowHeight=34;
  const scaleHeight=46;
  const rowCount=tasks.length+(!agile && (tasks.length || end) ? 1+Number(Boolean(end)) : 0);
  const chartHeight=rowCount ? Math.min(520,scaleHeight+rowCount*rowHeight+18) : 174;
  useEffect(()=>{
    const onFullscreen=()=>setExpanded(document.fullscreenElement===panel.current);
    document.addEventListener('fullscreenchange',onFullscreen);
    return ()=>document.removeEventListener('fullscreenchange',onFullscreen);
  },[]);
  async function toggleFullscreen(){
    try {
      if(document.fullscreenElement===panel.current) await document.exitFullscreen();
      else await panel.current?.requestFullscreen();
    } catch {setMessage('Full screen is unavailable in this browser.');}
  }
  const editor=useRef(edit);
  useEffect(()=>{editor.current=edit;},[edit]);

  useEffect(()=>{
    const host=container.current;
    if(!host)return;
    const chart=Gantt.getGanttInstance();
    instance.current=chart;
    chart.setSkin(document.documentElement.dataset.theme==='dark'?'dark':'terrace');
    chart.templates.task_text=(_start,_end,task)=>agile && task.type==='task' ? String(task.owner || '') : '';
    chart.templates.timeline_cell_class=(_task,date)=>!agile && [0,6].includes(date.getDay())?'schedule-weekend':'';
    chart.config.readonly=!writable;
    chart.config.smart_rendering=true;
    chart.config.drag_move=false;
    chart.config.drag_resize=false;
    chart.config.drag_progress=false;
    chart.config.drag_links=writable && !agile;
    chart.config.details_on_dblclick=false;
    chart.config.show_chart=true;
    chart.config.show_unscheduled=true;
    chart.config.row_height=rowHeight;
    chart.config.bar_height=agile?22:12;
    chart.config.min_column_width=agile?106:42;
    chart.config.grid_resize=false;
    chart.config.show_progress=false;
    chart.templates.grid_file=chart.templates.grid_folder=()=>'';
    // Gantt owns the toggle and its delegated click/keyboard behavior. React
    // supplies only the glyph, keeping the icon in the shared Astryx adapter.
    chart.templates.grid_open=item=>{
      const open=Boolean(item.$open);
      const label=htmlText(String(chart.locale.labels.aria_toggle_row || 'Toggle row'));
      return '<div class="gantt_tree_icon gantt_'+(open?'close':'open')+
        '" role="button" aria-label="'+label+'" aria-expanded="'+open+
        '" data-pmo-tree-toggle="'+(open?'expanded':'collapsed')+'"></div>';
    };
    chart.templates.task_class=(_start,_end,task)=>task.type==='milestone'?'plan-milestone':task.id==='plan-root'?'plan-summary':'plan-work';
    chart.config.scale_height=scaleHeight;
    const columns:GanttStatic['config']['columns']=[
      {name:'text',label:'Work item',tree:!agile,width:'*',min_width:110},
      ...(!agile ? [{name:'range',label:'Date range',width:105}] : []),
    ];
    let compact=!agile && host.clientWidth<540;
    chart.config.columns=compact ? columns.filter(column=>column.name!=='range') : columns;
    chart.config.grid_width=gridWidth(host.clientWidth);
    chart.attachEvent('onBeforeLinkAdd',(_id,link)=>{
      const source=Number(link.source)-1,target=Number(link.target)-1;
      if(!live.current.change || !live.current.tasks[source] || !live.current.tasks[target] || source>=target || String(link.type)!==String(chart.config.links.finish_to_start)){
        setMessage('Link the finish of an earlier task to the start of a later task.');return false;
      }
      live.current.change(target,{predecessor:source});setMessage('');return false;
    });
    chart.attachEvent('onBeforeTaskDisplay',(id,task)=>{
      const filter=live.current.query.trim().toLowerCase();
      return !filter || id==='plan-root' || [task.rawTitle,task.rawOwner,task.type].some(v=>String(v ?? '').toLowerCase().includes(filter));
    });
    chart.attachEvent('onTaskClick',id=>{
      if(Number(id)>0 && !document.fullscreenElement)editor.current?.(Number(id)-1);
      return true;
    });
    // Gantt replaces rendered rows during filtering, virtual scrolling and
    // expansion. Publish new portal hosts only when their identity/state changes;
    // adding the portal SVG itself must not schedule another React render.
    let iconsActive=true;
    let iconSequence=0;
    let publishedIcons:ScheduleTreeIcon[]=[];
    const iconKeys=new WeakMap<HTMLElement,number>();
    const syncTreeIcons=()=>{
      if(!iconsActive)return;
      const targets=Array.from(host.querySelectorAll<HTMLElement>('[data-pmo-tree-toggle]'));
      const nextIcons:ScheduleTreeIcon[]=targets.map(target=>{
        let key=iconKeys.get(target);
        if(key===undefined){key=++iconSequence;iconKeys.set(target,key);}
        return {target,key,name:target.dataset.pmoTreeToggle==='expanded'?'expand_more':'chevron_right'};
      });
      if(nextIcons.length===publishedIcons.length && nextIcons.every((icon,index)=>
        icon.target===publishedIcons[index].target && icon.name===publishedIcons[index].name))return;
      publishedIcons=nextIcons;
      setTreeIcons(nextIcons);
    };
    const iconObserver=new MutationObserver(syncTreeIcons);
    iconObserver.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['data-pmo-tree-toggle']});
    setTreeIcons([]);
    chart.init(host);
    const today=installTodayIndicator(chart,host);
    today.sync();
    const observer=new ResizeObserver(()=>{
      const width=host.clientWidth;
      chart.config.grid_width=gridWidth(width);
      const nextCompact=!agile && width<540;
      if(compact!==nextCompact){
        compact=nextCompact;
        chart.config.columns=compact ? columns.filter(column=>column.name!=='range') : columns;
        chart.render();
      } else chart.setSizes();
      today.sync();
    });
    observer.observe(host);
    return ()=>{
      iconsActive=false;
      iconObserver.disconnect();
      observer.disconnect();
      today.remove();
      instance.current=null;
      try{chart.destructor();}catch{/* The schedule may already be detached during a wizard state transition. */}
    };
  },[agile,writable,rowHeight,scaleHeight]);
  useEffect(()=>{instance.current?.refreshData();},[query]);

  useEffect(()=>{
    const chart=instance.current;
    if(!chart)return;
    const bounds=[start,end,...tasks.flatMap(t=>[t.start,t.end])].filter((d):d is string=>Boolean(d)).sort();
    const first=localDate(bounds[0] || new Date().toISOString().slice(0,10));
    const last=bounds.length?localDate(bounds[bounds.length-1]):new Date(first);
    last.setDate(last.getDate()+1);
    const days=(last.getTime()-first.getTime())/86400000;
    if(agile) configureSprintScale(chart,first,last);
    else {
      first.setDate(first.getDate()-1);
      last.setDate(last.getDate()+1);
      const dayCapacity=Math.max(7,Math.floor(((container.current?.clientWidth ?? 900)-(chart.config.grid_width ?? 345))/52));
      chart.config.start_date=first;
      chart.config.end_date=new Date(Math.max(last.getTime(),first.getTime()+7*dayMs));
      chart.config.scales=(scale==='Months' || (scale==='Auto' && days>180)) ? [{unit:'year',step:1,format:'%Y'},{unit:'month',step:1,format:'%M'}] :
        [{unit:'month',step:1,format:'%F, %Y'},(scale==='Weeks' || (scale==='Auto' && days>dayCapacity)) ? {unit:'week',step:1,format:'%j %M'} : {unit:'day',step:1,format:'%j, %D'}];
    }
    const data=tasks.map((task,i)=>{
      const dated=Boolean(task.start && task.end);
      return {id:i+1,rawTitle:task.title,rawOwner:team.find(m=>m.userId===task.assigneeId)?.name || 'Unassigned',type:task.milestone?'milestone':'task',parent:agile?0:'plan-root',text:htmlText(task.title || 'Untitled task'),owner:htmlText(team.find(m=>m.userId===task.assigneeId)?.name || 'Unassigned'),
        hours:task.plannedHours ?? 0,range:dated?formatDay.format(localDate(task.start))+' – '+formatDay.format(localDate(task.end)):'Unscheduled',
        start_date:dated?localDate(task.start):undefined,unscheduled:!dated,duration:task.duration ?? (dated?Math.round((Date.parse(task.end)-Date.parse(task.start))/86400000)+1:1)};
    });
    const links=agile?[]:tasks.flatMap((t,i)=>t.predecessor!=null && tasks[t.predecessor]?.start && t.start
      ? [{id:i+1,source:t.predecessor+1,target:i+1,type:String(chart.config.links.finish_to_start ?? '0')}] : []);
    const rootOpen=!chart.isTaskExists('plan-root') || Boolean(chart.getTask('plan-root').$open);
    const tree=!agile && (tasks.length || end) ? [
      {id:'plan-root',type:'project',readonly:true,text:htmlText(projectName || 'Project schedule'),open:rootOpen},
      ...data,
      ...(end?[{id:'plan-end',parent:'plan-root',type:'milestone',rawTitle:'Planned end',readonly:true,text:'Planned end',start_date:localDate(end),duration:0}]:[]),
    ] : data;
    chart.batchUpdate(()=>{chart.clearAll();chart.parse({data:tree,links});});
  },[tasks,team,start,end,projectName,agile,writable,scale]);

  return <div ref={panel} className={agile?'compact-project-gantt chart-panel sprint-chart':'compact-project-gantt chart-panel'}>
    <ScheduleToolbar views={views} actions={actions}>
      <button type="button" onClick={()=>{const chart=instance.current;if(chart){const now=new Date();if(now<chart.config.start_date! || now>chart.config.end_date!)setMessage('Today is outside the project schedule.');else {chart.showDate(now);setMessage('');}}}}>Today</button>
      <button type="button" aria-expanded={filterOpen} onClick={()=>{setFilterOpen(!filterOpen);if(filterOpen)setQuery('');}}><Icon name="tune"/>Filter</button>
      {!agile && <select aria-label="Timeline scale" value={scale} onChange={e=>setScale(e.target.value)}>{['Auto','Days','Weeks','Months'].map(unit=><option key={unit}>{unit}</option>)}</select>}
      {edit && tasks.length>0 && <details className="schedule-task-picker" onKeyDown={event=>{if(event.key==='Escape'&&event.currentTarget.open){event.preventDefault();event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}>
        <summary aria-label="Edit task"><Icon name="edit"/><span className="schedule-tool-label">Edit task</span></summary>
        <div className="schedule-task-options pmo-popover">{tasks.map((task,i)=>
          <button type="button" key={i} onClick={event=>{
            event.currentTarget.closest('details')?.removeAttribute('open');
            edit(i);
          }}>{task.title || 'Untitled task'}</button>)}</div>
      </details>}
      <button type="button" aria-label={expanded?'Exit full screen':'Full screen'} title={expanded?'Exit full screen':'Full screen'} onClick={toggleFullscreen}><Icon name={expanded?'fullscreen_exit':'fullscreen'}/></button>
    </ScheduleToolbar>
    {filterOpen && <div className="plan-filter"><SearchField autoFocus aria-label="Filter schedule" placeholder="Find task, assignee or milestone" value={query} onChange={e=>setQuery(e.target.value)} /></div>}
    {message && <p className="schedule-message" role="status">{message}</p>}
    <div ref={container} aria-label={agile?'Sprint timeline':'Project Gantt chart'}
      style={{width:'100%',height:expanded?'calc(100dvh - 100px)':chartHeight}}/>
    {treeIcons.map(icon=>createPortal(<Icon name={icon.name}/>,icon.target,icon.key))}
  </div>;
}
