import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {chromium,firefox,webkit} from 'playwright';
const selected=process.env.PMO_TEST_BROWSER||'chromium',engines={chromium,firefox,webkit};
assert.ok(engines[selected]);
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const browser=await engines[selected].launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const password='mfa-browser-test-password-123';
const apiBase=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
const output='test-results/route-compliance',captures=[];
const expectedStates=['empty','invalid-busy','invalid','cancelled'];
const expectedCaptureCount=17,legacyCapture=output+'/'+selected+'-mfa-challenge.png';
let completed=false;
const securityStates=['disabled','pending','recovery-unchecked','recovery-checked','enabled'];
const securityCaptures=[],securityLayouts=[];
const securityPrimaryCount=selected==='chromium'?20:0;
const passwordStates=['blank','mismatch','current-invalid','new-invalid','valid','busy','signed-out','old-password-rejected'];
const passwordPrimaryCount=selected==='chromium'?32:0,passwordCaptures=[],passwordLayouts=[];
const axePath=createRequire(import.meta.url).resolve('axe-core/axe.min.js');
await mkdir(output,{recursive:true});
function totp(secret){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bytes=[];let value=0,bits=0;
  for(const c of secret){value=(value<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8}}
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const h=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();
  return String((h.readUInt32BE(h.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
}
async function login(){
  await page.getByPlaceholder('name@company.com').fill('authenticator-browser@pmo.test');
  await page.getByPlaceholder('••••••••').fill(password);
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
}
async function security(){
  await page.locator('.app-content').waitFor();
  const sidebar=page.getByRole('complementary',{name:'Primary navigation'});
  await sidebar.getByRole('button',{name:/Account menu for/}).click();
  await sidebar.getByRole('button',{name:'Manage profile',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Profile management'});
  await dialog.getByRole('button',{name:'Security',exact:true}).click();
  const section=dialog.getByRole('region',{name:'Authenticator protection'});
  await section.getByLabel('Authenticator settings password').waitFor();
  return {dialog,section};
}

async function securityCapture(state,dialog,section){
  if(selected!=='chromium')return;
  assert.ok(securityStates.includes(state));
  await page.waitForFunction(()=>document.querySelector('.profile-modal')?.getAttribute('aria-busy')==='false');
  const body=dialog.locator('.profile-content');
  const viewport=page.viewportSize();
  const appearance=await page.locator('html').evaluate(el=>({
    theme:el.getAttribute('data-theme'),accent:el.getAttribute('data-accent'),colorScheme:el.style.colorScheme
  }));
  const scroll=await body.evaluate(el=>({top:el.scrollTop,left:el.scrollLeft}));
  // The current UI has no QR image/canvas; only these exact secret fields exist.
  // Fail closed if graphical provisioning content is introduced without a mask.
  assert.equal(await section.locator('canvas,img,svg:not([data-icon-family="bootstrap"])').count(),0,'Unexpected provisioning graphics require an explicit reviewed secret mask');
  const secrets=[];
  for(const selector of ['#mfa-setup-key','#mfa-recovery-codes']){
    const locator=section.locator(selector);
    if(await locator.count())secrets.push({selector,locator,value:await locator.inputValue()});
  }
  assert.equal(secrets.length,['pending','recovery-unchecked','recovery-checked'].includes(state)?1:0,'The redaction inventory matches the actual enrollment state');
  assert.equal(await section.locator('input[type="password"],input[autocomplete="one-time-code"]').evaluateAll(fields=>fields.every(field=>field.value==='')),true,'Security layout captures contain no entered password or valid authenticator code');
  try{
    for(const width of [1440,390])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===1440?900:844});
      await page.evaluate(theme=>{
        document.documentElement.dataset.theme=theme;
        document.documentElement.dataset.accent='blue';
        document.documentElement.style.colorScheme=theme;
      },theme);
      await body.evaluate(el=>{el.scrollTop=0;el.scrollLeft=0;});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.waitForTimeout(260);
      const layout=await dialog.evaluate(el=>{
        const content=el.querySelector('.profile-content'),r=el.getBoundingClientRect(),c=content.getBoundingClientRect();
        return {dialog:{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom},
          body:{x:c.x,y:c.y,width:c.width,height:c.height,clientWidth:content.clientWidth,scrollWidth:content.scrollWidth,clientHeight:content.clientHeight,scrollHeight:content.scrollHeight},
          viewport:{width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth}};
      });
      assert.ok(layout.dialog.x>=-1&&layout.dialog.y>=-1&&layout.dialog.right<=layout.viewport.width+1&&layout.dialog.bottom<=layout.viewport.height+1,'Unmasked security dialog fits its viewport');
      assert.ok(layout.viewport.documentWidth<=layout.viewport.width+1&&layout.body.scrollWidth<=layout.body.clientWidth+1,'Unmasked security layout has no horizontal overflow');
      const needsBottom=layout.body.scrollHeight>layout.body.clientHeight+1;
      securityLayouts.push({state,theme,width,needsBottom,...layout});
      if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
      const violations=await page.evaluate(async()=>{
        const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
        return result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
      });
      assert.deepEqual(violations,[],state+' '+theme+' '+width+' unmasked security accessibility findings');
      for(const view of needsBottom?['top','bottom']:['top']){
        await body.evaluate((el,view)=>{el.scrollTop=view==='bottom'?el.scrollHeight:0;},view);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const bodyView=await body.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scrollTop:el.scrollTop,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight};});
        if(view==='bottom')assert.ok(bodyView.scrollTop+bodyView.clientHeight>=bodyView.scrollHeight-1,'Bottom capture reveals the actual end of the fixed dialog body');
        const masks=[];
        for(const secret of secrets){
          const box=await secret.locator.boundingBox();
          assert.ok(box&&box.width>0&&box.height>0,'Secret mask has a real nonzero region');
          masks.push({selector:secret.selector,x:box.x,y:box.y,width:box.width,height:box.height});
        }
        const file=output+'/'+selected+'-mfa-setup-redacted-'+state+'-'+theme+'-'+width+'-'+view+'.png';
        await page.screenshot({path:file,animations:'disabled',caret:'hide',mask:secrets.map(secret=>secret.locator),maskColor:'#667085'});
        securityCaptures.push({path:file,browser:selected,state,theme,width,view,redacted:true,maskColor:'#667085',masks,bodyView,
          excludedPixels:masks.length?'Entire setup-key input or recovery-code textarea rectangle, including its contents and border.':'None: no secret region is present in this state.'});
        for(const secret of secrets)assert.ok(await secret.locator.inputValue()===secret.value,'Screenshot masks must not mutate the real secret field or lifecycle state');
      }
    }
  }finally{
    await page.setViewportSize(viewport);
    await page.locator('html').evaluate((el,prior)=>{
      for(const name of ['theme','accent']){
        if(prior[name]===null)el.removeAttribute('data-'+name);else el.setAttribute('data-'+name,prior[name]);
      }
      el.style.colorScheme=prior.colorScheme;
    },appearance);
    await body.evaluate((el,prior)=>{el.scrollTop=prior.top;el.scrollLeft=prior.left;},scroll);
  }
}

async function assertPasswordBusyPresentation(dialog){
  const action=dialog.locator('button[type="submit"][form="change-password-form"]');
  const label=action.locator('.profile-password-labels > span[data-visible="true"]');
  assert.equal(await action.getAttribute('aria-busy'),'true','The protected password action announces its own active request');
  assert.equal(await action.getAttribute('aria-describedby'),'profile-password-progress');
  assert.equal(await label.isVisible(),true,'The actual busy caption is visible');
  assert.equal((await label.textContent()).trim(),'Updating password…');
  assert.equal(await dialog.getByRole('button',{name:'Updating password…',exact:true}).count(),1,'The busy accessible name matches its visible wording (WCAG2.5.3)');
  assert.equal(await action.getAttribute('aria-label'),(await label.textContent()).trim(),'Visible progress wording is part of the action name, not only its description');
  assert.equal(await label.locator('.pmo-loading-spinner').isVisible(),true,'The shared loading spinner is visible during the real POST');
  const announcement=dialog.locator('#profile-password-progress');
  assert.equal(await announcement.getAttribute('role'),'status');
  assert.equal(await announcement.getAttribute('aria-live'),'polite');
  assert.equal((await announcement.textContent()).trim(),'Updating password…','The actual progress has a live status announcement');
  const rendered=await dialog.evaluate(el=>{
    const selected=el.querySelector('.profile-navigation [aria-pressed="true"]');
    const inactive=el.querySelector('.profile-navigation [aria-pressed="false"]');
    const spinner=el.querySelector('.profile-password-labels [data-visible="true"] .pmo-loading-spinner');
    const style=getComputedStyle(selected),ring=getComputedStyle(spinner),box=spinner.getBoundingClientRect();
    const probe=document.createElement('span');
    probe.style.cssText='position:absolute;visibility:hidden;background:var(--pmo-selection-fill);color:var(--pmo-accent-ink);border-color:var(--pmo-accent)';
    selected.appendChild(probe);
    const expected=getComputedStyle(probe);
    const result={selected:{text:selected.textContent.trim(),disabled:selected.disabled,pressed:selected.getAttribute('aria-pressed'),background:style.backgroundColor,color:style.color,border:style.borderTopColor,opacity:Number(style.opacity)},
      inactive:{disabled:inactive.disabled,background:getComputedStyle(inactive).backgroundColor,border:getComputedStyle(inactive).borderTopColor},
      expected:{background:expected.backgroundColor,color:expected.color,border:expected.borderTopColor},
      spinner:{width:box.width,height:box.height,borderWidth:parseFloat(ring.borderTopWidth),borderColor:ring.borderTopColor,gapColor:ring.borderInlineStartColor,expectedSize:parseFloat(ring.getPropertyValue('--pmo-icon-action'))}};
    probe.remove();return result;
  });
  assert.equal(rendered.selected.text,'Security');
  assert.equal(rendered.selected.pressed,'true');
  assert.equal(rendered.selected.disabled,true);
  assert.equal(rendered.inactive.disabled,true);
  for(const key of ['background','color','border'])assert.equal(rendered.selected[key],rendered.expected[key],'Selected Security retains canonical '+key+' independently of disabled');
  assert.ok(rendered.selected.opacity>0&&rendered.selected.opacity<1,'The selected section independently retains disabled treatment');
  assert.notEqual(rendered.selected.background,rendered.inactive.background,'Selected and inactive disabled sections remain visually distinct');
  assert.ok(Math.abs(rendered.spinner.width-rendered.spinner.expectedSize)<=1&&Math.abs(rendered.spinner.height-rendered.spinner.expectedSize)<=1,'The visible ring uses the shared action icon size');
  assert.equal(rendered.spinner.borderWidth,2);
  assert.notEqual(rendered.spinner.borderColor,rendered.spinner.gapColor,'The loading ring has a visible segment even with reduced motion');
  return rendered;
}
async function assertPasswordIdlePresentation(dialog){
  const action=dialog.getByRole('button',{name:'Update password',exact:true});
  assert.notEqual(await action.getAttribute('aria-busy'),'true');
  assert.equal((await action.locator('.profile-password-labels > span[data-visible="true"]').textContent()).trim(),'Update password');
  assert.equal(await action.locator('.pmo-loading-spinner').isVisible(),false,'The password spinner is absent outside its actual request');
  assert.equal((await dialog.locator('#profile-password-progress').textContent()).trim(),'','No stale password progress is announced');
}

async function passwordCapture(state,{busy=false}={}){
  if(selected!=='chromium')return;
  assert.ok(passwordStates.includes(state));
  const dialog=page.getByRole('dialog',{name:'Profile management',exact:true});
  const modal=await dialog.count()===1;
  assert.equal(modal,!['signed-out','old-password-rejected'].includes(state),'Password capture is in its actual expected view');
  const body=modal?dialog.locator('.profile-content'):null;
  const viewport=page.viewportSize(),appearance=await page.locator('html').evaluate(el=>({theme:el.getAttribute('data-theme'),accent:el.getAttribute('data-accent'),colorScheme:el.style.colorScheme}));
  const scroll=body?await body.evaluate(el=>({top:el.scrollTop,left:el.scrollLeft})):null;
  const selectors=['#profile-current-password','#profile-new-password','#profile-confirm-password','#login-password'];
  assert.equal(await page.locator('#mfa-setup-key,#mfa-recovery-codes').count(),0,'Protected password evidence must not contain enrollment secrets');
  try{
    for(const width of [1440,390])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===1440?900:844});
      await page.evaluate(theme=>{
        document.documentElement.dataset.theme=theme;document.documentElement.dataset.accent='blue';
        document.documentElement.style.colorScheme=theme;window.scrollTo(0,0);
      },theme);
      if(body)await body.evaluate(el=>{el.scrollTop=0;el.scrollLeft=0;});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.waitForTimeout(260);
      const layout=await page.evaluate(()=>{
        const modal=document.querySelector('.profile-modal'),content=modal?.querySelector('.profile-content');
        const box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
        return {viewport:{width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth},
          dialog:modal?box(modal):null,body:content?{...box(content),clientWidth:content.clientWidth,scrollWidth:content.scrollWidth,clientHeight:content.clientHeight,scrollHeight:content.scrollHeight}:null};
      });
      assert.ok(layout.viewport.documentWidth<=layout.viewport.width+1,'Unmasked password state has no page overflow');
      if(modal){
        assert.ok(layout.dialog.x>=-1&&layout.dialog.y>=-1&&layout.dialog.right<=layout.viewport.width+1&&layout.dialog.bottom<=layout.viewport.height+1,'Unmasked password dialog stays inside the viewport');
        assert.ok(layout.body.scrollWidth<=layout.body.clientWidth+1,'Unmasked password dialog body has no horizontal overflow');
        assert.ok(layout.body.scrollHeight<=layout.body.clientHeight*2+1,'Top/bottom views must cover the complete password dialog body; an unseen middle band needs an additional view');
      }
      const needsBottom=Boolean(layout.body&&layout.body.scrollHeight>layout.body.clientHeight+1);
      const busyPresentation=busy?await assertPasswordBusyPresentation(dialog):null;
      passwordLayouts.push({state,theme,width,needsBottom,...layout,busyPresentation});
      if(!busy){
        if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
        const violations=await page.evaluate(async()=>{
          const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
          return result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
        });
        assert.deepEqual(violations,[],state+' '+theme+' '+width+' unmasked protected-password accessibility findings');
      }
      for(const view of needsBottom?['top','bottom']:['top']){
        if(body)await body.evaluate((el,view)=>{el.scrollTop=view==='bottom'?el.scrollHeight:0;},view);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const bodyView=body?await body.evaluate(el=>({scrollTop:el.scrollTop,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight})):null;
        if(view==='bottom')assert.ok(bodyView.scrollTop+bodyView.clientHeight>=bodyView.scrollHeight-1,'Password bottom view reaches the actual end of the modal body');
        assert.equal(await page.locator('input[type="password"]').evaluateAll((fields,selectors)=>fields.every(field=>!field.value||selectors.includes('#'+field.id)),selectors),true,'Every populated password control must have an explicit mask selector');
        const masks=[],locators=[],fields=[];
        for(const selector of selectors){
          const field=page.locator(selector);
          if(!await field.count())continue;
          const geometry=await field.evaluate(el=>{
            const r=el.getBoundingClientRect(),style=getComputedStyle(el);
            return {x:r.x,y:r.y,width:r.width,height:r.height,type:el.type,populated:Boolean(el.value),disabled:el.disabled,invalid:el.getAttribute('aria-invalid'),describedBy:el.getAttribute('aria-describedby'),focused:el===document.activeElement,radius:style.borderTopLeftRadius,outline:style.outlineStyle,outlineWidth:style.outlineWidth};
          });
          assert.equal(geometry.type,'password','Protected password values remain masked in the live DOM');
          fields.push({selector,...geometry});
          if(geometry.populated){masks.push({selector,x:geometry.x,y:geometry.y,width:geometry.width,height:geometry.height});locators.push(field);}
        }
        const file=output+'/'+selected+'-profile-password-redacted-'+state+'-'+theme+'-'+width+'-'+view+'.png';
        await page.screenshot({path:file,animations:'disabled',caret:'hide',fullPage:!modal,mask:locators,maskColor:'#667085'});
        passwordCaptures.push({path:file,browser:selected,state,theme,width,view,busy,busyPresentation,axe:!busy,redacted:masks.length>0,maskColor:'#667085',masks,fields,bodyView,
          excludedPixels:masks.length?'Entire populated password input rectangles, including contents and border.':'None: password controls are empty.'});
      }
    }
  }finally{
    await page.setViewportSize(viewport);
    await page.locator('html').evaluate((el,prior)=>{
      for(const name of ['theme','accent']){if(prior[name]===null)el.removeAttribute('data-'+name);else el.setAttribute('data-'+name,prior[name]);}
      el.style.colorScheme=prior.colorScheme;
    },appearance);
    if(body)await body.evaluate((el,prior)=>{el.scrollTop=prior.top;el.scrollLeft=prior.left;},scroll);
  }
}

async function changeProtectedPassword(){
  const changedPassword='mfa-profile-changed-password-456';
  const alternate=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const second=await alternate.newPage();
  second.on('pageerror',error=>errors.push(error.message));
  try{
    // This second real authenticated context must lose its old session when
    // the dedicated user's actual password change increments sessionVersion.
    await second.goto(frontend+'/#/login',{waitUntil:'networkidle'});
    await second.getByPlaceholder('name@company.com').fill('authenticator-browser@pmo.test');
    await second.getByPlaceholder('••••••••').fill(password);
    await second.getByRole('button',{name:'Sign In',exact:true}).click();
    await second.waitForURL('**/#/portfolio',{timeout:15000});
    await second.waitForLoadState('networkidle');
    assert.ok(await second.evaluate(()=>Boolean(localStorage.getItem('access_token'))),'Second context has an actual authenticated session');

    const {dialog}=await security();
    const form=dialog.locator('#change-password-form');
    const current=form.getByLabel('Current password',{exact:true});
    const next=form.getByLabel('New password',{exact:true});
    const confirmation=form.getByLabel('Confirm new password',{exact:true});
    const submit=dialog.locator('button[type="submit"][form="change-password-form"]');
    const location=page.url(),originalSession=await page.evaluate(()=>localStorage.getItem('access_token'));
    assert.ok(originalSession,'Protected password form starts with a real session');
    assert.equal(await submit.isDisabled(),true,'Blank protected password form cannot submit');
    await assertPasswordIdlePresentation(dialog);
    await passwordCapture('blank');
    await current.fill(password);await next.fill(changedPassword);await confirmation.fill('mfa-profile-mismatch-789');
    await submit.click();
    await form.getByRole('alert').filter({hasText:'New passwords do not match.'}).waitFor();
    assert.equal(await confirmation.getAttribute('aria-invalid'),'true');
    assert.equal(await confirmation.getAttribute('aria-describedby'),'profile-password-error');
    assert.equal(await confirmation.evaluate(el=>el===document.activeElement),true,'Mismatch focuses the confirmation field');
    await passwordCapture('mismatch');
    await confirmation.fill(changedPassword);
    assert.notEqual(await confirmation.getAttribute('aria-invalid'),'true');
    assert.equal(await form.getByRole('alert').count(),0,'Correcting confirmation clears its field error');

    await current.fill('incorrect-current-password-123');
    let [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===apiBase+'/profile/change-password'&&r.request().method()==='POST',{timeout:30000}),
      submit.click()
    ]);
    assert.equal(response.status(),401,'Incorrect current password is a real protected validation response');
    await form.getByRole('alert').filter({hasText:'Current password is incorrect'}).waitFor();
    assert.equal(await current.getAttribute('aria-invalid'),'true');
    assert.equal(await current.getAttribute('aria-describedby'),'profile-password-error');
    assert.equal(await current.evaluate(el=>el===document.activeElement),true,'Incorrect current password returns focus to that field');
    assert.equal(page.url(),location,'Credential validation does not abandon the authenticated form');
    assert.ok(await page.evaluate(expected=>localStorage.getItem('access_token')===expected,originalSession),'Credential validation retains the established session');
    assert.equal(await page.evaluate(async url=>(await fetch(url,{headers:{Authorization:'Bearer '+localStorage.getItem('access_token')}})).status,apiBase+'/profile'),200,'Retained session still passes the real profile guard');
    await assertPasswordIdlePresentation(dialog);
    await passwordCapture('current-invalid');

    await current.fill(password);
    assert.notEqual(await current.getAttribute('aria-invalid'),'true');
    await next.fill(password);await confirmation.fill(password);
    [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===apiBase+'/profile/change-password'&&r.request().method()==='POST',{timeout:30000}),
      submit.click()
    ]);
    assert.equal(response.status(),401,'Reusing the current password retains the real server response');
    await form.getByRole('alert').filter({hasText:'New password must differ from your current password'}).waitFor();
    assert.equal(await next.getAttribute('aria-invalid'),'true');
    assert.equal(await next.getAttribute('aria-describedby'),'profile-password-error');
    assert.equal(await next.evaluate(el=>el===document.activeElement),true,'Rejected new password returns focus to that field');
    assert.ok(await page.evaluate(expected=>localStorage.getItem('access_token')===expected,originalSession),'New-password validation retains the established session');
    await assertPasswordIdlePresentation(dialog);
    await passwordCapture('new-invalid');
    await current.fill('different-current-password-123');
    assert.equal(await form.getByRole('alert').count(),0,'Changing either dependent credential clears the same-password error');
    assert.notEqual(await next.getAttribute('aria-invalid'),'true');
    await current.fill(password);
    await next.fill(changedPassword);await confirmation.fill(changedPassword);
    assert.equal(await form.getByRole('alert').count(),0);
    assert.equal(await form.locator('[aria-invalid="true"]').count(),0,'Corrected protected fields clear their error state');
    await assertPasswordIdlePresentation(dialog);
    await passwordCapture('valid');

    const before=await submit.boundingBox();
    let release,markStarted,requests=0,routingError,operationError,cleanupError;
    let protectedStage='prepared';
    const protectedCrash=()=>console.error('PMO_PROTECTED_PASSWORD_DIAGNOSTIC '+JSON.stringify({browser:selected,stage:protectedStage,event:'page-crash',requests}));
    const held=new Promise(resolve=>{release=resolve;}),firstPost=new Promise(resolve=>{markStarted=resolve;}),continuations=[];
    const url=apiBase+'/profile/change-password';
    const handler=route=>{
      const continuation=(async()=>{
        if(route.request().method()==='POST'){requests++;markStarted();await held;}
        await route.continue();
      })().catch(error=>{routingError ||= error;});
      continuations.push(continuation);return continuation;
    };
    await page.route(url,handler);
    const changed=page.waitForResponse(r=>r.url()===url&&r.request().method()==='POST',{timeout:30000});
    changed.catch(()=>{});
    page.on('crash',protectedCrash);
    try{
      protectedStage='submit';await submit.click();
      protectedStage='interception';await withinRouteTimeout(firstPost,'Protected password POST interception');
      protectedStage='busy-guards';
      await page.waitForFunction(()=>document.getElementById('change-password-form')?.getAttribute('aria-busy')==='true');
      assert.equal(await submit.isDisabled(),true);
      assert.equal(await form.locator('input').evaluateAll(fields=>fields.every(field=>field.disabled)),true,'Busy protected credential fields cannot be edited');
      assert.equal(await dialog.getByRole('button',{name:'Close profile management',exact:true}).isDisabled(),true);
      assert.equal(await dialog.getByRole('button',{name:'Close',exact:true}).isDisabled(),true);
      assert.equal(await dialog.getByRole('group',{name:'Account settings section'}).getByRole('button').evaluateAll(buttons=>buttons.every(button=>button.disabled)),true,'Busy request preserves section-navigation guards');
      await assertPasswordBusyPresentation(dialog);
      const during=await submit.boundingBox();
      assert.ok(Math.abs(before.width-during.width)<=1&&Math.abs(before.height-during.height)<=1,'Protected password action retains its dimensions while busy');
      protectedStage='busy-capture';await passwordCapture('busy',{busy:true});
      protectedStage='duplicate-native-submit';await form.evaluate(el=>el.requestSubmit());
      protectedStage='duplicate-result';await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
      assert.equal(requests,1,'Busy protected form emits one POST despite duplicate native submit');
    }catch(error){
      operationError=error;
      console.error('PMO_PROTECTED_PASSWORD_DIAGNOSTIC '+JSON.stringify({browser:selected,stage:protectedStage,event:'operation-error',requests,error:String(error).split('\n')[0]}));
    }finally{
      release();
      try{await withinRouteTimeout(Promise.all(continuations),'Protected password route continuation');}
      catch(error){cleanupError=error;}
      try{await page.unroute(url,handler);}
      catch(error){cleanupError ||= error;}
      page.off('crash',protectedCrash);
      if(cleanupError)console.error('PMO_PROTECTED_PASSWORD_DIAGNOSTIC '+JSON.stringify({browser:selected,stage:protectedStage,event:'cleanup-error',requests,error:String(cleanupError).split('\n')[0]}));
    }
    if(operationError)throw operationError;
    if(cleanupError)throw cleanupError;
    if(routingError)throw routingError;
    response=await changed;
    assert.equal(response.status(),201);
    assert.equal((await response.json()).data.sessionsRevoked,true);
    assert.equal(requests,1,'Protected password change makes exactly one real POST');
    await page.waitForURL('**/#/login',{timeout:15000});
    await page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>localStorage.getItem('access_token')===null&&localStorage.getItem('user')===null),'Successful change clears the current local session');
    assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');
    await passwordCapture('signed-out');

    const secondSidebar=second.getByRole('complementary',{name:'Primary navigation'});
    await secondSidebar.getByRole('button',{name:/Account menu for/}).click();
    const [revoked]=await Promise.all([
      second.waitForResponse(r=>r.url()===apiBase+'/profile'&&r.request().method()==='GET',{timeout:30000}),
      secondSidebar.getByRole('button',{name:'Manage profile',exact:true}).click()
    ]);
    assert.equal(revoked.status(),401,'The previously authenticated second context is revoked by the real change');
    assert.equal((await revoked.json()).message,'Invalid or expired token','Genuine guard failure is distinct from credential validation');
    await second.waitForURL('**/#/login',{timeout:15000});
    assert.ok(await second.evaluate(()=>localStorage.getItem('access_token')===null&&localStorage.getItem('user')===null),'Genuine revoked-session401 still clears local credentials and redirects');

    await page.getByPlaceholder('name@company.com').fill('authenticator-browser@pmo.test');
    await page.getByPlaceholder('••••••••').fill(password);
    [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===apiBase+'/auth/login'&&r.request().method()==='POST',{timeout:30000}),
      page.getByRole('button',{name:'Sign In',exact:true}).click()
    ]);
    assert.equal(response.status(),401,'The old password no longer authenticates');
    await page.getByRole('alert').filter({hasText:'Invalid credentials'}).waitFor();
    assert.ok(await page.evaluate(()=>localStorage.getItem('access_token')===null));
    await passwordCapture('old-password-rejected');
    await page.getByPlaceholder('••••••••').fill(changedPassword);
    await page.getByRole('button',{name:'Sign In',exact:true}).click();
    await page.waitForURL('**/#/portfolio',{timeout:15000});
    await page.locator('.app-content').waitFor();
    assert.ok(await page.evaluate(()=>Boolean(localStorage.getItem('access_token'))),'The new password grants a fresh real session');
    assert.equal(await page.evaluate(async url=>(await fetch(url,{headers:{Authorization:'Bearer '+localStorage.getItem('access_token')}})).status,apiBase+'/profile'),200,'New session passes the real profile guard');
  }finally{await alternate.close();}
}

async function challengeCapture(state,{busy=false,cancelled=false}={}){
  // Capture empty/invalid MFA fields or the cleared replacement login form only.
  // Enrollment secrets, valid TOTP values and real recovery codes never enter images.
  const input=page.getByLabel('Authenticator or recovery code',{exact:true});
  if(cancelled){
    assert.equal(await input.count(),0,'Cancelled MFA leaves no challenge field');
    const replacementPassword=page.getByLabel('Password',{exact:true});
    assert.equal(await replacementPassword.inputValue(),'','Cancelled MFA never carries credentials into the replacement form');
    assert.equal(await replacementPassword.getAttribute('type'),'password');
  }else assert.ok(['','INVALID-CODE'].includes(await input.inputValue()),'Only empty or synthetic invalid MFA input may be captured');
  assert.equal(await page.getByLabel('Authenticator setup key').count(),0);
  assert.equal(await page.getByRole('textbox',{name:'Recovery codes',exact:true}).count(),0);
  const viewport=page.viewportSize();
  const previousTheme=await page.locator('html').getAttribute('data-theme');
  try{
    for(const width of [1440,390])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===1440?900:844});
      await page.evaluate(theme=>{
        document.documentElement.dataset.theme=theme;
        document.documentElement.dataset.accent='blue';
        document.documentElement.style.colorScheme=theme;
        window.scrollTo(0,0);
      },theme);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'MFA challenge fits the viewport');
      if(!busy){
        if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
        const violations=await page.evaluate(async()=>{
          const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
          return result.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
        });
        assert.deepEqual(violations,[],selected+' MFA '+state+' '+theme+' '+width+' accessibility findings');
      }
      const path=output+'/'+selected+'-mfa-'+state+'-'+theme+'-'+width+'.png';
      await page.screenshot({path,animations:'disabled',caret:'hide',fullPage:true});
      captures.push({path,browser:selected,state,theme,width,busy,axe:!busy});
    }
  }finally{
    await page.setViewportSize(viewport);
    await page.evaluate(theme=>{
      document.documentElement.dataset.theme=theme||'light';
      document.documentElement.style.colorScheme=theme==='dark'?'dark':'light';
    },previousTheme);
  }
}
async function withinRouteTimeout(promise,label){
  let timer;
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error(label+' exceeded the 30s route timeout')),30000);
    })]);
  }finally{clearTimeout(timer);}
}
async function rejectInvalidChallenge(){
  const input=page.getByLabel('Authenticator or recovery code',{exact:true});
  const submit=page.getByRole('button',{name:'Verify and sign in',exact:true});
  assert.equal(await submit.isDisabled(),true,'Empty challenge cannot submit');
  await challengeCapture('empty');
  await input.fill('INVALID-CODE');
  let release,markStarted,requests=0,routingError;
  const held=new Promise(resolve=>{release=resolve;});
  const firstPost=new Promise(resolve=>{markStarted=resolve;});
  const continuations=[];
  const url=apiBase+'/auth/mfa/complete';
  const handler=route=>{
    const continuation=(async()=>{
      if(route.request().method()==='POST'){requests++;markStarted();await held;}
      await route.continue();
    })().catch(error=>{routingError ||= error;});
    continuations.push(continuation);
    return continuation;
  };
  await page.route(url,handler);
  const response=page.waitForResponse(r=>r.url()===url&&r.request().method()==='POST',{timeout:30000});
  // Preserve the first assertion failure if cleanup closes the page before this
  // response. The normal path still awaits and validates the real API response.
  response.catch(()=>{});
  try{
    await submit.click();
    await withinRouteTimeout(firstPost,'MFA POST interception');
    const form=page.locator('form[aria-busy="true"]');
    await form.waitFor();
    assert.equal(await page.getByRole('button',{name:'Verifying…',exact:true}).isDisabled(),true);
    assert.equal(await page.getByRole('button',{name:'Use another account',exact:true}).isDisabled(),true);
    await challengeCapture('invalid-busy',{busy:true});
    await form.evaluate(el=>el.requestSubmit());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    assert.equal(requests,1,'Busy MFA challenge cannot submit twice');
  }finally{
    release();
    // A held handler owns its Route until continuation finishes. Removing it
    // earlier can auto-handle the same Route and hide the actual test outcome.
    try{await withinRouteTimeout(Promise.all(continuations),'MFA route continuation');}
    finally{await page.unroute(url,handler);}
  }
  if(routingError)throw routingError;
  assert.equal(requests,1,'MFA emits one real POST in total');
  // The DTO accepts the length, while MfaService rejects this format as neither
  // a six-digit TOTP nor a 20-hex recovery code. Its documented response is 401.
  assert.equal((await response).status(),401);
  await page.getByRole('alert').filter({hasText:'Authenticator or recovery code incorrect'}).waitFor();
  assert.equal(await input.getAttribute('aria-invalid'),'true');
  assert.equal(await input.getAttribute('aria-describedby'),'login-error');
  assert.equal(await input.evaluate(el=>document.activeElement===el),true,'Incorrect MFA code restores input focus');
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null,'Incorrect MFA never grants a session');
  await challengeCapture('invalid');
}

try{
  await page.goto(frontend+'/#/login',{waitUntil:'networkidle'});
  await login();
  let {dialog,section}=await security();
  assert.equal(await section.getByRole('button',{name:'Set up authenticator protection',exact:true}).isDisabled(),true);
  await securityCapture('disabled',dialog,section);
  await section.getByLabel('Authenticator settings password').fill(password);
  await section.getByRole('button',{name:'Set up authenticator protection'}).click();
  const key=section.getByLabel('Authenticator setup key');await key.waitFor();
  assert.equal(await section.getByRole('button',{name:'Confirm authenticator setup',exact:true}).isDisabled(),true);
  await securityCapture('pending',dialog,section);
  await section.getByLabel('Six-digit authenticator code').fill(totp(await key.inputValue()));
  await section.getByRole('button',{name:'Confirm authenticator setup'}).click();
  const recovery=section.getByRole('textbox',{name:'Recovery codes',exact:true});await recovery.waitFor();
  const codes=(await recovery.inputValue()).split('\n');
  assert.equal(codes.length,8);
  assert.ok(await dialog.getByRole('button',{name:'Close profile management'}).isDisabled());
  const acknowledgement=section.getByRole('checkbox',{name:'I have saved my recovery codes.'});
  const done=section.getByRole('button',{name:'Done — sign out'});
  assert.equal(await acknowledgement.isChecked(),false);
  assert.equal(await done.isDisabled(),true);
  await recovery.focus();
  await page.keyboard.press('Tab');
  assert.equal(await acknowledgement.evaluate(el=>el===document.activeElement),true,'Recovery codes remain followed by acknowledgement in keyboard order');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await recovery.evaluate(el=>el===document.activeElement),true,'Unchecked acknowledgement can return to the real recovery textarea for copying');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await acknowledgement.evaluate(el=>el===document.activeElement),true,'Unchecked recovery state wraps focus inside its available controls');
  await securityCapture('recovery-unchecked',dialog,section);
  await page.keyboard.press('Space');
  assert.equal(await acknowledgement.isChecked(),true);
  assert.equal(await done.isEnabled(),true);
  await page.keyboard.press('Tab');
  assert.equal(await done.evaluate(el=>el===document.activeElement),true,'Acknowledgement enables the next keyboard action');
  await page.keyboard.press('Tab');
  assert.equal(await recovery.evaluate(el=>el===document.activeElement),true,'Checked recovery state wraps from Done to the copyable textarea');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await done.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await acknowledgement.evaluate(el=>el===document.activeElement),true);
  await securityCapture('recovery-checked',dialog,section);
  await section.getByRole('button',{name:'Done — sign out'}).click();
  await page.waitForURL('**/#/login');
  await login();
  await page.getByRole('heading',{name:'Secure verification'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null);
  assert.equal(await page.getByLabel('Authenticator or recovery code',{exact:true}).evaluate(el=>el===document.activeElement),true,'Entering MFA focuses the new challenge field');
  // The legacy capture is empty. Additional rejected-code captures use only the
  // harmless INVALID-CODE sentinel; never capture setup keys or recovery codes.
  await page.screenshot({path:legacyCapture,animations:'disabled'});
  await rejectInvalidChallenge();
  const rejectedInput=page.getByLabel('Authenticator or recovery code',{exact:true});
  await rejectedInput.fill('INVALID-CODE-RETRY');
  assert.notEqual(await rejectedInput.getAttribute('aria-invalid'),'true','Editing the rejected code clears its field error');
  assert.equal(await page.getByRole('alert').count(),0,'Editing the rejected code clears its linked error');
  // Re-enter a real rejected state before cancellation so stale error cleanup is
  // exercised, not merely inferred from an already clean challenge.
  const [rejectedAgain]=await Promise.all([
    page.waitForResponse(r=>r.url()===apiBase+'/auth/mfa/complete'&&r.request().method()==='POST',{timeout:30000}),
    page.getByRole('button',{name:'Verify and sign in',exact:true}).click()
  ]);
  assert.equal(rejectedAgain.status(),401);
  await page.getByRole('alert').filter({hasText:'Authenticator or recovery code incorrect'}).waitFor();
  assert.equal(await rejectedInput.getAttribute('aria-invalid'),'true');
  const cancel=page.getByRole('button',{name:'Use another account',exact:true});
  await page.keyboard.press('Tab');await page.keyboard.press('Tab');
  assert.equal(await cancel.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'MFA cancellation is reached from the rejected field by keyboard');
  await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
  const replacementEmail=page.getByLabel('Work email address',{exact:true});
  assert.equal(await replacementEmail.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Cancelling MFA places keyboard focus in the replacement email field');
  assert.equal(await replacementEmail.inputValue(),'authenticator-browser@pmo.test');
  assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');
  assert.equal(await page.locator('form').getAttribute('aria-busy'),'false','Replacement form does not retain MFA busy state');
  assert.equal(await page.getByRole('alert').count(),0,'Replacement form does not retain the rejected challenge error');
  assert.equal(await page.getByRole('button',{name:'Sign In',exact:true}).isEnabled(),true);
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null);
  await challengeCapture('cancelled',{cancelled:true});
  await login();
  await page.getByRole('heading',{name:'Secure verification',exact:true}).waitFor();
  const freshInput=page.getByLabel('Authenticator or recovery code',{exact:true});
  assert.equal(await freshInput.inputValue(),'','Real reauthentication creates a clean new challenge');
  assert.equal(await freshInput.evaluate(el=>el===document.activeElement),true,'The new challenge receives focus after real reauthentication');
  assert.notEqual(await freshInput.getAttribute('aria-invalid'),'true');
  assert.equal(await page.getByRole('alert').count(),0);
  assert.equal(await page.locator('form').getAttribute('aria-busy'),'false');
  assert.equal(await page.getByRole('button',{name:'Verify and sign in',exact:true}).isDisabled(),true);
  await freshInput.fill(codes[0]);
  await page.getByRole('button',{name:'Verify and sign in'}).click();
  ({dialog,section}=await security());
  await section.getByText(/^Enabled · [0-9]+ unused recovery codes$/).waitFor();
  assert.equal(await section.getByRole('button',{name:'Disable authenticator protection',exact:true}).isDisabled(),true);
  await securityCapture('enabled',dialog,section);
  await section.getByLabel('Authenticator settings password').fill(password);
  await section.getByLabel('Authenticator or recovery code').fill(codes[1]);
  await section.getByRole('button',{name:'Disable authenticator protection'}).click();
  await page.waitForURL('**/#/login');
  await login();
  await page.locator('.app-content').waitFor();
  await changeProtectedPassword();
  assert.deepEqual(errors,[]);
  const expected=expectedStates.flatMap(state=>[1440,390].flatMap(width=>['light','dark'].map(theme=>output+'/'+selected+'-mfa-'+state+'-'+theme+'-'+width+'.png')));
  assert.equal(captures.length+1,expectedCaptureCount,'All native MFA images plus the legacy empty challenge are required');
  assert.deepEqual(captures.map(row=>row.path).sort(),expected.sort(),'Native MFA image inventory must be complete and unique');
  if(selected==='chromium'){
    const required=securityStates.flatMap(state=>[1440,390].flatMap(width=>['light','dark'].map(theme=>output+'/'+selected+'-mfa-setup-redacted-'+state+'-'+theme+'-'+width+'-top.png')));
    assert.equal(securityLayouts.length,securityPrimaryCount,'Every security state appearance has unmasked measured bounds');
    assert.deepEqual(securityCaptures.filter(row=>row.view==='top').map(row=>row.path).sort(),required.sort(),'All20 required security layout views must be captured');
    const overflow=securityLayouts.filter(row=>row.needsBottom).map(row=>output+'/'+selected+'-mfa-setup-redacted-'+row.state+'-'+row.theme+'-'+row.width+'-bottom.png');
    assert.deepEqual(securityCaptures.filter(row=>row.view==='bottom').map(row=>row.path).sort(),overflow.sort(),'Every measured scrolling security layout has an actual bottom view');
    assert.equal(securityCaptures.length,securityPrimaryCount+overflow.length,'Security image count follows actual unmasked scroll bounds');
    assert.ok(securityCaptures.length<=40,'Security captures remain bounded to two views per appearance');
  }else assert.equal(securityCaptures.length,0,'Secret-layout images are explicitly Chromium-only');
  if(selected==='chromium'){
    const required=passwordStates.flatMap(state=>[1440,390].flatMap(width=>['light','dark'].map(theme=>output+'/'+selected+'-profile-password-redacted-'+state+'-'+theme+'-'+width+'-top.png')));
    assert.equal(passwordLayouts.length,passwordPrimaryCount,'Every protected-password appearance has measured unmasked bounds');
    assert.deepEqual(passwordCaptures.filter(row=>row.view==='top').map(row=>row.path).sort(),required.sort(),'All32 protected-password primary images are required');
    const overflow=passwordLayouts.filter(row=>row.needsBottom).map(row=>output+'/'+selected+'-profile-password-redacted-'+row.state+'-'+row.theme+'-'+row.width+'-bottom.png');
    assert.deepEqual(passwordCaptures.filter(row=>row.view==='bottom').map(row=>row.path).sort(),overflow.sort(),'Every scrolling protected-password body has its actual bottom view');
    assert.equal(passwordCaptures.length,passwordPrimaryCount+overflow.length);
    assert.ok(passwordCaptures.length<=56,'Protected-password evidence is bounded to top/bottom modal views and full public views');
  }else assert.equal(passwordCaptures.length,0);
  completed=true;
  console.log('PASS '+selected+' actual authenticator lifecycle and protected password validation, change, sign-out and session revocation');
}finally{
  const evidence={candidateSha:process.env.PMO_ASTRYX_CANDIDATE_SHA||null,browser:selected,completed,expectedCaptureCount,expectedStates,legacyCapture,captures,securityPrimaryCount,securityStates,securityLayouts,securityCaptures,passwordPrimaryCount,passwordStates,passwordLayouts,passwordCaptures,actualTotalCaptureCount:captures.length+1+securityCaptures.length+passwordCaptures.length};
  await writeFile(output+'/'+selected+'-mfa-states.json',JSON.stringify(evidence,null,2));
  console.log('PMO_MFA_STATE_MANIFEST '+JSON.stringify(evidence));
  await browser.close();
}
