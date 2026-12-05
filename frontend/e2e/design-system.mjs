import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const engine=process.env.PMO_UI_BROWSER||'chromium';
const browserType={chromium,firefox,webkit}[engine];
assert.ok(browserType,'Unsupported browser engine '+engine);
const browser=await browserType.launch({headless:true});
const prefix=engine==='chromium'?'':engine+'-';
const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const appearance=()=>page.locator('html').evaluate(el=>({theme:el.dataset.theme,accent:el.dataset.accent}));
const apply=(theme,accent)=>page.locator('html').evaluate((el,p)=>{el.dataset.theme=p.theme;el.dataset.accent=p.accent;el.style.colorScheme=p.theme==='system'?'light dark':p.theme;},{theme,accent});
const style=control=>control.evaluate(el=>{const s=getComputedStyle(el);return {fill:s.backgroundColor,ink:s.color,border:s.borderTopColor,radius:s.borderTopLeftRadius,font:s.fontSize,height:el.getBoundingClientRect().height,outline:s.outlineStyle,ring:s.outlineWidth,offset:s.outlineOffset,ringColour:s.outlineColor,shadow:s.boxShadow};});
const resolve=token=>page.evaluate(token=>{const e=document.createElement('span');e.style.color='var(--pmo-'+token+')';document.getElementById('app').appendChild(e);const c=getComputedStyle(e).color;e.remove();return c;},token);
const channels=s=>{const value=s.match(/-?\d*\.?\d+/g)?.map(Number);assert.ok(value&&value.length>=3,'Unresolved colour: '+s);return s.startsWith('color(srgb')?value.slice(0,3):value.slice(0,3).map(x=>x/255);};
const luminance=s=>channels(s).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const [high,low]=[luminance(a),luminance(b)].sort((a,b)=>b-a);return(high+.05)/(low+.05);};
try{
  await mkdir('test-results',{recursive:true});
  await page.goto(frontend+'/#/login');
  await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio');
  await page.locator('.sidebar-links').getByRole('link',{name:'Design system',exact:true}).click();
  const main=page.getByRole('main',{name:'Design system'});await main.waitFor();
  const primary=main.getByRole('button',{name:'primary',exact:true});
  const secondary=main.getByRole('button',{name:'secondary',exact:true});
  const danger=main.getByRole('button',{name:'danger',exact:true});
  const input=main.getByRole('textbox',{name:'Text input',exact:true});
  const invalid=main.getByRole('textbox',{name:'Required example',exact:true});
  const select=main.getByRole('combobox',{name:'Preview delivery method'});
  const date=main.getByRole('button',{name:'Preview planned date'});
  const initial=await appearance();
  for(const theme of ['light','dark'])for(const accent of ['blue','graphite','purple','teal','green','rose']){
    await apply(theme,accent);
    await page.mouse.move(0,0);await page.evaluate(()=>document.activeElement?.blur());
    const a=await style(primary),b=await style(secondary),c=await style(danger);
    assert.equal(a.radius,'8px');assert.equal(a.height,44);assert.equal(b.height,44);
    assert.ok(contrast(a.fill,a.ink)>=4.5,theme+' '+accent+' primary contrast');
    assert.ok(contrast(b.fill,b.ink)>=4.5,theme+' '+accent+' secondary contrast');
    assert.ok(contrast(c.fill,c.ink)>=4.5,theme+' '+accent+' danger contrast');
    for(const key of ['info','success','warning','danger'])assert.ok(contrast(await resolve(key+'-ink'),await resolve(key+'-soft'))>=4.5,theme+' '+key+' semantic text contrast');
    const field=await style(input);assert.ok(contrast(field.border,field.fill)>=3,theme+' field border contrast');
    for(const [name,reference] of [['Legacy primary',a],['Legacy secondary',b],['Legacy danger',c]]){
      const actual=await style(main.getByRole('button',{name,exact:true}));for(const key of ['fill','ink','radius','height','border'])assert.equal(actual[key],reference[key],theme+' '+accent+' '+name+' '+key);
    }
    assert.equal((await style(main.getByRole('button',{name:'Compact',exact:true}))).height,32);
    assert.equal((await style(main.getByRole('button',{name:'Medium',exact:true}))).height,36);
    await input.focus();assert.deepEqual([(await style(input)).outline,(await style(input)).ring,(await style(input)).offset],['solid','1px','0px']);
    await invalid.focus();assert.equal((await style(invalid)).ringColour,await resolve('danger'));
    assert.equal((await style(input)).outline,'none');
    await page.keyboard.press('Tab');await primary.focus();assert.equal((await style(primary)).ring,'2px');
    assert.equal((await style(invalid)).outline,'none');
    await select.click();assert.equal(await select.getAttribute('aria-expanded'),'true');
    const selected=main.getByRole('listbox',{name:'Preview delivery method'}).locator('[aria-selected=true]');
    assert.equal(await selected.locator('.smart-check').count(),1);
    await select.press('ArrowDown');assert.equal(await selected.getAttribute('aria-selected'),'true');await select.press('Escape');
    await date.click();const calendar=main.getByRole('dialog',{name:'Preview planned date'});await calendar.waitFor();
    const day=calendar.locator('[aria-pressed=true]');assert.equal((await style(day)).fill,await resolve('accent'));
    assert.equal((await style(date)).outline,'none');await day.hover();assert.equal((await style(day)).fill,await resolve('accent'));
    await page.keyboard.press('Escape');assert.equal(await date.getAttribute('aria-expanded'),'false');
    assert.ok(await date.evaluate(el=>el===document.activeElement));
    await page.evaluate(()=>document.activeElement?.blur());
    await main.screenshot({path:'test-results/'+prefix+'design-system-'+theme+'-'+accent+'.png',animations:'disabled'});
  }
  await apply('light','blue');
  const toggle=main.getByRole('button',{name:'Toggle action'});
  await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  await toggle.hover();assert.equal((await style(toggle)).fill,await resolve('selection-strong'),'Selected action retains its selection treatment while hovered');
  await page.mouse.move(0,0);await input.focus();
  assert.equal((await style(toggle)).fill,await resolve('selection-fill'),'Selection persists after focus leaves');
  await main.getByRole('button',{name:'Open preview dialog'}).click();const dialog=page.getByRole('dialog',{name:'Preview dialog'});await dialog.waitFor();
  await dialog.getByRole('combobox',{name:'Dialog method'}).click();await page.keyboard.press('Escape');assert.ok(await dialog.isVisible());await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await main.getByRole('button',{name:'Open preview dialog'}).evaluate(el=>el===document.activeElement));
  for(const width of [768,390,320])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:844});await apply(theme,'blue');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Design system must fit '+width+' '+theme);
    await page.screenshot({path:'test-results/'+prefix+'design-system-'+width+'-'+theme+'.png',fullPage:true,animations:'disabled'});
  }
  await page.setViewportSize({width:1440,height:900});
  for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await apply('system','purple');assert.ok(contrast((await style(primary)).fill,(await style(primary)).ink)>=4.5,'System theme '+theme);}
  await apply('light','blue');
  const readOnly=main.getByRole('textbox',{name:'Read-only field'});
  assert.equal(await readOnly.getAttribute('readonly'),'');
  const disabled=main.getByRole('textbox',{name:'Disabled field'});
  assert.ok(await disabled.isDisabled());
  const disabledSelect=main.getByRole('combobox',{name:'Disabled preview select'});
  assert.ok(await disabledSelect.isDisabled());
  const check=main.getByRole('checkbox',{name:'Include work'});
  await check.focus();await page.keyboard.press('Space');assert.equal(await check.isChecked(),false);
  const switchControl=main.getByRole('switch',{name:'Enable setting'});
  await switchControl.focus();const wasChecked=await switchControl.isChecked();
  await page.keyboard.press('Space');assert.equal(await switchControl.isChecked(),!wasChecked);
  await main.getByRole('radio',{name:'Option two'}).check();
  assert.ok(await main.getByRole('radio',{name:'Option two'}).isChecked());
  await invalid.fill('Valid project');assert.notEqual(await invalid.getAttribute('aria-invalid'),'true');
  await invalid.fill('');assert.equal(await invalid.getAttribute('aria-invalid'),'true');
  await input.fill('A very long project title for responsive wrapping and keyboard editing');
  await page.setViewportSize({width:720,height:450}); // 1440x900 at 200% equivalent CSS viewport.
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Reflow at a 200% equivalent viewport');
  await main.getByRole('button',{name:'Open preview dialog'}).click();await dialog.waitFor();
  for(let i=0;i<10;i++){await page.keyboard.press('Tab');assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Dialog traps forward keyboard focus');}
  await page.keyboard.press('Shift+Tab');assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Dialog traps backward keyboard focus');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await main.getByRole('button',{name:'Open preview dialog'}).evaluate(el=>el===document.activeElement));
  if(engine==='chromium'){
    await page.emulateMedia({forcedColors:'active'});
    await input.focus();assert.equal((await style(input)).outline,'solid');assert.equal((await style(input)).ring,'1px');
    await page.keyboard.press('Tab');await primary.focus();assert.equal((await style(primary)).ring,'2px');
    await page.screenshot({path:'test-results/design-system-forced-colors.png',animations:'disabled'});
    await page.emulateMedia({forcedColors:'none'});
  }
  await apply(initial.theme,initial.accent);
  assert.deepEqual(errors,[]);
  console.log(engine+' UI reference: all twelve accent/theme pairs, focus transfer, selection, modal dismissal, tablet/mobile/narrow and system mode checks passed.');
}catch(error){await page.screenshot({path:'test-results/'+prefix+'design-system-failure.png',fullPage:true,animations:'disabled'}).catch(()=>{});throw error;}finally{await browser.close();}
