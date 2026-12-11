import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {settleAppearance} from './appearance.mjs';

const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const base=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
const engine=process.env.PMO_TEST_BROWSER||'chromium';
const browserType={chromium,firefox,webkit}[engine];
assert.ok(browserType,'Unsupported browser engine '+engine);
const browser=await browserType.launch({headless:true});
const prefix=engine==='chromium'?'':engine+'-';
const evidence=[], failures=[];
let currentCase=null;
const themes=['light','dark'],accents=['blue','graphite','purple','teal','green','rose'];
const widths=[1440,768,390,320];
const slug=path=>path.replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
const describe=(route,theme,accent,width)=>route+' '+theme+'/'+accent+' '+width+'px';
const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const page=await context.newPage();
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
async function appearance(theme,accent){
  await page.locator('html').evaluate((el,{theme,accent})=>{el.dataset.theme=theme;el.dataset.accent=accent;el.style.colorScheme=theme;},{theme,accent});
}
async function load(route){
  await page.goto(frontend+'/#'+route,{waitUntil:'domcontentloaded'});
  await page.locator('main').first().waitFor({state:'visible',timeout:15000});
  await page.waitForLoadState('networkidle',{timeout:15000});
  assert.equal(await page.evaluate(()=>location.hash.slice(1)),route,'Unexpected route redirect');
  await page.locator('main').first().waitFor();
  assert.equal(await page.locator('.permission-explainer').count(),0,'Admin route denied');
}
async function inspect(route,theme,accent,width,capture){
  const sample={route,theme,accent,width,stage:'starting'};
  currentCase=sample;
  const started=Date.now();
  let watchdog;
  const deadline=new Promise((_,reject)=>{
    watchdog=setTimeout(()=>reject(new Error('UI appearance case exceeded 45000ms: '+JSON.stringify({...sample,elapsedMs:Date.now()-started}))),45000);
  });
  try{
    await Promise.race([(async()=>{
      sample.stage='resize viewport';
      await page.setViewportSize({width,height:width===1440?900:width===768?1024:844});
      sample.stage='apply appearance';
      await appearance(theme,accent);
      sample.stage='clear focus and scroll';
      await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0)});
      sample.stage='move pointer';
      await page.mouse.move(0,0);
      sample.stage='settle appearance transitions';
      await settleAppearance(page);
      sample.stage='measure computed styles and geometry';
      const info=await page.evaluate(()=>{
        const root=document.documentElement;
        const content=document.querySelector('main');
        const visible=el=>{const rect=el.getBoundingClientRect(),style=getComputedStyle(el);return rect.width>0&&rect.height>0&&style.visibility!=='hidden'&&!el.closest('[inert],[hidden]')};
        const all=[...document.querySelectorAll('main button,main a,main input,main select,main textarea,main summary')].filter(visible);
        const controls=all.filter(el=>el.matches('.portal-action,.pmo-control,.auth-primary,.smart-trigger,.date-trigger,input:not([type=radio],[type=checkbox],[type=hidden],[type=file],[type=range],[type=color]),textarea,select'));
        const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});
        // Cache only this synchronous sample; every appearance/viewport gets fresh maps.
        const colors=new Map(),backgrounds=new WeakMap();
        function rgb(color){
          if(colors.has(color))return colors.get(color);
          ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
          const value=Array.from(ctx.getImageData(0,0,1,1).data);
          colors.set(color,value);return value;
        }
        function blend(front,back){const alpha=front[3]/255;return [0,1,2].map(i=>Math.round(front[i]*alpha+back[i]*(1-alpha))).concat(255)}
        function backdrop(el){
          if(backgrounds.has(el))return backgrounds.get(el);
          const parent=el.parentElement;
          // Preserve root-to-element compositing and rounding at every ancestor.
          const result=blend(rgb(getComputedStyle(el).backgroundColor),parent?backdrop(parent):[255,255,255,255]);
          backgrounds.set(el,result);return result;
        }
        function luminance(color){return color.slice(0,3).map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0)}
        const contrast=(a,b)=>{const [hi,lo]=[luminance(a),luminance(b)].sort((a,b)=>b-a);return(hi+.05)/(lo+.05)};
        const lowContrast=[],geometry=[];
        for(const el of controls){
          if(el.matches(':disabled,[aria-disabled=true]'))continue;
          const s=getComputedStyle(el),rect=el.getBoundingClientRect();
          const name=(el.getAttribute('aria-label')||el.textContent||el.getAttribute('placeholder')||el.getAttribute('name')||el.tagName).trim().slice(0,70);
          if(el.textContent.trim()||el.matches('input,textarea,select')){
            const ratio=contrast(rgb(s.color),backdrop(el));
            if(ratio<4.5)lowContrast.push({name,ratio:Math.round(ratio*100)/100,foreground:s.color,background:backdrop(el),selector:el.className.toString().slice(0,90)});
          }
          if(el.matches('.portal-action')&&!el.hasAttribute('data-icon-only')){
            // Independent acceptance values from the design contract, sections 5 and 7.1.
            // Do not derive the expected geometry from the CSS under test.
            const narrowOrTouch=matchMedia('(max-width: 900px), (pointer: coarse)').matches;
            const denseDesktop=matchMedia('(min-width: 901px) and (pointer: fine)').matches
              && Boolean(el.closest('.app-shell:not(.navigation-drawer) .app-content'));
            const size=el.dataset.size||el.dataset.pmoSize||'standard';
            const astryx=el.classList.contains('pmo-astryx-button');
            const expected=narrowOrTouch?44:size==='compact'?32:size==='medium'?36:denseDesktop&&!astryx?36:44;
            if(rect.height+0.5<expected||s.borderTopLeftRadius!=='6px')geometry.push({
              name,height:Math.round(rect.height),radius:s.borderTopLeftRadius,expected,expectedRadius:'6px',size,astryx,narrowOrTouch,denseDesktop
            });
          }
        }
        const iconFindings=[],icons=[...document.querySelectorAll('.pmo-icon')].filter(visible);
        for(const el of icons){
          const name=el.dataset.icon||'(unnamed)',svg=el.querySelector('svg'),owner=getComputedStyle(el),issues=[];
          if(!el.dataset.icon||el.hasAttribute('data-icon-missing'))issues.push('unknown icon');
          if(el.getAttribute('aria-hidden')!=='true')issues.push('decorative icon is exposed');
          if(el.tabIndex>=0||el.querySelector('[tabindex]:not([tabindex="-1"])'))issues.push('decorative tab stop');
          if(!svg){issues.push('missing SVG');}
          else{
            if(svg.getAttribute('data-icon-renderer')!=='astryx'||!svg.classList.contains('astryx-icon'))issues.push('noncanonical renderer');
            if(svg.getAttribute('focusable')!=='false')issues.push('focusable SVG');
            const rect=svg.getBoundingClientRect(),style=getComputedStyle(svg);
            const shapes=[...svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use')];
            const painted=shapes.map(shape=>shape.getBoundingClientRect()).filter(box=>box.width>0||box.height>0);
            const box=painted.length?{
              width:Math.max(...painted.map(shape=>shape.right))-Math.min(...painted.map(shape=>shape.left)),
              height:Math.max(...painted.map(shape=>shape.bottom))-Math.min(...painted.map(shape=>shape.top))
            }:{width:0,height:0};
            if(!(rect.width>0&&rect.height>0&&shapes.length>0&&(box.width>0||box.height>0)))issues.push('missing painted geometry');
            if(style.color!==owner.color)issues.push('foreground inheritance');
            if(svg.getAttribute('data-icon-family')!=='bootstrap'||!svg.classList.contains('bi')||!svg.getAttribute('data-icon-glyph'))issues.push('noncanonical Bootstrap artwork');
            if(style.fill!==style.color)issues.push('Bootstrap fill inheritance');
            if(name==='unread'&&svg.getAttribute('data-icon-glyph')!=='circle-fill')issues.push('unread marker glyph');
            const marker=el.closest('.unread-marker');
            if(marker){
              const markerRect=marker.getBoundingClientRect();
              if(marker.getAttribute('role')!=='img'||!marker.getAttribute('aria-label')?.trim())issues.push('unread marker label');
              if(markerRect.width!==8||markerRect.height!==8||rect.width!==8||rect.height!==8)issues.push('unread marker geometry');
            }
            if(style.stroke!=='none')issues.push('synthetic stroke');
            const purpose=el.dataset.iconPurpose;
            if(!['inherit','navigation','shortcut','utility','action','disclosure','status','unread'].includes(purpose))issues.push('unknown icon purpose');
            if(purpose==='navigation'||purpose==='utility'||purpose==='shortcut'){
              const expected=purpose==='shortcut'?22:16;
              if(Math.abs(rect.width-expected)>.1||Math.abs(rect.height-expected)>.1)issues.push('role glyph geometry');
            }
            const selected=el.hasAttribute('data-icon-selected'),glyphName=svg.getAttribute('data-icon-glyph')||'';
            const filled=selected||['navigation','shortcut','status'].includes(purpose)||name==='unread';
            if(el.dataset.iconVariant!==(filled?'filled':'outline'))issues.push('icon role/state variant');
            if(!filled&&(glyphName.endsWith('-fill')||glyphName.startsWith('shield-fill-')))issues.push('ordinary action uses filled artwork');
            if(el.closest('.sidebar-links')&&name==='delivery'&&glyphName!=='kanban-fill')issues.push('project delivery glyph');
            const control=el.closest('button,a,[role=button],[role=combobox]');
            if(control&&!control.matches(':disabled,[aria-disabled=true]')){
              const ratio=contrast(rgb(style.color),backdrop(el));
              if(ratio<3)issues.push('meaningful icon contrast '+Math.round(ratio*100)/100);
            }
          }
          if(issues.length)iconFindings.push({name,issues});
        }
        return {viewport:innerWidth,documentWidth:root.scrollWidth,mainWidth:Math.round(content?.getBoundingClientRect().width||0),heading:content?.querySelector('h1,h2')?.textContent?.trim()||'',visibleControls:all.length,contractControls:controls.length,lowContrast,geometry,iconChecks:icons.length,iconFindings,overflow:[...document.querySelectorAll('main *')].filter(el=>visible(el)&&el.getBoundingClientRect().right>innerWidth+1&&!el.closest('table,[role=table],.calendar-scroll,.agile-scroll,.capacity-scroll,.delivery-scroll,.schedule-scroll,.gantt-host')).slice(0,8).map(el=>({tag:el.tagName,cls:el.className?.toString().slice(0,100),right:Math.round(el.getBoundingClientRect().right)}))};
      });
      sample.stage='record assertions';
      const key=describe(route,theme,accent,width);
      if(info.documentWidth>info.viewport+1)failures.push({key,kind:'page overflow',width:info.documentWidth,overflow:info.overflow});
      if(!info.heading)failures.push({key,kind:'missing route heading'});
      if(info.lowContrast.length)failures.push({key,kind:'control contrast',items:info.lowContrast});
      if(info.geometry.length)failures.push({key,kind:'action geometry',items:info.geometry});
      if(info.iconFindings.length)failures.push({key,kind:'icon contract',items:info.iconFindings});
      evidence.push({route,theme,accent,width,...info});
      sample.stage='capture screenshot';
      if(capture)await page.screenshot({path:'test-results/'+prefix+'ui-route-'+slug(route)+'-'+theme+'-'+width+'.png',animations:'disabled'});
      sample.stage='complete';
    })(),deadline]);
  }finally{clearTimeout(watchdog);}
}
async function audit(route){
  const started=Date.now();
  currentCase={route,stage:'route load'};
  console.log(engine+' UI route start: '+route);
  const loadSample=currentCase;
  let loadWatchdog,loaded;
  try{
    loaded=await Promise.race([(async()=>{
      loadSample.stage='resize for route load';
      await page.setViewportSize({width:1440,height:900});
      loadSample.stage='load route';
      try{await load(route);return true;}catch(error){
        failures.push({key:route,kind:'route load',message:String(error)});
        console.log(engine+' UI route load failed: '+route+'; '+(Date.now()-started)+'ms');
        return false;
      }
    })(),new Promise((_,reject)=>{
      loadWatchdog=setTimeout(()=>reject(new Error('UI route load exceeded 45000ms: '+JSON.stringify({...loadSample,elapsedMs:Date.now()-started}))),45000);
    })]);
  }finally{clearTimeout(loadWatchdog);}
  if(!loaded)return;
  // Every route gets the complete appearance palette at desktop size and both themes at four widths.
  for(const theme of themes)for(const accent of accents)await inspect(route,theme,accent,1440,accent==='blue');
  for(const width of widths.slice(1))for(const theme of themes)await inspect(route,theme,'blue',width,width===390);
  console.log(engine+' UI route matrix: '+route+'; '+(Date.now()-started)+'ms');
}
try{
  await mkdir('test-results',{recursive:true});
  for(const route of ['/login','/signup','/forgot-password','/resend-verification','/verify-email','/accept-invitation','/reset-password'])await audit(route);
  await page.setViewportSize({width:1440,height:900});
  await page.goto(frontend+'/#/login');
  await appearance('light','blue');
  await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio');
  const routes=['/workplace','/my-work','/portfolio','/projects','/projects/new','/raid','/timesheets','/reports','/leave','/leave/team','/claims','/people/setup','/admin/parameters','/admin/users','/admin/audit','/notifications','/demo','/admin/design-system','/projects/approvals','/raid/approvals','/timesheets/approvals','/reports/approvals','/leave/approvals','/claims/approvals','/people/setup/approvals','/admin/users/approvals','/admin/parameters/approvals','/admin/audit/approvals'];
  const token=await page.evaluate(()=>localStorage.getItem('access_token'));
  const response=await fetch(base+'/projects',{headers:{Authorization:'Bearer '+token}});
  assert.ok(response.ok);const {data:projects}=await response.json();
  for(const route of routes)await audit(route);
  for(const route of ['/projects/detail','/raid/detail','/timesheets/detail','/reports/detail'])await audit(route);
  for(const method of ['KANBAN','WATERFALL','HYBRID']){
    const project=projects.find(item=>item.deliveryMethod===method);
    assert.ok(project,'Missing approved '+method+' browser fixture');
    const views=['info','timesheets','capacity','analytics','backlog',...(method==='KANBAN'?[]:['timeline','waterfall'])];
    for(const view of views)await audit('/projects/'+project.id+'/workspace?view='+view);
  }
  assert.deepEqual(errors,[],'Unexpected browser runtime exceptions');
  const auditedRoutes=[...new Set(evidence.map(row=>row.route))];
  assert.equal(auditedRoutes.length,58,'All expected routes and workspace variants must be audited');
  assert.equal(evidence.length,1044,'All appearance and viewport checks must be recorded');
  assert.ok(evidence.every(row=>Number.isInteger(row.iconChecks)&&row.iconChecks>=0&&Array.isArray(row.iconFindings)),'Every matrix row records icon verification');
  assert.ok(evidence.some(row=>row.route==='/admin/design-system'&&row.iconChecks>=68),'The real reference renders every canonical icon');
  assert.ok(evidence.filter(row=>row.route==='/workplace').every(row=>row.iconChecks>0),'Shell icons are verified in every workplace appearance');
  const expectedCases=[
    ...themes.flatMap(theme=>accents.map(accent=>theme+'/'+accent+'/1440')),
    ...widths.slice(1).flatMap(width=>themes.map(theme=>theme+'/blue/'+width))
  ].sort();
  assert.equal(expectedCases.length,18);
  for(const route of auditedRoutes){
    const cases=evidence.filter(row=>row.route===route).map(row=>row.theme+'/'+row.accent+'/'+row.width).sort();
    assert.deepEqual(cases,expectedCases,'Incomplete or duplicated appearance coverage for '+route);
  }

}catch(error){failures.push({kind:'route execution',message:String(error),route:currentCase?.route||page.url(),case:currentCase});}
finally{
  await writeFile('test-results/'+prefix+'ui-route-audit.json',JSON.stringify({evidence,failures,browser:engine,note:'Admin route resting-state, controls and visible Bootstrap artwork / Astryx renderer contract matrix; no production data or full accessibility certification.'},null,2));
  await browser.close();
}
console.log(engine+' UI route audit: '+evidence.length+' matrix checks; '+failures.length+' findings');
if(failures.length){
  // Keep the full JSON artifact and original failure gate. Summarize every
  // finding in the job log even when the detailed sample is truncated.
  const kinds={};
  const actionGeometry={};
  for(const failure of failures){
    kinds[failure.kind]=(kinds[failure.kind]||0)+1;
    if(failure.kind==='action geometry')for(const item of failure.items){
      const key=JSON.stringify({height:item.height,radius:item.radius,expected:item.expected,expectedRadius:item.expectedRadius,size:item.size,astryx:item.astryx,narrowOrTouch:item.narrowOrTouch,denseDesktop:item.denseDesktop});
      actionGeometry[key]=(actionGeometry[key]||0)+1;
    }
  }
  console.error('All matrix finding counts: '+JSON.stringify({kinds,actionGeometry}));
  console.error(JSON.stringify(failures.slice(0,30),null,2));
}
assert.equal(failures.length,0,'Route matrix found UI defects; inspect ui-route-audit.json');
