import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
const selected=process.env.PMO_TEST_BROWSER||'chromium',engines={chromium,firefox,webkit};
assert.ok(engines[selected]);
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const browser=await engines[selected].launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const password='mfa-browser-test-password-123';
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
  // Only the empty challenge screen is captured; never capture setup keys or recovery codes.
  await page.screenshot({path:'test-results/route-compliance/'+selected+'-mfa-challenge.png',animations:'disabled'});
  await page.getByLabel('Authenticator or recovery code').fill(codes[0]);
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
}finally{await browser.close();}
