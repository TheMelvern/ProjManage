import { Icon } from './Icon';
import { useEffect, useRef, useState } from 'react';
import api from '../api/axiosConfig';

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

type SearchResults = {
  projects: { id: string; name: string }[];
  tasks: { id: string; title: string; itemType: string; project: { id: string; name: string } }[];
};

export function WorkspaceSearch({query,onChange,canSearchProjects,link,onNavigate}:{
  query:string; onChange:(value:string)=>void; canSearchProjects:boolean;
  link:(path:string)=>string; onNavigate:()=>void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [focused,setFocused] = useState(false);
  const [response,setResponse] = useState<{query:string; data?:SearchResults; error?:boolean}>();
  const term = query.trim();
  const searching = canSearchProjects && term.length >= 2 && term.length <= 100;
  const current = response?.query === term ? response : undefined;
  useEffect(() => {
    if (!searching) { setResponse(undefined); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void api.get<{data:SearchResults}>('/projects/search',{params:{q:term},signal:controller.signal})
        .then(({data})=>{if(!controller.signal.aborted)setResponse({query:term,data:data.data});})
        .catch(()=>{if(!controller.signal.aborted)setResponse({query:term,error:true});});
    },250);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[searching,term]);
  useEffect(()=>{
    function shortcut(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='k' && !document.querySelector('[aria-modal="true"]') && !field.current?.closest('[inert]')) {
        event.preventDefault(); field.current?.focus();
      }
    }
    document.addEventListener('keydown',shortcut);
    return ()=>document.removeEventListener('keydown',shortcut);
  },[]);
  return <div ref={root} className="workspace-search" role="search"
    onFocus={()=>setFocused(true)} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setFocused(false);}}
    onKeyDown={event=>{
      if(event.key==='Escape' && query){event.preventDefault();event.stopPropagation();onChange('');field.current?.focus();}
      if(event.key==='ArrowDown' && event.target===field.current){
        const first=root.current?.querySelector<HTMLAnchorElement>('.workspace-search-results a');
        if(first){event.preventDefault();first.focus();}
      }
    }}>
    <Icon name="search" className="search-icon" />
    <input ref={field} type="search" value={query} aria-label="Search workspace" placeholder={canSearchProjects?'Search workspace':'Search modules'}
      maxLength={100} onChange={event=>onChange(event.target.value)} />
    <kbd aria-hidden="true">{/Mac/.test(navigator.platform)?'⌘ K':'Ctrl K'}</kbd>
    {focused && searching && <section className="workspace-search-results" aria-label="Search results">
      <p className="search-note" role="status">{!current?'Searching projects and work items…':current.error?'Search unavailable. Try again.':!current.data?.projects.length&&!current.data?.tasks.length?'No matching projects or work items.':'Approved records'}</p>
      {!!current?.data?.projects.length && <><h3>Projects</h3><ul>{current.data.projects.map(item=><li key={item.id}><a href={link('/projects/'+encodeURIComponent(item.id)+'/workspace')} onClick={onNavigate}><Icon name="folder" /><span>{item.name}</span></a></li>)}</ul></>}
      {!!current?.data?.tasks.length && <><h3>Work items</h3><ul>{current.data.tasks.map(item=><li key={item.id}><a href={link('/projects/'+encodeURIComponent(item.project.id)+'/workspace?workItem='+encodeURIComponent(item.id))} onClick={onNavigate}><Icon name="checklist" /><span>{item.title}<small>{item.project.name} · {item.itemType.toLowerCase()}</small></span></a></li>)}</ul></>}
    </section>}
  </div>;
}
