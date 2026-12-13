import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {settleAppearance} from './appearance.mjs';

// A temporary MV3 extension uses Chromium's real tabs.setZoom/getZoom API.
// It is loaded only in a fresh disposable CI profile, never in the application.
// https://github.com/microsoft/playwright/blob/main/docs/src/chrome-extensions-js-python.md
// https://github.com/chromium/chromium/blob/main/chrome/common/extensions/api/tabs.json
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.NODE_ENV,'test');
const sourceCommit=process.env.PMO_ASTRYX_APP_SHA||process.env.PMO_ASTRYX_CANDIDATE_SHA;
assert.match(sourceCommit||'',/^[a-f0-9]{40}$/);
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
assert.ok(['localhost','127.0.0.1'].includes(new URL(frontend).hostname));
const identity=await (await fetch(frontend+'/pmo-evidence-commit.json')).json();
assert.equal(identity.appCommit,sourceCommit);assert.equal(identity.workflowRunId,process.env.GITHUB_RUN_ID);
const require=createRequire(import.meta.url),axePath=require.resolve('axe-core/axe.min.js');
const temporary=await mkdtemp(join(tmpdir(),'pmo-ci-native-zoom-'));
const extension=join(temporary,'extension');await mkdir(extension);
await writeFile(join(extension,'manifest.json'),JSON.stringify({manifest_version:3,name:'PMO CI zoom fixture',version:'1.0',permissions:['tabs'],background:{service_worker:'worker.js'}}));
await writeFile(join(extension,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});\n');
const report={schemaVersion:1,sourceCommit,workflowRunId:process.env.GITHUB_RUN_ID,browser:'chromium',method:'Native tabs.setZoom(2), confirmed with tabs.getZoom and CSS viewport/DPR changes',screenshotMethod:'Unclipped native compositor viewport through CDP Page.captureScreenshot',captures:[],captureProof:[],checks:[],errors:[]};
let context;
try{
  context=await chromium.launchPersistentContext(join(temporary,'profile'),{channel:'chromium',headless:true,viewport:null,
    reducedMotion:'reduce',locale:'en-GB',timezoneId:'UTC',colorScheme:'light',
    args:['--window-size=1440,1000','--disable-extensions-except='+extension,'--load-extension='+extension]});
  report.browserVersion=context.browser()?.version()||'bundled Chromium';
  let [worker]=context.serviceWorkers();if(!worker)worker=await context.waitForEvent('serviceworker');
  const page=await context.newPage();page.setDefaultTimeout(15000);
  const cdp=await context.newCDPSession(page);
  page.on('pageerror',error=>report.errors.push({kind:'pageerror',message:error.message}));
  page.on('crash',()=>report.errors.push({kind:'crash'}));
  const geometry=()=>page.evaluate(()=>({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scroll:document.documentElement.scrollWidth,visualScale:visualViewport?.scale}));
  const zoom=async factor=>{
    const actual=await worker.evaluate(async({url,factor})=>{
      const tabs=await chrome.tabs.query({});const tab=tabs.find(tab=>tab.url===url);
      if(!tab)throw Error('Preview tab not found');
      await chrome.tabs.setZoomSettings(tab.id,{mode:'automatic',scope:'per-tab'});
      await chrome.tabs.setZoom(tab.id,factor);return chrome.tabs.getZoom(tab.id);
    },{url:page.url(),factor});
    assert.equal(actual,factor,'Chromium reports the requested real browser zoom');
  };
  async function setAppearance(theme){
    await page.evaluate(theme=>{const root=document.documentElement;root.dataset.theme=theme;root.dataset.accent='blue';root.style.colorScheme=theme;},theme);
    await settleAppearance(page);
  }
  async function capture(name,target){
    // Playwright 1.65.1's screenshot clip mixes CSS innerWidth/innerHeight with
    // Chromium's deprecated device-pixel visualViewport metrics at native zoom.
    // That cropped the 2x viewport to its upper-left quarter (or blank space at
    // a scrolled reference section). Capture the actual compositor viewport
    // without a clip or a device-metrics override; keep the real browser zoom.
    await page.bringToFront();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const viewport=await geometry();
    const targetRect=await target.evaluate(el=>{
      const owner=el.closest('[data-field-focus],.pmo-astryx-control,.search-field-shell,.input-wrap,.workspace-search')||el;
      const r=owner.getBoundingClientRect(),style=getComputedStyle(owner);
      const outlineWidth=parseFloat(style.outlineWidth)||0,outlineOffset=parseFloat(style.outlineOffset)||0;
      const outlineExtent=style.outlineStyle==='none'?0:Math.max(0,outlineWidth+outlineOffset);
      const focusOutline={inTopbar:Boolean(owner.closest('.app-topbar')),width:outlineWidth,offset:outlineOffset,
        left:r.left-outlineExtent,top:r.top-outlineExtent,right:r.right+outlineExtent,bottom:r.bottom+outlineExtent};
      // Viewport bounds alone miss a focused field underneath a fixed footer.
      // Sample the real painted target without moving focus or scrolling it.
      const obscured=[];
      for(const x of [.2,.5,.8])for(const y of [.2,.5,.8]){
        const point={x:r.left+r.width*x,y:r.top+r.height*y};
        const hit=document.elementFromPoint(point.x,point.y);
        if(!hit||!owner.contains(hit))obscured.push({...point,
          covering:hit?{tag:hit.tagName,role:hit.getAttribute('role'),class:hit.getAttribute('class')}:null});
      }
      return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,
        focused:el===document.activeElement||el.contains(document.activeElement),obscured,focusOutline};
    });
    assert.ok(targetRect.focused,'Native200 capture retains the expected focused control or popup');
    assert.ok(targetRect.left>=-1&&targetRect.top>=-1&&targetRect.right<=viewport.width+1&&targetRect.bottom<=viewport.height+1,
      'Native200 capture target is inside the actual viewport '+JSON.stringify(targetRect));
    const layout=await cdp.send('Page.getLayoutMetrics');
    const {data}=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    const path='test-results/release-zoom-chromium-'+name+'.png';
    await writeFile(path,Buffer.from(data,'base64'));report.captures.push(path);
    // Decode with the browser's existing PNG/canvas runtime. This checks the
    // actual pixels that are written, without altering application DOM or
    // depending on a new image package. A green DOM audit cannot excuse a
    // blank or cropped screenshot.
    const pixels=await page.evaluate(async({data,viewport,targetRect})=>{
      const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      try{
        const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
        const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(bitmap,0,0);
        const sample=(left,top,right,bottom)=>{
          const x=Math.max(0,Math.floor(left)),y=Math.max(0,Math.floor(top));
          const width=Math.max(1,Math.min(bitmap.width,Math.ceil(right))-x);
          const height=Math.max(1,Math.min(bitmap.height,Math.ceil(bottom))-y);
          const rgba=context.getImageData(x,y,width,height).data,counts=new Map();
          const stride=Math.max(1,Math.floor(width*height/60000));let samples=0,largest=0;
          for(let pixel=0;pixel<width*height;pixel+=stride){
            const offset=pixel*4,key=(rgba[offset]>>3)*1024+(rgba[offset+1]>>3)*32+(rgba[offset+2]>>3);
            const count=(counts.get(key)||0)+1;counts.set(key,count);largest=Math.max(largest,count);samples++;
          }
          return {width,height,samples,colours:counts.size,nonUniformFraction:1-largest/samples};
        };
        const scaleX=bitmap.width/viewport.width,scaleY=bitmap.height/viewport.height;
        return {width:bitmap.width,height:bitmap.height,
          page:sample(0,0,bitmap.width,bitmap.height),
          target:sample((targetRect.left-4)*scaleX,(targetRect.top-4)*scaleY,(targetRect.right+4)*scaleX,(targetRect.bottom+4)*scaleY)};
      }finally{bitmap.close();}
    },{data,viewport,targetRect});
    const proof={path,viewport,targetRect,pixels,cssVisualViewport:layout.cssVisualViewport,deviceVisualViewport:layout.visualViewport};
    report.captureProof.push(proof);
    assert.ok(Math.abs(pixels.width-viewport.width*viewport.dpr)<=2&&Math.abs(pixels.height-viewport.height*viewport.dpr)<=2,
      'Native200 screenshot spans the physical viewport, not a CSS-sized crop '+JSON.stringify({viewport,pixels:{width:pixels.width,height:pixels.height}}));
    assert.ok(pixels.page.colours>=16&&pixels.page.nonUniformFraction>.005,
      'Native200 screenshot contains rendered page pixels '+JSON.stringify(pixels.page));
    // Assert after writing the PNG so any new obstruction keeps actual diagnostic evidence.
    assert.deepEqual(targetRect.obscured,[],
      'Native200 focused target or popup must not be covered by another element '+JSON.stringify(targetRect));
    if(targetRect.focusOutline.inTopbar)assert.ok(targetRect.focusOutline.left>=-1&&targetRect.focusOutline.top>=-1&&
      targetRect.focusOutline.right<=viewport.width+1&&targetRect.focusOutline.bottom<=viewport.height+1,
      'Native200 topbar keeps the complete canonical focus outline inside the viewport '+JSON.stringify(targetRect.focusOutline));
    assert.ok(pixels.target.colours>=4&&pixels.target.nonUniformFraction>.005,
      'Native200 focused target or popup is painted in the captured viewport '+JSON.stringify(pixels.target));
  }
  async function audit(label){
    const g=await geometry();assert.ok(g.scroll<=g.width+1,label+' page-wide overflow '+JSON.stringify(g));
    if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
    const violations=await page.evaluate(async()=>{const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));});
    assert.deepEqual(violations,[],label+' automated accessibility findings');
    report.checks.push({label,zoom:await worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(tab=>tab.url===url);return chrome.tabs.getZoom(tab.id);},page.url()),geometry:g});
  }
  async function keyboard(target,label){
    await target.scrollIntoViewIfNeeded();await target.focus();
    await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
    const f=await target.evaluate(el=>{const owner=el.closest('[data-field-focus],.pmo-astryx-control,.search-field-shell,.input-wrap,.workspace-search')||el;const r=owner.getBoundingClientRect(),s=getComputedStyle(owner);return{focused:el===document.activeElement,focusVisible:el.matches(':focus-visible'),outline:s.outlineStyle,outlineWidth:parseFloat(s.outlineWidth),left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight};});
    assert.ok(f.focused&&f.focusVisible&&f.outline!=='none'&&f.outlineWidth>=1,label+' remains keyboard reachable with visible focus '+JSON.stringify(f));
    assert.ok(f.left>=-1&&f.top>=-1&&f.right<=f.width+1&&f.bottom<=f.height+1,label+' focused target is in the viewport '+JSON.stringify(f));
  }
  async function open(path,heading){
    await page.goto('about:blank');await page.goto(frontend+'/#'+path,{waitUntil:'networkidle'});
    await page.getByRole('heading',{name:heading,exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#'+path);
    await page.evaluate(()=>document.fonts.ready);
    await zoom(1);const before=await geometry();assert.ok(before.width>=1200,'Real desktop browser window required');
    await zoom(2);
    await page.waitForFunction(before=>Math.abs(innerWidth*2-before.width)<=3&&Math.abs(devicePixelRatio-before.dpr*2)<.05,before);
    const after=await geometry();
    report.checks.push({label:path+' native200',before,after});
  }
  await mkdir('test-results/route-compliance',{recursive:true});
  await open('/login','Welcome back');
  const email=page.getByLabel('Work email address',{exact:true});
  for(const theme of ['light','dark']){
    await setAppearance(theme);await audit('login '+theme+' 200%');
    await keyboard(email,'Zoomed login email');await capture('login-'+theme+'-200-focus',email);
  }
  await email.fill('astryx-maker@pmo.test');await page.getByLabel('Password',{exact:true}).fill('astryx-pilot-browser-password-123');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();await page.locator('.app-content').waitFor();await page.waitForLoadState('networkidle');
  for(const [path,heading] of [['/workplace','Workplace'],['/projects','Project Delivery'],['/projects/new','Create a project'],['/admin/design-system','Design system']]){
    await open(path,heading);
    assert.equal(await page.locator('.permission-explainer').count(),0);
    const target=path==='/projects'?page.getByLabel('Search projects',{exact:true}):
      path==='/projects/new'?page.getByRole('button',{name:'Planned start date',exact:true}):
      path==='/admin/design-system'?page.getByRole('button',{name:'Open preview dialog',exact:true}):
      page.getByRole('button',{name:'Recent notifications',exact:true});
    for(const theme of ['light','dark']){
      await setAppearance(theme);await audit(path+' '+theme+' 200%');await keyboard(target,'Zoomed '+path+' working control');
      await capture(path.slice(1).replaceAll('/','-')+'-'+theme+'-200-focus',target);
      if(path==='/admin/design-system'){
        await target.click();const dialog=page.getByRole('dialog',{name:'Preview dialog',exact:true});await dialog.waitFor();
        for(let i=0;i<8;i++){await page.keyboard.press('Tab');assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Native200 dialog retains keyboard focus');}
        await audit('native200 preview dialog '+theme);await capture('dialog-'+theme+'-200',dialog);
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
        assert.ok(await target.evaluate(el=>el===document.activeElement),'Native200 dialog returns focus');
        const trigger=page.getByRole('button',{name:'Preview planned date',exact:true});
        await trigger.click();const popup=page.getByRole('dialog',{name:'Preview planned date',exact:true});await popup.waitFor();
        await popup.locator('button[data-date]:not([disabled])').first().waitFor();
        await page.waitForFunction(()=>document.querySelector('.date-popover')?.getAttribute('aria-busy')==='false');
        const p=await popup.evaluate(el=>{const r=el.getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,focused:el.contains(document.activeElement)};});
        assert.ok(p.focused&&p.left>=-1&&p.top>=-1&&p.right<=p.width+1&&p.bottom<=p.height+1,'Native200 popup fits the actual zoomed viewport '+JSON.stringify(p));
        await audit('native200 calendar '+theme);await capture('calendar-'+theme+'-200',popup);
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Native200 calendar restores focus');
      }
    }
  }
  assert.equal(report.captures.length,14);assert.equal(report.captureProof.length,14);assert.deepEqual(report.errors,[]);
}finally{
  await context?.close();await rm(temporary,{recursive:true,force:true});
  await mkdir('test-results/route-compliance',{recursive:true});
  await writeFile('test-results/route-compliance/zoom-report-chromium.json',JSON.stringify(report,null,2));
  console.log('PMO_NATIVE_ZOOM '+JSON.stringify(report));
}
