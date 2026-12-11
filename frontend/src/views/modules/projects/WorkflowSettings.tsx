import { InlineNotice } from '../../../components/Feedback';
import { SmartSelect } from '../../../components/SmartSelect';
import { defaultWorkflow,planningViews,statusDefaults,workTypes,type WorkflowConfig } from './workflowConfig';
import './WorkflowSettings.css';

export function WorkflowSettings({value,onChange,method,error}:{value?:WorkflowConfig;onChange:(value:WorkflowConfig|undefined)=>void;method:string;error?:string}){
  return <details className="workflow-settings"><summary>Advanced workflow settings</summary>
    <p className="hint">Choose enabled work types, status labels, story estimation and available planning views. These settings are submitted with the charter for approval.</p>
    <label className="workflow-toggle pmo-native-option"><input type="checkbox" checked={!!value} onChange={event=>onChange(event.target.checked?defaultWorkflow():undefined)}/> Use custom project workflow</label>
    {value&&<div className="workflow-config-grid">
      <fieldset><legend>Work item types</legend>{workTypes.map(type=><label key={type} className="workflow-toggle pmo-native-option"><input type="checkbox" checked={value.workTypes.includes(type)} disabled={(method==='HYBRID'||method==='WATERFALL')&&['TASK','MILESTONE'].includes(type)&&value.workTypes.includes(type)} onChange={event=>onChange({...value,workTypes:event.target.checked?[...value.workTypes,type]:value.workTypes.filter(item=>item!==type)})}/>{type[0]+type.slice(1).toLowerCase()}</label>)}</fieldset>
      <fieldset><legend>Lifecycle labels</legend>{Object.entries(statusDefaults).map(([key,label])=><label key={key}>{label}<input aria-label={label+' status label'} value={value.statusLabels[key]??''} maxLength={40} onChange={event=>onChange({...value,statusLabels:{...value.statusLabels,[key]:event.target.value}})}/></label>)}</fieldset>
      <fieldset><legend>Story estimation</legend><SmartSelect ariaLabel="Story estimation method" modelValue={value.estimateMode} options={[{value:'POINTS',label:'Story points'},{value:'HOURS',label:'Planned hours'},{value:'NONE',label:'No estimates'}]} onChange={mode=>onChange({...value,estimateMode:String(mode) as WorkflowConfig['estimateMode']})}/></fieldset>
      <fieldset><legend>Planning views</legend>{planningViews.map(([key,label])=><label key={key} className="workflow-toggle pmo-native-option"><input type="checkbox" checked={value.views.includes(key)} onChange={event=>onChange({...value,views:event.target.checked?[...value.views,key]:value.views.filter(item=>item!==key)})}/>{label}</label>)}</fieldset>
      {error&&<InlineNotice tone="danger">{error}</InlineNotice>}
    </div>}
  </details>;
}
export function WorkflowSummary({value}:{value:WorkflowConfig}){
  return <dl className="workflow-summary"><div><dt>Enabled work types</dt><dd>{value.workTypes.join(', ')}</dd></div><div><dt>Story estimation</dt><dd>{({POINTS:'Story points',HOURS:'Planned hours',NONE:'No estimates'})[value.estimateMode]}</dd></div><div><dt>Lifecycle</dt><dd>{Object.values(value.statusLabels).join(' → ')}</dd></div><div><dt>Planning views</dt><dd>{planningViews.filter(([key])=>value.views.includes(key)).map(([,label])=>label).join(', ')}</dd></div></dl>;
}
