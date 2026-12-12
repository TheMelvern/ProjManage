import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

// Reproducible, read-only runtime characterization of the two production builds.
// The preview uses loopback without throttling. These are CI measurements, not
// field Core Web Vitals, device benchmarks, load testing or a production SLA.
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.NODE_ENV,'test');
const mode=process.env.PMO_ASTRYX_MODE,appCommit=process.env.PMO_ASTRYX_APP_SHA;
assert.ok(['baseline','pilot'].includes(mode));assert.match(appCommit||'',/^[a-f0-9]{40}$/);
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const api=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
for(const address of [frontend,api])assert.ok(['localhost','127.0.0.1'].includes(new URL(address).hostname));
const identity=await (await fetch(frontend+'/pmo-evidence-commit.json')).json();
assert.equal(identity.appCommit,appCommit);assert.equal(identity.workflowRunId,process.env.GITHUB_RUN_ID);
async function request(path,token,method='GET',body){
  const r=await fetch(api+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.ok(r.ok,method+' '+path+' failed '+r.status);return (await r.json()).data;
}
const session=await request('/auth/login',null,'POST',{email:'astryx-maker@pmo.test',password:'astryx-pilot-browser-password-123'});
assert.ok(session.accessToken&&session.user,'Fixture authentication required');
const fingerprint=async()=>createHash('sha256').update(JSON.stringify((await request('/projects',session.accessToken)).map(p=>({id:p.id,name:p.name,status:p.status,health:p.health})).sort((a,b)=>a.id.localeCompare(b.id)))).digest('hex');
const fixtureFingerprint=await fingerprint();
const lockedPlaywrightVersion=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url),'utf8')).packages['node_modules/playwright'].version;
const profile=await request('/profile',session.accessToken);
const report={schemaVersion:1,browser:'chromium',mode,appCommit,workflowRunId:process.env.GITHUB_RUN_ID,fixtureFingerprint,
  environment:{playwrightVersion:lockedPlaywrightVersion,viewport:{width:1440,height:900},locale:'en-GB',timezoneId:'UTC',reducedMotion:'reduce',colorScheme:'light',cache:'new browser context for each scenario',network:'unthrottled loopback',cpuThrottle:1,samples:3},
  samples:[],errors:[],limits:['Synthetic CI fixture only; no production data or writes.',
    'Route readiness and non-calendar interaction timings include automation observation overhead; compare medians in this same run.',
    'Calendar inputPaintMs is sampled in the browser from trusted pointerdown through visible dialog, visible first button[data-date]:not([disabled]), aria-busy cleared, and two animation frames. Both original Playwright waits and automationObservedPaintMs are retained.',
    'Audited Playwright 1.66.0 packages/playwright-core/src/server/frames.ts waitForSelector/retryWithProgressAndBackoff uses 20/50/100/100/500ms retries (https://github.com/microsoft/playwright/blob/v1.66.0/packages/playwright-core/src/server/frames.ts). A late readiness change can incur polling overshoot; automationObservationOverheadMs reports this separately. Regression thresholds are unchanged.',
    'The browser observer checks readiness on DOM mutations, every animation frame, and through two further frames. These are render opportunities, not physical display presentation timestamps; all readiness stages remain recorded.',
    'First-input, LCP, layout shift and long tasks are browser observations over the bounded scenario; not field Web Vitals.',
    'The Vite preview may serve uncompressed files. Resource Timing bytes are actual preview transfers; gzip closure estimates remain separate.']};
const browser=await chromium.launch({headless:true});
report.browserVersion=browser.version();
const paint=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function context(){
  const c=await browser.newContext({viewport:report.environment.viewport,reducedMotion:'reduce',colorScheme:'light',locale:'en-GB',timezoneId:'UTC',
    storageState:{cookies:[],origins:[{origin:new URL(frontend).origin,localStorage:[{name:'access_token',value:session.accessToken},{name:'user',value:JSON.stringify({...session.user,...profile})}]}]}});
  await c.addInitScript(()=>{
    const supported=PerformanceObserver.supportedEntryTypes||[];
    const data=window.__pmoRuntime={supported,paint:[],lcp:[],shifts:[],longtasks:[],inputs:[]};
    for(const [type,key] of [['paint','paint'],['largest-contentful-paint','lcp'],['layout-shift','shifts'],['longtask','longtasks'],['first-input','inputs']]){
      if(!supported.includes(type))continue;
      new PerformanceObserver(list=>{for(const e of list.getEntries())data[key].push({
        name:e.name,startTime:e.startTime,duration:e.duration,value:e.value,hadRecentInput:e.hadRecentInput,
        processingStart:e.processingStart,processingEnd:e.processingEnd
      });}).observe({type,buffered:true});
    }
    performance.setResourceTimingBufferSize(1000);
  });
  const page=await c.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>report.errors.push({kind:'pageerror',message:e.message}));
  page.on('crash',()=>report.errors.push({kind:'crash'}));
  page.on('response',r=>{if(r.status()>=400&&[new URL(frontend).origin,new URL(api).origin].includes(new URL(r.url()).origin))report.errors.push({kind:'response',status:r.status(),path:new URL(r.url()).pathname});});
  page.on('request',r=>{if(!['GET','HEAD','OPTIONS'].includes(r.method()))report.errors.push({kind:'unexpected-write',method:r.method(),path:new URL(r.url()).pathname});});
  return {c,page};
}
async function ready(page,path,{navigate=true}={}){
  if(navigate)await page.goto(frontend+'/#'+path,{waitUntil:'domcontentloaded'});
  assert.equal(new URL(page.url()).hash,'#'+path);
  const heading={'/workplace':'Workplace','/projects':'Project Delivery','/projects/new':'Create a project'}[path];
  await page.getByRole('heading',{name:heading,exact:true}).waitFor();
  await page.locator('.app-content').waitFor();
  if(path==='/projects')await page.getByRole('link',{name:/^Pilot project /}).first().waitFor();
  if(path==='/projects/new')await page.getByRole('button',{name:'Planned start date',exact:true}).waitFor();
  await page.waitForFunction(()=>![...document.querySelectorAll('main [role="status"],main p')].some(el=>{
    const r=el.getBoundingClientRect();return r.width&&r.height&&/^Loading\b/.test((el.textContent||'').trim());
  }));
  assert.equal(await page.locator('.permission-explainer').count(),0);
  await page.evaluate(()=>document.fonts.ready);await paint(page);
  return page.evaluate(()=>performance.now());
}
async function metrics(page,from=0){
  await paint(page);
  return page.evaluate(from=>{
    const d=window.__pmoRuntime,n=performance.getEntriesByType('navigation')[0];
    const assets=performance.getEntriesByType('resource').filter(e=>e.startTime>=from&&new URL(e.name).origin===location.origin&&/\.(?:js|css)$/.test(new URL(e.name).pathname));
    let cls=0,score=0,start=0,last=0;
    for(const e of d.shifts.filter(e=>!e.hadRecentInput&&e.startTime>=from)){
      if(!start||e.startTime-last>1000||e.startTime-start>5000){start=e.startTime;score=0;}
      score+=e.value;last=e.startTime;cls=Math.max(cls,score);
    }
    const tasks=d.longtasks.filter(e=>e.startTime>=from),input=d.inputs[0];
    return {observationEndMs:performance.now(),domContentLoadedMs:n?.domContentLoadedEventEnd??null,loadMs:n?.loadEventEnd??null,
      firstContentfulPaintMs:d.paint.find(e=>e.name==='first-contentful-paint')?.startTime??null,
      largestContentfulPaintMs:d.supported.includes('largest-contentful-paint')?(d.lcp.at(-1)?.startTime??null):null,
      clsMaxSession:d.supported.includes('layout-shift')?cls:null,
      longTaskCount:d.supported.includes('longtask')?tasks.length:null,
      longTaskTotalMs:d.supported.includes('longtask')?tasks.reduce((sum,e)=>sum+e.duration,0):null,
      longestTaskMs:d.supported.includes('longtask')?Math.max(0,...tasks.map(e=>e.duration)):null,
      firstInputDelayMs:input?input.processingStart-input.startTime:null,
      firstInputHandlerMs:input?input.processingEnd-input.processingStart:null,
      assetRequests:assets.length,assetTransferBytes:assets.reduce((sum,e)=>sum+e.transferSize,0),
      assetEncodedBytes:assets.reduce((sum,e)=>sum+e.encodedBodySize,0),assetDecodedBytes:assets.reduce((sum,e)=>sum+e.decodedBodySize,0)};
  },from);
}
async function pointer(page,target,waitReady=async()=>{},observeCalendar=false){
  await target.evaluate((el,observeCalendar)=>{
    window.__pmoPointerStart=undefined;
    window.__pmoCalendarObservation=null;
    el.addEventListener('pointerdown',event=>{
      if(!event.isTrusted)throw Error('Runtime measurement requires a trusted pointer event');
      const startedAt=window.__pmoPointerStart=performance.now();
      if(!observeCalendar)return;
      const observation=window.__pmoCalendarObservation={trusted:event.isTrusted,pointerDownAt:startedAt,pointerEventTimeStamp:event.timeStamp,
        popupVisibleAt:null,firstDateVisibleAt:null,calendarReadyAt:null,firstFrameAfterReadyAt:null,paintedAt:null};
      const root=el.closest('.date-select'),label=el.getAttribute('aria-label');
      const visible=node=>{
        if(!node?.isConnected)return false;
        const style=getComputedStyle(node),rect=node.getBoundingClientRect();
        return style.visibility!=='hidden'&&style.visibility!=='collapse'&&rect.width>0&&rect.height>0;
      };
      const readiness=()=>{
        const panel=root?.querySelector('.date-popover[role="dialog"]');
        const popupVisible=panel?.getAttribute('aria-label')===label&&visible(panel);
        const day=panel?.querySelector('button[data-date]:not([disabled])');
        const dayVisible=popupVisible&&visible(day);
        return {popupVisible,dayVisible,ready:dayVisible&&panel.getAttribute('aria-busy')!=='true'};
      };
      let phase='waiting',frame=0;
      const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(check);};
      const reset=()=>{
        phase='waiting';observation.calendarReadyAt=null;observation.firstFrameAfterReadyAt=null;schedule();
      };
      const check=()=>{
        if(phase!=='waiting')return;
        if(performance.now()-startedAt>15000){
          observation.error='Calendar readiness exceeded the unchanged 15s interaction timeout';
          phase='complete';observer.disconnect();cancelAnimationFrame(frame);return;
        }
        const state=readiness(),now=performance.now();
        if(state.popupVisible&&observation.popupVisibleAt===null)observation.popupVisibleAt=now;
        if(state.dayVisible&&observation.firstDateVisibleAt===null)observation.firstDateVisibleAt=now;
        if(!state.ready){schedule();return;}
        phase='painting';observation.calendarReadyAt=now;cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{
          if(!readiness().ready){reset();return;}
          observation.firstFrameAfterReadyAt=performance.now();
          frame=requestAnimationFrame(()=>{
            if(!readiness().ready){reset();return;}
            observation.paintedAt=performance.now();phase='complete';observer.disconnect();
          });
        });
      };
      // Mutation observation records a synchronous commit without waiting for
      // automation polling; frame sampling also catches style/visibility changes.
      const observer=new MutationObserver(check);
      if(!root)throw Error('Calendar trigger has no field owner');
      observer.observe(root,{subtree:true,childList:true,attributes:true});
      schedule();
    },{once:true});
  },observeCalendar);
  // Keep the independent Playwright readiness checks and their complete original
  // observation duration. The in-page timestamp excludes only poll/transport delay.
  await target.click();await waitReady();await paint(page);
  return page.evaluate(async observeCalendar=>{
    const startedAt=window.__pmoPointerStart,observedAt=performance.now();
    if(typeof startedAt!=='number')throw Error('No trusted pointer input observed');
    const automationObservedPaintMs=observedAt-startedAt;
    if(!observeCalendar)return {startedAt,paintMs:automationObservedPaintMs};
    const observation=window.__pmoCalendarObservation;
    if(!observation)throw Error('Browser readiness observation was not armed');
    // Capture the original automation timestamp above, before collecting a
    // potentially later second frame. Collection never rewrites either clock.
    await new Promise((resolve,reject)=>{
      const collect=()=>{
        if(observation.error)return reject(Error(observation.error));
        if(typeof observation.paintedAt==='number')return resolve();
        if(performance.now()-startedAt>15000)return reject(Error('Browser readiness/paint observation is incomplete'));
        requestAnimationFrame(collect);
      };
      collect();
    });
    if(observation.pointerDownAt!==startedAt||observation.calendarReadyAt>observation.firstFrameAfterReadyAt||observation.firstFrameAfterReadyAt>observation.paintedAt)throw Error('Invalid calendar timing order');
    return {startedAt,paintMs:observation.paintedAt-startedAt,automationObservedPaintMs,
      browserReadyMs:observation.calendarReadyAt-startedAt,
      automationObservationOverheadMs:observedAt-observation.paintedAt,
      readinessTimestamps:{...observation,automationObservedAt:observedAt}};
  },observeCalendar);
}
const calendarTiming=input=>({inputPaintMs:input.paintMs,automationObservedPaintMs:input.automationObservedPaintMs,
  browserReadyMs:input.browserReadyMs,automationObservationOverheadMs:input.automationObservationOverheadMs,
  readinessTimestamps:input.readinessTimestamps});
try{
  for(let sample=1;sample<=3;sample++){
    for(const path of ['/workplace','/projects']){
      const {c,page}=await context();
      try{
        const readyMs=await ready(page,path);
        await page.waitForLoadState('networkidle');
        const target=path==='/projects'?page.getByLabel('Search projects',{exact:true}):page.getByRole('button',{name:'Recent notifications',exact:true});
        const input=await pointer(page,target,async()=>{if(path==='/workplace')await page.getByRole('dialog',{name:'Recent notifications'}).waitFor();});
        report.samples.push({scenario:'cold-'+path.slice(1),sample,readyMs,inputPaintMs:input.paintMs,...await metrics(page)});
      }finally{await c.close();}
    }
    for(const afterProjects of [false,true]){
      const {c,page}=await context();
      try{
        if(afterProjects){await ready(page,'/projects');await page.waitForLoadState('networkidle');}
        const navigationStart=await page.evaluate(()=>({now:performance.now(),origin:performance.timeOrigin}));
        if(afterProjects){
          await page.getByRole('link',{name:'Create project',exact:true}).first().click();
          await page.waitForURL('**/#/projects/new');
        }
        const documentReady=await ready(page,'/projects/new',{navigate:!afterProjects});
        // For direct cold navigation, the document has its own zero time origin.
        const sameDocument=await page.evaluate(origin=>performance.timeOrigin===origin,navigationStart.origin);
        if(afterProjects)assert.equal(sameDocument,true,'After-Projects scenario must reuse the already loaded JS modules in the same document');
        const readyMs=afterProjects?documentReady-navigationStart.now:documentReady;
        await page.waitForLoadState('networkidle');
        const trigger=page.getByRole('button',{name:'Planned start date',exact:true}),popup=page.getByRole('dialog',{name:'Planned start date',exact:true});
        const waitCalendar=async()=>{await popup.waitFor();await popup.locator('button[data-date]:not([disabled])').first().waitFor();await page.waitForFunction(()=>document.querySelector('.date-popover')?.getAttribute('aria-busy')!=='true');};
        const first=await pointer(page,trigger,waitCalendar,true);
        report.samples.push({scenario:afterProjects?'calendar-after-projects':'calendar-before-projects',sample,readyMs,sameDocument:afterProjects?sameDocument:null,...calendarTiming(first),...await metrics(page,first.startedAt)});
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        const warm=await pointer(page,trigger,waitCalendar,true);
        report.samples.push({scenario:afterProjects?'calendar-after-projects-reopen':'calendar-before-projects-reopen',sample,...calendarTiming(warm),...await metrics(page,warm.startedAt)});
        await page.keyboard.press('Escape');
      }finally{await c.close();}
    }
  }
  assert.equal(await fingerprint(),fixtureFingerprint,'Read-only measurements changed the approved project fixture');
}finally{
  await browser.close();
  await mkdir('test-results/runtime-performance',{recursive:true});
  await writeFile('test-results/runtime-performance/'+mode+'-chromium.json',JSON.stringify(report,null,2));
  console.log('PMO_RUNTIME '+JSON.stringify({mode,appCommit,samples:report.samples,errors:report.errors}));
}
assert.equal(report.errors.length,0,'Runtime scenario errors: '+JSON.stringify(report.errors));
assert.equal(report.samples.length,18,'All three samples of six scenarios are required');
