import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import api from '../../../api/axiosConfig';
import { InlineNotice, LoadingState } from '../../../components/Feedback';
import {ActionButton} from '../../../components/ActionButton';
import {SmartSelect} from '../../../components/SmartSelect';
import {statusLabel,type WorkflowConfig} from './workflowConfig';
import './DeliveryAnalytics.css';

type Unit='POINTS'|'HOURS'|'COUNT';
type Metric={recordedAt:string;kind:string;unit:Unit;total:number;remaining:number;completed:number;storyCount:number;unestimated:number};
type Sprint={number:number;name:string;status:string;startDate:string|null;endDate:string|null;history:Metric[];complete:Metric|null;hasBaseline:boolean};
type Analytics={states:Record<string,number>;total:number;sprints:Sprint[];velocity:{number:number;name:string;unit:Unit;completed:number;committed:number|null;unestimated:number}[];cycleTime:{count:number;averageHours:number|null;medianHours:number|null};cycleWindowDays:number;historyAvailableSince:string|null};
const unitLabel=(unit:Unit)=>unit==='HOURS'?'hours':unit==='COUNT'?'stories':'points';
const number=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2});
const day=(value:string)=>new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});

function Burndown({sprint}:{sprint:Sprint}){
  const data=sprint.history;
  const chart=useRef<SVGSVGElement>(null);
  const [chartWidth,setChartWidth]=useState(752);
  const comparable=data.length>0&&data.every(point=>point.unit===data[data.length-1].unit);
  useLayoutEffect(()=>{
    const element=chart.current;
    if(!element)return;
    // Keep one SVG unit per CSS pixel on narrow screens. Shrinking the fixed
    // desktop viewBox also shrinks its axis/date text below the caption size.
    const resize=()=>{
      const width=element.getBoundingClientRect().width;
      if(width>0)setChartWidth(Math.min(752,width));
    };
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(element);
    return()=>observer.disconnect();
  },[comparable]);
  if(!data.length)return <p className="empty">No measured history yet. A sprint starts recording when its start is approved, or an active sprint receives an approved change.</p>;
  const last=data[data.length-1],unit=last.unit;
  const left=48,top=18,right=chartWidth-24,bottom=170;
  const times=data.map(point=>Date.parse(point.recordedAt));
  const min=times[0],max=Math.max(min+1,times[times.length-1]);
  const ceiling=Math.max(1,...data.map(point=>point.total));
  const x=(i:number)=>left+(right-left)*(times[i]-min)/(max-min);
  const y=(v:number)=>bottom-(bottom-top)*v/ceiling;
  const line=(key:'remaining'|'total')=>data.map((point,i)=>x(i)+','+y(point[key])).join(' ');
  return <>
    {comparable?<><div className="delivery-chart-key"><span><i className="remaining-key"/>Remaining</span><span><i className="scope-key"/>Approved scope</span><small>{unitLabel(unit)}</small></div>
    <svg ref={chart} className="delivery-chart" viewBox={'0 0 '+chartWidth+' 214'} role="img" aria-label={'Burndown for '+sprint.name+', '+unitLabel(unit)+', '+number(last.remaining)+' remaining'}>
      {[0,.25,.5,.75,1].map(fraction=><g key={fraction}><line x1={left} x2={right} y1={y(ceiling*fraction)} y2={y(ceiling*fraction)} className="delivery-gridline"/><text x={left-7} y={y(ceiling*fraction)+4} textAnchor="end">{number(ceiling*fraction)}</text></g>)}
      <polyline points={line('total')} className="delivery-scope-line"/><polyline points={line('remaining')} className="delivery-remaining-line"/>
      {data.map((point,i)=><circle key={i} cx={x(i)} cy={y(point.remaining)} r={4} className="delivery-point"><title>{point.kind} · {new Date(point.recordedAt).toISOString()} · {number(point.remaining)} remaining</title></circle>)}
      <text x={left} y={195}>{day(data[0].recordedAt)}</text><text x={right} y={195} textAnchor="end">{day(last.recordedAt)}</text>
    </svg></>:<p className="empty">Estimation units changed. Recorded values are not combined on a single scale.</p>}
    <div className="delivery-metrics pmo-metrics"><article className="pmo-metric"><small>Last recorded scope</small><strong>{number(last.total)}</strong></article><article className="pmo-metric"><small>Remaining {unitLabel(unit)}</small><strong>{number(last.remaining)}</strong></article><article className="pmo-metric"><small>Completed {unitLabel(unit)}</small><strong>{number(last.completed)}</strong></article><article className="pmo-metric"><small>Unestimated stories</small><strong>{last.unestimated}</strong></article></div>
    {!sprint.hasBaseline&&<p className="hint">Partial history: a verified start baseline was not captured for this sprint.</p>}
    {last.unestimated>0&&<p className="hint">Unestimated stories are counted separately and contribute no numeric estimate. They are not treated as zero estimates.</p>}
    <details><summary>Recorded approval measurements ({data.length})</summary><div className="delivery-scroll pmo-table-region" tabIndex={0} role="region" aria-label="Recorded approval measurements"><table className="pmo-data-table"><thead><tr>{['Recorded','Event','Unit','Scope','Remaining','Completed','Unestimated'].map(label=><th scope="col" key={label} className={['Scope','Remaining','Completed','Unestimated'].includes(label)?'pmo-data-numeric':undefined}>{label}</th>)}</tr></thead><tbody>{data.map((point,i)=><tr key={i}><td>{new Date(point.recordedAt).toLocaleString()}</td><td className="delivery-event">{point.kind}</td><td className="delivery-unit">{unitLabel(point.unit)}</td><td className="pmo-data-numeric">{number(point.total)}</td><td className="pmo-data-numeric">{number(point.remaining)}</td><td className="pmo-data-numeric">{number(point.completed)}</td><td className="pmo-data-numeric">{point.unestimated}</td></tr>)}</tbody></table></div></details>
  </>;
}

export function DeliveryAnalytics({projectId,config,revision=0}:{projectId:string;config?:WorkflowConfig|null;revision?:number}){
  const [data,setData]=useState<Analytics|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[selected,setSelected]=useState('');
  useEffect(()=>{const controller=new AbortController();setLoading(true);setError('');setData(null);
    void api.get<{data:Analytics}>('/projects/'+encodeURIComponent(projectId)+'/analytics',{signal:controller.signal}).then(({data})=>{if(!controller.signal.aborted)setData(data.data);}).catch(()=>{if(!controller.signal.aborted)setError('Unable to load delivery analytics.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();},[projectId,refresh,revision]);
  const sprint=data?.sprints.find(item=>String(item.number)===selected)??data?.sprints.find(item=>item.status==='ACTIVE')??data?.sprints[data.sprints.length-1];
  const completed=data?.states.DONE??0;
  return <section className="panel delivery-analytics" aria-label="Delivery analytics"><div className="section-title"><div><h2>Delivery analytics</h2><p className="hint">Measured approved changes, not pending requests.</p></div><ActionButton onClick={()=>setRefresh(n=>n+1)}>Refresh analytics</ActionButton></div>
    {loading&&<LoadingState label="Loading analytics…"/>}{error&&<InlineNotice tone="danger">{error}</InlineNotice>}
    {data&&<>
      <div className="delivery-metrics pmo-metrics"><article className="pmo-metric"><small>Work completed</small><strong>{data.total?Math.round(completed/data.total*100)+'%':'—'}</strong><span>{completed} of {data.total} executable {data.total===1?'item':'items'}</span></article><article className="pmo-metric"><small>Median cycle time</small><strong>{data.cycleTime.medianHours===null?'—':number(data.cycleTime.medianHours)+' h'}</strong><span>{data.cycleTime.count} measured cycles · last {data.cycleWindowDays} days</span></article><article className="pmo-metric"><small>Average cycle time</small><strong>{data.cycleTime.averageHours===null?'—':number(data.cycleTime.averageHours)+' h'}</strong><span>From approved start to approved completion</span></article></div>
      <section className="delivery-section" aria-label="Work status"><h3>Work status</h3><div className="delivery-states">{Object.entries(data.states).map(([status,count])=><div key={status}><span>{statusLabel(status,config)}</span><progress aria-label={statusLabel(status,config)} value={count} max={Math.max(1,data.total)}/><strong>{count}</strong></div>)}</div></section>
      <section className="delivery-section" aria-label="Sprint burndown"><div className="section-title"><h3>Sprint burndown</h3>{data.sprints.length>0&&<SmartSelect ariaLabel="Analytics sprint" modelValue={String(sprint?.number??'')} options={data.sprints.map(item=>({value:String(item.number),label:item.name}))} onChange={value=>setSelected(String(value))}/>}</div>{sprint?<Burndown sprint={sprint}/>:<p className="empty">No sprints available. Sprint burndown is optional for continuous-flow projects.</p>}</section>
      <section className="delivery-section" aria-label="Sprint velocity"><h3>Sprint velocity</h3>{!data.velocity.length?<p className="empty">No recorded sprint completion yet.</p>:<>{(['POINTS','HOURS','COUNT'] as Unit[]).map(unit=>{const rows=data.velocity.filter(item=>item.unit===unit);if(!rows.length)return null;const max=Math.max(1,...rows.map(row=>Math.max(row.completed,row.committed??0)));return <div className="velocity-group" key={unit}><h4>{unitLabel(unit)}</h4>{rows.map(row=><div className="velocity-row" key={row.number}><span>{row.name}<small>{row.unestimated} unestimated</small></span><div><progress aria-label={row.name+' completed '+unitLabel(unit)} value={row.completed} max={max}/><small>{number(row.completed)} completed · {row.committed===null?'baseline unavailable':number(row.committed)+' committed'}</small></div></div>)}</div>;})}</>}</section>
      <p className="hint">{data.historyAvailableSince?'Recorded history begins '+day(data.historyAvailableSince)+'.':'No approval-based history has been recorded yet.'} Older sprint activity is not backfilled. Cycle time excludes epics and completions without a measured start. Velocity uses the closure snapshot, before unfinished stories move to backlog.</p>
    </>}
  </section>;
}
