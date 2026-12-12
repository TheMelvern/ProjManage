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

async function challengeCapture(state,{busy=false}={}){
  // These captures are permitted only for an empty or deliberately invalid code.
  // Enrollment secrets, valid TOTP values and real recovery codes never enter images.
  const input=page.getByLabel('Authenticator or recovery code',{exact:true});
  assert.ok(['','INVALID-CODE'].includes(await input.inputValue()),'Only empty or synthetic invalid MFA input may be captured');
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
  await section.getByLabel('Authenticator settings password').fill(password);
  await section.getByRole('button',{name:'Set up authenticator protection'}).click();
  const key=section.getByLabel('Authenticator setup key');await key.waitFor();
  await section.getByLabel('Six-digit authenticator code').fill(totp(await key.inputValue()));
  await section.getByRole('button',{name:'Confirm authenticator setup'}).click();
  const recovery=section.getByRole('textbox',{name:'Recovery codes',exact:true});await recovery.waitFor();
  const codes=(await recovery.inputValue()).split('\n');
  assert.equal(codes.length,8);
  assert.ok(await dialog.getByRole('button',{name:'Close profile management'}).isDisabled());
  await section.getByRole('checkbox',{name:'I have saved my recovery codes.'}).check();
  await section.getByRole('button',{name:'Done — sign out'}).click();
  await page.waitForURL('**/#/login');
  await login();
  await page.getByRole('heading',{name:'Secure verification'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null);
  // The legacy capture is empty. Additional rejected-code captures use only the
  // harmless INVALID-CODE sentinel; never capture setup keys or recovery codes.
  await page.screenshot({path:'test-results/route-compliance/'+selected+'-mfa-challenge.png',animations:'disabled'});
  await rejectInvalidChallenge();
  await page.getByLabel('Authenticator or recovery code').fill(codes[0]);
  assert.notEqual(await page.getByLabel('Authenticator or recovery code').getAttribute('aria-invalid'),'true','Editing the rejected code clears its field error');
  await page.getByRole('button',{name:'Verify and sign in'}).click();
  ({dialog,section}=await security());
  await section.getByLabel('Authenticator settings password').fill(password);
  await section.getByLabel('Authenticator or recovery code').fill(codes[1]);
  await section.getByRole('button',{name:'Disable authenticator protection'}).click();
  await page.waitForURL('**/#/login');
  await login();
  await page.locator('.app-content').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS '+selected+' actual authenticator enrollment, challenge, recovery and disable UI lifecycle');
}finally{
  await writeFile(output+'/'+selected+'-mfa-states.json',JSON.stringify({candidateSha:process.env.PMO_ASTRYX_CANDIDATE_SHA||null,browser:selected,captures},null,2));
  await browser.close();
}
