import {useEffect,useState} from 'react';
import api from '../../../api/axiosConfig';
import {ActionButton} from '../../../components/ActionButton';
import {SmartDatePicker} from '../../../components/SmartDatePicker';
import './ResourceCapacity.css';

interface CapacityRow {userId:string;name:string;charterHours:number;leaveHours:number;availableHours:number;plannedProjectHours:number;plannedOtherHours:number;unscheduledProjectHours:number;approvedHours:number;approvedProjectHours:number;remainingPlannedHours:number}
interface Capacity {weekStart:string;weekEnd:string;weeklyHours:number;workDays:number;rows:CapacityRow[];note:string}
const dateKey=(date:Date)=>date.toISOString().slice(0,10);
const monday=()=>{const now=new Date();return dateKey(new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-(now.getUTCDay()+6)%7)));};
const hours=(value:number)=>value.toLocaleString('en-US',{maximumFractionDigits:2})+' h';
export function ResourceCapacity({projectId,revision=0}:{projectId:string;revision?:number}){
  const [week,setWeek]=useState(monday),[data,setData]=useState<Capacity|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');setData(null);
    void api.get<{data:Capacity}>('/projects/'+encodeURIComponent(projectId)+'/capacity',{params:{week},signal:controller.signal}).then(({data})=>{if(!controller.signal.aborted)setData(data.data);}).catch(()=>{if(!controller.signal.aborted)setError('Capacity could not be loaded. Check your team access and connection.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[projectId,week,refresh,revision]);
  const sum=(key:keyof CapacityRow)=>data?.rows.reduce((n,row)=>n+Number(row[key]),0)??0;
  function move(days:number){setWeek(dateKey(new Date(Date.parse(data?.weekStart??week)+days*86400000)));}
  return <section className="panel capacity-panel" aria-label="Resource capacity">
    <div className="section-title"><div><h2>Weekly resource capacity</h2><p className="hint">Approved work, timesheets and team availability.</p></div></div>
    <div className="capacity-controls"><ActionButton onClick={()=>move(-7)} aria-label="Previous capacity week">Previous week</ActionButton>
      <SmartDatePicker modelValue={week} ariaLabel="Capacity week" onChange={value=>{if(value)setWeek(value);}}/>
      <ActionButton onClick={()=>move(7)} aria-label="Next capacity week">Next week</ActionButton><ActionButton onClick={()=>setRefresh(n=>n+1)}>Refresh capacity</ActionButton>
    </div>
    {loading&&<p role="status">Loading capacity…</p>}{error&&<p role="alert" className="alert error">{error}</p>}
    {data&&<>
      <p className="hint">{data.weekStart} – {data.weekEnd} · {data.weeklyHours} h standard week · {data.workDays} working days</p>
      <div className="capacity-metrics"><article><span>Available capacity</span><strong>{hours(sum('availableHours'))}</strong></article><article><span>Planned work across projects</span><strong>{hours(sum('plannedProjectHours')+sum('plannedOtherHours'))}</strong></article><article><span>Approved time</span><strong>{hours(sum('approvedHours'))}</strong></article><article><span>Overallocated members</span><strong>{data.rows.filter(row=>row.remainingPlannedHours<0).length}</strong></article></div>
      {!data.rows.length?<p className="empty">No active members in the approved project team.</p>:<div className="capacity-scroll" tabIndex={0} role="region" aria-label="Capacity by team member"><table><thead><tr>{['Team member','Available','This project','Other projects','Remaining','Approved time','Undated work'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{data.rows.map(row=><tr key={row.userId}><th scope="row">{row.name}<small>{hours(row.leaveHours)} approved leave · {hours(row.charterHours)} charter estimate</small></th><td>{hours(row.availableHours)}</td><td>{hours(row.plannedProjectHours)}</td><td>{hours(row.plannedOtherHours)}</td><td data-overallocated={row.remainingPlannedHours<0}>{hours(row.remainingPlannedHours)}{row.remainingPlannedHours<0&&<small>Overallocated</small>}</td><td>{hours(row.approvedHours)}<small>{hours(row.approvedProjectHours)} this project</small></td><td>{hours(row.unscheduledProjectHours)}</td></tr>)}</tbody></table></div>}
      <p className="hint">{data.note}</p>
    </>}
  </section>;
}
