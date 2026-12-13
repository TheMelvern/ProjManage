import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium,firefox,webkit} from 'playwright';
import {settleAppearance} from './appearance.mjs';

// These fixtures and mutations belong only to the disposable browser CI database.
// Baseline mode characterizes the exact pre-pilot UI without submitting changes.
const mode=process.env.PMO_ASTRYX_MODE||'pilot';
const engine=process.env.PMO_TEST_BROWSER||'chromium';
const appCommit=process.env.PMO_ASTRYX_APP_SHA;
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const api=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
const browserType={chromium,firefox,webkit}[engine];
const output='test-results/astryx-pilot/'+mode;
const password='astryx-pilot-browser-password-123';
const require=createRequire(import.meta.url);
const axePath=require.resolve('axe-core/axe.min.js');
const report={
  schemaVersion:1,browser:engine,mode,appCommit,route:'/projects',
  editPresentation:mode==='baseline'?'inline':'dialog',
  fixture:{},appearance:[],checks:[],findings:[],captures:[],accessibility:[],runtimeErrors:[],
  limits:[
    'Scoped pilot evidence for the project directory and its existing quick-view workflow.',
    'Automated accessibility checks and keyboard coverage do not establish full WCAG conformance.',
    'Baseline edit content is the existing automatically selected inline panel.'
  ]
};
let browser,page,currentCheck='setup',projects,target,makerToken,checkerToken;
const runtimeErrors=report.runtimeErrors;
const themes=['light','dark'],accents=['blue','graphite','purple','teal','green','rose'];
const viewportCases=[
  ...themes.flatMap(theme=>accents.map(accent=>({theme,accent,width:1440,height:900}))),
  ...themes.flatMap(theme=>[768,390,320].map(width=>({theme,accent:'blue',width,height:width===768?1024:844})))
];
const paint=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function check(id,fn){
  currentCheck=id;
  let timeout;
  try{
    await Promise.race([fn(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error(id+' exceeded its CI time budget')),id==='appearance-matrix'?300000:90000);})]);
  }finally{clearTimeout(timeout);}
  report.checks.push({id,passed:true});
}
function throwCollected(errors,label){
  if(errors.length===1)throw errors[0];
  if(errors.length>1)throw new AggregateError(errors,label+': '+errors.map(error=>String(error)).join('; '),{cause:errors[0]});
}
async function whileRequestsHeld(on,path,exercise,inspect=()=>{}){
  let release,seen,primaryError;
  const held=new Promise(resolve=>{release=resolve;});
  const observed=new Promise(resolve=>{seen=resolve;});
  const completions=[],handlerErrors=[];
  const hold=route=>{
    // Route callbacks run outside the test's awaited call stack. Record every
    // failure here and rethrow it below after cleanup, rather than lose the report
    // to an unhandled callback rejection while another assertion is unwinding.
    const completion=(async()=>{
      seen();inspect(route.request());await held;await route.continue();
    })().then(()=>{},error=>{
      handlerErrors.push(error);
      runtimeErrors.push({event:'route-handler',check:currentCheck,method:route.request().method(),
        url:route.request().url(),message:String(error)});
    });
    completions.push(completion);
    return completion;
  };
  await on.route(path,hold);
  try{await exercise(observed);}catch(error){primaryError=error;}
  finally{
    release();
    // Finish the intercepted requests before changing interception patterns.
    await Promise.all(completions);
    try{await on.unroute(path,hold);}catch(error){handlerErrors.push(error);}
    // Include any invocation that began while the first group was draining.
    await Promise.all(completions);
  }
  throwCollected([...(primaryError?[primaryError]:[]),...handlerErrors],'Held request check and cleanup failed');
}
async function raw(path,token,method='GET',body){
  const response=await fetch(api+path,{method,headers:{
    'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})
  },...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {response,json:await response.json()};
}
async function request(path,token,method='GET',body){
  const {response,json}=await raw(path,token,method,body);
  assert.ok(response.ok,method+' '+path+' failed: '+response.status+' '+JSON.stringify(json));
  return json.data;
}
async function login(email){
  const context=await browser.newContext({
    viewport:{width:1440,height:900},reducedMotion:'reduce',colorScheme:'light',
    locale:'en-GB',timezoneId:'UTC'
  });
  const signedIn=await context.newPage();
  signedIn.setDefaultTimeout(15000);
  signedIn.on('pageerror',error=>runtimeErrors.push({message:error.message,url:signedIn.url()}));
  signedIn.on('crash',()=>runtimeErrors.push({event:'crash',check:currentCheck,message:'Browser page crashed',url:signedIn.url()}));
  await signedIn.goto(frontend+'/#/login',{waitUntil:'networkidle'});
  await signedIn.getByPlaceholder('name@company.com').fill(email);
  await signedIn.getByPlaceholder('••••••••').fill(password);
  await signedIn.getByRole('button',{name:'Sign In',exact:true}).click();
  await signedIn.locator('.app-content').waitFor();
  await signedIn.waitForLoadState('networkidle');
  return signedIn;
}
async function openDirectory(on=page){
  // Separate documents avoid hash-navigation/reload cancellation of authenticated requests.
  await on.goto('about:blank',{waitUntil:'load'});
  await on.goto(frontend+'/#/projects',{waitUntil:'networkidle'});
  await on.getByRole('heading',{name:'Project Delivery',exact:true}).waitFor();
  await on.getByText('Loading projects…',{exact:true}).waitFor({state:'hidden'});
  assert.equal(new URL(on.url()).hash,'#/projects');
  assert.equal(await on.locator('.permission-explainer').count(),0);
  await on.evaluate(()=>document.fonts.ready);
}
const search=on=>on.getByLabel('Search projects',{exact:true});
const table=on=>on.getByRole('table',{name:'Active projects',exact:true});
const quick=(on,project=target)=>on.getByRole('button',{name:'Quick view '+project.name,exact:true});
const projectDialog=(on=page)=>on.getByRole('dialog',{name:target.name,exact:true});
const settings=(on=page)=>projectDialog(on).locator('form.detail-settings');
const statusField=(on=page)=>settings(on).getByRole('combobox',{name:'Status',exact:true});
const healthField=(on=page)=>settings(on).getByRole('combobox',{name:'Health',exact:true});
async function choose(on,control,label){
  await control.click();
  await on.getByRole('option',{name:label,exact:true}).click();
  assert.equal(await control.getAttribute('aria-expanded'),'false','Selector closes after a choice');
}
async function openQuick(on=page){
  if(mode==='baseline'){
    await on.locator('.project-records li').filter({hasText:target.name})
      .getByRole('button',{name:'Quick view',exact:true}).click();
    await on.locator('#project-quick-details').waitFor();
  }else{
    await quick(on).click();
    await projectDialog(on).waitFor();
  }
  await on.getByText('Loading delivery tasks…',{exact:true}).waitFor({state:'hidden'});
  await on.getByText('Pilot delivery task',{exact:true}).waitFor();
  if(mode==='pilot'){
    assert.equal(await projectDialog(on).locator('.task-header span').innerText(),'1 task · 0% complete',
      'The loaded single-task fixture has a readable singular count and its actual completion percentage');
  }
}
async function closeQuick(on=page){
  if(mode==='pilot'){
    await projectDialog(on).getByRole('button',{name:'Close quick view',exact:true}).click();
    await projectDialog(on).waitFor({state:'hidden'});
  }
}
async function appearance(on,theme,accent){
  await on.locator('html').evaluate((root,value)=>{
    root.dataset.theme=value.theme;root.dataset.accent=value.accent;
    root.style.colorScheme=value.theme==='system'?'light dark':value.theme;
  },{theme,accent});
  await settleAppearance(on);
  assert.equal(await on.locator('html').getAttribute('data-theme'),theme);
  assert.equal(await on.locator('html').getAttribute('data-accent'),accent);
}
async function settleLocalScroll(viewport){
  // Native keyboard/focus scrolling can continue after the key event resolves.
  // Observe a resting position before resetting it; do not disable real scrolling.
  await viewport.evaluate(el=>new Promise((resolve,reject)=>{
    const started=performance.now();
    let x=el.scrollLeft,y=el.scrollTop,stableSince=started;
    const sample=now=>{
      if(el.scrollLeft!==x||el.scrollTop!==y){x=el.scrollLeft;y=el.scrollTop;stableSince=now;}
      if(now-stableSince>=120){resolve();return;}
      if(now-started>=2000){reject(new Error('Local table scrolling did not settle: '+JSON.stringify({x,y,elapsed:now-started})));return;}
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
}
async function origin(on,{modal=false}={}){
  await on.mouse.move(0,0);
  await on.evaluate(modal=>{
    if(!modal&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
    window.scrollTo({top:0,left:0,behavior:'instant'});
  },modal);
  if(!modal&&mode==='pilot'){
    const viewport=on.getByTestId('project-directory-table').getByRole('group',{name:'Active projects',exact:true});
    if(await viewport.count()){
      await settleLocalScroll(viewport);
      await viewport.evaluate(el=>el.scrollTo({left:0,top:0,behavior:'instant'}));
      await settleLocalScroll(viewport);
      await paint(on);
      assert.equal(await viewport.evaluate(el=>el.scrollLeft),0,'Resting directory captures reset local horizontal scroll');
    }
  }
  await settleAppearance(on);
  await paint(on);
  assert.deepEqual(await on.evaluate(()=>[scrollX,scrollY]),[0,0],'Capture starts at document origin');
  if(!modal){
    const skip=on.getByRole('button',{name:'Skip to main content',exact:true});
    assert.ok(await skip.evaluate(el=>el!==document.activeElement&&el.getBoundingClientRect().bottom<=0),
      'Unfocused skip control stays outside the resting capture');
  }
}
async function layout(on,label,{modal=false}={}){
  const size=await on.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth}));
  assert.ok(size.document<=size.viewport+1,label+' has page overflow: '+JSON.stringify(size));
  if(modal){
    const rect=await on.getByRole('dialog').last().boundingBox();
    const viewport=on.viewportSize();
    assert.ok(rect&&rect.x>=-1&&rect.y>=-1&&rect.x+rect.width<=viewport.width+1&&
      rect.y+rect.height<=viewport.height+1,label+' dialog is outside the viewport: '+JSON.stringify(rect));
  }
}
async function capture(on,name,options={}){
  await origin(on,options);
  await layout(on,name,options);
  const file=engine+'-'+name+'.png';
  await on.screenshot({path:output+'/'+file,fullPage:true,animations:'disabled',caret:'hide'});
  assert.ok(!report.captures.includes(file),'Duplicate screenshot identity '+file);
  report.captures.push(file);
  return file;
}
async function accessibility(on,state){
  if(!await on.evaluate(()=>Boolean(window.axe)))await on.addScriptTag({path:axePath});
  const violations=await on.evaluate(async()=>{
    const result=await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
    });
    return result.violations.map(v=>({rule:v.id,impact:v.impact,
      nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
  });
  report.accessibility.push({state,violations});
  assert.deepEqual(violations,[],state+' accessibility findings: '+JSON.stringify(violations));
}
async function workspaceSearchClearing(on){
  const field=on.getByRole('searchbox',{name:'Search workspace',exact:true});
  const results=on.getByRole('region',{name:'Search results',exact:true});
  // Exact-base captures show the native cancel affordance in Chromium/WebKit,
  // but not Firefox. All engines must retain the existing Escape interaction.
  const evidence={nativePointer:engine==='firefox'?'not-present-in-baseline':'pending',escape:'pending'};
  report.workspaceSearchClear=evidence;
  let phase='prepare live results';
  const populate=async()=>{
    await field.fill('Pilot project 12');
    await results.getByRole('link',{name:target.name,exact:true}).waitFor();
    assert.equal(await field.inputValue(),'Pilot project 12','Workspace search retains the typed query');
  };
  const requireCleared=async method=>{
    const element=await field.elementHandle();
    assert.ok(element,'Workspace search remains mounted after '+method);
    try{await on.waitForFunction(el=>el.value==='',element,{timeout:5000});}
    finally{await element.dispose();}
    assert.equal(await field.inputValue(),'',method+' clears the workspace query');
    await results.waitFor({state:'hidden'});
    assert.equal(await results.count(),0,method+' removes the stale search results');
    assert.ok(await field.evaluate(el=>el===document.activeElement),method+' retains focus in the searchbox');
  };
  try{
    await field.waitFor();assert.equal(await field.getAttribute('type'),'search');
    await populate();
    if(engine!=='firefox'){
      phase='native pointer clear';
      await field.focus();await field.hover();await settleAppearance(on);
      const metrics=await field.evaluate(el=>{
        const style=getComputedStyle(el);
        return {width:el.clientWidth,height:el.clientHeight,fontSize:parseFloat(style.fontSize),
          paddingLeft:parseFloat(style.paddingLeft),paddingRight:parseFloat(style.paddingRight),direction:style.direction};
      });
      const inset=metrics.fontSize/2+1;
      const position={x:metrics.direction==='rtl'?metrics.paddingLeft+inset:metrics.width-metrics.paddingRight-inset,
        y:metrics.height/2};
      assert.ok(position.x>0&&position.x<metrics.width&&position.y>0,'Native clear click lies inside the actual input');
      evidence.geometry={...metrics,position};
      // This must activate the browser's real cancel affordance. Do not assign
      // a value, dispatch synthetic input events, or substitute another control.
      await field.click({position});
      await requireCleared('Native pointer clear');
      evidence.nativePointer='passed';
      await populate();
    }
    phase='Escape clear';
    await field.press('Escape');await requireCleared('Escape');
    evidence.escape='passed';
    await field.evaluate(el=>el.blur());await settleAppearance(on);
    assert.deepEqual(await rowNames(),names(projects.slice(0,10)),'Global search clearing preserves the pilot directory state');
  }catch(error){
    evidence.failure={phase,message:String(error)};
    throw new Error('Workspace search clear regression ('+phase+'): '+String(error),{cause:error});
  }
}
async function inputTheme(on,field){
  // Callers can arrive from a real search interaction; establish the resting
  // state before sampling it, then retain the separate focus and blur checks.
  await on.mouse.move(0,0);
  await field.evaluate(el=>el.blur());
  await settleAppearance(on);
  const sample=await field.evaluate(el=>{
    const style=getComputedStyle(el),control=el.closest('.pmo-astryx-control');
    if(!control)throw new Error('Missing shared Astryx field control');
    const box=getComputedStyle(control),probe=document.createElement('span');
    probe.hidden=true;control.appendChild(probe);
    const token=name=>{probe.style.color='var('+name+')';return getComputedStyle(probe).color;};
    const result={color:style.color,fontSize:parseFloat(style.fontSize),text:token('--pmo-text'),
      accent:token('--pmo-accent'),input:token('--pmo-input'),controlBorder:token('--pmo-control-border'),
      fill:box.backgroundColor,border:box.borderTopColor,radius:box.borderTopLeftRadius,
      height:control.getBoundingClientRect().height};
    probe.remove();return result;
  });
  assert.equal(sample.color,sample.text,'Astryx input inherits the active PMO foreground');
  assert.equal(sample.fill,sample.input,'Shared field owner uses the active input surface');
  assert.equal(sample.border,sample.controlBorder,'Unfocused field retains its neutral boundary');
  assert.equal(sample.radius,'6px');assert.ok(sample.height>=44,'Standard field is at least 44px high');
  assert.ok(sample.fontSize>=(on.viewportSize().width<=600?16:14),'Pilot input respects responsive readable sizing');
  await field.focus();await settleAppearance(on);
  const focused=await field.evaluate(el=>{
    const box=getComputedStyle(el.closest('.pmo-astryx-control'));
    return {border:box.borderTopColor,outline:box.outlineStyle,width:box.outlineWidth,offset:box.outlineOffset,color:box.outlineColor,shadow:box.boxShadow};
  });
  assert.deepEqual(focused,{border:sample.accent,outline:'solid',width:'1px',offset:'0px',color:sample.accent,shadow:'none'},
    'Field focus belongs to the shared visual boundary without a glow');
  await field.evaluate(el=>el.blur());await settleAppearance(on);
  const blurred=await field.evaluate(el=>{
    const box=getComputedStyle(el.closest('.pmo-astryx-control'));
    return {border:box.borderTopColor,ring:box.outlineStyle!=='none'&&parseFloat(box.outlineWidth)>0};
  });
  assert.equal(blurred.border,sample.controlBorder);assert.equal(blurred.ring,false,'Field focus clears on blur');
  return sample;
}
async function actionTheme(on,action){
  await on.mouse.move(0,0);await settleAppearance(on);
  const sample=await action.evaluate(el=>{
    const style=getComputedStyle(el),probe=document.createElement('span');
    probe.hidden=true;el.appendChild(probe);
    const token=name=>{probe.style.color='var('+name+')';return getComputedStyle(probe).color;};
    const result={fill:style.backgroundColor,color:style.color,accent:token('--pmo-accent'),ink:token('--pmo-on-accent')};
    probe.remove();return result;
  });
  assert.equal(sample.fill,sample.accent,'Pilot primary action uses the current accent');
  assert.equal(sample.color,sample.ink,'Pilot primary action uses the paired accent foreground');
  return sample;
}
async function actionInteractions(on,action){
  await action.hover();await settleAppearance(on);
  const hovered=await action.evaluate(el=>{
    const probe=document.createElement('span');probe.hidden=true;el.appendChild(probe);
    probe.style.color='var(--action-hover)';
    const result={fill:getComputedStyle(el).backgroundColor,expected:getComputedStyle(probe).color};
    probe.remove();return result;
  });
  assert.equal(hovered.fill,hovered.expected,'Primary hover follows the canonical action treatment');
  await on.mouse.move(0,0);await on.keyboard.press('Tab');await action.focus();await settleAppearance(on);
  const focus=await action.evaluate(el=>{
    const style=getComputedStyle(el),probe=document.createElement('span');probe.hidden=true;el.appendChild(probe);
    probe.style.color='var(--pmo-focus-color)';
    const result={visible:el.matches(':focus-visible'),outline:style.outlineStyle,width:style.outlineWidth,
      offset:style.outlineOffset,color:style.outlineColor,expected:getComputedStyle(probe).color};
    probe.remove();return result;
  });
  assert.ok(focus.visible);assert.equal(focus.outline,'solid');assert.equal(focus.width,'2px');
  assert.equal(focus.offset,'2px');assert.equal(focus.color,focus.expected,'Keyboard action ring uses the active focus color');
}
async function checkDirectorySummary(on){
  const summary=on.getByRole('region',{name:'Project delivery summary'});
  const figures=summary.locator('.pmo-metric');
  assert.equal(await figures.count(),4,'Four existing summary measures remain present');
  const results=await summary.evaluate(el=>({
    columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,width:innerWidth,
    values:[...el.querySelectorAll('strong')].map(v=>({numeric:getComputedStyle(v).fontVariantNumeric,text:v.textContent}))
  }));
  assert.equal(results.columns,results.width<=1050?2:4,'Four metrics use the shared responsive grid');
  for(const value of results.values){assert.equal(value.numeric,'tabular-nums');assert.match(value.text,/^(?:\d+|—)$/);}
  const tools=on.getByRole('group',{name:'Project filters'});
  const search=tools.getByRole('searchbox',{name:'Search projects'});
  const filter=tools.getByRole('combobox',{name:'Project health filter',exact:true});
  await search.waitFor();await filter.waitFor();
  const boxes=await Promise.all([search.boundingBox(),filter.boundingBox()]);
  assert.ok(boxes.every(b=>b&&b.width>0),'Both directory controls are visible and keep their accessible names');
  const fields=await tools.locator('.pmo-astryx-control').evaluateAll(elements=>elements.map(el=>{
    const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,height:r.height,width:r.width};
  }));
  assert.equal(fields.length,2,'Both visual field boundaries are present');
  assert.ok(fields.every(f=>f.width>0&&f.height>=44),'Both visible fields retain their full targets');
  if(results.width>=1280){
    assert.ok(Math.abs(fields[0].top-fields[1].top)<=1&&Math.abs(fields[0].bottom-fields[1].bottom)<=1&&fields[0].right<=fields[1].left,'Desktop search and health filter share an aligned, non-overlapping row: '+JSON.stringify(fields));
  }else if(results.width<=600){
    assert.ok(fields[0].bottom<=fields[1].top,'Narrow search and filter stack without overlap: '+JSON.stringify(fields));
  }
}
async function popupTheme(on){
  await checkDirectorySummary(on);
  const filter=on.getByRole('combobox',{name:'Project health filter',exact:true});
  await filter.click();
  const listbox=on.getByRole('listbox');await listbox.waitFor();
  const sample=await listbox.evaluate(el=>{
    const probe=document.createElement('span');probe.hidden=true;el.appendChild(probe);
    const token=name=>{probe.style.color='var('+name+')';return getComputedStyle(probe).color;};
    let surface=el;
    while(surface.parentElement&&['transparent','rgba(0, 0, 0, 0)'].includes(getComputedStyle(surface).backgroundColor))
      surface=surface.parentElement;
    const option=el.querySelector('[role=option]');
    const result={fill:getComputedStyle(surface).backgroundColor,panel:token('--pmo-panel'),
      color:option?getComputedStyle(option).color:null,text:token('--pmo-text')};
    probe.remove();return result;
  });
  assert.equal(sample.fill,sample.panel,'Prebuilt selector popup inherits the PMO theme surface');
  assert.equal(sample.color,sample.text,'Prebuilt selector options inherit the PMO foreground');
  await on.keyboard.press('Escape');await listbox.waitFor({state:'hidden'});
}
async function nativeDisabled(control,label){
  assert.ok(await control.isDisabled(),label+' is disabled');
  assert.ok(await control.evaluate(el=>el instanceof HTMLButtonElement&&el.disabled),
    label+' uses native disabled semantics');
  await control.evaluate(el=>el.focus());
  assert.equal(await control.evaluate(el=>el===document.activeElement),false,label+' cannot take focus');
}
async function narrowDirectory(on,width){
  const viewport=on.getByTestId('project-directory-table').getByRole('group',{name:'Active projects',exact:true});
  await viewport.waitFor();
  const geometry=await viewport.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,tabIndex:el.tabIndex}));
  const overflowing=geometry.scrollWidth>geometry.width+1;
  if(width<=390)assert.ok(overflowing,'Narrow tables must preserve their columns in a local scroll viewport: '+JSON.stringify(geometry));
  const buttons=await viewport.getByRole('button',{name:/^Quick view /}).evaluateAll(elements=>elements.map(el=>{
    const style=getComputedStyle(el),rect=el.getBoundingClientRect();
    const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
    context.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
    const wordWidth=Math.max(...el.textContent.trim().split(/\s+/).map(word=>context.measureText(word).width));
    const horizontal=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth);
    const vertical=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom)+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
    const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.25;
    return {width:rect.width,height:rect.height,minWordWidth:wordWidth+horizontal,maxTwoLineHeight:2*lineHeight+vertical};
  }));
  assert.equal(buttons.length,10,'All ten page actions remain present');
  for(const button of buttons){
    assert.ok(button.width+1>=Math.max(44,button.minWordWidth),'Quick view must fit whole words: '+JSON.stringify(button));
    assert.ok(button.height>=44&&button.height<=Math.max(44,button.maxTwoLineHeight)+1,
      'Quick view must remain a usable one- or two-line action: '+JSON.stringify(button));
  }
  const health=await viewport.locator('[data-state]').evaluateAll(elements=>elements.map(el=>{
    const cell=el.closest('td,[role=cell]'),rect=el.getBoundingClientRect(),boundary=cell?.getBoundingClientRect();
    return {text:el.textContent.trim(),client:el.clientWidth,scroll:el.scrollWidth,left:rect.left,right:rect.right,
      cellLeft:boundary?.left,cellRight:boundary?.right};
  }));
  assert.equal(health.length,10,'Health remains present for every visible record');
  for(const item of health){
    assert.ok(['Unknown','On track','At risk','Critical'].includes(item.text),'Health retains a readable text label');
    assert.ok(item.scroll<=item.client+1&&item.left>=item.cellLeft-1&&item.right<=item.cellRight+1,
      'Health is not clipped inside its column: '+JSON.stringify(item));
  }
  if(overflowing){
    assert.equal(geometry.tabIndex,0,'The named local scroll viewport is keyboard reachable');
    await viewport.evaluate(el=>el.scrollTo({left:0,top:0,behavior:'instant'}));
    await viewport.focus();
    assert.ok(await viewport.evaluate(el=>el===document.activeElement));
    const element=await viewport.elementHandle();
    assert.ok(element,'The local scroll viewport remains mounted');
    try{
      await on.keyboard.press('ArrowRight');
      await on.waitForFunction(el=>el.scrollLeft>0,element);
      await settleLocalScroll(viewport);
    }finally{await element.dispose();}
    await viewport.evaluate(el=>el.scrollTo({left:0,top:0,behavior:'instant'}));
    await viewport.focus();
    const first=quick(on);
    let reached=false;
    for(let index=0;index<8&&!reached;index++){
      await on.keyboard.press('Tab');
      reached=await first.evaluate(el=>el===document.activeElement);
      assert.ok(await viewport.evaluate(el=>el.contains(document.activeElement)),'Tab remains in the table until its first action is reached');
    }
    assert.ok(reached,'A row action is reachable with Tab from the scroll viewport');
    await settleLocalScroll(viewport);
    const action=await first.boundingBox(),bounds=await viewport.boundingBox();
    assert.ok(action&&bounds&&action.x>=bounds.x-1&&action.x+action.width<=bounds.x+bounds.width+1,
      'Keyboard navigation scrolls the row action into view');
  }
  await viewport.evaluate(el=>{
    if(el.contains(document.activeElement)&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
    el.scrollTo({left:0,top:0,behavior:'instant'});
  });
  await settleLocalScroll(viewport);
  await paint(on);
  assert.equal(await viewport.evaluate(el=>el.scrollLeft),0,'Reflow probes leave a stable directory capture origin');
  await layout(on,'narrow project directory');
}
async function rowNames(on=page){
  return table(on).getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('aria-label')));
}
const names=rows=>rows.map(row=>row.name);
const fixtureShape=p=>({status:p.status,health:p.health,name:p.name,client:p.client});
try{
  assert.equal(process.env.NODE_ENV,'test','Pilot tests require isolated CI');
  assert.ok(['baseline','pilot'].includes(mode),'Unknown pilot mode');
  assert.ok(browserType,'Unsupported browser '+engine);
  assert.match(appCommit||'',/^[a-f0-9]{40}$/,'Exact app commit is required for attribution');
  for(const value of [frontend,api]){
    const url=new URL(value);
    assert.ok(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname),'Only loopback CI services are supported');
  }
  await mkdir(output,{recursive:true});
  browser=await browserType.launch({headless:true});
  page=await login('astryx-maker@pmo.test');
  await openDirectory();
  await check('live-fixture',async()=>{
    const served=await page.evaluate(async()=>{
      const response=await fetch('/pmo-evidence-commit.json');
      if(!response.ok)throw new Error('Missing served source identity');
      return response.json();
    });
    assert.equal(served.schemaVersion,1);assert.equal(served.appCommit,appCommit,'The live frontend serves the attributed commit');
    assert.equal(String(served.workflowRunId),process.env.GITHUB_RUN_ID,'The source identity belongs to this CI run');
    assert.match(served.indexSha256,/^[a-f0-9]{64}$/);assert.match(served.packageLockSha256,/^[a-f0-9]{64}$/);
    report.servedEvidence=served;
    makerToken=await page.evaluate(()=>localStorage.getItem('access_token'));
    assert.ok(makerToken);
    projects=await request('/projects',makerToken);
    assert.equal(projects.length,12,'Dedicated fixture has twelve projects');
    assert.ok(projects.every(project=>/^Pilot project \d{2}/.test(project.name)));
    target=projects[0];
    assert.equal(target.name,'Pilot project 12 — International delivery and accessibility review');
    assert.equal(target.status,'ACTIVE');assert.equal(target.health,'GREEN');
    assert.equal(target._count.tasks,1);
    const detail=await request('/projects/'+target.id,makerToken);
    assert.deepEqual(detail.tasks.map(task=>task.title),['Pilot delivery task']);
    report.fixture={projectCount:projects.length,taskCount:detail.tasks.length,
      organization:'Astryx pilot browser fixture',makerRole:'ADMIN',checkerRole:'ADMIN',viewerRole:'MEMBER'};
    if(mode==='pilot'){
      await page.locator('[data-pmo-astryx="pilot"]').waitFor();
      assert.equal(await page.getByRole('dialog').count(),0,'Remembering a project must not open a modal automatically');
      assert.deepEqual(await rowNames(),names(projects.slice(0,10)),'Unset sorting retains API order');
    }else assert.equal(await page.locator('.project-records li').count(),12);
  });
  await check('appearance-matrix',async()=>{
    for(const item of viewportCases){
      const label=item.theme+'-'+item.accent+'-'+item.width;
      await page.setViewportSize({width:item.width,height:item.height});
      await appearance(page,item.theme,item.accent);
      if(mode==='pilot'){
        await inputTheme(page,search(page));
        if(item.width<=768)await narrowDirectory(page,item.width);
      }
      const directory=await capture(page,'directory-'+label);
      await accessibility(page,'directory '+label);
      if(mode==='pilot')await popupTheme(page);
      await openQuick();
      if(mode==='pilot')await actionTheme(page,settings().getByRole('button',{name:'Submit for check',exact:true}));
      const edit=await capture(page,'edit-'+label,{modal:mode==='pilot'});
      await accessibility(page,'edit '+label);
      if(mode==='pilot')await actionInteractions(page,settings().getByRole('button',{name:'Submit for check',exact:true}));
      report.appearance.push({...item,views:{directory,edit}});
      await closeQuick();
    }
    assert.equal(report.appearance.length,18);
  });
  if(mode==='pilot'){
    await page.setViewportSize({width:1440,height:900});
    await appearance(page,'light','blue');
    await check('directory-controls',async()=>{
      const next=page.getByRole('button',{name:'Next projects',exact:true});
      const previous=page.getByRole('button',{name:'Previous projects',exact:true});
      await nativeDisabled(previous,'Previous page at the start');
      await next.click();
      assert.deepEqual(await rowNames(),names(projects.slice(10)));
      await nativeDisabled(next,'Next page at the end');
      await capture(page,'pagination');
      await previous.focus();await page.keyboard.press('Space');
      assert.deepEqual(await rowNames(),names(projects.slice(0,10)));
      const sort=table(page).getByRole('button',{name:'Project',exact:true});
      const column=table(page).getByRole('columnheader').filter({has:page.getByRole('button',{name:'Project',exact:true})});
      const sorted=[...projects].sort((a,b)=>a.name.localeCompare(b.name));
      await sort.click();assert.equal(await column.getAttribute('aria-sort'),'ascending');
      assert.deepEqual(await rowNames(),names(sorted.slice(0,10)));
      await next.click();await sort.click();
      assert.equal(await column.getAttribute('aria-sort'),'descending');
      assert.deepEqual(await rowNames(),names([...sorted].reverse().slice(0,10)),'Changing sort resets the page');
      await sort.click();assert.ok([null,'none'].includes(await column.getAttribute('aria-sort')));
      assert.deepEqual(await rowNames(),names(projects.slice(0,10)));
      await next.click();
      await search(page).fill('  pILoT cUsToMeR 2  ');
      assert.deepEqual(await rowNames(),names(projects.filter(project=>project.client==='Pilot customer 2')));
      assert.equal(await page.getByRole('navigation',{name:'Project pages'}).count(),0,'Search resets paging');
      await search(page).fill('');
      await choose(page,page.getByRole('combobox',{name:'Project health filter',exact:true}),'At risk');
      assert.deepEqual(await rowNames(),names(projects.filter(project=>project.health==='AMBER')));
      await search(page).fill('Pilot customer 2');
      const combined=projects.filter(project=>project.health==='AMBER'&&project.client==='Pilot customer 2');
      assert.ok(combined.length>0,'Combined-filter fixture is populated');
      assert.deepEqual(await rowNames(),names(combined));
      await search(page).fill('no pilot record matches this value');
      await page.getByRole('heading',{name:'No matching projects',exact:true}).waitFor();
      assert.equal(await table(page).count(),0);
      await capture(page,'filtered-empty');await accessibility(page,'filtered empty');
      await page.getByRole('button',{name:'Clear filters',exact:true}).first().click();
      assert.equal(await search(page).inputValue(),'');
      assert.deepEqual(await rowNames(),names(projects.slice(0,10)));
      for(const project of projects.slice(0,10)){
        assert.equal(new URL(await table(page).getByRole('link',{name:project.name,exact:true}).getAttribute('href'),frontend).hash,
          '#/projects/'+encodeURIComponent(project.id)+'/workspace','Existing project workspace URL is preserved');
      }
      await workspaceSearchClearing(page);
    });
    await check('dialog-keyboard',async()=>{
      await search(page).fill(target.name);
      const opener=quick(page);
      await opener.focus();await page.keyboard.press('Enter');
      const dialog=projectDialog();await dialog.waitFor();
      assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Opening the dialog moves focus inside');
      assert.equal(await opener.getAttribute('aria-expanded'),'true');
      // Resolve the named dialog once in Playwright's locator world, then make a
      // DOM-only query. Firefox 1572 crashes if evaluateAll repeats aria-labelledby
      // resolution in the main world (Playwright #43967); keep the same candidates.
      const count=await dialog.evaluate(el=>
        Array.from(el.querySelectorAll('button,a[href],input,select,textarea,[tabindex]'))
          .filter(control=>!control.matches(':disabled,[aria-disabled="true"]')&&control.tabIndex>=0).length);
      for(const key of ['Tab','Shift+Tab']){
        for(let index=0;index<count+2;index++){
          await page.keyboard.press(key);
          assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),key+' stays inside the modal');
        }
      }
      const status=statusField();
      await status.focus();await page.keyboard.press('Enter');
      await page.getByRole('listbox').waitFor();
      await page.keyboard.press('End');
      const lastOption=await status.getAttribute('aria-activedescendant');
      assert.match(await page.evaluate(id=>document.getElementById(id)?.textContent||'',lastOption),/Cancelled/,'End reaches the last status');
      await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
      assert.match(await status.innerText(),/On Hold/,'Selector supports Home, arrows, and Enter');
      await healthField().focus();await page.keyboard.press('Enter');
      await page.getByRole('listbox').waitFor();
      await capture(page,'selector-keyboard',{modal:true});
      await page.keyboard.press('Escape');
      await page.getByRole('listbox').waitFor({state:'hidden'});
      assert.ok(await dialog.isVisible(),'Escape dismisses the selector before its parent dialog');
      assert.ok(await healthField().evaluate(el=>el===document.activeElement),'Selector returns focus to its trigger');
      await dialog.getByRole('button',{name:'Add delivery task',exact:true}).click();
      const child=page.getByRole('dialog',{name:'New delivery task',exact:true});
      await child.waitFor();
      assert.ok(await child.evaluate(el=>el.contains(document.activeElement)),'Nested dialog takes focus');
      // Astryx includes the visible required marker in the associated label.
      const title=child.getByLabel('New task');
      assert.equal(await title.count(),1,'Task title retains one associated label');
      const submit=child.getByRole('button',{name:'Submit task',exact:true});
      await nativeDisabled(submit,'Empty task submit');
      await title.fill('x');
      assert.equal(await title.getAttribute('aria-invalid'),'true');
      const description=await title.evaluate(el=>(el.getAttribute('aria-describedby')||'').split(/\s+/)
        .map(id=>document.getElementById(id)?.textContent||'').join(' '));
      assert.match(description,/Enter at least two characters for the task name/,'Invalid state describes how to correct it');
      await nativeDisabled(submit,'Invalid task submit');
      await title.focus();await settleAppearance(page);
      const invalidFocus=await title.evaluate(el=>{
        const control=el.closest('.pmo-astryx-control'),style=getComputedStyle(control);
        const probe=document.createElement('span');probe.hidden=true;probe.style.color='var(--pmo-danger)';control.appendChild(probe);
        const result={focused:el===document.activeElement,border:style.borderTopColor,outline:style.outlineColor,
          outlineStyle:style.outlineStyle,outlineWidth:style.outlineWidth,danger:getComputedStyle(probe).color};
        probe.remove();return result;
      });
      assert.ok(invalidFocus.focused,'Invalid task field is actually focused');
      assert.equal(invalidFocus.border,invalidFocus.danger,'Focused invalid task border uses the danger color');
      assert.equal(invalidFocus.outline,invalidFocus.danger,'Focused invalid task outline uses the danger color');
      assert.equal(invalidFocus.outlineStyle,'solid');assert.equal(invalidFocus.outlineWidth,'1px');
      await capture(page,'task-invalid',{modal:true});await accessibility(page,'task invalid');
      await title.fill('Pilot unsaved task');
      assert.ok([null,'false'].includes(await title.getAttribute('aria-invalid')));
      assert.equal(await submit.isDisabled(),false);
      await page.keyboard.press('Tab');
      assert.ok(await child.evaluate(el=>el.contains(document.activeElement)));
      await page.keyboard.press('Escape');await child.waitFor({state:'hidden'});
      assert.ok(await dialog.isVisible(),'Nested Escape preserves the parent dialog');
      assert.ok(await dialog.getByRole('button',{name:'Add delivery task',exact:true}).evaluate(el=>el===document.activeElement));
      await capture(page,'dialog-keyboard',{modal:true});
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      assert.ok(await opener.evaluate(el=>el===document.activeElement),'Closing the modal restores its opener');
      assert.equal(await opener.getAttribute('aria-expanded'),'false');
      assert.deepEqual(fixtureShape(await request('/projects/'+target.id,makerToken)),fixtureShape(target),'Closing unsaved dialogs changes no record');
      assert.equal((await request('/reviews?module=projects&pageSize=150&scope=MINE',makerToken)).length,0,'Cancelled interactions submit no review');
      await search(page).fill('');
    });
    await check('system-theme',async()=>{
      for(const scheme of ['light','dark']){
        await page.emulateMedia({colorScheme:scheme});
        await appearance(page,'system','rose');
        const sample=await inputTheme(page,search(page));
        // Independent palette values from UI Design Ecosystem section 3.1.
        // inputTheme separately checks the actual field foreground against the token.
        assert.equal(sample.text,scheme==='light'?'rgb(38, 39, 43)':'rgb(240, 240, 242)');
        await openQuick();await actionTheme(page,settings().getByRole('button',{name:'Submit for check',exact:true}));
        await capture(page,'system-'+scheme,{modal:true});
        await closeQuick();
      }
      await page.emulateMedia({colorScheme:'light'});await appearance(page,'light','blue');
      await page.setViewportSize({width:720,height:450});
      await openQuick();await capture(page,'reflow-200-percent',{modal:true});
      const close=projectDialog().getByRole('button',{name:'Close quick view',exact:true});
      await close.scrollIntoViewIfNeeded();
      assert.ok(await close.isVisible(),'Dialog actions remain reachable in the 200% equivalent viewport');
      await closeQuick();await page.setViewportSize({width:1440,height:900});
    });
    await check('forced-colors',async()=>{
      await page.emulateMedia({forcedColors:'active'});
      assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
      await search(page).focus();
      const focus=await search(page).evaluate(el=>{
        for(let owner=el;owner&&owner!==document.body;owner=owner.parentElement){
          const style=getComputedStyle(owner);
          if(style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0)return true;
        }
        return false;
      });
      assert.ok(focus,'Forced colors retains a visible field focus outline');
      await openQuick();await capture(page,'forced-colors',{modal:true});
      await closeQuick();await page.emulateMedia({forcedColors:'none'});
    });
    await check('permission-boundaries',async()=>{
      const viewer=await login('astryx-viewer@pmo.test');
      try{
        await openDirectory(viewer);await search(viewer).fill(target.name);await openQuick(viewer);
        const dialog=projectDialog(viewer);
        assert.equal(await dialog.getByRole('button',{name:'Submit for check',exact:true}).count(),0);
        assert.equal(await dialog.getByRole('combobox',{name:'Health',exact:true}).count(),0);
        await nativeDisabled(dialog.getByRole('button',{name:'Add delivery task',exact:true}),'Viewer task creation');
        await nativeDisabled(dialog.getByRole('combobox',{name:'Status',exact:true}),'Viewer task status');
        await capture(viewer,'viewer-read-only',{modal:true});await accessibility(viewer,'viewer read only');
        const token=await viewer.evaluate(()=>localStorage.getItem('access_token'));
        const denied=await raw('/reviews/projects',token,'POST',{
          projectId:target.id,status:'ON_HOLD',health:'AMBER',summary:'Viewer must not update a project'
        });
        assert.equal(denied.response.status,403,'Server enforces project-update permission');
        const direct=await raw('/projects/'+target.id,makerToken,'PATCH',{status:'ON_HOLD'});
        assert.equal(direct.response.status,403,'Direct project mutation stays forbidden even for an administrator');
      }finally{await viewer.context().close();}
    });
    await check('loading-error-empty',async()=>{
      const path='**/api/projects';
      await whileRequestsHeld(page,path,async observed=>{
        await page.goto('about:blank');await page.goto(frontend+'/#/projects',{waitUntil:'domcontentloaded'});
        await observed;await page.getByText('Loading projects…',{exact:true}).waitFor();
        await capture(page,'loading');await accessibility(page,'loading projects');
      });
      await page.getByText('Loading projects…',{exact:true}).waitFor({state:'hidden'});
      await table(page).waitFor();
      const failure=route=>route.fulfill({status:503,contentType:'application/json',
        body:JSON.stringify({statusCode:503,message:'Pilot project list unavailable'})});
      await page.route(path,failure);
      try{
        await openDirectory();
        await page.getByRole('alert').filter({hasText:'Pilot project list unavailable'}).waitFor();
        assert.equal(await table(page).count(),0);
        assert.equal(await page.getByText('No active projects yet',{exact:true}).count(),0,'An error is not reported as an empty result');
        await capture(page,'load-error');await accessibility(page,'project load error');
      }finally{await page.unroute(path,failure);}
      const empty=route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:[]})});
      await page.route(path,empty);
      try{
        await openDirectory();await page.getByRole('heading',{name:'No active projects yet',exact:true}).waitFor();
        assert.equal(await table(page).count(),0);
        await capture(page,'empty');await accessibility(page,'empty project directory');
      }finally{await page.unroute(path,empty);}
      await openDirectory();assert.deepEqual(await rowNames(),names(projects.slice(0,10)),'The real directory recovers after faults');
    });
    await search(page).fill(target.name);await openQuick();
    await choose(page,statusField(),'On Hold');await choose(page,healthField(),'Amber');
    await check('submit-error-recovery',async()=>{
      const path='**/api/reviews/projects';
      let attempts=0;
      const failure=route=>{attempts++;return route.fulfill({status:503,contentType:'application/json',
        body:JSON.stringify({statusCode:503,message:'Pilot approval service unavailable'})});};
      await page.route(path,failure);
      try{
        await settings().getByRole('button',{name:'Submit for check',exact:true}).click();
        await projectDialog().getByRole('alert').filter({hasText:'Pilot approval service unavailable'}).waitFor();
        assert.equal(attempts,1);
        assert.match(await statusField().innerText(),/On Hold/);
        assert.match(await healthField().innerText(),/Amber/);
        assert.equal(await settings().getByRole('button',{name:'Submit for check',exact:true}).isDisabled(),false,'A failed submission can be retried');
        await capture(page,'submit-error',{modal:true});await accessibility(page,'submit error');
      }finally{await page.unroute(path,failure);}
      assert.equal((await request('/reviews?module=projects&pageSize=150&scope=MINE',makerToken)).length,0);
      assert.deepEqual(fixtureShape(await request('/projects/'+target.id,makerToken)),fixtureShape(target));
    });
    let review;
    await check('duplicate-submit',async()=>{
      const path='**/api/reviews/projects';
      let attempts=0,submitted,heldError;
      // Attach both outcomes immediately so a response timeout cannot become an
      // unhandled rejection while the pending-state assertions are still running.
      const completed=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/reviews/projects'&&response.request().method()==='POST')
        .then(response=>({response}),error=>({error}));
      try{await whileRequestsHeld(page,path,async observed=>{
        const submit=settings().getByRole('button',{name:'Submit for check',exact:true});
        await submit.click();await observed;
        const busyDialog=projectDialog();
        await busyDialog.waitFor();
        assert.equal(await busyDialog.getAttribute('aria-busy'),'true','The named dialog exposes its pending state without changing role');
        assert.ok(await busyDialog.evaluate(el=>el instanceof HTMLDialogElement&&el.open),'The busy form remains in an open native dialog');
        await page.keyboard.press('Escape');await paint(page);
        assert.ok(await busyDialog.isVisible(),'Escape does not dismiss a submission in progress');
        assert.ok(await busyDialog.evaluate(el=>el.open),'Busy Escape preserves the native open state');
        assert.equal(await settings().getAttribute('aria-busy'),'true');
        await nativeDisabled(submit,'Pending submit');
        await nativeDisabled(statusField(),'Pending project status');
        await nativeDisabled(healthField(),'Pending project health');
        await nativeDisabled(busyDialog.getByRole('button',{name:'Close dialog',exact:true}),'Pending header close');
        await nativeDisabled(busyDialog.getByRole('button',{name:'Close quick view',exact:true}),'Pending footer close');
        // A second form submission while the first network request is pending must be ignored.
        await settings().evaluate(form=>form.requestSubmit());
        await paint(page);
        assert.equal(attempts,1,'Busy state prevents duplicate review requests');
        await capture(page,'submit-loading',{modal:true});
        assert.deepEqual(submitted,{
          projectId:target.id,status:'ON_HOLD',health:'AMBER',
          summary:'Review delivery status for '+target.name
        },'The pilot preserves the existing maker-checker payload');
      },request=>{attempts++;submitted=request.postDataJSON();});}catch(error){heldError=error;}
      const outcome=await completed;
      throwCollected([heldError,outcome.error].filter(Boolean),'Submission check and response failed');
      assert.ok(outcome.response.ok());
      review=(await outcome.response.json()).data;
      await projectDialog().getByRole('status').filter({hasText:'Project change submitted for independent approval'}).waitFor();
      assert.equal(attempts,1);
    });
    await check('maker-checker',async()=>{
      assert.equal(review.kind,'PROJECT_UPDATE');assert.equal(review.status,'PENDING');
      assert.equal(review.proposed.status,'ON_HOLD');assert.equal(review.proposed.health,'AMBER');
      assert.deepEqual(fixtureShape(await request('/projects/'+target.id,makerToken)),fixtureShape(target),'Pending proposals do not change the approved record');
      const mine=await request('/reviews?module=projects&pageSize=150&scope=MINE',makerToken);
      assert.equal(mine.length,1,'Exactly one review exists after submission');
      assert.equal(mine[0].id,review.id);assert.equal(mine[0].canDecide,false);
      const own=await raw('/reviews/'+review.id+'/decision',makerToken,'POST',{decision:'APPROVED'});
      assert.equal(own.response.status,403);
      assert.match(String(own.json.message),/own requests/,'An administrator cannot decide their own request');
      checkerToken=(await request('/auth/login',null,'POST',{email:'astryx-checker@pmo.test',password})).accessToken;
      const queue=await request('/reviews?module=projects&pageSize=150&scope=CHECK&status=PENDING',checkerToken);
      const checkable=queue.find(item=>item.id===review.id);
      assert.ok(checkable?.canDecide,'A distinct authorized checker receives the pending request');
      await capture(page,'pending-review',{modal:true});
      const approved=await request('/reviews/'+review.id+'/decision',checkerToken,'POST',{decision:'APPROVED'});
      assert.equal(approved.status,'APPROVED');
      assert.notEqual(approved.checkerId,approved.makerId,'Approval is made by an independent identity');
      const repeated=await raw('/reviews/'+review.id+'/decision',checkerToken,'POST',{decision:'APPROVED'});
      assert.equal(repeated.response.status,409,'A completed review cannot be applied twice');
    });
    await check('approved-persistence',async()=>{
      const approved=await request('/projects/'+target.id,makerToken);
      assert.equal(approved.status,'ON_HOLD');assert.equal(approved.health,'AMBER');
      assert.equal(approved.name,target.name);assert.equal(approved.client,target.client);
      assert.equal(approved.tasks.length,1,'Unsubmitted task drafts do not create tasks');
      await openDirectory();await search(page).fill(target.name);
      await choose(page,page.getByRole('combobox',{name:'Project health filter',exact:true}),'At risk');
      assert.deepEqual(await rowNames(),[target.name]);
      await openQuick();
      assert.match(await statusField().innerText(),/On Hold/);
      assert.match(await healthField().innerText(),/Amber/);
      await capture(page,'approved-reload',{modal:true});await accessibility(page,'approved reload');
      await closeQuick();
    });
  }
  await check('runtime-errors',async()=>assert.deepEqual(runtimeErrors,[],'Unexpected browser runtime errors'));
}catch(error){
  report.findings.push({check:currentCheck,message:String(error),stack:error instanceof Error?error.stack:undefined});
  process.exitCode=1;
  // Persist the original finding before optional browser diagnostics can fail.
  await mkdir(output,{recursive:true});
  await writeFile(output+'/report-'+engine+'.json',JSON.stringify(report,null,2)+'\n');
  if(page)await page.screenshot({path:output+'/'+engine+'-failure.png',fullPage:true,animations:'disabled'}).catch(()=>{});
}finally{
  await mkdir(output,{recursive:true});
  await writeFile(output+'/report-'+engine+'.json',JSON.stringify(report,null,2)+'\n');
  if(browser)await browser.close();
}
assert.equal(report.findings.length,0,engine+' '+mode+' Astryx pilot findings: '+JSON.stringify(report.findings));
console.log(engine+' '+mode+' Astryx pilot: '+report.appearance.length+' appearance cases; '+report.checks.length+' checks; '+report.captures.length+' captures.');
