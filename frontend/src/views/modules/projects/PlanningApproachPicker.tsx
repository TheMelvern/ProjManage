import { useId } from 'react';
import { Icon } from '../../../components/Icon';
import { planningApproaches, type PlanningApproach } from './deliveryMethod';
import './PlanningApproachPicker.css';

export function PlanningApproachPicker({value,onChange,disabled=false}:{
  value:PlanningApproach|'';onChange:(value:PlanningApproach)=>void;disabled?:boolean;
}) {
  const id=useId();
  return <fieldset className="planning-approach-picker" disabled={disabled}>
    <legend>Choose your planning approach</legend>
    <p className="planning-approach-hint">Choose how to organize and deliver your project. All views remain available, and switching approaches preserves your work.</p>
    <div className="planning-approach-options">
      {planningApproaches.map(option=><label key={option.value} className="planning-approach-option pmo-selection-card" data-selected={option.value===value}>
        <span className="planning-approach-top"><span className="planning-approach-icon"><Icon name={option.icon}/></span>
          <input type="radio" name={id} value={option.value} aria-label={option.label} checked={value===option.value} onChange={()=>onChange(option.value)}/></span>
        <span className="planning-approach-heading"><strong>{option.label}</strong><small>{option.subtitle}</small></span>
        <span className="planning-approach-description">{option.description}</span>
        <span className="planning-approach-features">{option.features.map(feature=><span key={feature}>{feature}</span>)}</span>
      </label>)}
    </div>
  </fieldset>;
}
