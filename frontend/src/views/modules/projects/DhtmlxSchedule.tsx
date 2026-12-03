import { Icon } from '../../../components/Icon';
import { SearchField } from '../../../components/SearchField';
import { useEffect, useRef, useState } from 'react';
import { Gantt, type GanttStatic } from 'dhtmlx-gantt';
import 'dhtmlx-gantt/codebase/dhtmlxgantt.css';
import './DhtmlxSchedule.css';
import type { ScheduleProps } from './ScheduleGrid';
import { ScheduleToolbar } from './ScheduleToolbar';

const localDate = (day:string) => new Date(day+'T00:00:00');
const formatDay = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});

function htmlText(text:string) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

function gridWidth(view: ScheduleProps['view'], width: number) {
  return view === 'Gantt' ? Math.min(300,Math.max(112,width*.36)) : width;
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

export default function DhtmlxSchedule({tasks,team,start,end,projectName,view,edit,change,views,actions}:ScheduleProps) {
  const container=useRef<HTMLDivElement>(null);
  const instance=useRef<GanttStatic|null>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState('');
  const [filterOpen,setFilterOpen]=useState(false);
  const [scale,setScale]=useState('Auto');
  const [expanded,setExpanded]=useState(false);
  const [message,setMessage]=useState('');
  const live=useRef({tasks,change,query});
  live.current={tasks,change,query};
  const writable=Boolean(change);
  const isGantt=view==='Gantt';
  const rowHeight=isGantt?34:40;
  const scaleHeight=46;
  const rowCount=tasks.length+(isGantt && (tasks.length || end) ? 1+Number(Boolean(end)) : 0);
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
    chart.templates.task_text=()=>'';
    chart.templates.timeline_cell_class=(_task,date)=>[0,6].includes(date.getDay())?'schedule-weekend':'';
    chart.config.readonly=!writable;
    chart.config.smart_rendering=true;
    chart.config.drag_move=false;
    chart.config.drag_resize=false;
    chart.config.drag_progress=false;
    chart.config.drag_links=writable;
    chart.config.details_on_dblclick=false;
    chart.config.show_chart=view==='Gantt';
    chart.config.show_unscheduled=true;
    chart.config.row_height=rowHeight;
    chart.config.bar_height=12;
    chart.config.min_column_width=42;
    chart.config.grid_resize=false;
    chart.config.show_progress=false;
    chart.templates.grid_file=chart.templates.grid_folder=()=>'';
    chart.templates.task_class=(_start,_end,task)=>task.type==='milestone'?'plan-milestone':task.id==='plan-root'?'plan-summary':'plan-work';
    chart.config.scale_height=scaleHeight;
    const columns:GanttStatic['config']['columns']=view==='Gantt' ? [
      {name:'text',label:'Task name',tree:true,width:'*',min_width:115},
      {name:'range',label:'Date range',width:105},
    ] : [
      {name:'text',label:'Task',width:'*',min_width:110},
      {name:'owner',label:'Assignee',width:110},
      {name:'hours',label:'Hours',width:48,align:'center'},
      {name:'start_date',label:'Start date',width:87,align:'center',template:task=>task.unscheduled?'—':chart.date.date_to_str('%Y-%m-%d')(task.start_date!)},
      {name:'duration',label:'Days',width:44,align:'center'},
      {name:'range',label:'Date range',width:115},
    ];
    let compact=view==='Gantt' && host.clientWidth<540;
    chart.config.columns=compact ? columns.filter(column=>column.name!=='range') : columns;
    chart.config.grid_width=gridWidth(view,host.clientWidth);
    for(const column of columns){
      if(!writable)break;
      if(column.name==='text')column.editor={type:'text',map_to:'rawTitle'};
      if(column.name==='duration' || column.name==='hours')column.editor={type:'number',map_to:column.name,min:column.name==='duration'?1:0};
      if(column.name==='start_date')column.editor={type:'date',map_to:'start_date'};
    }
    const inline=chart.ext.inlineEditors;
    inline.attachEvent('onBeforeEditStart',({id,columnName})=>{
      const task=live.current.tasks[Number(id)-1];
      return writable && !!task && !(task.milestone && ['duration','hours'].includes(columnName)) && !(columnName==='start_date' && task.predecessor!=null);
    });
    inline.attachEvent('onBeforeSave',({id,columnName,newValue})=>{
      const index=Number(id)-1;
      const save=live.current.change;
      if(!save)return false;
      const value=Number(newValue);
      if(columnName==='text' && String(newValue).trim() && String(newValue).trim().length<=200)save(index,{title:String(newValue).trim()});
      else if(columnName==='duration' && Number.isInteger(value) && value>=1 && value<=3650)save(index,{duration:value});
      else if(columnName==='hours' && value>=0 && value<=100000 && Number.isInteger(value*4))save(index,{plannedHours:value});
      else if(columnName==='start_date' && newValue instanceof Date && Number.isFinite(newValue.getTime()))save(index,{start:chart.date.date_to_str('%Y-%m-%d')(newValue)});
      else {setMessage('Enter a valid task name, date, duration or quarter-hour estimate.');return false;}
      setMessage('');
      return false; // The draft owns the change and recalculates linked tasks.
    });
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
    chart.attachEvent('onTaskClick',(id,event)=>{
      if(Number(id)>0 && !(event?.target as Element)?.closest('.gantt_cell') && !document.fullscreenElement)editor.current?.(Number(id)-1);
      return true;
    });
    chart.init(host);
    const today=installTodayIndicator(chart,host);
    today.sync();
    const observer=new ResizeObserver(()=>{
      const width=host.clientWidth;
      chart.config.grid_width=gridWidth(view,width);
      const nextCompact=view==='Gantt' && width<540;
      if(compact!==nextCompact){
        compact=nextCompact;
        chart.config.columns=compact ? columns.filter(column=>column.name!=='range') : columns;
        chart.render();
      } else chart.setSizes();
      today.sync();
    });
    observer.observe(host);
    return ()=>{observer.disconnect();today.remove();instance.current=null;try{chart.destructor();}catch{/* The schedule may already be detached during a wizard state transition. */}};
  },[view,writable,rowHeight,scaleHeight]);
  useEffect(()=>{instance.current?.refreshData();},[query]);

  useEffect(()=>{
    const chart=instance.current;
    if(!chart)return;
    const bounds=[start,end,...tasks.flatMap(t=>[t.start,t.end])].filter((d):d is string=>Boolean(d)).sort();
    const first=localDate(bounds[0] || new Date().toISOString().slice(0,10));
    const last=bounds.length?localDate(bounds[bounds.length-1]):new Date(first);
    last.setDate(last.getDate()+1);
    const days=(last.getTime()-first.getTime())/86400000;
    first.setDate(first.getDate()-1);
    last.setDate(last.getDate()+1);
    const dayCapacity=Math.max(7,Math.floor(((container.current?.clientWidth ?? 900)-(chart.config.grid_width ?? 345))/52));
    chart.config.start_date=first;
    chart.config.end_date=new Date(Math.max(last.getTime(),first.getTime()+7*86400000));
    chart.config.scales=(scale==='Months' || (scale==='Auto' && days>180)) ? [{unit:'year',step:1,format:'%Y'},{unit:'month',step:1,format:'%M'}] :
      [{unit:'month',step:1,format:'%F, %Y'},(scale==='Weeks' || (scale==='Auto' && days>dayCapacity)) ? {unit:'week',step:1,format:'%j %M'} : {unit:'day',step:1,format:'%j, %D'}];
    const data=tasks.map((task,i)=>{
      const dated=Boolean(task.start && task.end);
      return {id:i+1,rawTitle:task.title,rawOwner:team.find(m=>m.userId===task.assigneeId)?.name || 'Unassigned',type:task.milestone?'milestone':'task',parent:view==='Gantt'?'plan-root':0,text:htmlText(task.title || 'Untitled task'),owner:htmlText(team.find(m=>m.userId===task.assigneeId)?.name || 'Unassigned'),
        hours:task.plannedHours ?? 0,range:dated?formatDay.format(localDate(task.start))+' – '+formatDay.format(localDate(task.end)):'Unscheduled',
        start_date:dated?localDate(task.start):undefined,unscheduled:!dated,duration:task.duration ?? (dated?Math.round((Date.parse(task.end)-Date.parse(task.start))/86400000)+1:1)};
    });
    const links=tasks.flatMap((t,i)=>t.predecessor!=null && tasks[t.predecessor]?.start && t.start
      ? [{id:i+1,source:t.predecessor+1,target:i+1,type:String(chart.config.links.finish_to_start ?? '0')}] : []);
    const rootOpen=!chart.isTaskExists('plan-root') || Boolean(chart.getTask('plan-root').$open);
    const tree=view==='Gantt' && (tasks.length || end) ? [
      {id:'plan-root',type:'project',readonly:true,text:htmlText(projectName || 'Project schedule'),open:rootOpen},
      ...data,
      ...(end?[{id:'plan-end',parent:'plan-root',type:'milestone',rawTitle:'Planned end',readonly:true,text:'Planned end',start_date:localDate(end),duration:0}]:[]),
    ] : data;
    chart.batchUpdate(()=>{chart.clearAll();chart.parse({data:tree,links});});
  },[tasks,team,start,end,projectName,view,writable,scale]);

  return <div ref={panel} className={isGantt?'compact-project-gantt chart-panel':'chart-panel'}>
    <ScheduleToolbar views={views} actions={actions}>
      {isGantt && <button type="button" onClick={()=>{const chart=instance.current;if(chart){const now=new Date();if(now<chart.config.start_date! || now>chart.config.end_date!)setMessage('Today is outside the project schedule.');else {chart.showDate(now);setMessage('');}}}}>Today</button>}
      <button type="button" aria-expanded={filterOpen} onClick={()=>{setFilterOpen(!filterOpen);if(filterOpen)setQuery('');}}><Icon name="tune"/>Filter</button>
      {isGantt && <select aria-label="Timeline scale" value={scale} onChange={e=>setScale(e.target.value)}>{['Auto','Days','Weeks','Months'].map(unit=><option key={unit}>{unit}</option>)}</select>}
      {edit && tasks.length>0 && <details className="schedule-task-picker">
        <summary aria-label="Edit task"><Icon name="edit"/><span className="schedule-tool-label">Edit task</span></summary>
        <div className="schedule-task-options">{tasks.map((task,i)=>
          <button type="button" key={i} onClick={event=>{
            event.currentTarget.closest('details')?.removeAttribute('open');
            edit(i);
          }}>{task.title || 'Untitled task'}</button>)}</div>
      </details>}
      <button type="button" aria-label={expanded?'Exit full screen':'Full screen'} title={expanded?'Exit full screen':'Full screen'} onClick={toggleFullscreen}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg></button>
    </ScheduleToolbar>
    {filterOpen && <div className="plan-filter"><SearchField autoFocus aria-label="Filter schedule" placeholder="Find task, assignee or milestone" value={query} onChange={e=>setQuery(e.target.value)} /></div>}
    {message && <p className="schedule-message" role="status">{message}</p>}
    <div ref={container} aria-label={isGantt?'Project Gantt chart':'Project task list'}
      style={{width:'100%',height:expanded?'calc(100dvh - 100px)':chartHeight}}/>
  </div>;
}
