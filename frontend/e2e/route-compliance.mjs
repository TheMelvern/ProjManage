import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium, firefox, webkit } from 'playwright';
const require=createRequire(import.meta.url);
const axePath=require.resolve('axe-core/axe.min.js');
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const output='test-results/route-compliance';
await mkdir(output,{recursive:true});
const findings=[], captures=[], surfaceCoverage=[], userAccessCoverage=[], composerCoverage=[], navigationCoverage=[], wizardStepCoverage=[], requestQuiescenceCoverage=[];
const engines={chromium,firefox,webkit};
const publicRoutes=['/login','/signup','/forgot-password','/resend-verification','/verify-email','/accept-invitation','/reset-password'];
const routes=['/workplace','/my-work','/portfolio','/projects','/projects/new','/raid','/timesheets','/reports','/leave','/leave/team','/claims','/people/setup','/admin/parameters','/admin/users','/admin/audit','/admin/design-system','/notifications','/demo','/projects/approvals','/raid/approvals','/timesheets/approvals','/reports/approvals','/leave/approvals','/claims/approvals','/admin/users/approvals','/admin/parameters/approvals','/admin/audit/approvals','/people/setup/approvals'];
const accents=['blue','graphite','purple','teal','green','rose'];
const selected=process.env.PMO_TEST_BROWSER ? [process.env.PMO_TEST_BROWSER] : Object.keys(engines);

// The route matrix must be independently executable after a failed lifecycle.
// Only create missing fixtures through real maker/checker APIs in disposable CI.
const apiBase=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
async function request(path,token,method='GET',body){
  const response=await fetch(apiBase+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.ok(response.ok,method+' '+path+' failed '+response.status);
  return (await response.json()).data;
}
async function ensurePlanningFixtures(page){
  const maker=await page.evaluate(()=>localStorage.getItem('access_token'));
  assert.ok(maker,'Missing authenticated fixture maker');
  const existing=await request('/projects',maker);
  const missing=['Browser Agile Charter','Browser hybrid workflow'].filter(name=>!existing.some(p=>p.name===name));
  if(!missing.length)return;
  assert.equal(process.env.NODE_ENV,'test','Fixture creation must run in isolated CI');
  const checker=(await request('/auth/login',null,'POST',{email:'checker@pmo.test',password:'checker-test-password-123'})).accessToken;
  const story=(title,points,sprintNumber,plannedHours)=>({id:randomUUID(),title,description:'Route coverage fixture',itemType:'STORY',priority:'MEDIUM',parentId:null,storyPoints:points,sprintNumber,...(plannedHours==null?{}:{plannedHours})});
  for(const name of missing){
    const sprint=name==='Browser Agile Charter';
    const setup=sprint?{team:[],timeline:[],backlog:[story('Verify an email address',3,1),story('Future release',5,null)],sprints:[{number:1,name:'Sprint 1',startDate:null,endDate:null}]}:{team:[],timeline:[{title:'Release commitment',start:'2026-12-10',end:'2026-12-10'}],backlog:[story('Configured story',null,null,3.25)],sprints:[],workflowConfig:{workTypes:['EPIC','STORY','TASK','MILESTONE'],statusLabels:{TODO:'Prepared',IN_PROGRESS:'Building',BLOCKED:'Waiting',DONE:'Accepted'},estimateMode:'HOURS',views:['backlog','board','queue']}};
    const review=await request('/reviews/operations',maker,'POST',{kind:'PROJECT_CREATE',values:{name,deliveryMethod:sprint?'KANBAN':'HYBRID',planningApproach:sprint?'SPRINT':'FLOW'},summary:'Independent route fixture '+name,setup});
    const approved=await request('/reviews/'+review.id+'/decision',checker,'POST',{decision:'APPROVED'});
    assert.equal(approved.status,'APPROVED');
  }
}

const slug=s=>s.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'');
const issues=(scope,detail)=>{const finding={scope,...detail};findings.push(finding);console.error(JSON.stringify(finding));};
async function appearance(page,theme,accent){
  await page.evaluate(({theme,accent})=>{const el=document.documentElement;el.dataset.theme=theme;el.dataset.accent=accent;el.style.colorScheme=theme==='system'?'light dark':theme;},{theme,accent});
  // Wait for actual computed colours and paints, not merely attribute mutation.
  // CSS transitions/React profile hydration must finish before axe reads pixels.
  await page.waitForFunction(({theme,accent})=>{
    const root=document.documentElement,style=getComputedStyle(root);
    return root.dataset.theme===theme && root.dataset.accent===accent &&
      getComputedStyle(document.body).color===style.color;
  },{theme,accent},{timeout:10000});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await page.waitForTimeout(260);
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme,'Appearance changed unexpectedly during settling');
  assert.equal(await page.locator('html').getAttribute('data-accent'),accent,'Accent changed unexpectedly during settling');
}
async function shot(page,name){
  const file=output+'/'+slug(name)+'.png';
  await page.screenshot({path:file,animations:'disabled',caret:'hide'});
  captures.push(file);
}
// A failed idle guard must identify the actual document/resource boundary.
// Retain only pathnames and timing/status metadata: never headers, bodies,
// query strings or URL fragments from authenticated browser traffic.
const routeNetworkDiagnostics=new WeakMap();
function routeDiagnosticPath(value){
  try{
    const url=new URL(value,frontend);
    return ['http:','https:','about:'].includes(url.protocol)?url.pathname:'<non-http-resource>';
  }catch{return '<unparseable-path>';}
}
function observeRouteNetwork(page){
  const active=new Map(),recent=[],waiters=new Set();
  let lastActivityMonotonicMs=performance.now(),terminatedError=null;
  const describe=request=>({method:request.method(),path:routeDiagnosticPath(request.url()),resourceType:request.resourceType()});
  const remember=event=>{recent.push(event);if(recent.length>40)recent.shift();};
  const changed=()=>{
    lastActivityMonotonicMs=performance.now();
    for(const wake of [...waiters])wake();
  };
  const requestStarted=request=>{
    const entry={...describe(request),startedAt:Date.now()};
    active.set(request,entry);
    remember({event:'started',...entry});
    changed();
  };
  const responseReceived=response=>{
    const entry=active.get(response.request());
    if(entry)entry.status=response.status();
  };
  const completed=(request,event)=>{
    const now=Date.now(),entry=active.get(request);
    active.delete(request);
    remember({event,...(entry||describe(request)),completedAt:now,durationMs:entry?now-entry.startedAt:null});
    changed();
  };
  const requestFinished=request=>completed(request,'finished');
  const requestFailed=request=>completed(request,'failed');
  const snapshot=()=>{
    const now=Date.now();
    return {observedAt:now,lastActivityMonotonicMs,activeCount:active.size,
      active:[...active.values()].map(entry=>({...entry,ageMs:now-entry.startedAt})).sort((a,b)=>b.ageMs-a.ageMs).slice(0,40),
      recent:[...recent]};
  };
  const waitForQuiescence=()=>new Promise((resolve,reject)=>{
    const startedAt=performance.now(),deadline=startedAt+20000;
    let quietTimer,deadlineTimer,done=false;
    const finish=(error,result)=>{
      if(done)return;
      done=true;clearTimeout(quietTimer);clearTimeout(deadlineTimer);waiters.delete(check);
      if(error)reject(error);else resolve(result);
    };
    const timeout=()=>{
      const error=new Error('Observed request quiescence: Timeout 20000ms exceeded before 500ms of request quiet.');
      error.name='TimeoutError';
      finish(error);
    };
    const check=()=>{
      clearTimeout(quietTimer);quietTimer=undefined;
      if(terminatedError||page.isClosed())return finish(terminatedError||new Error('Page closed before observed request quiescence.'));
      const now=performance.now();
      if(now>=deadline)return timeout();
      const quietMs=now-lastActivityMonotonicMs;
      if(active.size===0&&quietMs>=500)return finish(null,{elapsedMs:now-startedAt,quietMs,activeCount:0,lastActivityMonotonicMs,resolvedAtMonotonicMs:now});
      if(active.size===0)quietTimer=setTimeout(check,Math.max(1,500-quietMs));
    };
    waiters.add(check);
    deadlineTimer=setTimeout(timeout,20000);
    check();
  });
  const terminate=error=>{
    if(terminatedError)return;
    terminatedError=error;
    page.off('request',requestStarted);page.off('response',responseReceived);
    page.off('requestfinished',requestFinished);page.off('requestfailed',requestFailed);
    page.off('close',pageClosed);page.off('crash',pageCrashed);
    for(const wake of [...waiters])wake();
    routeNetworkDiagnostics.delete(page);
  };
  const pageClosed=()=>terminate(new Error('Page closed before observed request quiescence.'));
  const pageCrashed=()=>terminate(new Error('Page crashed before observed request quiescence.'));
  routeNetworkDiagnostics.set(page,{snapshot,waitForQuiescence,hasActiveRequest:request=>active.has(request)});
  page.on('request',requestStarted);
  page.on('response',responseReceived);
  page.on('requestfinished',requestFinished);
  page.on('requestfailed',requestFailed);
  page.once('close',pageClosed);page.once('crash',pageCrashed);
}
async function routeNetworkIdle(page,path,stage){
  const monitor=routeNetworkDiagnostics.get(page);
  try{
    if(stage==='previous-document-before-teardown'){
      // This boundary prevents teardown from cancelling in-flight work. A
      // historical document lifecycle flag can remain unavailable after later
      // lazy work even when every observed request has already finished.
      assert.ok(monitor,'Request observation must start before the first navigation');
      return await monitor.waitForQuiescence();
    }
    // Keep the destination's native lifecycle readiness and all subsequent
    // authenticated-profile, rendered-content and font readiness checks.
    await page.waitForLoadState('networkidle',{timeout:20000});
  }catch(error){
    console.log('PMO_ROUTE_NETWORK_DIAGNOSTIC '+JSON.stringify({
      stage,requestedPath:routeDiagnosticPath(path),documentPath:routeDiagnosticPath(page.url()),
      frames:page.frames().map(frame=>({main:frame===page.mainFrame(),path:routeDiagnosticPath(frame.url())})),
      network:monitor?.snapshot()||null,
      error:String(error),stack:error instanceof Error?error.stack:null
    }));
    throw error;
  }
}

// Exercise the teardown guard once in each native engine with a held real GET.
// The response comes from the actual authenticated API; no response is mocked,
// no record is written, and the request is released before any navigation.
async function assertRouteRequestQuiescence(page,browser){
  const monitor=routeNetworkDiagnostics.get(page);
  assert.ok(monitor,'Native request proof requires the real page observer');
  const endpoint=new URL(apiBase+'/profile').href;
  const matches=url=>url.href===endpoint;
  let releaseRequest,acceptHeld,rejectHeld,heldRequest,finishedAtMonotonicMs=null,interceptTimer,reading,waiting,routed=false,interceptions=0;
  const release=new Promise(resolve=>{releaseRequest=resolve;});
  const intercepted=new Promise((resolve,reject)=>{
    acceptHeld=resolve;rejectHeld=reject;
  });
  const handler=async route=>{
    if(route.request().method()!=='GET'){await route.continue();return;}
    interceptions++;
    if(interceptions>1){await route.continue();return;}
    heldRequest=route.request();acceptHeld(heldRequest);
    await release;
    await route.continue();
  };
  const finished=request=>{
    if(request===heldRequest)finishedAtMonotonicMs=monitor.snapshot().lastActivityMonotonicMs;
  };
  page.on('requestfinished',finished);
  try{
    await page.route(matches,handler);routed=true;
    interceptTimer=setTimeout(()=>rejectHeld(new Error('The real profile read was not intercepted within 20000ms.')),20000);
    // Consume the actual body before returning only its status. The abort is
    // bounded failed-proof cleanup; a cancelled or failed read cannot pass.
    reading=page.evaluate(async endpoint=>{
      const token=localStorage.getItem('access_token');
      if(!token)throw new Error('Missing authenticated request-proof identity');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
      try{
        const response=await fetch(endpoint,{method:'GET',headers:{Authorization:'Bearer '+token},signal:controller.signal});
        await response.arrayBuffer();
        return {status:response.status};
      }finally{clearTimeout(timer);}
    },endpoint).then(value=>({value}),error=>({error}));
    await intercepted;clearTimeout(interceptTimer);
    assert.equal(heldRequest.method(),'GET','The guarded probe must remain read-only');
    assert.equal(monitor.hasActiveRequest(heldRequest),true,'The exact held request must be observed as active');
    let settled=false;
    waiting=routeNetworkIdle(page,'/projects','previous-document-before-teardown').then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
    const heldAtMonotonicMs=performance.now();
    await new Promise(resolve=>setTimeout(resolve,600));
    assert.equal(settled,false,'A held real request must prevent early quiescence');
    assert.equal(finishedAtMonotonicMs,null,'The held read must not finish before release');
    assert.equal(monitor.hasActiveRequest(heldRequest),true,'The exact held read must remain active for the entire hold');
    const releasedAtMonotonicMs=performance.now();
    assert.ok(releasedAtMonotonicMs-heldAtMonotonicMs>=500,'The held-request proof must exceed the quiet interval');
    releaseRequest();
    const [response,result]=await Promise.all([reading,waiting]);
    if(response.error)throw response.error;
    if(result.error)throw result.error;
    assert.ok(response.value.status===200||response.value.status===304,'The released real profile request must succeed');
    assert.equal(interceptions,1,'The proof must observe exactly its one real profile read');
    assert.ok(finishedAtMonotonicMs!==null,'The actual requestfinished event is required');
    assert.ok(result.value.resolvedAtMonotonicMs-finishedAtMonotonicMs>=500,'The guard must preserve the entire 500ms interval after actual completion');
    assert.ok(result.value.quietMs>=500&&result.value.activeCount===0,'The guard requires no active requests and 500ms of quiet');
    assert.ok(result.value.elapsedMs<20000,'The existing 20s deadline must remain in force');
    const evidence={browser,method:'GET',path:routeDiagnosticPath(endpoint),status:response.value.status,
      heldMs:releasedAtMonotonicMs-heldAtMonotonicMs,
      quietAfterCompletionMs:result.value.resolvedAtMonotonicMs-finishedAtMonotonicMs,
      ...result.value,complete:true};
    requestQuiescenceCoverage.push(evidence);
    console.log('PMO_ROUTE_QUIESCENCE_PROOF '+JSON.stringify(evidence));
  }finally{
    clearTimeout(interceptTimer);releaseRequest();
    await Promise.allSettled([reading,waiting].filter(Boolean));
    page.off('requestfinished',finished);
    if(routed)await page.unroute(matches,handler);
  }
}

async function open(page,path,authenticated=true){
  // Start exactly one document per route. A hash change immediately followed by a
  // reload cancels the first mount's authenticated requests (especially in WebKit).
  // Preserve real CORS enforcement and verify the new mount's authenticated profile.
  await routeNetworkIdle(page,path,'previous-document-before-teardown');
  await page.goto('about:blank',{waitUntil:'load'});
  if(authenticated){
    const [profile]=await Promise.all([
      page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/profile')&&response.request().method()==='GET',{timeout:20000}),
      page.goto(frontend+'/#'+path,{waitUntil:'domcontentloaded'})
    ]);
    // Firefox exposes a successful conditional GET as HTTP 304 even though
    // the application receives the validated cached representation.
    const headers=await profile.request().allHeaders();
    assert.ok(/^Bearer\s+\S+$/.test(headers.authorization||''),'Profile request was not authenticated');
    assert.ok(profile.ok()||profile.status()===304,'Authenticated profile API failed: '+profile.status());
  }else await page.goto(frontend+'/#'+path,{waitUntil:'domcontentloaded'});
  await routeNetworkIdle(page,path,'destination-document-after-navigation');
  await page.locator('main').first().waitFor({state:'visible',timeout:15000});
  if(authenticated){
    await page.locator('.app-content').waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('.permission-explainer')&&!Array.from(document.querySelectorAll('main [role=status]')).some(el=>/^Loading\b/.test(el.textContent?.trim()||'')),{},{timeout:12000});
  }
  assert.equal(new URL(page.url()).hash,'#'+path,'Unexpected route or selected-project redirect');
  await page.evaluate(()=>document.fonts.ready);
}
async function audit(page,scope,{axe=true,capture=true}={}){
  const viewport=await page.evaluate(()=>({width:innerWidth,documentWidth:document.documentElement.scrollWidth,main:document.querySelectorAll('main').length,overflow:[...document.querySelectorAll('main, main *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&!el.closest('.table-wrap,.scroll,.table-scroll,.timeline-scroll,.agile-scroll,.capacity-scroll,.delivery-scroll');}).slice(0,12).map(el=>({tag:el.tagName,className:String(el.className),right:Math.round(el.getBoundingClientRect().right)}))}));
  if(viewport.documentWidth>viewport.width+1) issues(scope,{rule:'page-overflow',...viewport});
  if(viewport.main!==1) issues(scope,{rule:'main-landmark-count',count:viewport.main});
  if(axe){
    if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({path:axePath});
    const violations=await page.evaluate(async()=>{
      const {violations}=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
      return violations.map(v=>({rule:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
    });
    for(const v of violations)issues(scope,v);
  }
  // Check the actual repaired card owners wherever each populated surface is
  // visible. Keep measured coverage in the report instead of inferring it from
  // an optional selector or a successful screenshot command.
  const surfaces=await page.evaluate(()=>{
    const selectors=['.premium-add-bar','.hub .information > div','.hub .work-row',
      '.app-content .item-form','.agile-flow-column','.sprint-group',
      '.user-access-dialog .user-access-details','.user-directory-page #users-directory .scroll',
      '.availability .absence-list article','.detail-screen .metric-grid article'].map(selector=>[selector,'12px']);
    selectors.push(['.audit-screen .action','4px']);
    return selectors.map(([selector,expected])=>{
      const radii=[...document.querySelectorAll(selector)].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;}).map(el=>{
        const s=getComputedStyle(el);return [s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius];
      });
      return {selector,expected,count:radii.length,unexpected:radii.filter(corners=>corners.some(value=>value!==expected))};
    }).filter(row=>row.count>0);
  });
  for(const surface of surfaces){
    surfaceCoverage.push({scope,selector:surface.selector,count:surface.count,expected:surface.expected});
    if(surface.unexpected.length)issues(scope,{rule:'surface-radius',...surface});
  }
  const tableFindings=await page.evaluate(()=>{
    const findings=[];
    for(const table of document.querySelectorAll('table.pmo-data-table')){
      if(!table.getBoundingClientRect().width)continue;
      if(getComputedStyle(table).fontVariantNumeric!=='tabular-nums')findings.push({rule:'data-table-numerals',message:'Shared table dates, times and numeric values require tabular numerals independently of alignment'});
      const region=table.closest('.pmo-table-region'),header=table.querySelector('thead th');
      if(!region||region.tabIndex!==0||region.getAttribute('role')!=='region'||!region.getAttribute('aria-label'))findings.push({rule:'data-table-scroll-region',message:'Shared tables require a named keyboard reachable local scroll region'});
      if(!header||!header.hasAttribute('scope'))findings.push({rule:'data-table-heading',message:'Shared tables require a scoped column heading'});
      if(header&&header.getBoundingClientRect().width>1&&getComputedStyle(header).textTransform==='uppercase')findings.push({rule:'data-table-heading-case',message:'Ordinary column headings must not be transformed to uppercase'});
      for(const heading of table.querySelectorAll('thead th')){
        if(heading.getBoundingClientRect().width<=1||heading.closest('thead').getBoundingClientRect().width<=1||getComputedStyle(heading).visibility==='hidden')continue;
        const walker=document.createTreeWalker(heading,NodeFilter.SHOW_TEXT);let node;
        while(node=walker.nextNode())for(const match of node.textContent.matchAll(/[\p{L}\p{N}]+/gu)){
          const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
          const lines=new Set([...range.getClientRects()].filter(rect=>rect.width>0).map(rect=>Math.round(rect.top)));
          if(lines.size>1)findings.push({rule:'data-table-heading-word-wrap',text:heading.textContent.trim(),word:match[0]});
        }
      }
      for(const cell of table.querySelectorAll('.pmo-data-numeric'))if(getComputedStyle(cell).fontVariantNumeric!=='tabular-nums')findings.push({rule:'data-table-numeric',message:'Numeric columns use tabular numerals'});
    }

    if(innerWidth<=640)for(const filters of document.querySelectorAll('.agile-plan .agile-filters')){
      const r=filters.getBoundingClientRect();if(!r.width||!r.height)continue;
      const shell=filters.querySelector('.search-field-shell'),input=shell?.querySelector('input[type=search]');
      if(!shell||!input){findings.push({rule:'agile-search-missing',message:'The visible work-item filter requires its real SearchField'});continue;}
      const shellRect=shell.getBoundingClientRect(),style=getComputedStyle(filters),fieldStyle=getComputedStyle(input);
      const available=filters.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
      context.font=fieldStyle.font||[fieldStyle.fontStyle,fieldStyle.fontWeight,fieldStyle.fontSize,fieldStyle.fontFamily].join(' ');
      const placeholder=input.getAttribute('placeholder')||'',textWidth=context.measureText(placeholder).width;
      const textAvailable=input.clientWidth-parseFloat(fieldStyle.paddingLeft)-parseFloat(fieldStyle.paddingRight);
      const targets=[...filters.querySelectorAll('button,input,select')].filter(el=>el.getBoundingClientRect().width>0).map(el=>{
        const target=el===input?shell:el.matches('input[type=checkbox],input[type=radio]')?(el.closest('label')||el):el,r=target.getBoundingClientRect();return {label:el.getAttribute('aria-label')||el.textContent.trim(),width:r.width,height:r.height};
      });
      if(Math.abs(shellRect.width-available)>2||shellRect.height<44||!placeholder||textWidth>textAvailable+1||targets.some(target=>target.width<44||target.height<44))
        findings.push({rule:'agile-search-layout',message:'Narrow work-item search occupies its complete row, fits its placeholder and preserves full-size filter targets',width:shellRect.width,available,height:shellRect.height,textWidth,textAvailable,targets});
    }
    for(const metric of document.querySelectorAll('.pmo-metric')){
      if(!metric.getBoundingClientRect().width)continue;
      const value=metric.querySelector(':scope > strong');
      if(value&&getComputedStyle(value).fontVariantNumeric!=='tabular-nums')findings.push({rule:'metric-numeric',message:'Shared metric values use tabular numerals'});
      if(metric.matches('button')&&(!metric.hasAttribute('aria-pressed')||metric.getBoundingClientRect().height<44))findings.push({rule:'metric-filter',message:'Interactive metrics retain selection semantics and usable hit targets'});
    }
    return findings;
  });
  for(const finding of tableFindings)issues(scope,finding);
  if(capture)await shot(page,scope);
}

async function readyCalendar(page,calendar){
  await calendar.locator('.astryx-calendar[data-pmo-calendar="astryx"] [role="grid"]').waitFor({state:'visible'});
  const id=await calendar.getAttribute('id');
  await page.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')==='false',id);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const geometry=await calendar.evaluate(el=>{const r=el.getBoundingClientRect();return {
    open:el.matches(':popover-open'),focused:el.contains(document.activeElement),
    left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,
    clientWidth:el.clientWidth,scrollWidth:el.scrollWidth
  };});
  assert.ok(geometry.open&&geometry.focused,'Loaded Astryx calendar enters the top layer and receives focus');
  assert.ok(geometry.left>=-1&&geometry.top>=-1&&geometry.right<=geometry.width+1&&geometry.bottom<=geometry.height+1,
    'Calendar stays inside the real dialog viewport: '+JSON.stringify(geometry));
  assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,'Calendar must not clip horizontally');
}
async function openCalendar(page,scope,label){
  await scope.getByRole('button',{name:label,exact:true}).click();
  const calendar=scope.getByRole('dialog',{name:label,exact:true});await readyCalendar(page,calendar);return calendar;
}
async function calendarDay(calendar,iso){
  for(let attempt=0;attempt<36;attempt++){
    const day=calendar.locator('button[data-date="'+iso+'"]');
    if(await day.count())return day;
    const current=await calendar.locator('button[data-date]').first().getAttribute('data-date');
    assert.ok(current,'Calendar must expose ISO days');
    await calendar.getByRole('button',{name:iso.slice(0,7)>current.slice(0,7)?'Next month':'Previous month',exact:true}).click();
  }
  assert.fail('Calendar did not reach '+iso);
}
async function selectCalendarDate(page,scope,label,iso){
  const calendar=await openCalendar(page,scope,label),day=await calendarDay(calendar,iso);
  assert.notEqual(await day.getAttribute('aria-disabled'),'true','Fixture date must remain allowed: '+iso);
  await day.click();await calendar.waitFor({state:'hidden'});
}
async function assertTeamCalendar(page,size){
  const month=page.locator('.calendar-scroll.month-grid');
  const agenda=page.locator('.calendar-agenda');
  await agenda.waitFor({state:'visible'});
  if(size==='mobile'){
    assert.equal(await month.isVisible(),false,'Mobile Team Calendar retains its readable agenda layout');return;
  }
  await page.getByRole('region',{name:'Monthly team leave calendar',exact:true}).waitFor();
  assert.equal(await month.getAttribute('tabindex'),'0','Read-only month remains keyboard scrollable');
  assert.equal(await month.getByRole('columnheader').count(),7);
  assert.match((await month.getByRole('columnheader').first().textContent()).trim(),/^Mon/i,'Team month starts on Monday');
  assert.equal(await month.locator('.pmo-calendar-week').count(),6);
  const dates=await month.evaluate(el=>[...el.querySelectorAll('.pmo-calendar-cell[role="cell"]')].map(cell=>({
    iso:cell.dataset.date,label:cell.querySelector('time')?.getAttribute('aria-label'),dateTime:cell.querySelector('time')?.getAttribute('datetime'),
    buttons:cell.querySelectorAll('button').length
  })));
  assert.equal(dates.length,42);
  for(let index=0;index<dates.length;index++){
    const day=dates[index];assert.match(day.iso,/^\d{4}-\d{2}-\d{2}$/);assert.equal(day.dateTime,day.iso);
    assert.ok(day.label&&day.label.length>10,'Read-only dates have full accessible labels');assert.equal(day.buttons,0,'Event month dates are not selection controls');
    if(index)assert.equal(Date.parse(day.iso)-Date.parse(dates[index-1].iso),86400000,'Month grid dates are contiguous');
  }
  assert.equal(new Date(dates[0].iso+'T12:00:00Z').getUTCDay(),1);
  const title=page.locator('.pmo-calendar-title'),initial=await title.textContent();
  assert.equal(await title.getAttribute('aria-live'),'polite','Month navigation announces its heading');
  await page.getByRole('button',{name:'Next month',exact:true}).click();
  assert.notEqual(await title.textContent(),initial,'Next month updates the shared month state');
  await page.getByRole('button',{name:'Previous month',exact:true}).click();
  assert.equal(await title.textContent(),initial,'Previous month restores the visible month and summaries');
}
async function assertAuditDates(page){
  await selectCalendarDate(page,page,'From','2026-12-10');
  let calendar=await openCalendar(page,page,'To');await calendarDay(calendar,'2026-12-10');
  assert.equal(await calendar.locator('button[data-date="2026-12-09"]').getAttribute('aria-disabled'),'true','Audit To uses From as its inclusive minimum');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-10"]').getAttribute('aria-disabled'),'true');
  await calendar.locator('button[data-date="2026-12-20"]').click();await calendar.waitFor({state:'hidden'});
  calendar=await openCalendar(page,page,'From');
  assert.equal(await calendar.locator('button[data-date="2026-12-21"]').getAttribute('aria-disabled'),'true','Audit From uses To as its inclusive maximum');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-20"]').getAttribute('aria-disabled'),'true');
  await calendar.getByRole('button',{name:'Clear',exact:true}).click();await calendar.waitFor({state:'hidden'});
  calendar=await openCalendar(page,page,'To');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-09"]').getAttribute('aria-disabled'),'true','Clearing From removes its reciprocal constraint');
  await calendar.getByRole('button',{name:'Clear',exact:true}).click();await calendar.waitFor({state:'hidden'});
}


async function assertReleaseLayout(page,path,width){
  if(/^\/projects\/[^/]+\/workspace(?:\?|$)/.test(path)){
    await assertDetailActionGeometry(page.locator('.hub a.pmo-control'),width);
    await assertDetailActionGeometry(page.locator('.hub-header').getByRole('link',{name:'Project Delivery',exact:true}),width);
    const view=new URL(path,frontend).searchParams.get('view');
    if(view==='info')await assertDetailActionGeometry(page.getByRole('link',{name:'Submit project amendments for approval',exact:true}),width);
    if(view==='timesheets')await assertDetailActionGeometry(page.getByRole('link',{name:'Submit time entry',exact:true}),width);
  }
  if(path==='/my-work'){
    const badges=await page.locator('.personal-list a .record-state').evaluateAll(elements=>elements.map(el=>{
      const row=el.closest('a'),title=row.querySelector('strong'),r=el.getBoundingClientRect(),t=title?.getBoundingClientRect(),target=row.getBoundingClientRect();
      const range=document.createRange();range.selectNodeContents(el);
      return {text:el.textContent?.trim(),lines:[...range.getClientRects()].filter(r=>r.width>0).length,left:r.left,right:r.right,titleRight:t?.right,viewport:innerWidth,target:{width:target.width,height:target.height}};
    }));
    assert.ok(badges.length,'Populated personal requests are required for badge acceptance');
    for(const badge of badges){
      assert.ok(badge.target.width>=(width<=900?44:36)&&badge.target.height>=(width<=900?44:36),'Each actual My Work request row retains its full action target: '+JSON.stringify(badge.target));
      if(badge.text==='Approved')assert.equal(badge.lines,1,'Approved must not split mid-word: '+JSON.stringify(badge));
      assert.ok(badge.right<=badge.viewport+1&&badge.left>=(badge.titleRight||0)-1,'Request title and state must not overlap or overflow');
    }
  }
  if(path==='/raid'&&width<=600){
    const label=await page.locator('.selector.filter-toolbar > label').boundingBox();
    const field=await page.locator('.selector.filter-toolbar > .smart-select').boundingBox();
    assert.ok(label&&field,'Actual project filter fixture required');
    assert.ok(label.height<40&&field.y-label.y-label.height<=16,'Standalone filter caption must not create a blank vertical block: '+JSON.stringify({label,field}));
    assert.ok(Math.abs(label.x-field.x)<=1,'Stacked caption and project field share their start edge');
    assert.ok(field.height>=44,'Project field retains its mobile target');
  }
  if(path==='/timesheets'&&width<=390){
    const field=page.getByRole('combobox',{name:'Timesheet project',exact:true});
    await field.waitFor({state:'visible'});
    const geometry=await field.evaluate(el=>{
      const toolbar=el.closest('.work-filters.filter-toolbar'),value=el.querySelector('.smart-value');
      if(!toolbar||!value)throw Error('The actual Timesheets project filter is required');
      const style=getComputedStyle(toolbar),rect=el.getBoundingClientRect();
      return {width:rect.width,height:rect.height,
        available:toolbar.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),
        label:value.textContent.trim(),labelWidth:value.clientWidth,labelScrollWidth:value.scrollWidth};
    });
    assert.ok(geometry.label.length>=20,'A populated long project label is required for this regression check');
    assert.ok(Math.abs(geometry.width-geometry.available)<=2,'Narrow Timesheets project field uses its available toolbar row: '+JSON.stringify(geometry));
    assert.ok(geometry.labelScrollWidth<=geometry.labelWidth+1,'Selected project identity must be fully visible: '+JSON.stringify(geometry));
    assert.ok(geometry.height>=44,'Timesheets project field retains its narrow target');
  }
  if(path==='/admin/users'){
    const controls=await page.locator('#users-directory .directory-row-actions button,#users-directory .directory-refresh').evaluateAll(elements=>elements.filter(el=>!el.disabled).map(el=>{
      const r=el.getBoundingClientRect();return {label:el.getAttribute('aria-label'),width:r.width,height:r.height};
    }));
    assert.ok(controls.length,'Populated user directory controls are required');
    for(const control of controls)assert.ok(control.width>=(width<=900?44:32)&&control.height>=(width<=900?44:32),'Directory action target: '+JSON.stringify(control));
    const value=page.locator('#users-directory .directory-controls .smart-value');
    assert.equal(await value.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'Default status filter text must be fully visible');

    if(width<=390){
      const identities=await page.locator('#users-directory .member-identity strong').evaluateAll(elements=>elements.map(el=>{
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),brokenWords=[];let node;
        while(node=walker.nextNode())for(const match of node.textContent.matchAll(/[\p{L}\p{N}]+/gu)){
          const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
          const lines=new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)));
          if(lines.size>1)brokenWords.push(match[0]);
        }
        const r=el.getBoundingClientRect(),row=el.closest('tr'),status=row.children[2].getBoundingClientRect(),actions=row.querySelector('.directory-row-actions').getBoundingClientRect();
        return {name:el.textContent.trim(),brokenWords,width:r.width,scrollWidth:el.scrollWidth,height:r.height,scrollHeight:el.scrollHeight,left:r.left,right:r.right,
          actionsOverlapStatus:Math.min(status.right,actions.right)-Math.max(status.left,actions.left)>1&&Math.min(status.bottom,actions.bottom)-Math.max(status.top,actions.top)>1};
      }));
      assert.ok(identities.length,'Actual populated user identities are required');
      for(const identity of identities){
        assert.deepEqual(identity.brokenWords,[],'User names wrap between words: '+JSON.stringify(identity));
        assert.ok(identity.scrollWidth<=identity.width+1&&identity.scrollHeight<=identity.height+1&&identity.left>=0&&identity.right<=width+1,'Full identity remains readable inside the viewport: '+JSON.stringify(identity));
        assert.equal(identity.actionsOverlapStatus,false,'Status and full-size directory actions remain separate');
      }
    }
  }
  if(path==='/admin/audit'&&width<=600){
    const toolbar=await page.locator('.controls.filter-toolbar').boundingBox();
    const search=await page.locator('.controls.filter-toolbar .search-field-shell').boundingBox();
    assert.ok(toolbar&&search&&Math.abs(search.width-toolbar.width)<=1,'Audit search occupies the complete narrow toolbar row');
  }
  if(path==='/projects/new'){
    const card=await page.locator('.project-composer').evaluate(el=>({shadow:getComputedStyle(el).boxShadow,radius:getComputedStyle(el).borderTopLeftRadius}));
    assert.deepEqual(card,{shadow:'none',radius:'12px'},'In-page project form uses the shared panel, not floating elevation');
  }
}

async function checkRaidCategories(page,scope,width){
  const group=page.getByRole('group',{name:'RAID category',exact:true});
  await group.waitFor();
  const buttons=group.getByRole('button');
  const labels=['Risks','Issues','Decisions','Actions'];
  assert.equal(await buttons.count(),labels.length,'The actual register exposes four categories');
  const counts=await buttons.locator(':scope > span').allTextContents();
  assert.equal(counts.length,labels.length,'Every category retains its record count');
  const geometry=await buttons.evaluateAll(elements=>elements.map(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return {label:el.textContent.trim(),radius:s.borderTopLeftRadius,width:r.width,height:r.height,canonical:el.classList.contains('portal-action')};
  }));
  for(const control of geometry){
    assert.equal(control.canonical,true,'RAID categories use the shared action owner');
    assert.equal(control.radius,'6px','RAID category radius follows the action contract');
    assert.ok(control.width>=(width<=900?44:36)&&control.height>=(width<=900?44:36),'RAID category target: '+JSON.stringify(control));
  }
  try{
    for(let i=0;i<labels.length;i++){
      await buttons.nth(i).click();
      await page.getByText(labels[i]+' register',{exact:true}).waitFor();
      assert.equal(await group.locator('button[aria-pressed=true]').count(),1,'Only one RAID category is selected');
      assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true','Selected category matches its register heading');
      assert.deepEqual(await buttons.locator(':scope > span').allTextContents(),counts,'Category switching must not change record counts');
    }
    await buttons.nth(0).click();
    await page.getByText('Risks register',{exact:true}).waitFor();
    await group.scrollIntoViewIfNeeded();
    // One real screenshot contains distinct selected, hovered and keyboard-focused actions.
    await buttons.nth(0).focus();
    await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    assert.equal(await buttons.nth(2).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Keyboard navigation reaches the Decisions category with visible focus');
    await buttons.nth(1).hover();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const states=await buttons.evaluateAll(elements=>{
      const token=(el,name)=>{
        const probe=document.createElement('span');el.appendChild(probe);probe.style.color='var('+name+')';
        const value=getComputedStyle(probe).color;probe.remove();return value;
      };
      return elements.map(el=>({
        pressed:el.getAttribute('aria-pressed'),hovered:el.matches(':hover'),focused:el===document.activeElement,
        fill:getComputedStyle(el).backgroundColor,selection:token(el,'--pmo-selection-fill'),hover:token(el,'--pmo-hover-fill'),
        outline:getComputedStyle(el).outlineStyle,ring:getComputedStyle(el).outlineWidth
      }));
    });
    assert.equal(states[0].pressed,'true');assert.equal(states[0].fill,states[0].selection,'Selected category retains the shared selection surface');
    assert.equal(states[1].pressed,'false');assert.equal(states[1].hovered,true);
    assert.equal(states[1].fill,states[1].hover,'Unselected category uses the shared hover surface');
    assert.equal(states[2].focused,true);assert.deepEqual([states[2].outline,states[2].ring],['solid','2px'],'Keyboard category focus retains the system ring');
    assert.deepEqual(await buttons.locator(':scope > span').allTextContents(),counts,'Hover and focus must not alter counts');
    await audit(page,scope+' categories-selected-hover-focus');
  }finally{
    await buttons.nth(0).click();
    await page.getByText('Risks register',{exact:true}).waitFor();
    assert.equal(await group.locator('button[aria-pressed=true]').count(),1);
    assert.equal(await buttons.nth(0).getAttribute('aria-pressed'),'true','The read-only interaction check restores Risks');
    await buttons.nth(0).evaluate(el=>el.blur());
    await page.mouse.move(0,0);
    await page.evaluate(()=>window.scrollTo(0,0));
  }
}

async function assertDetailActionGeometry(controls,width){
  const geometry=await controls.evaluateAll(elements=>elements.map(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return {label:el.textContent.trim(),width:r.width,height:r.height,
      radii:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius],
      canonical:el.classList.contains('portal-action')||el.classList.contains('pmo-control')};
  }));
  assert.ok(geometry.length,'Actual shared action controls are required');
  for(const control of geometry){
    assert.equal(control.canonical,true,'Actions use a shared control owner');
    assert.deepEqual(control.radii,['6px','6px','6px','6px'],'Shared action radius');
    assert.ok(control.width>=(width<=900?44:36)&&control.height>=(width<=900?44:36),
      'Shared action target: '+JSON.stringify(control));
  }
}
async function checkDetailActions(page,path,scope,width){
  await assertDetailActionGeometry(page.locator('.detail-screen a.pmo-control'),width);
  if(path.startsWith('/projects/detail?')){
    const submit=page.getByRole('button',{name:'Submit edits for check',exact:true});
    await assertDetailActionGeometry(submit,width);
    assert.equal(await submit.getAttribute('type'),'submit','Project edit retains form submission semantics');
    assert.equal(await submit.getAttribute('data-variant'),'primary');
    await submit.scrollIntoViewIfNeeded();
    await submit.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
    assert.equal(await submit.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Project submit has real keyboard focus');
    await audit(page,scope+' submit-focus');
    await submit.evaluate(el=>el.blur());await page.evaluate(()=>window.scrollTo(0,0));
  }
  if(path.startsWith('/raid/detail?')){
    const group=page.getByRole('group',{name:'RAID detail category',exact:true}),buttons=group.getByRole('button');
    assert.equal(await buttons.count(),4,'Detail register exposes all four categories');
    await assertDetailActionGeometry(buttons,width);
    const labels=await buttons.allTextContents();
    try{
      for(let index=0;index<4;index++){
        await buttons.nth(index).click();
        assert.equal(await group.locator('button[aria-pressed=true]').count(),1,'Exactly one detail category is selected');
        assert.equal(await buttons.nth(index).getAttribute('aria-pressed'),'true');
        assert.deepEqual(await buttons.allTextContents(),labels,'Category switching preserves record counts');
      }
      await buttons.nth(0).click();await group.scrollIntoViewIfNeeded();
      await buttons.nth(0).focus();await page.keyboard.press('Tab');await page.keyboard.press('Tab');
      await buttons.nth(1).hover();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const states=await buttons.evaluateAll(elements=>{
        const token=(el,name)=>{const probe=document.createElement('span');el.appendChild(probe);probe.style.color='var('+name+')';const value=getComputedStyle(probe).color;probe.remove();return value;};
        return elements.map(el=>({pressed:el.getAttribute('aria-pressed'),hovered:el.matches(':hover'),
          focused:el===document.activeElement&&el.matches(':focus-visible'),fill:getComputedStyle(el).backgroundColor,
          selected:token(el,'--pmo-selection-fill'),hover:token(el,'--pmo-hover-fill'),
          outline:getComputedStyle(el).outlineStyle,ring:getComputedStyle(el).outlineWidth}));
      });
      assert.equal(states[0].pressed,'true');assert.equal(states[0].fill,states[0].selected);
      assert.equal(states[1].hovered,true);assert.equal(states[1].fill,states[1].hover);
      assert.equal(states[2].focused,true);assert.deepEqual([states[2].outline,states[2].ring],['solid','2px']);
      await audit(page,scope+' categories-selected-hover-focus');
    }finally{
      await buttons.nth(0).click();
      assert.equal(await buttons.nth(0).getAttribute('aria-pressed'),'true','Detail check restores Risks');
      await buttons.nth(0).evaluate(el=>el.blur());await page.mouse.move(0,0);await page.evaluate(()=>window.scrollTo(0,0));
    }
  }
}

async function checkStandaloneNavigation(page,path,scope,width,browser,theme){
  const workspace=/^\/projects\/[^/]+\/workspace(?:\?|$)/.test(path)&&new URL(path,frontend).searchParams.get('view')==='info';
  const kind=path==='/workplace'?'workplace':path==='/my-work'?'my-work':path==='/portfolio'?'portfolio':workspace?'project-back':null;
  if(!kind)return;
  if(kind==='portfolio'){
    // Health metrics cover the complete real portfolio; ACTIVE is a separate status count.
    const token=await page.evaluate(()=>localStorage.getItem('access_token'));
    assert.ok(token,'Portfolio wording check uses the authenticated real fixture');
    const report=await request('/reports/portfolio',token);
    assert.ok(Array.isArray(report.projects)&&report.projects.length>0,'Portfolio fixture must contain real projects');
    assert.ok(report.projects.some(project=>project.status!=='ACTIVE'),'The fixture must distinguish all projects from active projects');
    assert.equal(report.summary.activeProjects,report.projects.filter(project=>project.status==='ACTIVE').length,'ACTIVE count keeps its existing status definition');
    const expected=[
      {label:'Active projects',value:String(report.summary.activeProjects),context:'All project health statuses'},
      ...[['On track','GREEN'],['At risk','AMBER'],['Critical','RED']].map(([label,health])=>({
        label,value:String(report.projects.filter(project=>project.health===health).length),
        context:'Of '+report.projects.length+(report.projects.length===1?' project':' projects')
      }))
    ];
    const actual=await page.locator('.portfolio-page [aria-label="Portfolio metrics"] button').evaluateAll(buttons=>buttons.map(button=>({
      label:button.querySelector('span')?.textContent?.trim(),value:button.querySelector('strong')?.textContent?.trim(),
      context:button.querySelector('small')?.textContent?.trim()
    })));
    assert.deepEqual(actual,expected,'Rendered portfolio health counts and denominator labels must match the actual unfiltered report without calling every project ACTIVE');
  }
  const links=kind==='workplace'?page.locator('.workplace-attention > header > a'):
    kind==='my-work'?page.locator('.personal-list a').first():
    kind==='portfolio'?page.locator('.portfolio-page a.panel-link'):page.locator('.hub-header').getByRole('link',{name:'Project Delivery',exact:true});
  const count=await links.count();assert.ok(count,'Actual standalone navigation must be present for '+kind);
  if(kind!=='my-work')await assertDetailActionGeometry(links,width);
  const scroll=await page.evaluate(()=>({x:scrollX,y:scrollY})),controls=[];
  try{
    for(let index=0;index<count;index++){
      const link=links.nth(index),href=await link.getAttribute('href'),label=(await link.textContent()).trim();
      assert.ok(href,'Standalone navigation preserves its real destination');
      const initiallyVisible=await link.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth;});
      await link.scrollIntoViewIfNeeded();await link.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
      const actual=await link.evaluate(el=>{
        const r=el.getBoundingClientRect(),style=getComputedStyle(el),range=document.createRange();range.selectNodeContents(el);
        const text=range.getBoundingClientRect();
        return {focused:el===document.activeElement,visible:el.matches(':focus-visible'),outline:style.outlineStyle,ring:style.outlineWidth,offset:style.outlineOffset,width:r.width,height:r.height,
          inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,
          textInside:text.left>=r.left-1&&text.right<=r.right+1&&text.top>=r.top-1&&text.bottom<=r.bottom+1};
      });
      assert.ok(actual.focused&&actual.visible&&actual.inside&&actual.textInside,'Actual navigation remains readable and reachable by keyboard: '+JSON.stringify({label,...actual}));
      assert.deepEqual([actual.outline,actual.ring,actual.offset],['solid','2px','2px'],'Standalone navigation uses the shared keyboard focus ring');
      assert.ok(actual.width>=(width<=900?44:36)&&actual.height>=(width<=900?44:36),'Standalone navigation retains its full target');
      assert.equal(await link.getAttribute('href'),href,'Keyboard inspection preserves the navigation destination');
      let file=null;
      if(browser==='chromium'&&(kind==='portfolio'||!initiallyVisible)){
        const name=scope+' standalone-navigation '+kind+' '+(index+1);
        await shot(page,name);file=output+'/'+slug(name)+'.png';
      }
      controls.push({label,href,initiallyVisible,file,...actual});
      await link.evaluate(el=>el.blur());
    }
    navigationCoverage.push({scope,kind,width,browser,theme,controls,complete:true});
  }finally{
    await links.evaluateAll(elements=>elements.forEach(el=>el.blur()));
    await page.evaluate(({x,y})=>window.scrollTo(x,y),scroll);
  }
}

async function waitForNativeScroll(locator,target={}){
  return locator.evaluate((el,target)=>new Promise((resolve,reject)=>{
    const start=performance.now();let previousLeft=el.scrollLeft,previousTop=el.scrollTop,stableSince=start;
    const frame=now=>{
      const left=el.scrollLeft,top=el.scrollTop;
      if(left!==previousLeft||top!==previousTop){previousLeft=left;previousTop=top;stableSince=now;}
      const atTarget=(target.left===undefined||Math.abs(left-target.left)<=1)&&(target.top===undefined||Math.abs(top-target.top)<=1);
      if(atTarget&&now-stableSince>=120){resolve({left,top});return;}
      if(now-start>=3000){reject(Error('Native scroll did not settle at its required position: '+JSON.stringify({target,left,top})));return;}
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }),target);
}

async function inspectUserAccessDialog(page,dialog,scope,width,capture,fixture=null){
  const body=dialog.locator('.premium-compose-body'),matrix=dialog.getByRole('region',{name:'Workflow access controls',exact:true});
  const original=await dialog.evaluate(el=>({top:el.querySelector('.premium-compose-body').scrollTop,left:el.querySelector('.user-access-workflow-scroll').scrollLeft}));
  const geometry=await dialog.evaluate(el=>{
    const body=el.querySelector('.premium-compose-body'),matrix=el.querySelector('.user-access-workflow-scroll'),r=el.getBoundingClientRect();
    return {bodyHeight:body.clientHeight,bodyScrollHeight:body.scrollHeight,bodyWidth:body.clientWidth,bodyScrollWidth:body.scrollWidth,
      matrixWidth:matrix.clientWidth,matrixScrollWidth:matrix.scrollWidth,
      inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,pageFits:document.documentElement.scrollWidth<=innerWidth+1};
  });
  assert.ok(geometry.inside&&geometry.pageFits,'User access dialog fits the actual viewport: '+JSON.stringify(geometry));
  assert.ok(geometry.bodyScrollWidth<=geometry.bodyWidth+1,'Only the permission region scrolls horizontally');
  console.log('PMO_USER_ACCESS_LAYOUT '+JSON.stringify({scope,width,geometry}));
  const columns=await matrix.locator('thead th').allTextContents();
  assert.deepEqual(columns.map(text=>text.trim()),['Workflow','View','Create','Edit','Approve','Import','Export']);
  const workflows=await matrix.locator('tbody th[scope="row"]').evaluateAll(cells=>cells.map(cell=>{
    const name=cell.querySelector('.user-access-workflow-name'),text=name.querySelector('.user-access-workflow-text'),icon=name.querySelector('.pmo-icon');
    const c=cell.getBoundingClientRect(),n=name.getBoundingClientRect(),t=text.getBoundingClientRect(),i=icon.getBoundingClientRect();
    const walker=document.createTreeWalker(text,NodeFilter.SHOW_TEXT),words=[];
    while(walker.nextNode()){
      const node=walker.currentNode;
      for(const match of node.textContent.matchAll(/[\p{L}\p{N}]+/gu)){
        const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
        const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
        words.push({text:match[0],lines:new Set(rects.map(r=>Math.round(r.top))).size});
      }
    }
    return {name:text.textContent.trim(),words,cellWidth:c.width,nameWidth:n.width,textWidth:t.width,
      contained:n.left>=c.left-1&&n.right<=c.right+1&&t.left>=i.right&&t.right<=c.right+1,
      unclipped:name.scrollWidth<=name.clientWidth+1&&text.scrollWidth<=text.clientWidth+1};
  }));
  assert.ok(workflows.length>0&&workflows.some(row=>row.name==='Portfolio Overview')&&workflows.some(row=>row.name==='Timesheets'),'Actual workflow names are required for the first-column check');
  for(const row of workflows){
    assert.ok(row.words.length>0&&row.words.every(word=>word.lines===1),'Workflow names wrap only between complete words: '+JSON.stringify(row));
    assert.ok(row.contained&&row.unclipped,'Intrinsic workflow labels and icons stay inside their own column without truncation or adjacent-column overlap: '+JSON.stringify(row));
  }
  const labels=await matrix.locator('.user-access-workflow-status').evaluateAll(elements=>elements.map(el=>{
    const text=el.querySelector('.user-access-workflow-text'),input=el.querySelector('input'),range=document.createRange();
    range.selectNodeContents(text);
    const lineTops=[...new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)))];
    const r=el.getBoundingClientRect(),t=text.getBoundingClientRect(),i=input.getBoundingClientRect(),cell=el.closest('td').getBoundingClientRect();
    return {status:text.textContent.trim(),lines:lineTops.length,width:r.width,height:r.height,track:[i.width,i.height],
      textWidth:text.clientWidth,textScrollWidth:text.scrollWidth,insideCell:r.left>=cell.left-1&&r.right<=cell.right+1,
      separated:t.left>=i.right&&t.right<=r.right+1,gap:t.left-i.right};
  }));
  assert.ok(labels.length&&labels.some(label=>label.status==='Active')&&labels.some(label=>label.status==='Disabled'),'Actual mixed permission states are required');
  for(const label of labels){
    assert.equal(label.lines,1,'Permission state remains a complete word: '+JSON.stringify(label));
    assert.ok(label.insideCell&&label.separated&&label.textScrollWidth<=label.textWidth+1,'Permission label does not overlap its switch or adjacent column: '+JSON.stringify(label));
    assert.deepEqual(label.track,[36,20],'All permission switches retain shared track geometry');
    assert.ok(Math.abs(label.gap-8)<=1,'Permission state text uses the shared switch-label gap');
    assert.ok(label.width>=(width<=900?44:32)&&label.height>=(width<=900?44:32),'Every permission label retains its full target: '+JSON.stringify(label));
  }
  const positions=(total,visible,maxViews)=>{
    assert.ok(visible>96,'A measurable permission viewport is required');
    const end=Math.max(0,total-visible),step=visible-96,values=[0];
    for(let offset=step;offset<end;offset+=step)values.push(offset);
    if(end>0)values.push(end);
    assert.ok(values.length<=maxViews,'Unexpected user-access content growth needs a new reviewed capture plan');
    for(let index=1;index<values.length;index++)assert.ok(values[index]<=values[index-1]+visible-95,'Capture bands must overlap with no unseen content');
    return values;
  };
  const vertical=positions(geometry.bodyScrollHeight,geometry.bodyHeight,4),horizontal=positions(geometry.matrixScrollWidth,geometry.matrixWidth,6),views=[];
  try{
    if(horizontal.length>1){
      await matrix.evaluate(el=>el.scrollTo({left:0,behavior:'instant'}));
      await waitForNativeScroll(matrix,{left:0});
      await matrix.focus();await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.querySelector('.user-access-workflow-scroll')?.scrollLeft>0,undefined,{timeout:3000});
      // Native keyboard scrolling can continue after the first observed movement.
      // Let that real motion finish before seeking an exact screenshot boundary.
      await waitForNativeScroll(matrix);
    }
    await dialog.evaluate(el=>el.focus({preventScroll:true}));
    for(const [v,top] of vertical.entries())for(const [h,left] of horizontal.entries()){
      await dialog.evaluate((el,{top,left})=>{
        el.querySelector('.premium-compose-body').scrollTo({top,behavior:'instant'});
        el.querySelector('.user-access-workflow-scroll').scrollTo({left,behavior:'instant'});
      },{top,left});
      await Promise.all([waitForNativeScroll(body,{top}),waitForNativeScroll(matrix,{left})]);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const actual=await dialog.evaluate(el=>{
        const body=el.querySelector('.premium-compose-body'),matrix=el.querySelector('.user-access-workflow-scroll'),b=body.getBoundingClientRect(),m=matrix.getBoundingClientRect(),details=el.querySelector('.user-access-details').getBoundingClientRect();
        const bodyTop=b.top+body.clientTop,bodyBottom=bodyTop+body.clientHeight,matrixLeft=m.left+matrix.clientLeft;
        const footer=[...el.querySelectorAll('.premium-compose-footer button')].map(button=>{const r=button.getBoundingClientRect();return {label:button.textContent.trim(),width:r.width,height:r.height,inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};});
        return {top:body.scrollTop,left:matrix.scrollLeft,bodyVisible:{top:bodyTop,bottom:bodyBottom},matrixVisible:{left:matrixLeft,right:matrixLeft+matrix.clientWidth},
          detailsVisible:details.top>=bodyTop-1&&details.bottom<=bodyBottom+1,footer};
      });
      assert.ok(Math.abs(actual.top-top)<=1&&Math.abs(actual.left-left)<=1,'Actual scroll positions match the capture plan: '+JSON.stringify({top,left,actual}));
      if(v===0&&h===0)assert.ok(actual.detailsVisible,'Top capture must expose all user identity fields');
      for(const action of actual.footer)assert.ok(action.inside&&action.width>=(width<=900?44:36)&&action.height>=(width<=900?44:36),'Dialog actions remain visible and full size: '+JSON.stringify(action));
      const viewName=scope+' coverage v'+(v+1)+' h'+(h+1);
      if(capture)await shot(page,viewName);
      views.push({name:viewName,file:capture?output+'/'+slug(viewName)+'.png':null,verticalBand:v+1,horizontalBand:h+1,...actual});
    }
    assert.equal(views.length,vertical.length*horizontal.length,'Every measured body/column band is exercised');
    userAccessCoverage.push({scope,width,capture,fixture,geometry,vertical,horizontal,columns,workflows,labels:labels.length,views,complete:true});
  }finally{
    await dialog.evaluate((el,{top,left})=>{el.querySelector('.premium-compose-body').scrollTo({top,behavior:'instant'});el.querySelector('.user-access-workflow-scroll').scrollTo({left,behavior:'instant'});el.focus({preventScroll:true});},original);
    await Promise.all([waitForNativeScroll(body,{top:original.top}),waitForNativeScroll(matrix,{left:original.left})]);
  }
}

async function checkUserAdministrationDialogs(page,name,theme,width){
  const scope=name+' real dialogs '+theme+' '+width;
  await open(page,'/admin/users');await appearance(page,theme,'rose');
  const search=page.getByRole('searchbox',{name:'Search members',exact:true});
  const previousSearch=await search.inputValue();
  await search.fill('role-member@pmo.test');
  const member=page.locator('#users-directory tbody tr').filter({has:page.getByText('role-member@pmo.test',{exact:true})});
  await member.waitFor({state:'visible'});
  assert.equal(await member.count(),1,'The independently seeded member is selected without relying on public-account creation or row order');
  assert.equal((await member.locator('.member-identity strong').textContent()).trim(),'Role Test Member');
  await member.getByRole('button',{name:'Edit access for Role Test Member',exact:true}).click();
  const access=page.getByRole('dialog',{name:'Edit user access'});
  await access.waitFor();
  assert.equal(await access.getByText('role-member@pmo.test',{exact:true}).count(),1,'The actual access dialog belongs to the seeded member');
  assert.equal(await access.getByText('Role Test Member',{exact:true}).count(),1);
  assert.ok(await access.getByRole('switch').count()>0,'Permission switches missing');
  await audit(page,scope+' edit access');
  await inspectUserAccessDialog(page,access,scope+' edit access',width,name==='chromium',{
    subject:'Role Test Member',email:'role-member@pmo.test',source:'independent seed-browser member after the existing approved permission lifecycle',
    comparisonNote:'Expected fixture identity/content difference from the historical first-row Browser fixture. Original before images remain unchanged; no matching baseline content is fabricated.'
  });
  await access.getByRole('button',{name:'Cancel',exact:true}).click();
  await access.waitFor({state:'hidden'});
  await search.fill(previousSearch);
  assert.equal(await search.inputValue(),previousSearch,'Directory search is restored before inspecting Add user');
  await page.getByRole('button',{name:'Add user',exact:true}).click();
  const add=page.getByRole('dialog',{name:'Add user'});
  await add.waitFor();
  await inspectUserAccessDialog(page,add,scope+' add user',width,name==='chromium');
  const permission=add.locator('input[role="switch"]:not(:disabled)').first();
  await permission.waitFor({state:'visible'});
  const before=await permission.isChecked();
  const sample=()=>permission.evaluate(el=>{
    const s=getComputedStyle(el),probe=document.createElement('span');
    el.parentElement.appendChild(probe);
    probe.style.color='var(--pmo-accent)';const accent=getComputedStyle(probe).color;
    probe.style.color='var(--pmo-surface-alt)';const neutral=getComputedStyle(probe).color;
    probe.remove();const r=el.getBoundingClientRect(),label=el.closest('label').getBoundingClientRect();
    return {fill:s.backgroundColor,accent,neutral,checked:el.checked,width:r.width,height:r.height,target:label.height,focus:s.outlineStyle,ring:s.outlineWidth,offset:s.outlineOffset,focusVisible:el.matches(':focus-visible'),focused:el===document.activeElement};
  });
  // Reach the switch through actual keyboard navigation, not focus() after a pointer click.
  for(let i=0;i<12 && !await permission.evaluate(el=>el===document.activeElement);i++) await page.keyboard.press('Tab');
  assert.ok(await permission.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),'Permission switch is keyboard reachable with visible focus');
  await page.keyboard.press('Space');
  assert.equal(await permission.isChecked(),!before,'Real permission switch changes only draft state via keyboard');
  const toggled=await sample();
  assert.deepEqual([toggled.width,toggled.height],[36,20],'Permission switch shares canonical track geometry');
  assert.equal(toggled.fill,toggled.checked?toggled.accent:toggled.neutral,'Permission switch uses canonical state fill');
  assert.ok(toggled.focused&&toggled.focusVisible,'Keyboard activation retains visible focus');
  assert.deepEqual([toggled.focus,toggled.ring,toggled.offset],['solid','2px','2px'],'Permission switch retains canonical keyboard focus ring');
  assert.ok(toggled.target>=(width<=900?44:32),'Permission label supplies a full hit target');
  await page.keyboard.press('Space');
  assert.equal(await permission.isChecked(),before,'Second activation restores draft selection before cancellation');
  await audit(page,scope+' add user');
  await add.getByRole('button',{name:'Cancel',exact:true}).click();
  await add.waitFor({state:'hidden'});
}

async function inspectWorkItemComposer(page,dialog,scope,width,capture){
  const body=dialog.locator('.premium-compose-body'),form=dialog.locator('form.item-form');
  const title=form.getByPlaceholder('Task name',{exact:true}),submit=form.getByRole('button',{name:'Submit work item for approval',exact:true});
  assert.equal(await title.inputValue(),'','Composer inspection starts with an empty title');
  assert.equal(await submit.isDisabled(),true,'The empty composer cannot submit');
  const original=await body.evaluate(el=>({top:el.scrollTop,left:el.scrollLeft}));
  assert.equal(original.top,0,'The existing initial composer image must show the actual top of its body');
  const geometry=await dialog.evaluate(el=>{
    const body=el.querySelector('.premium-compose-body'),b=body.getBoundingClientRect(),d=el.getBoundingClientRect(),bodyTop=b.top+body.clientTop;
    const controls=[...el.querySelectorAll('form.item-form input:not([type=hidden]),form.item-form textarea,form.item-form button')].filter(field=>field.getBoundingClientRect().width>0).map((field,index)=>{
      const r=field.getBoundingClientRect();
      return {index,label:field.getAttribute('aria-label')||field.labels?.[0]?.childNodes[0]?.textContent?.trim()||field.textContent.trim(),
        top:r.top-bodyTop+body.scrollTop,bottom:r.bottom-bodyTop+body.scrollTop,width:r.width,height:r.height,
        horizontal:r.left>=b.left+body.clientLeft-1&&r.right<=b.left+body.clientLeft+body.clientWidth+1,submit:field.matches('button[type=submit]')};
    });
    return {clientHeight:body.clientHeight,scrollHeight:body.scrollHeight,clientWidth:body.clientWidth,scrollWidth:body.scrollWidth,
      inside:d.left>=0&&d.right<=innerWidth+1&&d.top>=0&&d.bottom<=innerHeight+1,controls};
  });
  assert.ok(geometry.inside&&geometry.scrollWidth<=geometry.clientWidth+1,'Actual composer body stays inside the viewport without horizontal clipping');
  assert.ok(geometry.clientHeight>96&&geometry.controls.length>0,'A measurable real composer is required');
  for(const control of geometry.controls)assert.ok(control.horizontal&&control.width>=(width<=900?44:36)&&control.height>=(width<=900?44:36),'Composer field/action retains its shared target: '+JSON.stringify(control));
  const end=Math.max(0,geometry.scrollHeight-geometry.clientHeight),step=geometry.clientHeight-96,positions=[0],views=[];
  for(let top=step;top<end;top+=step)positions.push(top);
  if(end>0)positions.push(end);
  assert.ok(positions.length<=4,'Composer content growth needs a new reviewed capture plan');
  for(let index=1;index<positions.length;index++)assert.ok(positions[index]<=positions[index-1]+geometry.clientHeight-95,'Composer body bands overlap with no unseen middle content');
  try{
    for(const [index,top] of positions.entries()){
      await body.evaluate((el,top)=>{el.scrollTop=top;},top);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const actual=await body.evaluate(el=>({top:el.scrollTop,height:el.clientHeight,scrollHeight:el.scrollHeight}));
      assert.ok(Math.abs(actual.top-top)<=1,'Composer reaches each actual planned scroll position');
      const visibleControls=geometry.controls.filter(control=>control.top>=actual.top-1&&control.bottom<=actual.top+actual.height+1).map(control=>control.index);
      if(index===positions.length-1)assert.ok(geometry.controls.filter(control=>control.submit).every(control=>visibleControls.includes(control.index)),'Final composer view must expose the complete submit control');
      const name=index===0?scope:scope+' body view '+(index+1);
      if(index>0&&capture)await shot(page,name);
      views.push({name,file:index===0||capture?output+'/'+slug(name)+'.png':null,...actual,visibleControls});
    }
    const seen=new Set(views.flatMap(view=>view.visibleControls));
    assert.ok(geometry.controls.every(control=>seen.has(control.index)),'Every actual composer field/action must be completely visible in at least one measured view');
    assert.equal(await title.inputValue(),'','Capture keeps the real composer empty');
    assert.equal(await submit.isDisabled(),true,'Capture never enables submission');
    composerCoverage.push({scope,width,capture,geometry,positions,views,complete:true});
  }finally{await body.evaluate((el,{top,left})=>{el.scrollTop=top;el.scrollLeft=left;},original);}
}


async function checkNativeWizardSteps(page,browser,theme,width,member){
  // This continues the real native member fixture, after its original removal
  // assertions. Only a disposable session draft changes; no charter is submitted.
  const scope=browser+' wizard steps '+theme+' '+width,writes=[],views=[];
  const observe=request=>{
    const url=new URL(request.url());
    if(url.pathname.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(request.method()))writes.push({method:request.method(),path:url.pathname});
  };
  page.on('request',observe);
  const projectName='Native wizard navigation '+browser,client='Wizard navigation fixture',country='Malaysia',roleValue='Wizard navigation role';
  try{
    await page.getByRole('textbox',{name:'Project name',exact:true}).fill(projectName);
    await page.getByRole('textbox',{name:'Client / business unit',exact:true}).fill(client);
    await page.getByRole('textbox',{name:'Country',exact:true}).fill(country);
    await page.getByRole('combobox',{name:'Delivery method',exact:true}).click();
    await page.getByRole('option',{name:'Waterfall',exact:true}).click();
    const start=page.getByRole('button',{name:'Planned start date',exact:true});
    const calendar=await openCalendar(page,page,'Planned start date');
    await calendar.getByRole('button',{name:'Today',exact:true}).click();
    await calendar.waitFor({state:'hidden'});
    const startLabel=(await start.textContent()).trim();
    assert.ok(startLabel&&startLabel!=='Select date','Native wizard fixture has an actual selected date');
    const trigger=page.getByRole('button',{name:'Add or manage project members',exact:true});
    await trigger.click();
    const popup=page.getByRole('dialog',{name:'Add project members',exact:true});
    await popup.waitFor({state:'visible'});
    const row=popup.locator('.plan-member').filter({has:page.getByText(member,{exact:true})});
    assert.equal(await row.count(),1,'Wizard uses the exact member from the existing native selection fixture');
    await row.getByRole('checkbox').check();
    await popup.getByRole('textbox',{name:'Project role for '+member,exact:true}).fill(roleValue);
    await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});

    const steps=page.getByRole('list',{name:'Project creation steps',exact:true});
    const labels=['Project info','Workflow & schedule','Review'];
    const stepButton=index=>steps.locator('li').nth(index).getByRole('button');
    const current=async index=>{
      assert.equal(await steps.locator('li[aria-current="step"]').count(),1,'Exactly one wizard stage is current');
      assert.equal(await steps.locator('li').nth(index).getAttribute('aria-current'),'step','The expected wizard stage is current');
      assert.deepEqual(await steps.getByRole('button').evaluateAll(nodes=>nodes.map(node=>node.disabled)),labels.map((_,i)=>i>=index),'Current/future steps remain disabled while completed steps are enabled');
    };
    const inspectStageBody=async(captureName,focusedIndex)=>{
      const measure=()=>page.locator('#project-charter-form').evaluate(form=>{
        const box=form.getBoundingClientRect(),scroller=document.scrollingElement;
        const header=document.querySelector('.app-topbar'),headerBox=header?.getBoundingClientRect();
        const pinned=header&&['fixed','sticky'].includes(getComputedStyle(header).position);
        const topInset=pinned&&headerBox.top<=0&&headerBox.bottom>0?Math.min(innerHeight,headerBox.bottom):0;
        const verticalScroller=el=>{
          const r=el.getBoundingClientRect();
          return r.width>0&&r.height>0&&/(auto|scroll)/.test(getComputedStyle(el).overflowY)&&el.scrollHeight>el.clientHeight+2;
        };
        const ancestors=[];for(let el=form.parentElement;el&&el!==scroller;el=el.parentElement)if(verticalScroller(el))ancestors.push(el);
        const nested=[...ancestors,...form.querySelectorAll('*')].filter(verticalScroller).map(el=>({
          tag:el.tagName,className:String(el.className),scrollTop:el.scrollTop,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight
        }));
        return {scrollX,scrollY,viewportHeight:innerHeight,viewportWidth:innerWidth,topInset,nestedVerticalScrollers:nested,
          maximum:Math.max(0,scroller.scrollHeight-scroller.clientHeight),
          formTop:box.top+scrollY,formBottom:box.bottom+scrollY,formHeight:box.height,
          visibleTop:scrollY+topInset,visibleBottom:scrollY+innerHeight,
          footer:[...form.querySelectorAll('.charter-actions button')].map(button=>{
            const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            return {label:button.textContent.trim(),left:r.left,right:r.right,top:r.top,bottom:r.bottom,
              visible:r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=topInset&&r.bottom<=innerHeight+1,
              unobscured:hit===button||button.contains(hit)};
          })};
      });
      const initial=await measure(),bands=[initial],companions=[];
      assert.ok(initial.formHeight>0&&initial.viewportHeight-initial.topInset>192,'The actual wizard body must have a measurable viewport');
      assert.deepEqual(initial.nestedVerticalScrollers,[],'Document coverage cannot silently stand in for an independently scrolling wizard region');
      assert.ok(initial.formTop>=initial.visibleTop-1,'The primary focus capture must include the beginning of the wizard body');
      let current=initial;
      try{
        while(current.formBottom>current.visibleBottom+1){
          assert.ok(companions.length<8,'The wizard body must not require an unbounded capture sweep');
          const target=Math.min(current.maximum,current.scrollY+current.viewportHeight-current.topInset-96);
          assert.ok(target>current.scrollY+1,'A clipped wizard body must be reachable through actual document scrolling');
          await page.evaluate(top=>window.scrollTo({top,left:0,behavior:'instant'}),target);
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const next=await measure();
          assert.ok(Math.abs(next.scrollY-target)<=1,'The document must reach the measured body capture position');
          assert.deepEqual(next.nestedVerticalScrollers,[],'Every measured stage band must retain document-owned vertical scrolling');
          assert.ok(Math.abs(next.formTop-initial.formTop)<=2&&Math.abs(next.formBottom-initial.formBottom)<=2,'Wizard body layout must remain stable throughout actual capture');
          assert.ok(next.visibleTop<=current.visibleBottom-64,'Companion body views must overlap and leave no unseen middle band');
          assert.ok(next.visibleBottom>current.visibleBottom+1,'Each companion must expose additional actual body content');
          const name=captureName+' body-view-'+(companions.length+2),file=output+'/'+slug(name)+'.png';
          await shot(page,name);
          companions.push({file,band:next});bands.push(next);current=next;
        }
        assert.ok(current.formBottom<=current.visibleBottom+1,'The measured wizard body bottom must be captured');
        assert.equal(current.footer.length,3,'Actual Back, Discard draft and primary action remain present');
        assert.ok(current.footer.every(control=>control.visible&&control.unobscured),'The final actual body view must contain every unobscured footer action');
        return {complete:true,initial,final:current,bands,companions,needsCompanion:initial.formBottom>initial.visibleBottom+1,requiredCompanions:companions.length};
      }finally{
        await stepButton(focusedIndex).evaluate(el=>el.focus({preventScroll:true}));
        await page.evaluate(({x,y})=>window.scrollTo({left:x,top:y,behavior:'instant'}),{x:initial.scrollX,y:initial.scrollY});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const restored=await page.evaluate(()=>({x:scrollX,y:scrollY}));
        assert.ok(Math.abs(restored.x-initial.scrollX)<=1&&Math.abs(restored.y-initial.scrollY)<=1,'Wizard body inspection restores its exact initial scroll');
        assert.equal(await stepButton(focusedIndex).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Wizard body inspection preserves the enabled step keyboard focus');
      }
    };
    const inspect=async(index,focusedIndex,state)=>{
      await current(index);
      const compactOwner=index===1?'.planning-identity .planning-status':'.charter-review .review-identity';
      const compactSurfaces=await page.locator(compactOwner).evaluateAll(elements=>elements.map(el=>{
        const box=el.getBoundingClientRect(),style=getComputedStyle(el);
        return {text:el.textContent.trim(),width:box.width,height:box.height,
          radii:[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius]};
      }));
      assert.equal(compactSurfaces.length,index===1?2:1,'Every actual planning status or review identity inset must be present');
      for(const surface of compactSurfaces){
        assert.ok(surface.width>0&&surface.height>0,'The actual compact status/inset must be rendered');
        assert.deepEqual(surface.radii,['4px','4px','4px','4px'],'Status and compact inset owners use the independent canonical 4px radius');
      }
      if(index===1){
        // This is a ready Workflow view, not the lazy-loading fallback. The
        // timeline scale remains rendered at desktop and narrow widths; no
        // responsive-hidden toolbar control is used as the readiness signal.
        const chart=page.locator('.compact-project-gantt .gantt_container');
        await chart.waitFor({state:'visible',timeout:20000});
        await chart.locator('.gantt_task_scale').waitFor({state:'visible',timeout:20000});
        await page.getByText('Loading schedule…',{exact:true}).waitFor({state:'hidden',timeout:20000});
        assert.ok(await chart.locator('.gantt_scale_cell').evaluateAll(cells=>cells.some(cell=>{
          const box=cell.getBoundingClientRect();
          return box.width>0&&box.height>0&&Boolean(cell.textContent.trim());
        })),'The real Waterfall timeline must have a rendered nonempty scale before its focus capture');
      }
      await page.evaluate(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));
      const back=page.getByRole('link',{name:'Back to projects',exact:true});
      await back.focus();
      // The starting anchor is before the step list; actual Tab traversal must
      // reach every enabled earlier step and skip the disabled current/future ones.
      for(let i=0;i<=focusedIndex;i++)await page.keyboard.press('Tab');
      assert.equal(await stepButton(focusedIndex).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Earlier wizard step is genuinely keyboard reachable');
      await page.mouse.move(0,0);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const geometry=await steps.evaluate(el=>({
        viewport:{width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth,coarse:matchMedia('(pointer:coarse)').matches},
        controls:[...el.querySelectorAll('button')].map((button,index)=>{
          const box=button.getBoundingClientRect(),style=getComputedStyle(button),hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
          return {index,text:button.textContent.trim(),width:box.width,height:box.height,left:box.left,right:box.right,top:box.top,bottom:box.bottom,
            disabled:button.disabled,current:button.parentElement.getAttribute('aria-current'),focused:button===document.activeElement,focusVisible:button.matches(':focus-visible'),
            outline:style.outlineStyle,ring:style.outlineWidth,offset:style.outlineOffset,radii:[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius],
            unobscured:hit===button||button.contains(hit)};
        })
      }));
      const minimum=width<=900||geometry.viewport.coarse?44:36;
      assert.equal(geometry.controls.length,3,'Every actual wizard control is measured');
      assert.ok(geometry.viewport.documentWidth<=geometry.viewport.width+1,'Wizard steps never cause page-wide overflow');
      for(const control of geometry.controls){
        assert.ok(control.width>=minimum&&control.height>=minimum,'Independent '+minimum+'px wizard target: '+JSON.stringify(control));
        assert.deepEqual(control.radii,['6px','6px','6px','6px'],'Wizard uses the canonical control radius');
        assert.ok(control.left>=0&&control.top>=0&&control.right<=geometry.viewport.width+1&&control.bottom<=geometry.viewport.height+1&&control.unobscured,'Actual step remains inside the viewport and unobscured');
      }
      const focused=geometry.controls[focusedIndex];
      assert.ok(focused.focused&&focused.focusVisible);
      assert.deepEqual([focused.outline,focused.ring,focused.offset],['solid','2px','2px'],'Enabled wizard navigation retains the shared keyboard ring');
      const captureName=browser+' wizard steps '+state+' '+theme+' '+width;
      await audit(page,captureName);
      const bodyCoverage=await inspectStageBody(captureName,focusedIndex);
      views.push({state,file:output+'/'+slug(captureName)+'.png',geometry,bodyCoverage,compactOwner,compactSurfaces});
    };
    const assertInfo=async()=>{
      await current(0);
      assert.equal(await page.getByRole('textbox',{name:'Project name',exact:true}).inputValue(),projectName);
      assert.equal(await page.getByRole('textbox',{name:'Client / business unit',exact:true}).inputValue(),client);
      assert.equal(await page.getByRole('textbox',{name:'Country',exact:true}).inputValue(),country);
      assert.equal((await start.textContent()).trim(),startLabel,'Step navigation preserves the selected date');
      assert.match((await page.getByRole('combobox',{name:'Delivery method',exact:true}).textContent()).trim(),/^Waterfall/);
      assert.equal(await page.getByRole('button',{name:'Remove '+member+' from project team',exact:true}).count(),1,'Step navigation preserves the selected member');
      await trigger.click();await popup.waitFor({state:'visible'});
      assert.equal(await popup.getByRole('textbox',{name:'Project role for '+member,exact:true}).inputValue(),roleValue,'Step navigation preserves the member role');
      await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
    };
    const next=page.getByRole('button',{name:'Next',exact:true});
    await next.click();
    await inspect(1,0,'workflow-focus');
    await page.keyboard.press('Enter');await assertInfo();
    await next.click();await current(1);
    await next.click();await current(2);
    assert.equal((await page.locator('.review-identity h3').textContent()).trim(),projectName,'Review retains the real draft identity');
    assert.equal(await page.getByRole('button',{name:'Submit project for approval',exact:true}).isEnabled(),true,'Review exposes the existing submit without activating it');
    await inspect(2,1,'review-focus');
    await page.keyboard.press('Enter');await current(1);
    // Return to Project info once more through the first completed step, then
    // discard this disposable draft through its real control before the next case.
    await page.getByRole('link',{name:'Back to projects',exact:true}).focus();
    await page.keyboard.press('Tab');
    assert.equal(await stepButton(0).evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Enter');await assertInfo();
    await page.getByRole('button',{name:'Discard draft',exact:true}).click();
    await current(0);
    assert.equal(await page.getByRole('textbox',{name:'Project name',exact:true}).inputValue(),'');
    assert.equal(await page.locator('.member-token').count(),0,'Disposable wizard team is cleared before the next native case');
    assert.deepEqual(writes,[],'Native wizard navigation performs no domain writes or approval submission');
    wizardStepCoverage.push({scope,browser,theme,width,views,complete:true});
  }finally{page.off('request',observe);}
}

async function checkNativeMemberPickers(page,name){
  // Exercise the popup in the selected native engine without submitting a charter.
  // Restore existing private browser drafts after all six disposable selection cases.
  const savedDrafts=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('pmo:project-draft:')));
  try{
    for(const width of [1440,390,320])for(const theme of ['light','dark']){
      const scope=name+' member popup '+theme+' '+width;
      await check(scope,async()=>{
        await page.evaluate(()=>{for(const key of Object.keys(sessionStorage))if(key.startsWith('pmo:project-draft:'))sessionStorage.removeItem(key);});
        await page.setViewportSize({width,height:width===1440?900:844});
        await open(page,'/projects/new');await appearance(page,theme,'blue');
        const trigger=page.getByRole('button',{name:'Add or manage project members',exact:true});
        const memberGlyph=trigger.locator('svg[data-icon-family="bootstrap"][data-icon-glyph]');
        const iconGeometry=async locator=>locator.evaluate(el=>{
          const wrapper=el.closest('.pmo-icon'),slot=wrapper.getBoundingClientRect(),glyph=el.getBoundingClientRect();
          return [wrapper.getAttribute('data-icon-purpose'),slot.width,slot.height,glyph.width,glyph.height];
        });
        assert.deepEqual(await iconGeometry(memberGlyph),['action',16,16,16,16],'Member trigger uses shared action slot and artwork geometry');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Closed native member picker uses its official outline glyph');
        await trigger.click();
        const popup=page.getByRole('dialog',{name:'Add project members',exact:true});
        await popup.waitFor({state:'visible'});
        const search=popup.getByLabel('Find team members',{exact:true});
        await search.waitFor({state:'visible'});
        await page.waitForFunction(()=>document.querySelector('.member-picker-body')?.matches(':popover-open'));
        assert.equal(await trigger.getAttribute('aria-haspopup'),'dialog');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus-fill','Expanded native member picker uses its official filled counterpart');
        assert.deepEqual(await iconGeometry(memberGlyph),['action',16,16,16,16],'Expanded artwork keeps the same action geometry');
        assert.equal(await trigger.getAttribute('aria-controls'),await popup.getAttribute('id'),'Member trigger names its actual popup');
        assert.equal(await search.evaluate(el=>el===document.activeElement),true,'Opening the member popup focuses its search field');
        const assertBounds=async()=>{
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const geometry=await popup.evaluate(el=>{
            const r=el.getBoundingClientRect(),v=window.visualViewport;
            return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
              viewportLeft:v?.offsetLeft||0,viewportTop:v?.offsetTop||0,
              viewportWidth:v?.width||innerWidth,viewportHeight:v?.height||innerHeight,
              clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,
              position:getComputedStyle(el).position,open:el.matches(':popover-open')};
          });
          assert.equal(geometry.open,true,'Member picker uses the native top layer');
          assert.equal(geometry.position,'fixed');
          assert.ok(geometry.left>=geometry.viewportLeft-1&&geometry.top>=geometry.viewportTop-1&&
            geometry.right<=geometry.viewportLeft+geometry.viewportWidth+1&&
            geometry.bottom<=geometry.viewportTop+geometry.viewportHeight+1,
            'Member popup fits the visual viewport: '+JSON.stringify(geometry));
          assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,'Member popup has no horizontal clipping');
          const hint=await search.evaluate(el=>{
            const style=getComputedStyle(el),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
            context.font=style.font||[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
            const text=el.getAttribute('placeholder')||'',spacing=parseFloat(style.letterSpacing)||0;
            return {text,textWidth:context.measureText(text).width+Math.max(0,text.length-1)*spacing,
              available:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)};
          });
          assert.ok(hint.text&&hint.textWidth<=hint.available+1,'Member search hint is fully visible at the actual native viewport: '+JSON.stringify(hint));
        };
        await assertBounds();
        const minimumTarget=(width<=900||await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))?44:32;
        const triggerHit=await trigger.boundingBox();
        assert.ok(triggerHit&&triggerHit.width>=minimumTarget&&triggerHit.height>=minimumTarget,'Member trigger supplies the independent '+minimumTarget+'px target');
        const row=popup.locator('.plan-member').filter({has:page.locator('input[type="checkbox"]:not(:checked):not(:disabled)')}).first();
        await row.waitFor({state:'visible'});
        const member=(await row.locator('.member-option-copy strong').textContent()).trim();
        assert.ok(member,'The native popup has an actual selectable workspace member');
        await row.getByRole('checkbox').check();
        const role=popup.getByRole('textbox',{name:'Project role for '+member,exact:true});
        const roleIcon=popup.locator('.plan-role-control .pmo-icon[data-icon="person_add"] svg').first();
        assert.deepEqual(await iconGeometry(roleIcon),['utility',18,18,16,16],'Member role retains its utility slot and canonical artwork');
        await role.fill('Native popup fixture');
        assert.equal(await role.evaluate(el=>el===document.activeElement),true,'Project role field receives focus');
        const focus=await role.evaluate(el=>{
          const style=getComputedStyle(el.closest('[data-field-focus]'));
          return [style.outlineStyle,style.outlineWidth];
        });
        assert.deepEqual(focus,['solid','1px'],'Focused member role retains its shared field focus ring');
        await assertBounds();await audit(page,scope);
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true,'Member popup Escape restores its trigger');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Escape restores the native trigger outline');
        const remove=page.getByRole('button',{name:'Remove '+member+' from project team',exact:true});
        await remove.waitFor({state:'visible'});
        const removeHit=await remove.boundingBox();
        assert.ok(removeHit&&removeHit.width>=minimumTarget&&removeHit.height>=minimumTarget,'Member chip removal supplies the independent '+minimumTarget+'px target');
        assert.deepEqual(await iconGeometry(remove.locator('.pmo-icon svg')),['action',16,16,16,16],'Member removal uses shared action slot and artwork geometry');
        await trigger.click();await popup.waitFor({state:'visible'});
        assert.equal(await role.inputValue(),'Native popup fixture','Popup dismissal preserves the draft role');
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        await remove.click();
        assert.equal(await remove.count(),0,'Removing the chip removes the selected draft member');
        await trigger.click();await popup.waitFor({state:'visible'});
        const removedRow=popup.locator('.plan-member').filter({has:page.getByText(member,{exact:true})}).first();
        assert.equal(await removedRow.getByRole('checkbox').isChecked(),false,'Reopening reflects draft member removal');
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
        await checkNativeWizardSteps(page,name,theme,width,member);
      },page);
    }
  }finally{
    await page.keyboard.press('Escape').catch(()=>{});
    await page.evaluate(entries=>{
      for(const key of Object.keys(sessionStorage))if(key.startsWith('pmo:project-draft:'))sessionStorage.removeItem(key);
      for(const [key,value] of entries)sessionStorage.setItem(key,value);
    },savedDrafts);
  }
}

async function check(scope,fn,page){
  try{await fn();}catch(error){issues(scope,{rule:'test-error',message:String(error)});await shot(page,scope+'-failure').catch(()=>{});}
}
for(const name of selected){
  assert.ok(engines[name],'Unknown browser '+name);
  const browser=await engines[name].launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    const page=await context.newPage();
    observeRouteNetwork(page);
    page.on('pageerror',error=>issues(name+' '+page.url(),{rule:'runtime-error',message:error.message}));
    for(const path of publicRoutes){
      await check(name+' public '+path,async()=>{
        await open(page,path,false);
        for(const theme of ['light','dark']) await check(name+' public '+path+' '+theme,async()=>{
          await appearance(page,theme,'blue');await audit(page,name+' public '+path+' '+theme);
        },page);
      },page);
    }
    await open(page,'/login',false);
    await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
    await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
    await page.getByRole('button',{name:/Sign In/i}).click();
    await page.waitForURL('**/#/portfolio',{timeout:15000});
    // Provision missing approved personal requests and planning records before
    // any route scan, even when an earlier lifecycle check could not complete.
    await ensurePlanningFixtures(page);
    await open(page,'/projects');
    await check(name+' observed old-document request quiescence',()=>assertRouteRequestQuiescence(page,name),page);
    await page.getByLabel('Search projects',{exact:true}).fill('E2E Delivery Project');
    const project=page.getByRole('link',{name:'E2E Delivery Project',exact:true});
    await project.waitFor({state:'visible'});
    const projectPath=(await project.getAttribute('href')).split('#')[1];
    assert.ok(projectPath?.startsWith('/projects/')&&projectPath.endsWith('/workspace'),'Expected seeded workspace link');
    const stablePath=path=>path.replaceAll(projectPath.split('/')[2],'seed-project');
    const projectRoutes=['info','timesheets','capacity','analytics','timeline','backlog','waterfall'].map(view=>projectPath+'?view='+view);
    const detailRoutes=['projects','raid','timesheets','reports'].map(area=>'/'+area+'/detail?projectId='+projectPath.split('/')[2]);
    for(const [size,width,height] of [['desktop',1440,900],['mobile',390,844]]){
      await page.setViewportSize({width,height});
      for(const path of [...routes,...projectRoutes,...detailRoutes]){
        const scope=name+' '+size+' '+stablePath(path);
        await check(scope,async()=>{
          await open(page,path);
          if(path==='/leave/team')await assertTeamCalendar(page,size);
          if(path==='/admin/audit'&&size==='desktop')await assertAuditDates(page);
          if(path.startsWith('/timesheets/detail?')){
            const region=page.getByRole('region',{name:'Approved time entries table'});
            await region.waitFor();
            assert.equal(await region.getAttribute('tabindex'),'0','Approved entries table must be keyboard reachable');
            await region.focus();
            assert.ok(await region.evaluate(el=>el===document.activeElement),'Could not focus approved entries table');
            await region.evaluate(el=>el.blur());
          }
          for(const theme of ['light','dark']) await check(scope+' '+theme,async()=>{
            await appearance(page,theme,'blue');await assertReleaseLayout(page,path,width);await audit(page,scope+' '+theme);
            await checkStandaloneNavigation(page,path,scope+' '+theme,width,name,theme);
            if(path==='/raid')await checkRaidCategories(page,scope+' '+theme,width);
            if(/^\/(projects|raid|timesheets|reports)\/detail\?/.test(path))await checkDetailActions(page,path,scope+' '+theme,width);
          },page);
        },page);
      }
    }
    // Narrow rechecks exercise the verified visual defects with real populated records.
    for(const path of ['/workplace','/my-work','/portfolio','/raid','/timesheets','/admin/users','/admin/audit','/projects/new',...detailRoutes.filter(path=>/^\/(projects|raid)\/detail\?/.test(path))]){
      await page.setViewportSize({width:320,height:844});
      for(const theme of ['light','dark']){
        const scope=name+' release-narrow '+slug(stablePath(path))+' '+theme;
        await check(scope,async()=>{
          await open(page,path);await appearance(page,theme,'blue');
          await assertReleaseLayout(page,path,320);await audit(page,scope);
          await checkStandaloneNavigation(page,path,scope,320,name,theme);
          if(path==='/admin/users')await checkUserAdministrationDialogs(page,name,theme,320);
          if(/^\/(projects|raid|timesheets|reports)\/detail\?/.test(path))await checkDetailActions(page,path,scope,320);
        },page);
      }
    }

    // Exercise the real approved RAID editor without submitting or changing a record.
    await check(name+' approved RAID amendment actions',async()=>{
      const token=await page.evaluate(()=>localStorage.getItem('access_token'));
      const projects=await request('/projects/options',token);
      const approved=projects.find(project=>project.name==='Approved Browser Project');
      assert.ok(approved,'Independent lifecycle must provide the approved RAID project');
      const register=await request('/projects/'+encodeURIComponent(approved.id)+'/raid',token);
      assert.ok(register.risks?.length,'Actual approved risk is required for amendment coverage');
      for(const width of [1440,390,320])for(const theme of ['light','dark']){
        const scope=name+' raid-detail amendment '+width+' '+theme;
        await page.setViewportSize({width,height:width===1440?900:844});
        await open(page,'/raid/detail?projectId='+encodeURIComponent(approved.id));
        await appearance(page,theme,'blue');
        await page.getByRole('button',{name:'Review details',exact:true}).first().click();
        const form=page.locator('.raid-editor');await form.waitFor({state:'visible'});
        assert.equal(await form.getByLabel('Title',{exact:true}).inputValue(),register.risks[0].title,'Editor retains the approved risk title');
        const submit=form.getByRole('button',{name:'Submit amendment for check',exact:true});
        await assertDetailActionGeometry(submit,width);
        assert.equal(await submit.getAttribute('type'),'submit','RAID amendment retains form submission semantics');
        assert.equal(await submit.getAttribute('data-variant'),'primary');
        await submit.scrollIntoViewIfNeeded();await submit.focus();
        await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
        assert.equal(await submit.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Amendment submit has real keyboard focus');
        await audit(page,scope);
        await page.getByRole('group',{name:'RAID detail category',exact:true}).getByRole('button',{name:/^Issues \(/}).click();
        assert.equal(await form.isVisible(),false,'Changing category closes only the unsaved local editor');
        assert.deepEqual(await request('/projects/'+encodeURIComponent(approved.id)+'/raid',token),register,'Read-only editor inspection must preserve approved register data');
      }
    },page);
    await checkNativeMemberPickers(page,name);
    // Inspect the changed ProjectHub form through its real opening control.
    // Closing the empty composer leaves the approved fixture unchanged.
    for(const width of [1440,390])for(const theme of ['light','dark']){
      const scope=name+' work-item composer '+width+' '+theme;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});
        await open(page,projectPath+'?view=backlog');await appearance(page,theme,'blue');
        const trigger=page.getByRole('button',{name:/New work item$/}).first();
        await trigger.waitFor({state:'visible'});await trigger.click();
        const dialog=page.getByRole('dialog',{name:'Create a work item',exact:true});
        await dialog.waitFor({state:'visible'});
        assert.equal(await dialog.locator('form.item-form').count(),1,'The real ProjectHub work-item form must be rendered');
        await audit(page,scope);
        await inspectWorkItemComposer(page,dialog,scope,width,name==='chromium');
        await dialog.getByRole('button',{name:'Close creation dialog',exact:true}).click();
        await dialog.waitFor({state:'hidden'});
        assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Closing the inspected composer restores its actual opening control');
      },page);
    }
    // Reuse the approved planning records retained or provisioned before scanning.
    for(const [projectName,stableName] of [['Browser Agile Charter','approved-sprint'],['Browser hybrid workflow','approved-hybrid']]){
      await page.setViewportSize({width:1440,height:900});
      await open(page,'/projects');
      await page.getByLabel('Search projects',{exact:true}).fill(projectName);
      const link=page.getByRole('link',{name:projectName,exact:true});
      await link.waitFor({state:'visible'});
      const fixturePath=(await link.getAttribute('href')).split('#')[1];
      assert.ok(fixturePath?.endsWith('/workspace'),'Missing approved project fixture '+projectName);
      for(const width of [1440,390])for(const theme of ['light','dark']){
        const scope=name+' '+stableName+' '+width+' '+theme;
        await check(scope,async()=>{
          await page.setViewportSize({width,height:844});
          await open(page,fixturePath+'?view=backlog');await appearance(page,theme,'blue');
          const plan=page.getByRole('region',{name:'Agile planning'});
          const tabs=plan.getByRole('navigation',{name:'Agile views'});
          await tabs.waitFor();
          const labels=await tabs.getByRole('button').allTextContents();
          assert.ok(labels.length>0,'No approved planning views rendered');
          if(stableName==='approved-sprint')assert.ok(labels.includes('Sprints'),'Sprint fixture lost sprint view');
          if(stableName==='approved-hybrid')assert.ok(labels.includes('Work queue'),'FLOW fixture lost queue view');
          for(const label of labels){
            await tabs.getByRole('button',{name:label,exact:true}).click();
            await audit(page,scope+' '+label);
          }
          // Recorded approval history is a separate collapsed data view. Use
          // the completed sprint produced by the real maker/checker lifecycle.
          if(stableName==='approved-sprint'){
            await open(page,fixturePath+'?view=analytics');await appearance(page,theme,'blue');
            const analytics=page.getByRole('region',{name:'Delivery analytics',exact:true});
            await analytics.getByRole('combobox',{name:'Analytics sprint',exact:true}).click();
            await analytics.getByRole('option',{name:'Onboarding pilot',exact:true}).click();
            const summary=analytics.locator('summary').filter({hasText:/^Recorded approval measurements \(/});
            await summary.waitFor({state:'visible'});
            await summary.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
            assert.ok(await summary.evaluate(el=>el===document.activeElement),'Approval-history disclosure is keyboard reachable');
            await page.keyboard.press('Enter');
            const history=analytics.getByRole('region',{name:'Recorded approval measurements',exact:true});
            await history.waitFor({state:'visible'});
            assert.ok(await history.locator('tbody tr').count()>0,'Real approved sprint history must be populated');
            await history.focus();
            assert.ok(await history.evaluate(el=>el===document.activeElement),'Recorded approval table scroll region is keyboard reachable');
            await audit(page,scope+' recorded-approval-history');
            await summary.focus();await page.keyboard.press('Enter');
            await history.waitFor({state:'hidden'});
          }
        },page);
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await open(page,'/workplace');
    const sidebar=page.getByRole('complementary',{name:'Primary navigation'});
    const nav=sidebar.getByRole('navigation',{name:'PMO modules'});
    for(const theme of ['light','dark'])for(const accent of accents){
      const scope=name+' shell '+theme+' '+accent;
      await check(scope,async()=>{
        await appearance(page,theme,accent);
        const current=nav.locator('[aria-current=page]');
        assert.equal(await current.count(),1);
        assert.equal(await current.getAttribute('aria-current'),'page');
        await audit(page,scope);
      },page);
    }
    await check(name+' collapsed and notification',async()=>{
      await appearance(page,'light','purple');
      await sidebar.getByRole('button',{name:'Collapse sidebar'}).click();
      await page.locator('.sidebar-collapsed').waitFor();
      await shot(page,name+' shell collapsed');
      await nav.getByRole('link',{name:'Project Delivery',exact:true}).click();
      await page.waitForURL('**/#/projects');
      assert.ok(await page.locator('.sidebar-collapsed').count(),'Rail expanded on normal navigation');
      await sidebar.getByRole('button',{name:'Expand sidebar'}).click();
      const guide=page.locator('.app-topbar').getByRole('link',{name:'Workspace guide'});
      await guide.focus();const guideTip=page.getByRole('tooltip',{name:'Open the workspace guide.'});await guideTip.waitFor();
      assert.equal(await guide.getAttribute('aria-describedby'),await guideTip.getAttribute('id'));
      await shot(page,name+' shell guide tooltip');await page.keyboard.press('Escape');await guideTip.waitFor({state:'hidden'});
      assert.ok(await guide.evaluate(el=>el===document.activeElement),'Guide tooltip Escape retains focus');
      const trigger=page.getByRole('button',{name:'Recent notifications'});
      await trigger.click();
      const dialog=page.getByRole('dialog',{name:'Recent notifications'});
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el=>el===document.activeElement),'Notification focus did not enter preview');
      const previewStyle=await dialog.evaluate(el=>{
        const s=getComputedStyle(el),r=el.getBoundingClientRect();
        return {radius:s.borderTopLeftRadius,inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};
      });
      assert.deepEqual(previewStyle,{radius:'6px',inside:true},'Notification preview uses canonical surface and fits viewport');
      await audit(page,name+' shell notifications');
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Notification Escape did not restore focus');
      const skip=page.getByRole('button',{name:'Skip to main content'});
      await skip.focus();await page.keyboard.press('Enter');
      assert.ok(await page.evaluate(()=>Boolean(document.activeElement?.closest('main'))),'Skip did not focus content');
      await sidebar.getByRole('button',{name:/Account menu for/}).click();
      await audit(page,name+' shell account');
      await sidebar.getByRole('button',{name:/Account menu for/}).press('Escape');
      await page.getByRole('searchbox',{name:'Search workspace'}).fill('E2E Delivery');
      await page.locator('.workspace-search-results a').first().waitFor();
      await shot(page,name+' shell search');
      await page.keyboard.press('Escape');
    },page);
    for(const theme of ['light','dark'])for(const width of [1440,390]){
      const scope=name+' real dialogs '+theme+' '+width;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});
        await checkUserAdministrationDialogs(page,name,theme,width);
        await open(page,'/leave');await appearance(page,theme,'teal');
        await page.getByRole('button',{name:'Request leave'}).click();
        const leave=page.getByRole('dialog',{name:'New leave request'});await leave.waitFor();
        await audit(page,scope+' leave request');
        // Leave permits weekend endpoints; working-day counting remains a domain rule.
        await selectCalendarDate(page,leave,'Start date','2026-12-20');
        const endCalendar=await openCalendar(page,leave,'End date');await calendarDay(endCalendar,'2026-12-20');
        assert.ok(await endCalendar.getByRole('button',{name:'Clear',exact:true}).isDisabled(),'Required Leave dates cannot be cleared');
        assert.equal(await endCalendar.locator('button[data-date="2026-12-19"]').getAttribute('aria-disabled'),'true','Leave end cannot precede its selected start');
        assert.notEqual(await endCalendar.locator('button[data-date="2026-12-20"]').getAttribute('aria-disabled'),'true','Same-day Leave endpoint remains available');
        await audit(page,scope+' leave calendar');
        await page.keyboard.press('Escape');await endCalendar.waitFor({state:'hidden'});
        assert.ok(await leave.isVisible(),'Calendar Escape preserves the parent Leave dialog');
        assert.ok(await leave.getByRole('button',{name:'End date',exact:true}).evaluate(el=>el===document.activeElement),'Nested calendar restores the correct date trigger');
        await selectCalendarDate(page,leave,'End date','2026-12-21');
        await leave.getByRole('button',{name:'Cancel',exact:true}).click();
        await leave.waitFor({state:'hidden'});
        await open(page,'/claims');await appearance(page,theme,'purple');
        const newClaim=page.getByRole('button',{name:'New claim',exact:true}).first();
        if(await newClaim.isEnabled()){
          await newClaim.click();
          const claim=page.getByRole('dialog',{name:'New expense claim'});
          await claim.waitFor();
          await audit(page,scope+' expense claim');
          const date=claim.getByRole('button',{name:'Expense date',exact:true});
          await date.click();
          const calendar=claim.getByRole('dialog',{name:'Expense date'});
          await readyCalendar(page,calendar);
          assert.ok(await calendar.getByRole('button',{name:'Clear',exact:true}).isDisabled(),'Expense date retains its required constraint');
          await shot(page,scope+' expense calendar');
          await page.keyboard.press('Escape');
          await calendar.waitFor({state:'hidden'});
          assert.ok(await claim.isVisible(),'Closing calendar dismissed its parent');
          assert.ok(await date.evaluate(el=>el===document.activeElement),'Expense calendar Escape restores its trigger');
          await claim.getByRole('button',{name:'Cancel',exact:true}).click();
          await claim.waitFor({state:'hidden'});
        }else issues(scope,{rule:'fixture-coverage',message:'Claim creation unavailable for seeded administrator; cannot verify claim dialog'});
      },page);
    }
    for(const width of [768,390,320])for(const theme of ['light','dark']){
      const scope=name+' drawer '+width+' '+theme;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});await open(page,'/workplace');await appearance(page,theme,'teal');
        const toggle=page.getByRole('button',{name:'Toggle navigation'});
        await toggle.click();
        await page.locator('.app-sidebar.sidebar-open').waitFor();
        assert.ok(await page.locator('.app-content').getAttribute('inert')!==null);
        const close=sidebar.getByRole('button',{name:'Close navigation'});
        await close.focus();await page.keyboard.press('Shift+Tab');
        assert.ok(await sidebar.evaluate(el=>el.contains(document.activeElement)),'Drawer focus escaped');
        await page.keyboard.press('Tab');assert.ok(await close.evaluate(el=>el===document.activeElement),'Drawer focus did not wrap');
        await audit(page,scope);
        await page.keyboard.press('Escape');
        await page.locator('.app-sidebar[inert]').waitFor({state:'attached'});
        await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Toggle navigation');
        const recent=page.getByRole('button',{name:'Recent notifications'});
        await recent.click();const preview=page.getByRole('dialog',{name:'Recent notifications'});await preview.waitFor();
        assert.ok(await preview.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;}),'Notification preview fits '+width+'px viewport');
        await preview.getByText('Loading updates…',{exact:true}).waitFor({state:'hidden'});
        assert.equal(await preview.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),'6px');
        await shot(page,scope+' notification preview');
        await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
        assert.ok(await recent.evaluate(el=>el===document.activeElement),'Notification Escape restores focus on narrow layout');
      },page);
    }
    await check(name+' profile appearance persistence and dismissal',async()=>{
      await page.setViewportSize({width:1440,height:900});
      await open(page,'/workplace');
      const token=await page.evaluate(()=>localStorage.getItem('access_token'));
      const original=await request('/profile',token);
      const choose=async(theme,accent)=>{
        await sidebar.getByRole('button',{name:/Account menu for/}).click();
        await sidebar.getByRole('button',{name:'Manage profile',exact:true}).click();
        const dialog=page.getByRole('dialog',{name:'Profile management'});
        await dialog.getByRole('textbox',{name:'Full name'}).waitFor();
        const field=dialog.getByRole('textbox',{name:'Full name'});
        const geometry=await field.evaluate(el=>{
          const s=getComputedStyle(el),overlay=getComputedStyle(el.closest('.profile-overlay')),probe=document.createElement('span');
          el.parentElement.appendChild(probe);
          probe.style.color='var(--pmo-input)';const fill=getComputedStyle(probe).color;
          probe.style.color='var(--pmo-control-border)';const border=getComputedStyle(probe).color;probe.remove();
          return {radius:s.borderTopLeftRadius,fill:s.backgroundColor,expectedFill:fill,border:s.borderColor,expectedBorder:border,blur:overlay.backdropFilter||overlay.webkitBackdropFilter};
        });
        assert.equal(geometry.radius,'6px');assert.equal(geometry.fill,geometry.expectedFill);assert.equal(geometry.border,geometry.expectedBorder);
        assert.equal(geometry.blur,'none','Profile uses the shared scrim without decorative blur');
        await dialog.getByRole('button',{name:'Appearance',exact:true}).click();
        const active=dialog.getByRole('button',{name:'Appearance',exact:true});
        const idle=dialog.getByRole('button',{name:'Profile',exact:true});
        await page.mouse.move(0,0);
        const colours=await active.evaluate(el=>{
          const p=document.createElement('span');el.appendChild(p);
          p.style.color='var(--pmo-selection-fill)';const selected=getComputedStyle(p).color;p.remove();
          return {fill:getComputedStyle(el).backgroundColor,selected};
        });
        assert.equal(await active.getAttribute('aria-pressed'),'true');
        assert.equal(await idle.getAttribute('aria-pressed'),'false');
        assert.equal(colours.fill,colours.selected,'Selected settings navigation uses the shared selection fill');
        assert.notEqual(await idle.evaluate(el=>getComputedStyle(el).backgroundColor),colours.selected,'Unselected navigation is not primary or selected');
        await dialog.getByRole('button',{name:theme,exact:true}).click();
        await dialog.getByRole('button',{name:accent,exact:true}).click();
        await dialog.getByRole('button',{name:'Save appearance',exact:true}).click();
        await dialog.getByText('Appearance preferences saved.').waitFor();
        await page.waitForFunction(()=>document.querySelector('[aria-labelledby="profile-modal-heading"]')?.getAttribute('aria-busy')==='false');
        const profile=await request('/profile',token);
        assert.equal(profile.themeMode,theme.toLowerCase());
        assert.equal(profile.accentColor,accent.toLowerCase());
        await audit(page,name+' profile '+theme.toLowerCase()+' '+accent.toLowerCase());
        await dialog.getByRole('button',{name:'Close profile management'}).click();
        await dialog.waitFor({state:'hidden'});
      };
      const targetTheme=original.themeMode==='dark'?'Light':'Dark';
      const targetAccent=original.accentColor==='purple'?'Blue':'Purple';
      await choose(targetTheme,targetAccent);
      const title=s=>s[0].toUpperCase()+s.slice(1);
      await choose(title(original.themeMode||'system'),title(original.accentColor||'blue'));
    },page);
    await check(name+' forced colors and system',async()=>{
      await page.setViewportSize({width:1440,height:900});await open(page,'/workplace');
      for(const scheme of ['light','dark']){
        await page.emulateMedia({colorScheme:scheme,forcedColors:'active',reducedMotion:'reduce'});
        await appearance(page,'system','graphite');
        await audit(page,name+' forced-colors '+scheme,{axe:false});
      }
      await page.emulateMedia({forcedColors:'none'});
    },page);
    await context.close();
  }catch(error){issues(name,{rule:'browser-setup-or-lifecycle',message:String(error)});}
  finally{await browser.close();}
}
for(const browser of selected)if(requestQuiescenceCoverage.filter(row=>row.browser===browser&&row.complete).length!==1)issues(browser+' request quiescence',{rule:'request-quiescence-proof-missing',message:'Every native engine must prove that a held real read cannot pass the old-document guard early'});
const expectedWizardSteps=selected.flatMap(browser=>['light','dark'].flatMap(theme=>[1440,390,320].map(width=>({browser,theme,width}))));
for(const expected of expectedWizardSteps)if(wizardStepCoverage.filter(row=>row.complete&&row.browser===expected.browser&&row.theme===expected.theme&&row.width===expected.width).length!==1)issues('wizard steps '+JSON.stringify(expected),{rule:'wizard-step-coverage-missing',message:'Every native appearance requires measured enabled-stage geometry and actual keyboard navigation'});
const wizardPrimaryFiles=wizardStepCoverage.flatMap(row=>row.views.map(view=>view.file));
const wizardStepFiles=wizardStepCoverage.flatMap(row=>row.views.flatMap(view=>[view.file,...view.bodyCoverage.companions.map(companion=>companion.file)]));
for(const row of wizardStepCoverage)for(const view of row.views)if(!view.bodyCoverage.complete||view.bodyCoverage.needsCompanion!==(view.bodyCoverage.companions.length>0)||view.bodyCoverage.requiredCompanions!==view.bodyCoverage.companions.length||view.bodyCoverage.bands.length!==view.bodyCoverage.companions.length+1)issues(row.scope+' '+view.state,{rule:'wizard-body-coverage-missing',message:'Every measured wizard body requires complete overlapping main and companion captures'});
for(const row of wizardStepCoverage)if(JSON.stringify(row.views.map(view=>view.state))!==JSON.stringify(['workflow-focus','review-focus']))issues(row.scope,{rule:'wizard-step-state-missing',message:'Both Workflow and Review enabled navigation states require actual captures'});
for(const file of wizardStepFiles)if(captures.filter(capture=>capture===file).length!==1)issues(file,{rule:'wizard-step-capture-missing',message:'Every native enabled-step state must be captured exactly once'});
const expectedUserAccessScopes=selected.flatMap(name=>['light','dark'].flatMap(theme=>[1440,390,320].flatMap(width=>['edit access','add user'].map(state=>name+' real dialogs '+theme+' '+width+' '+state))));
for(const scope of expectedUserAccessScopes)if(userAccessCoverage.filter(row=>row.scope===scope&&row.complete).length!==1)issues(scope,{rule:'user-access-coverage-missing',message:'Every user dialog appearance requires one complete measured capture plan'});
const userAccessFiles=userAccessCoverage.flatMap(row=>row.views.map(view=>view.file).filter(Boolean));
for(const file of userAccessFiles)if(captures.filter(capture=>capture===file).length!==1)issues(file,{rule:'user-access-capture-missing',message:'Every planned visible band requires its actual screenshot exactly once'});
const expectedComposerScopes=selected.flatMap(name=>[1440,390].flatMap(width=>['light','dark'].map(theme=>name+' work-item composer '+width+' '+theme)));
for(const scope of expectedComposerScopes)if(composerCoverage.filter(row=>row.scope===scope&&row.complete).length!==1)issues(scope,{rule:'composer-coverage-missing',message:'Every actual composer appearance requires complete body/field coverage'});
const composerFiles=composerCoverage.flatMap(row=>row.views.map(view=>view.file).filter(Boolean));
for(const file of composerFiles)if(captures.filter(capture=>capture===file).length!==1)issues(file,{rule:'composer-capture-missing',message:'Every planned visible composer band requires its actual screenshot exactly once'});
const expectedNavigation=selected.flatMap(browser=>['light','dark'].flatMap(theme=>['workplace','my-work','portfolio','project-back'].flatMap(kind=>(kind==='project-back'?[1440,390]:[1440,390,320]).map(width=>({browser,theme,kind,width})))));
for(const expected of expectedNavigation)if(navigationCoverage.filter(row=>row.complete&&row.browser===expected.browser&&row.theme===expected.theme&&row.kind===expected.kind&&row.width===expected.width).length!==1)issues('standalone navigation '+JSON.stringify(expected),{rule:'navigation-coverage-missing',message:'Every affected native appearance requires actual target and keyboard evidence'});
const navigationFiles=navigationCoverage.flatMap(row=>row.controls.map(control=>control.file).filter(Boolean));
for(const file of navigationFiles)if(captures.filter(capture=>capture===file).length!==1)issues(file,{rule:'navigation-capture-missing',message:'Every planned footer/lower navigation image must exist exactly once'});
await writeFile(output+'/report-'+selected.join('-')+'.json',JSON.stringify({browsers:selected,findings,captures,surfaceCoverage,userAccessCoverage,composerCoverage,navigationCoverage,wizardStepCoverage,requestQuiescenceCoverage},null,2));
console.log('PMO_WIZARD_STEP_COVERAGE '+JSON.stringify({browsers:selected,expectedAppearances:expectedWizardSteps.length,completedAppearances:wizardStepCoverage.length,primaryCaptures:wizardPrimaryFiles.length,companionCaptures:wizardStepFiles.length-wizardPrimaryFiles.length,captures:wizardStepFiles.length,views:wizardStepCoverage}));
console.log('PMO_NAVIGATION_COVERAGE '+JSON.stringify({browsers:selected,expectedAppearances:expectedNavigation.length,completedAppearances:navigationCoverage.length,captures:navigationFiles.length,views:navigationCoverage}));
console.log('PMO_COMPOSER_COVERAGE '+JSON.stringify({browsers:selected,expectedAppearances:expectedComposerScopes.length,completedAppearances:composerCoverage.length,captures:composerFiles.length,views:composerCoverage}));
console.log('PMO_USER_ACCESS_COVERAGE '+JSON.stringify({browsers:selected,expectedDialogAppearances:expectedUserAccessScopes.length,completedDialogAppearances:userAccessCoverage.length,captures:userAccessFiles.length,views:userAccessCoverage}));
const surfaceSummary=[...new Set(surfaceCoverage.map(row=>row.selector))].map(selector=>{
  const rows=surfaceCoverage.filter(row=>row.selector===selector);
  return {selector,expected:rows[0].expected,count:rows.reduce((total,row)=>total+row.count,0),
    distinctScopes:new Set(rows.map(row=>row.scope)).size};
});
console.log('PMO_SURFACE_COVERAGE '+JSON.stringify({browsers:selected,surfaces:surfaceSummary}));
console.log('Route compliance: '+captures.length+' screenshots, '+findings.length+' findings');
assert.equal(findings.length,0,'Route compliance findings remain; inspect report.json and screenshots. Do not merge.');
