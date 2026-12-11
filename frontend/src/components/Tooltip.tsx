import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import '../styles/shared/overlays.css';

/** A non-interactive supplementary description; the caller retains its accessible name. */
export function Tooltip({text,children}:{text:string;children:(props:{'aria-describedby':string})=>ReactNode}) {
  const id=useId(),host=useRef<HTMLSpanElement>(null),panel=useRef<HTMLSpanElement>(null);
  const hovering=useRef(false),focused=useRef(false),dismissed=useRef(false),timer=useRef<number|undefined>(undefined);
  const [open,setOpen]=useState(false);
  const cancel=()=>{if(timer.current!==undefined){window.clearTimeout(timer.current);timer.current=undefined;}};
  const sync=()=>setOpen(!dismissed.current&&(hovering.current||focused.current));
  const enter=()=>{cancel();if(!hovering.current&&!focused.current)dismissed.current=false;hovering.current=true;sync();};
  // Leave a small crossing interval between the trigger and the hoverable popup.
  const leave=()=>{cancel();timer.current=window.setTimeout(()=>{hovering.current=false;if(!focused.current)dismissed.current=false;sync();},160);};
  const dismiss=()=>{dismissed.current=true;setOpen(false);};
  useEffect(()=>()=>{if(timer.current!==undefined)window.clearTimeout(timer.current);},[]);
  useEffect(()=>{
    if(!open)return;
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape')return;
      dismissed.current=true;setOpen(false);event.preventDefault();event.stopPropagation();
    };
    document.addEventListener('keydown',escape,true);
    return ()=>document.removeEventListener('keydown',escape,true);
  },[open]);
  useLayoutEffect(()=>{
    if(!open||!host.current||!panel.current)return;
    const anchor=host.current,tip=panel.current,viewport=window.visualViewport;
    tip.showPopover();
    let frame=0;
    const place=()=>{
      const s=getComputedStyle(tip),gutter=parseFloat(s.getPropertyValue('--pmo-space-3'))||12,gap=parseFloat(s.getPropertyValue('--pmo-space-1'))||4;
      const preferredWidth=parseFloat(s.getPropertyValue('--pmo-tooltip-max-width'))||240;
      const width=viewport?.width??innerWidth,height=viewport?.height??innerHeight;
      const left=(viewport?.offsetLeft??0)+gutter,top=(viewport?.offsetTop??0)+gutter;
      const right=left+width-gutter*2,bottom=top+height-gutter*2;
      tip.style.maxWidth=Math.max(0,Math.min(preferredWidth,width-gutter*2))+'px';
      tip.style.maxHeight=Math.max(0,height-gutter*2)+'px';
      const a=anchor.getBoundingClientRect(),b=tip.getBoundingClientRect();
      const x=a.left+(a.width-b.width)/2;
      const y=a.bottom+gap+b.height<=bottom?a.bottom+gap:a.top-gap-b.height;
      tip.style.left=Math.max(left,Math.min(x,right-b.width))+'px';
      tip.style.top=Math.max(top,Math.min(y,bottom-b.height))+'px';
    };
    const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(place);};
    place();
    const observer=new ResizeObserver(schedule);observer.observe(anchor);observer.observe(tip);
    window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,true);
    viewport?.addEventListener('resize',schedule);viewport?.addEventListener('scroll',schedule);
    return ()=>{
      cancelAnimationFrame(frame);observer.disconnect();
      window.removeEventListener('resize',schedule);window.removeEventListener('scroll',schedule,true);
      viewport?.removeEventListener('resize',schedule);viewport?.removeEventListener('scroll',schedule);
      if(tip.isConnected&&tip.matches(':popover-open'))tip.hidePopover();
    };
  },[open,text]);
  return <span ref={host} className="pmo-tooltip-anchor"
    onPointerEnter={event=>{if(event.pointerType!=='touch')enter();}}
    onPointerLeave={leave}
    onPointerDown={dismiss}
    onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')dismiss();}}
    onFocus={()=>{cancel();if(!focused.current&&!hovering.current)dismissed.current=false;focused.current=true;sync();}}
    onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget)){focused.current=false;if(!hovering.current)dismissed.current=false;sync();}}}>
    {children({'aria-describedby':id})}
    <span ref={panel} id={id} role="tooltip" popover="manual" className="pmo-popover pmo-tooltip" onPointerEnter={enter} onPointerLeave={leave}>{text}</span>
  </span>;
}
