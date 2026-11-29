import { Icon } from './Icon';
import { useEffect, useRef } from 'react';

export function matches(label: string, query: string) {
  const text = label.toLocaleLowerCase();
  return query.toLocaleLowerCase().trim().split(/\s+/).every(term => {
    let cursor = 0;
    return term.split('*').filter(Boolean).every(part => {
      const index = text.indexOf(part, cursor);
      if (index === -1) return false;
      cursor = index + part.length;
      return true;
    });
  });
}

export function WorkspaceSearch({query,onChange}:{query:string;onChange:(value:string)=>void}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(()=>{
    function shortcut(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k' && !document.querySelector('[aria-modal="true"]') && !field.current?.closest('[inert]')) {
        event.preventDefault(); field.current?.focus();
      }
    }
    document.addEventListener('keydown',shortcut);
    return ()=>document.removeEventListener('keydown',shortcut);
  },[]);
  return <div className="workspace-search" role="search"><Icon name="search" className="search-icon" />
    <input ref={field} type="search" value={query} aria-label="Search workspace" placeholder="Search modules"
      onChange={event=>onChange(event.target.value)} onKeyDown={event=>{if(event.key==='Escape' && query){event.stopPropagation();onChange('');}}} />
    <kbd aria-hidden="true">{/Mac/.test(navigator.platform)?'⌘ K':'Ctrl K'}</kbd></div>;
}
