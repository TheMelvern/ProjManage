import {useId,useState} from 'react';
import {ActionButton} from '../../../components/ActionButton';
import {SmartSelect} from '../../../components/SmartSelect';
import {SmartDatePicker} from '../../../components/SmartDatePicker';
import {SearchField} from '../../../components/SearchField';
import {PremiumComposeDialog} from '../../../components/PremiumComposeDialog';
import {FieldError,fieldErrorProps} from '../../../components/FieldError';
import {EmptyState} from '../../../components/EmptyState';
import {InlineNotice,LoadingState,StatusBadge,ToastNotice} from '../../../components/Feedback';
import {FilterSummary} from '../../../components/FilterSummary';
import {Tooltip} from '../../../components/Tooltip';
import {Icon,ICON_NAMES} from '../../../components/Icon';
import {PlanningApproachPicker} from '../projects/PlanningApproachPicker';
import type {PlanningApproach} from '../projects/deliveryMethod';
import './DesignSystem.css';

const variants=['primary','secondary','tertiary','danger'] as const;
const surfaces=[['Canvas','canvas'],['Surface','surface'],['Secondary surface','surface-alt'],['Field fill','input'],['Text','text'],['Muted','muted'],['Control boundary','control-border'],['Accent','accent']] as const;
const mondayClosure=[(date:Date)=>date.getDay()!==1];
const semantic=[['Information','info'],['Success','success'],['Warning','warning'],['Danger','danger']] as const;

export function DesignSystem(){
  const invalidId=useId(),selectId=useId(),dateId=useId(),disabledId=useId(),dialogSelectId=useId(),requiredDateId=useId(),disabledDateId=useId(),closureDateId=useId();
  const toastTriggerId=useId();
  const [previewToast,setPreviewToast]=useState(false);
  const [previewFilter,setPreviewFilter]=useState(true);
  const [name,setName]=useState('Sample project');
  const [search,setSearch]=useState('');
  const [select,setSelect]=useState<string|number>('Agile');
  const [date,setDate]=useState('2026-12-15');
  const [dateBounds,setDateBounds]=useState({min:'2026-12-10',max:'2026-12-20'});
  const [requiredDate,setRequiredDate]=useState('2026-12-15');
  const [closureDate,setClosureDate]=useState('2026-12-15');
  const [checked,setChecked]=useState(true);
  const [radio,setRadio]=useState('one');
  const [toggle,setToggle]=useState(false);
  const [view,setView]=useState('Overview');
  const [scheduleView,setScheduleView]=useState('Timeline');
  const [catalogueActive,setCatalogueActive]=useState(false);
  const [approach,setApproach]=useState<PlanningApproach|''>('SPRINT');
  const [open,setOpen]=useState(false);
  const [invalid,setInvalid]=useState('');
  const [notice,setNotice]=useState('');
  const report=(value:string)=>setNotice(value+' activated (preview only).');
  return <main className="operational-page design-system" aria-labelledby="design-system-title">
    <header className="operational-heading"><div><h1 id="design-system-title">Design system</h1><p className="hint">Interactive reference for the UI design ecosystem. Uses the current workspace appearance. Examples never change project or account data.</p></div></header>
    <section className="design-section" aria-labelledby="design-colours"><h2 id="design-colours">Colour and typography</h2>
      <div className="design-swatches">{surfaces.map(([label,key])=><div key={key} className="design-swatch"><span style={{backgroundColor:'var(--pmo-'+key+')'}} aria-hidden="true"/><strong>{label}</strong><small>{'--pmo-'+key}</small></div>)}</div>
      <div className="design-feedback">{semantic.map(([label,key])=><StatusBadge key={key} tone={key} icon={key==='success'?'task_alt':key==='warning'||key==='danger'?'warning_amber':'info'}>{label}</StatusBadge>)}</div>
      <div className="design-type"><strong>Page heading · 22px</strong><h2>Section heading</h2><h3>Subsection</h3><p>Body text · Inter · The quick brown fox jumps over the lazy dog.</p><small>Caption · Secondary text</small></div>
    </section>
    <section className="design-section" aria-labelledby="design-icons"><h2 id="design-icons">Icons</h2>
      <p className="hint">The shared catalogue uses official Bootstrap Icons through the Astryx renderer, with stable filled navigation and shortcut silhouettes, outline routine actions and utility icons, and filled semantic status icons. Selection uses colour and surface rather than changing navigation geometry. The catalogue previews both official glyph variants.</p>
      <div className="design-icon-samples" role="group" aria-label="Icon sizes">
        <span data-icon-sample="action"><Icon name="edit" purpose="action"/>16 px action</span>
        <span data-icon-sample="navigation"><Icon name="home" purpose="navigation"/>18 px navigation slot</span>
        <span data-icon-sample="shortcut"><Icon name="delivery" purpose="shortcut"/>28 px shortcut slot</span>
        <span data-icon-sample="utility"><Icon name="notifications" purpose="utility"/>18 px utility slot</span>
        <span data-icon-sample="status"><Icon name="info" purpose="status"/>16 px status</span>
        <span data-icon-sample="disclosure"><Icon name="expand_more" purpose="disclosure"/>12 px disclosure</span>
        <span data-icon-sample="unread"><Icon name="unread" purpose="unread"/>8 px unread</span>
      </div>
      <div className="design-row"><ActionButton aria-pressed={catalogueActive} onClick={()=>setCatalogueActive(value=>!value)}>Preview active icons</ActionButton><span className="design-caption">{catalogueActive?'Active variants':'Default variants'}</span></div>
      <ul className="design-icon-grid" data-icon-catalogue data-icon-count={ICON_NAMES.length}>{ICON_NAMES.map(icon=><li key={icon}><Icon name={icon} purpose="inherit" selected={catalogueActive}/><span>{icon.replace(/_/g,' ')}</span></li>)}</ul>
      <div className="design-row">
        <ActionButton data-icon-only="true" aria-label="Preview icon action" title="Preview icon action" onClick={()=>report('Preview icon action')}><Icon name="edit"/></ActionButton>
        <ActionButton data-icon-only="true" aria-label="Disabled icon action" title="Disabled icon action" disabled><Icon name="edit"/></ActionButton>
      </div>
    </section>
    <section className="design-section" aria-labelledby="design-actions"><h2 id="design-actions">Actions</h2>
      <div className="design-action-grid">{variants.map(variant=><div key={variant}><span className="design-caption">{variant}</span><ActionButton variant={variant} onClick={()=>report(variant)}>{variant}</ActionButton><ActionButton variant={variant} disabled>Disabled</ActionButton></div>)}</div>
      <div className="design-row"><ActionButton size="compact" onClick={()=>report('Compact')}>Compact</ActionButton><ActionButton size="medium" onClick={()=>report('Medium')}>Medium</ActionButton><ActionButton onClick={()=>report('Standard')}>Standard</ActionButton><ActionButton size="compact" data-icon-only="true" aria-label="Edit preview" title="Edit preview" onClick={()=>report('Icon action')}><Icon name="edit"/></ActionButton><ActionButton aria-pressed={toggle} onClick={()=>setToggle(!toggle)}>Toggle action</ActionButton><ActionButton disabled aria-busy="true">Submitting…</ActionButton></div>
      <div className="design-row"><button className="pmo-control primary" type="button" onClick={()=>report('Legacy primary')}>Legacy primary</button><button className="pmo-control" type="button" onClick={()=>report('Legacy secondary')}>Legacy secondary</button><button className="pmo-control danger" type="button" onClick={()=>report('Legacy danger')}>Legacy danger</button></div>
      <p role="status" className="design-caption">{notice||'Activate an example to check behaviour. Tab through the actions to check keyboard focus.'}</p>
    </section>
    <section className="design-section" aria-labelledby="design-view-controls"><h2 id="design-view-controls">View controls</h2>
      <nav className="pmo-view-controls" data-treatment="underline" aria-label="Preview view navigation">{['Overview','Details','Activity'].map(item=><button key={item} type="button" aria-pressed={view===item} onClick={()=>setView(item)}>{item}</button>)}</nav>
      <nav className="pmo-view-controls" data-treatment="segment" aria-label="Preview schedule views">{['Timeline','List'].map(item=><button key={item} type="button" aria-pressed={scheduleView===item} onClick={()=>setScheduleView(item)}>{item}</button>)}</nav>
    </section>
    <section className="design-section" aria-labelledby="design-fields"><h2 id="design-fields">Fields and selection</h2>
      <div className="design-field-grid">
        <label>Text input<input value={name} onChange={event=>setName(event.target.value)}/></label>
        <label>Search field<SearchField aria-label="Preview search" placeholder="Search work" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        <div className="design-field"><label htmlFor={selectId}>Delivery method</label><SmartSelect id={selectId} ariaLabel="Preview delivery method" modelValue={select} options={['Agile','Waterfall','Hybrid']} onChange={setSelect}/></div>
        <div className="design-field"><label htmlFor={invalidId}>Required example</label><input {...fieldErrorProps(invalidId,invalid.trim()?'':'Enter a project name.')} value={invalid} onChange={event=>setInvalid(event.target.value)}/><FieldError fieldId={invalidId} message={invalid.trim()?'':'Enter a project name.'}/></div>
        <label>Disabled field<input disabled defaultValue="Unavailable"/></label>
        <div className="design-field"><label htmlFor={disabledId}>Disabled select</label><SmartSelect id={disabledId} disabled ariaLabel="Disabled preview select" modelValue="Agile" options={['Agile']} onChange={()=>{}}/></div>
        <label>Read-only field<input readOnly value="Approved record"/></label>
        <label>Description<textarea rows={3} defaultValue="Project scope and assumptions."/></label>
        <div className="design-field"><span className="design-caption">Native controls</span><label className="pmo-native-option"><input type="checkbox" checked={checked} onChange={event=>setChecked(event.target.checked)}/>Include work</label><label className="pmo-native-option"><input type="checkbox" role="switch" checked={toggle} onChange={event=>setToggle(event.target.checked)}/>Enable setting</label><label className="pmo-native-option"><input type="radio" name="preview-choice" checked={radio==='one'} onChange={()=>setRadio('one')}/>Option one</label><label className="pmo-native-option"><input type="radio" name="preview-choice" checked={radio==='two'} onChange={()=>setRadio('two')}/>Option two</label></div>
      </div>
      <PlanningApproachPicker value={approach} onChange={setApproach}/>
    </section>
    <section className="design-section" aria-labelledby="design-calendars"><h2 id="design-calendars">Calendars</h2>
      <p className="hint">All date fields share the same calendar, keyboard behaviour and appearance. Bounds include both endpoints. Changing a rule preserves the selected value for the form to validate.</p>
      <div className="design-field-grid">
        <div className="design-field"><label htmlFor={dateId}>Planned date</label><SmartDatePicker id={dateId} ariaLabel="Preview planned date" modelValue={date} min={dateBounds.min} max={dateBounds.max} onChange={setDate}/><output className="design-caption" aria-label="Preview date value">{date||'empty'}</output></div>
        <div className="design-field"><label htmlFor={requiredDateId}>Required bounded date</label><SmartDatePicker id={requiredDateId} ariaLabel="Required bounded date" modelValue={requiredDate} min="2026-12-10" max="2026-12-20" required onChange={setRequiredDate}/><output className="design-caption" aria-label="Required date value">{requiredDate||'empty'}</output></div>
        <div className="design-field"><label htmlFor={disabledDateId}>Disabled planned date</label><SmartDatePicker id={disabledDateId} ariaLabel="Disabled planned date" modelValue="2026-12-15" min="2026-12-10" max="2026-12-20" disabled onChange={()=>{}}/></div>
        <div className="design-field"><label htmlFor={closureDateId}>Monday closure date</label><SmartDatePicker id={closureDateId} ariaLabel="Monday closure date" modelValue={closureDate} min="2026-12-10" max="2026-12-20" dateConstraints={mondayClosure} onChange={setClosureDate}/><output className="design-caption" aria-label="Monday closure value">{closureDate||'empty'}</output></div>
      </div>
      <div className="design-row"><ActionButton size="compact" onClick={()=>setDateBounds({min:'2026-12-16',max:'2026-12-18'})}>Use later date bounds</ActionButton><ActionButton size="compact" onClick={()=>setDateBounds({min:'2025-01-01',max:'2027-12-31'})}>Use wide date bounds</ActionButton><ActionButton size="compact" onClick={()=>setDateBounds({min:'2027-01-10',max:'2027-01-20'})}>Use January date bounds</ActionButton><ActionButton size="compact" onClick={()=>setDateBounds({min:'2026-12-10',max:'2026-12-20'})}>Restore date bounds</ActionButton></div>
    </section>
    <section className="design-section" aria-labelledby="design-dialogs"><h2 id="design-dialogs">Dialogs and feedback</h2><p className="hint">Verify focus trapping, Escape dismissal, restored focus and nested dropdown behaviour.</p><ActionButton variant="primary" onClick={()=>setOpen(true)}>Open preview dialog</ActionButton>
      <PremiumComposeDialog open={open} title="Preview dialog" description="This form does not save anything." onClose={()=>setOpen(false)} footer={<><ActionButton onClick={()=>setOpen(false)}>Cancel</ActionButton><ActionButton variant="primary" onClick={()=>{setOpen(false);report('Dialog submit');}}>Confirm preview</ActionButton></>}><div className="design-field-grid"><label>Project name<input defaultValue="Sample project"/></label><div className="design-field"><label htmlFor={dialogSelectId}>Method</label><SmartSelect id={dialogSelectId} ariaLabel="Dialog method" modelValue={select} options={['Agile','Waterfall','Hybrid']} onChange={setSelect}/></div></div></PremiumComposeDialog>
    </section>
    <section className="design-section" aria-labelledby="design-feedback-preview" data-feedback-preview><h2 id="design-feedback-preview">Empty state</h2><EmptyState icon="folder_open" title="No matching records" description="Try a different search or clear the filters." ><ActionButton size="medium" onClick={()=>report('Clear filters')}>Clear filters</ActionButton></EmptyState></section>
    <section className="design-section" aria-labelledby="design-shared-feedback" data-feedback-components><h2 id="design-shared-feedback">Shared feedback</h2>
      <div className="design-feedback"><StatusBadge>Draft</StatusBadge>{semantic.map(([label,key])=><StatusBadge key={key} tone={key}>{label}</StatusBadge>)}</div>
      {semantic.map(([label,key])=><InlineNotice key={key} tone={key} announce={false}>{label} feedback example.</InlineNotice>)}
      <LoadingState label="Loading example records…" skeletonRows={3} announce={false}/>
      <div className="design-row"><ActionButton id={toastTriggerId} onClick={()=>setPreviewToast(true)}>Preview toast</ActionButton><Tooltip text="This preview changes no project data.">{props=><ActionButton {...props}>Preview tooltip</ActionButton>}</Tooltip></div>
      {previewToast&&<ToastNotice tone="success" onDismiss={()=>{setPreviewToast(false);document.getElementById(toastTriggerId)?.focus();}}>Preview saved. No project data was changed.</ToastNotice>}
      <ActionButton onClick={()=>setPreviewFilter(true)}>Restore example filter</ActionButton>
      <FilterSummary chips={previewFilter?[{key:'example',label:'Status',value:'In progress'}]:[]} count={previewFilter?1:3} total={3} noun="example records" onRemove={()=>setPreviewFilter(false)} onClear={()=>setPreviewFilter(false)}/>
    </section>
    <section className="design-section" aria-labelledby="design-tables"><h2 id="design-tables">Tables and status</h2><div className="design-table-scroll pmo-table-region" role="region" tabIndex={0} aria-label="Example work items table"><table className="pmo-data-table"><thead><tr><th scope="col">Work item</th><th scope="col">State</th><th scope="col" className="pmo-data-numeric">Estimate</th><th scope="col">Action</th></tr></thead><tbody>{semantic.map(([label,key],i)=><tr key={key}><td>Example item {i+1}</td><td><StatusBadge tone={key}>{label}</StatusBadge></td><td className="pmo-data-numeric">{i+1} h</td><td><ActionButton size="compact" onClick={()=>report('Table action')}>View</ActionButton></td></tr>)}</tbody></table></div></section>
  </main>;
}
