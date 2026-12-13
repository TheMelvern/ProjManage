import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const emails=[];
const mailbox=createServer((req,res)=>{
  let raw='';
  req.on('data',c=>raw+=c);
  req.on('end',()=>{
    try {
      emails.push(JSON.parse(raw));
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({id:'browser-mock'}));
    } catch {
      res.writeHead(400);res.end();
    }
  });
});
async function listenForTestMail(server){
  assert.ok(process.env.MAIL_API_URL,'MAIL_API_URL must configure the local test mailbox');
  const endpoint=new URL(process.env.MAIL_API_URL);
  assert.equal(endpoint.protocol,'http:','Test mail delivery must use local HTTP');
  assert.equal(endpoint.hostname,'127.0.0.1','Test mail delivery must stay on the loopback fixture');
  const port=Number(endpoint.port);
  assert.ok(Number.isInteger(port)&&port>0,'MAIL_API_URL must include an explicit listener port');
  await new Promise((resolve,reject)=>{
    const onError=error=>reject(new Error('Test mailbox could not listen on 127.0.0.1:'+port,{cause:error}));
    server.once('error',onError);
    server.listen(port,'127.0.0.1',()=>{server.off('error',onError);resolve();});
  });
  console.log('PMO_TEST_MAILBOX '+JSON.stringify({host:'127.0.0.1',port,path:endpoint.pathname}));
}

const base=process.env.PMO_TEST_API_URL || 'http://127.0.0.1:3000/api';
const frontend=process.env.PMO_TEST_FRONTEND_URL || 'http://localhost:5174';
async function api(path,token,method='GET',body) {
  const response=await fetch(base+path,{
    method,
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const payload=await response.json();
  assert.ok(response.ok,method+' '+path+' failed: '+JSON.stringify(payload));
  return payload.data;
}
function deliveredToken(recipient,subject) {
  const email=emails.filter(m=>m.to?.includes(recipient)&&m.subject?.includes(subject)).at(-1);
  assert.ok(email,'Expected '+subject+' email');
  const match=/[?&]token=([a-f0-9]{64})/.exec(email.text);
  assert.ok(match,'Email did not include an activation token');
  return match[1];
}

// This legacy lifecycle deliberately uses Chromium in every CI engine slot.
// Only the Chromium slot publishes these actual Chromium state captures.
assert.equal(process.env.NODE_ENV, 'test', 'Account lifecycle fixtures require disposable CI');
const slot=process.env.PMO_TEST_BROWSER||'chromium';
const captureEnabled=slot==='chromium';
const output='test-results/route-compliance';
const captures=[];
const expectedStates=["signup-disabled","signup-mismatch","signup-valid","signup-busy","signup-success","resend-valid","resend-busy","resend-success","verification-invalid-busy","verification-invalid","verification-valid","verification-busy","verification-success","login-options","login-invalid-busy","login-invalid","login-corrected","login-busy","login-remembered","recovery-valid","recovery-busy","recovery-success","reset-invalid-busy","reset-invalid","reset-mismatch","reset-valid","reset-busy","reset-success","invitation-incomplete","invitation-mismatch","invitation-valid","invitation-busy","invitation-success","invitation-used-busy","invitation-used"];
const expectedCaptureCount=140;
const axePath=createRequire(import.meta.url).resolve('axe-core/axe.min.js');
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const pageErrors=[];
page.on('pageerror',error=>pageErrors.push(error.message));
let completed=false,invitationMembership=null,checker;
async function openAccount(path){
  await page.goto(frontend+'/#'+path,{waitUntil:'networkidle'});
  await page.locator('main').waitFor();
  await page.evaluate(()=>document.fonts.ready);
}
async function stateCapture(state,{busy=false}={}){
  if(!captureEnabled)return;
  const previousViewport=page.viewportSize();
  const previousTheme=await page.locator('html').getAttribute('data-theme');
  try{
    for(const width of [1440,390])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===1440?900:844});
      await page.evaluate(({theme})=>{
        document.documentElement.dataset.theme=theme;
        document.documentElement.dataset.accent='blue';
        document.documentElement.style.colorScheme=theme;
        window.scrollTo(0,0);
      },{theme});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const geometry=await page.evaluate(()=>({
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
        // Nonempty password controls stay masked. The visibility-toggle capture
        // permits an empty input only; token strings never enter visible content.
        revealed:[...document.querySelectorAll('input[autocomplete="new-password"],input[autocomplete="current-password"]')].some(el=>el.type!=='password'&&el.value!==''),
        tokenText:/[a-f0-9]{64}/.test(document.body.innerText)
      }));
      assert.ok(geometry.scrollWidth<=geometry.width+1,state+' overflows the viewport');
      assert.equal(geometry.revealed,false,'Never capture revealed passwords');
      assert.equal(geometry.tokenText,false,'Never capture one-time tokens');
      // The request is deliberately held for a bounded busy screenshot. Avoid
      // running axe during that hold so the real 30s API timeout is preserved.
      if(!busy){
        if(!await page.evaluate(()=>Boolean(window.axe)))await page.addScriptTag({path:axePath});
        const violations=await page.evaluate(async()=>{
          const result=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
          return result.violations.map(v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)}));
        });
        assert.deepEqual(violations,[],state+' '+theme+' '+width+' accessibility findings');
      }
      const path=output+'/chromium-auth-'+state+'-'+theme+'-'+width+'.png';
      await page.screenshot({path,animations:'disabled',caret:'hide',fullPage:true});
      captures.push({path,state,theme,width,browser:'chromium',busy,axe:!busy});
    }
  }finally{
    await page.setViewportSize(previousViewport);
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
async function submitWithBusyCapture(endpoint,state,{status=201}={}){
  const button=page.locator('form button[type="submit"]').first();
  const before=await button.boundingBox();
  let release,markStarted,requests=0,routingError;
  const held=new Promise(resolve=>{release=resolve;});
  const firstPost=new Promise(resolve=>{markStarted=resolve;});
  const continuations=[];
  const url=base+endpoint;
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
    await button.click();
    await withinRouteTimeout(firstPost,state+' POST interception');
    const form=page.locator('form[aria-busy="true"]');
    await form.waitFor();
    assert.equal(await button.isDisabled(),true,state+' disables duplicate submissions');
    const during=await button.boundingBox();
    assert.ok(Math.abs(before.height-during.height)<=1,state+' retains button height while busy');
    await stateCapture(state+'-busy',{busy:true});
    // A second native submit event must still be rejected by the in-flight guard.
    await form.evaluate(el=>el.requestSubmit());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    assert.equal(requests,1,state+' emits exactly one request while busy');
  }finally{
    release();
    // A held handler owns its Route until continuation finishes. Removing it
    // earlier can auto-handle the same Route and hide the actual test outcome.
    try{await withinRouteTimeout(Promise.all(continuations),state+' route continuation');}
    finally{await page.unroute(url,handler);}
  }
  if(routingError)throw routingError;
  assert.equal(requests,1,state+' emits one real POST in total');
  assert.equal((await response).status(),status,state+' real API response');
  await page.waitForFunction(()=>!document.querySelector('form[aria-busy="true"]'));
}
async function expectMismatch(label,errorId,state){
  const field=page.getByLabel(label,{exact:true});
  await page.getByRole('button',{name:/^(Request account|Reset password|Activate account)$/}).click();
  await page.getByRole('alert').filter({hasText:'Passwords do not match.'}).waitFor();
  assert.equal(await field.getAttribute('aria-invalid'),'true');
  assert.equal(await field.getAttribute('aria-describedby'),errorId);
  assert.equal(await field.evaluate(el=>document.activeElement===el),true,'Mismatch returns focus to confirmation');
  await stateCapture(state);
}
async function signOut(){
  await page.getByRole('button',{name:/Account menu for/}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.waitForURL('**/#/login',{timeout:15000});
}
try {
  await listenForTestMail(mailbox);
  const unique=String(Date.now());
  const recipient='browser-auth-'+unique+'@pmo.test';
  const initialPassword='browser-unique-password-123';
  const recoveredPassword='browser-recovered-password-123';
  await openAccount('/signup');
  assert.equal(await page.getByRole('button',{name:'Request account'}).isDisabled(),true,'Consent gates account requests');
  await stateCapture('signup-disabled');
  await page.getByLabel('First name').fill('Browser');
  await page.getByLabel('Last name').fill('Colleague');
  await page.getByLabel('Work email address').fill(recipient);
  await page.getByLabel('Organization name').fill('PMO Development');
  await page.getByLabel('Password',{exact:true}).fill(initialPassword);
  await page.getByLabel('Confirm password').fill('different-password-123');
  await page.getByRole('checkbox',{name:/I agree/}).check();
  await expectMismatch('Confirm password','signup-error','signup-mismatch');
  await page.getByLabel('Confirm password').fill(initialPassword);
  assert.notEqual(await page.getByLabel('Confirm password').getAttribute('aria-invalid'),'true','Corrected confirmation clears invalid state');
  await stateCapture('signup-valid');
  await submitWithBusyCapture('/auth/register','signup');
  await page.getByText(/Registration submitted for administrator approval/).waitFor({timeout:15000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null,'Registration never grants a session');
  await stateCapture('signup-success');

  checker=(await api('/auth/login',null,'POST',{
    email:'checker@pmo.test',password:'checker-test-password-123'
  })).accessToken;
  const queue=await api('/reviews',checker);
  const request=queue.find(r=>r.kind==='REGISTRATION'&&r.summary===recipient);
  assert.ok(request,'Pending browser registration not found');
  await api('/reviews/'+request.id+'/decision',checker,'POST',{decision:'APPROVED'});
  const superseded=deliveredToken(recipient,'Verify');
  await openAccount('/resend-verification');
  await page.getByLabel('Work email',{exact:true}).fill(recipient);
  await stateCapture('resend-valid');
  await submitWithBusyCapture('/auth/resend-verification','resend');
  await page.getByRole('status').filter({hasText:/verification email will be sent/}).waitFor();
  await stateCapture('resend-success');
  const token=deliveredToken(recipient,'Verify');
  assert.notEqual(token,superseded,'Resending replaces the old one-time link');
  await openAccount('/verify-email?token='+superseded);
  await submitWithBusyCapture('/auth/verify-email','verification-invalid',{status:400});
  await page.getByRole('alert').filter({hasText:/invalid or expired/}).waitFor();
  await stateCapture('verification-invalid');
  await openAccount('/verify-email?token='+token);
  assert.equal(await page.getByRole('alert').count(),0,'A new verification link clears the prior link error');
  await stateCapture('verification-valid');
  await submitWithBusyCapture('/auth/verify-email','verification');
  await page.getByText(/Email verified/).waitFor({timeout:15000});
  assert.ok(!page.url().includes('token='),'Consumed verification token is removed from navigation');
  await stateCapture('verification-success');

  await openAccount('/login');
  const reveal=page.getByRole('button',{name:'Show password',exact:true});
  const loginPassword=page.getByLabel('Password',{exact:true});
  const remember=page.getByRole('checkbox',{name:'Remember my email',exact:true});
  assert.equal(await loginPassword.inputValue(),'','Visibility screenshots start without a password');
  assert.equal(await reveal.locator('[data-icon-glyph]').getAttribute('data-icon-glyph'),'eye');
  for(let key=0;key<8&&!await reveal.evaluate(el=>el===document.activeElement);key++)await page.keyboard.press('Tab');
  assert.equal(await reveal.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Password visibility is reachable by keyboard with visible focus');
  await page.keyboard.press('Space');
  const hide=page.getByRole('button',{name:'Hide password',exact:true});
  assert.equal(await loginPassword.getAttribute('type'),'text');
  assert.equal(await loginPassword.inputValue(),'','Never reveal a populated password in evidence');
  assert.equal(await hide.locator('[data-icon-glyph]').getAttribute('data-icon-glyph'),'eye-slash-fill');
  assert.equal(await hide.locator('[data-icon-selected]').getAttribute('data-icon-selected'),'true');
  await page.keyboard.press('Tab');
  assert.equal(await remember.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Remember email follows the visibility control in keyboard order');
  await page.keyboard.press('Space');
  assert.equal(await remember.isChecked(),true,'Keyboard activation selects Remember my email');
  await stateCapture('login-options');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await hide.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Space');
  assert.equal(await loginPassword.getAttribute('type'),'password','Password masking is restored before any credentials are entered');
  assert.equal(await reveal.locator('[data-icon-glyph]').getAttribute('data-icon-glyph'),'eye');
  await page.getByPlaceholder('name@company.com').fill(recipient);
  await page.getByPlaceholder('••••••••').fill('invalid-login-password-123');
  // AuthService rejects a wrong password with 401; it must not grant a session.
  await submitWithBusyCapture('/auth/login','login-invalid',{status:401});
  await page.getByRole('alert').filter({hasText:'Invalid credentials'}).waitFor();
  assert.equal(await page.locator('form').getAttribute('aria-describedby'),'login-error','Login failure is associated with the authentication form');
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null);
  await stateCapture('login-invalid');
  await page.getByPlaceholder('••••••••').fill(initialPassword);
  await stateCapture('login-corrected');
  await submitWithBusyCapture('/auth/login','login');
  await page.waitForURL('**/#/portfolio',{timeout:15000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('rememberedEmail')),recipient,'A successful real sign-in persists the selected email preference');
  await signOut();
  await page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Work email address',{exact:true}).inputValue(),recipient,'Signing out restores the remembered email in the real form');
  assert.equal(await page.getByRole('checkbox',{name:'Remember my email',exact:true}).isChecked(),true);
  assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'','Remember email never remembers the password');
  assert.equal(await page.locator('form').getAttribute('aria-busy'),'false');
  await stateCapture('login-remembered');

  await page.getByRole('link',{name:'Forgot password?'}).click();
  await page.getByLabel('Work email',{exact:true}).fill(recipient);
  await stateCapture('recovery-valid');
  await submitWithBusyCapture('/auth/request-password-reset','recovery');
  await page.getByText(/password reset link will be sent/).waitFor({timeout:15000});
  await stateCapture('recovery-success');
  const recovery=deliveredToken(recipient,'Reset');
  await openAccount('/reset-password?token='+'0'.repeat(64));
  await page.getByLabel('New password',{exact:true}).fill(recoveredPassword);
  await page.getByLabel('Confirm new password').fill(recoveredPassword);
  await submitWithBusyCapture('/auth/reset-password','reset-invalid',{status:400});
  await page.getByRole('alert').filter({hasText:/invalid or expired/}).waitFor();
  await stateCapture('reset-invalid');
  await openAccount('/reset-password?token='+recovery);
  assert.equal(await page.getByRole('alert').count(),0,'A new reset link clears the prior link error');
  assert.equal(await page.getByLabel('New password',{exact:true}).inputValue(),'','A new reset link starts with empty credentials');
  await page.getByLabel('New password',{exact:true}).fill(recoveredPassword);
  await page.getByLabel('Confirm new password').fill('different-password-123');
  await expectMismatch('Confirm new password','account-access-error','reset-mismatch');
  await page.getByLabel('Confirm new password').fill(recoveredPassword);
  assert.notEqual(await page.getByLabel('Confirm new password').getAttribute('aria-invalid'),'true');
  await stateCapture('reset-valid');
  await submitWithBusyCapture('/auth/reset-password','reset');
  await page.getByText(/Password reset/).waitFor({timeout:15000});
  assert.ok(!page.url().includes('token='),'Consumed reset token is removed from navigation');
  await stateCapture('reset-success');

  await openAccount('/login');
  await page.getByPlaceholder('name@company.com').fill(recipient);
  await page.getByPlaceholder('••••••••').fill(recoveredPassword);
  await page.getByRole('checkbox',{name:'Remember my email',exact:true}).uncheck();
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio',{timeout:15000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('rememberedEmail')),null,'Clearing Remember my email removes the saved preference after real sign-in');
  await signOut();

  // A separate synthetic invitation fixture uses the real admin API. No role or
  // permission grant is requested, and the temporary member is removed below.
  const inviteRecipient='browser-invitation-'+unique+'@pmo.test';
  const invited=await api('/admin/users',checker,'POST',{name:'Invitation Fixture',email:inviteRecipient,department:'QA'});
  invitationMembership=invited.membershipId;
  assert.equal(invited.reviewId,undefined,'Default invitation fixture does not alter workflow access');
  await api('/admin/users/'+invitationMembership+'/invite',checker,'POST');
  const inviteToken=deliveredToken(inviteRecipient,'account is ready');
  await openAccount('/accept-invitation');
  await page.getByRole('alert').filter({hasText:/full invitation link/}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Activate account'}).count(),0,'Incomplete invitation cannot submit');
  await stateCapture('invitation-incomplete');
  await openAccount('/accept-invitation?token='+inviteToken);
  await page.getByLabel('New password',{exact:true}).fill('invitation-test-password-123');
  await page.getByLabel('Confirm new password').fill('different-password-123');
  await expectMismatch('Confirm new password','account-access-error','invitation-mismatch');
  await page.getByLabel('Confirm new password').fill('invitation-test-password-123');
  await stateCapture('invitation-valid');
  await submitWithBusyCapture('/auth/accept-invitation','invitation');
  await page.getByText(/Account ready/).waitFor({timeout:15000});
  assert.ok(!page.url().includes('token='),'Consumed invitation token is removed from navigation');
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null,'Invitation activation does not silently sign in');
  await stateCapture('invitation-success');
  const invitedSession=await api('/auth/login',null,'POST',{email:inviteRecipient,password:'invitation-test-password-123'});
  assert.ok(invitedSession.accessToken,'Activated invitation can authenticate');
  // Keep same-document navigation: a new nonempty token must clear the prior
  // success state, so the server can reject a reused link through the real form.
  await openAccount('/accept-invitation?token='+inviteToken);
  await page.getByLabel('New password',{exact:true}).waitFor();
  assert.equal(await page.getByRole('status').count(),0,'A new invitation link does not retain the preceding success');
  assert.equal(await page.getByLabel('New password',{exact:true}).inputValue(),'','A new invitation link starts with empty credentials');
  await page.getByLabel('New password',{exact:true}).fill('invitation-test-password-123');
  await page.getByLabel('Confirm new password').fill('invitation-test-password-123');
  await submitWithBusyCapture('/auth/accept-invitation','invitation-used',{status:400});
  await page.getByRole('alert').filter({hasText:'Invitation link is invalid or expired.'}).waitFor();
  assert.equal(await page.getByText('Reset link is invalid or expired',{exact:true}).count(),0,'Invitation failures identify the actual invitation link');
  await stateCapture('invitation-used');
  assert.deepEqual(pageErrors,[],'Account lifecycle must not raise runtime errors');
  if(captureEnabled){
    const expected=expectedStates.flatMap(state=>[1440,390].flatMap(width=>['light','dark'].map(theme=>output+'/chromium-auth-'+state+'-'+theme+'-'+width+'.png')));
    assert.equal(captures.length,expectedCaptureCount,'Every public account state appearance must have an actual image');
    assert.deepEqual(captures.map(row=>row.path).sort(),expected.sort(),'Public account image inventory must be complete and unique');
  }
  completed=true;
  console.log('Account E2E PASS: signup, independent approval, verification/resend, recovery/reset and invitation; actual Chromium state evidence');
} finally {
  try{
    if(invitationMembership&&checker)await api('/admin/users/'+invitationMembership,checker,'DELETE');
    if(captureEnabled)await writeFile(output+'/chromium-auth-states.json',JSON.stringify({
      candidateSha:process.env.PMO_ASTRYX_CANDIDATE_SHA||null,browser:'chromium',
      completed,expectedCaptureCount,expectedStates,captures,note:'Disposable real-API public account states. Nonempty passwords remain masked; the visibility-toggle sample is blank. One-time tokens and MFA secrets are not captured.'
    },null,2));
  }finally{
    try { await browser.close(); }
    finally {
      if(mailbox.listening)await new Promise((resolve,reject)=>mailbox.close(error=>error?reject(error):resolve()));
    }
  }
}
