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
  completed=true;
  console.log('PASS '+selected+' actual authenticator enrollment, challenge, recovery and disable UI lifecycle');
}finally{
  await writeFile(output+'/'+selected+'-mfa-states.json',JSON.stringify({candidateSha:process.env.PMO_ASTRYX_CANDIDATE_SHA||null,browser:selected,completed,expectedCaptureCount,expectedStates,legacyCapture,captures,securityPrimaryCount,securityStates,securityLayouts,securityCaptures,actualTotalCaptureCount:captures.length+1+securityCaptures.length},null,2));
  await browser.close();
}
