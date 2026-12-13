import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { ActionButton } from './ActionButton';
import '../styles/shared/feedback.css';

export type FeedbackTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
const toneIcons: Record<FeedbackTone, string> = { neutral:'info',info:'info',success:'task_alt',warning:'warning_amber',danger:'warning_amber' };

export function StatusBadge({tone='neutral',icon,children}:{tone?:FeedbackTone;icon?:string;children:ReactNode}) {
  return <span className="record-state" data-tone={tone}>{icon && <Icon name={icon} purpose="status"/>}{children}</span>;
}
function Message({tone,children,announce=true}:{tone:FeedbackTone;children:ReactNode;announce?:boolean}) {
  return <div className="pmo-feedback-message" role={announce?(tone==='danger'?'alert':'status'):undefined}>
    <Icon name={toneIcons[tone]} purpose="status"/><span>{children}</span>
  </div>;
}
export function InlineNotice({tone='info',children,announce=true,action}:{tone?:FeedbackTone;children:ReactNode;announce?:boolean;action?:ReactNode}) {
  return <div className="pmo-inline-notice" data-tone={tone}><Message tone={tone} announce={announce}>{children}</Message>
    {action && <div className="pmo-feedback-action">{action}</div>}
  </div>;
}
export function LoadingState({label,skeletonRows=0,announce=true}:{label:string;skeletonRows?:number;announce?:boolean}) {
  return <div className="pmo-loading">
    <div className="pmo-loading-label" role={announce?'status':undefined}><span className="pmo-loading-spinner" aria-hidden="true"/>{label}</div>
    {skeletonRows>0&&<div className="pmo-skeleton" aria-hidden="true">{Array.from({length:Math.min(6,Math.floor(skeletonRows))},(_,i)=><span key={i}/>)}</div>}
  </div>;
}
/** A caller-controlled toast: no auto-dismiss, persistence or business side effects. */
export function ToastNotice({tone='info',children,onDismiss,placement='floating',dismissLabel='Dismiss message'}:{tone?:FeedbackTone;children:ReactNode;onDismiss:()=>void;placement?:'floating'|'inline';dismissLabel?:string}) {
  return <div className="pmo-toast" data-tone={tone} data-placement={placement}>
    <Message tone={tone}>{children}</Message>
    <ActionButton variant="tertiary" size="compact" data-icon-only="true" aria-label={dismissLabel} title={dismissLabel} onClick={onDismiss}><Icon name="close" purpose="action"/></ActionButton>
  </div>;
}
