import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {settleAppearance} from './appearance.mjs';
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const engine=process.env.PMO_TEST_BROWSER||'chromium';
const browserType={chromium,firefox,webkit}[engine];
assert.ok(browserType,'Unsupported browser engine '+engine);
const browser=await browserType.launch({headless:true});
const prefix=engine==='chromium'?'':engine+'-';
const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
const page=await context.newPage();
const iconDiagnostics=process.env.PMO_ICON_DIAGNOSTICS==='1';
if(iconDiagnostics)page.on('console',message=>{
  const text=message.text();
  if(text.startsWith('[pmo-icon-probe] '))console.log(text);
});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const appearance=()=>page.locator('html').evaluate(el=>({theme:el.dataset.theme,accent:el.dataset.accent}));
const apply=async(theme,accent)=>{
  await page.locator('html').evaluate((el,p)=>{el.dataset.theme=p.theme;el.dataset.accent=p.accent;el.style.colorScheme=p.theme==='system'?'light dark':p.theme;},{theme,accent});
  await settleAppearance(page);
};
const style=control=>control.evaluate(el=>{const s=getComputedStyle(el);return {fill:s.backgroundColor,ink:s.color,border:s.borderTopColor,radius:s.borderTopLeftRadius,font:s.fontSize,height:el.getBoundingClientRect().height,outline:s.outlineStyle,ring:s.outlineWidth,offset:s.outlineOffset,ringColour:s.outlineColor,shadow:s.boxShadow};});
const resolve=token=>page.evaluate(token=>{const e=document.createElement('span');e.style.color='var(--pmo-'+token+')';document.getElementById('app').appendChild(e);const c=getComputedStyle(e).color;e.remove();return c;},token);
const channels=s=>{const value=s.match(/-?\d*\.?\d+/g)?.map(Number);assert.ok(value&&value.length>=3,'Unresolved colour: '+s);return s.startsWith('color(srgb')?value.slice(0,3):value.slice(0,3).map(x=>x/255);};
const luminance=s=>channels(s).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const [high,low]=[luminance(a),luminance(b)].sort((a,b)=>b-a);return(high+.05)/(low+.05);};
const skipState=()=>page.getByRole('button',{name:'Skip to main content',exact:true}).evaluate(el=>{
  const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
  return {focused:el===document.activeElement,focusVisible:el.matches(':focus-visible'),
    top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,width:innerWidth,height:innerHeight,
    display:style.display,visibility:style.visibility,opacity:Number(style.opacity)};
});
const settlePaint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function prepareReferenceCapture(){
  // Full-page/element capture must not inherit the scroll position of the last
  // focused control. Keep the real skip control and assert its resting geometry.
  await page.evaluate(()=>{
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    window.scrollTo({top:0,left:0,behavior:'instant'});
  });
  await settlePaint();
  assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),[0,0],'Reference capture starts at the document origin');
  const skip=await skipState();
  assert.equal(skip.focused,false,'Resting capture must not retain skip focus');
  assert.equal(skip.focusVisible,false,'Resting skip control must not retain keyboard focus styling');
  assert.ok(skip.bottom<=0,'Unfocused skip control must remain above the viewport: '+JSON.stringify(skip));
}
async function assertAstryxIcons(scope,label){
  const icons=await scope.locator('.pmo-icon').evaluateAll((nodes,{label,diagnostics})=>{
    // Opt-in crash diagnostics preserve the same batch and native-read order.
    const probe=(el,operation,detail={})=>{
      if(diagnostics)console.info('[pmo-icon-probe] '+JSON.stringify({label,name:el.dataset.icon,operation,...detail}));
    };
    return nodes.filter(el=>{
      probe(el,'wrapperRect');
      const rect=el.getBoundingClientRect();
      probe(el,'wrapperStyle');
      const s=getComputedStyle(el);
      probe(el,'wrapperStyle.visibility and hiddenAncestor');
      return rect.width>0&&rect.height>0&&s.visibility!=='hidden'&&!el.closest('[hidden],[inert]');
    }).map(el=>{
      probe(el,'svgLookup');
      const svg=el.querySelector('svg');
      probe(el,'ownerStyle');
      const style=getComputedStyle(el);
      probe(el,'svgRect');
      const rect=svg?.getBoundingClientRect();
      probe(el,'shapeLookup');
      const shapes=svg?[...svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use')]:[];
      const painted=shapes.map((shape,index)=>{
        probe(el,'shapeRect',{index,tag:shape.localName});
        return shape.getBoundingClientRect();
      }).filter(box=>box.width>0||box.height>0);
      probe(el,'shapeUnion');
      const glyph=painted.length?{
        width:Math.max(...painted.map(box=>box.right))-Math.min(...painted.map(box=>box.left)),
        height:Math.max(...painted.map(box=>box.bottom))-Math.min(...painted.map(box=>box.top))
      }:{width:0,height:0};
      probe(el,'metadata');
      const result={name:el.dataset.icon,missing:el.dataset.iconMissing,hidden:el.getAttribute('aria-hidden'),
        renderer:svg?.getAttribute('data-icon-renderer'),astryx:svg?.classList.contains('astryx-icon'),
        focusable:svg?.getAttribute('focusable'),tabStop:el.tabIndex>=0||!!el.querySelector('[tabindex]:not([tabindex="-1"])'),
        width:rect?.width||0,height:rect?.height||0,glyphWidth:glyph.width,glyphHeight:glyph.height,
        shapeCount:shapes.length,ink:svg?(probe(el,'svgStyle.color'),getComputedStyle(svg).color):'',
        ownerInk:(probe(el,'ownerStyle.color'),style.color),
        strokeWidth:svg?(probe(el,'svgStyle.strokeWidth'),parseFloat(getComputedStyle(svg).strokeWidth)):0};
      probe(el,'complete');
      return result;
    });
  },{label,diagnostics:iconDiagnostics});
  assert.ok(icons.length>0,label+' must exercise rendered icons');
  for(const icon of icons){
    const context=label+' '+icon.name+' '+JSON.stringify(icon);
    assert.ok(icon.name&&!icon.missing,context+' known icon alias');
    assert.equal(icon.renderer,'astryx',context+' canonical renderer');
    assert.equal(icon.astryx,true,context+' supported Astryx SVG');
    assert.equal(icon.hidden,'true',context+' decorative icon is hidden from assistive technology');
    assert.equal(icon.focusable,'false',context+' SVG cannot receive focus');
    assert.equal(icon.tabStop,false,context+' decoration adds no tab stop');
    assert.ok(icon.width>0&&icon.height>0&&icon.shapeCount>0&&(icon.glyphWidth>0||icon.glyphHeight>0),context+' painted geometry');
    assert.equal(icon.ink,icon.ownerInk,context+' inherits its owner foreground');
    assert.equal(icon.strokeWidth,2,context+' consistent stroke weight');
  }
  return icons;
}
async function assertIconCatalogue(main,label){
  const catalogue=main.locator('[data-icon-catalogue]');
  const count=Number(await catalogue.getAttribute('data-icon-count'));
  assert.ok(Number.isInteger(count)&&count>=68,label+' includes every established icon alias and migrated marker/control');
  const icons=await assertAstryxIcons(catalogue,label+' catalogue');
  assert.equal(icons.length,count,label+' catalogue completeness');
  assert.equal(new Set(icons.map(icon=>icon.name)).size,count,label+' unique aliases');
  const surface=await catalogue.evaluate(el=>getComputedStyle(el.closest('.design-section')).backgroundColor);
  for(const icon of icons)assert.ok(contrast(icon.ink,surface)>=3,label+' '+icon.name+' visible icon contrast');
  for(const size of [16,20,24]){
    const sample=main.locator('[data-icon-size="'+size+'"]');
    const [icon]=await assertAstryxIcons(sample,label+' '+size+'px sample');
    assert.equal(icon.width,size,label+' canonical icon width');
    assert.equal(icon.height,size,label+' canonical icon height');
  }
}
try{
  await mkdir('test-results',{recursive:true});
  await page.goto(frontend+'/#/login');
  await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio');
  await page.getByRole('heading',{name:'Portfolio Overview'}).waitFor({state:'visible'});
  await assertAstryxIcons(page.locator('.app-sidebar'),'Initial shell before visiting Projects');
  await page.locator('.sidebar-links').getByRole('link',{name:'Design system',exact:true}).click();
  await page.waitForURL('**/#/admin/design-system');
  const main=page.getByRole('main',{name:'Design system'});await main.waitFor({state:'visible',timeout:30000});
  const primary=main.getByRole('button',{name:'primary',exact:true});
  const secondary=main.getByRole('button',{name:'secondary',exact:true});
  const danger=main.getByRole('button',{name:'danger',exact:true});
  const input=main.getByRole('textbox',{name:'Text input',exact:true});
  const invalid=main.getByRole('textbox',{name:'Required example',exact:true});
  const select=main.getByRole('combobox',{name:'Preview delivery method'});
  const date=main.getByRole('button',{name:'Preview planned date'});
  const initial=await appearance();
  await prepareReferenceCapture();
  const skip=page.getByRole('button',{name:'Skip to main content',exact:true});
  // Traverse away and back with the keyboard so :focus-visible is exercised.
  await skip.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  await settlePaint();
  const focusedSkip=await skipState();
  assert.ok(focusedSkip.focused&&focusedSkip.focusVisible,'Keyboard traversal must reach the skip control');
  assert.ok(focusedSkip.display!=='none'&&focusedSkip.visibility==='visible'&&focusedSkip.opacity>0&&
    focusedSkip.top>=0&&focusedSkip.left>=0&&focusedSkip.bottom<=focusedSkip.height+1&&focusedSkip.right<=focusedSkip.width+1,
    'Focused skip control must be visibly inside the viewport: '+JSON.stringify(focusedSkip));
  const referenceUrl=page.url();
  await page.keyboard.press('Enter');
  assert.ok(await main.getByRole('heading',{name:'Design system',exact:true,level:1}).evaluate(el=>el===document.activeElement),
    'Skip activation must focus the actual main heading');
  assert.equal(page.url(),referenceUrl,'Skipping chrome must preserve the route');
  await prepareReferenceCapture();
  for(const theme of ['light','dark'])for(const accent of ['blue','graphite','purple','teal','green','rose']){
    await apply(theme,accent);
    await assertIconCatalogue(main,theme+' '+accent);
    await page.mouse.move(0,0);await page.evaluate(()=>document.activeElement?.blur());
    const currentNav=page.locator('.sidebar-links a[aria-current="page"]').first();
    const currentIcon=currentNav.locator('.pmo-icon');
    assert.equal(await currentIcon.getAttribute('data-icon-selected'),'true','Current navigation marks its selected icon');
    const selectedStyle=await style(currentNav);
    const currentGlyph=currentIcon.locator('svg.astryx-icon[data-icon-renderer="astryx"]');
    assert.equal(await currentGlyph.evaluate(el=>getComputedStyle(el).color),selectedStyle.ink,'Selected icon inherits its current link foreground');
    await currentNav.hover();
    assert.equal(await currentGlyph.evaluate(el=>getComputedStyle(el).color),(await style(currentNav)).ink,'Hovered selection keeps one icon foreground owner');
    await page.mouse.move(0,0);await currentNav.focus();await input.focus();await settleAppearance(page);
    const afterFocus=await style(currentNav);
    assert.equal(await currentNav.getAttribute('aria-current'),'page','Navigation selection survives focus transfer');
    assert.deepEqual([afterFocus.fill,afterFocus.ink],[selectedStyle.fill,selectedStyle.ink],'Current navigation treatment survives focus transfer');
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
    await prepareReferenceCapture();
    await main.screenshot({path:'test-results/'+prefix+'design-system-'+theme+'-'+accent+'.png',animations:'disabled'});
  }
  await apply('light','blue');
  const iconAction=main.getByRole('button',{name:'Preview icon action',exact:true});
  const disabledIconAction=main.getByRole('button',{name:'Disabled icon action',exact:true});
  assert.equal(await iconAction.getAttribute('title'),'Preview icon action','Icon-only action supplies a tooltip');
  assert.equal(await disabledIconAction.getAttribute('title'),'Disabled icon action');
  await iconAction.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  assert.ok(await iconAction.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),'Icon-only action receives keyboard focus');
  assert.equal((await style(iconAction)).ring,'2px','Focus belongs to the action, not its SVG');
  await iconAction.press('Enter');
  await main.getByText('Preview icon action activated (preview only).',{exact:true}).waitFor();
  assert.ok(await disabledIconAction.isDisabled(),'Disabled icon action uses native disabled');
  await disabledIconAction.evaluate(el=>{el.focus();el.click();});
  assert.equal(await disabledIconAction.evaluate(el=>el===document.activeElement),false,'Disabled icon action cannot receive focus');
  await main.getByText('Preview icon action activated (preview only).',{exact:true}).waitFor();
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
    await assertIconCatalogue(main,width+'px '+theme);
    await prepareReferenceCapture();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Design system must fit '+width+' '+theme);
    await page.screenshot({path:'test-results/'+prefix+'design-system-'+width+'-'+theme+'.png',fullPage:true,animations:'disabled'});
  }
  await page.setViewportSize({width:1440,height:900});
  for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await apply('system','purple');assert.ok(contrast((await style(primary)).fill,(await style(primary)).ink)>=4.5,'System theme '+theme);await assertIconCatalogue(main,'System '+theme);}
  await apply('light','blue');
  const readOnly=main.getByRole('textbox',{name:'Read-only field',exact:true});
  const readOnlyValue=await readOnly.inputValue();
  assert.equal(await readOnly.getAttribute('readonly'),'');
  assert.equal(await readOnly.isEditable(),false);
  await readOnly.focus();await readOnly.press('End');await readOnly.press('x');
  assert.ok(await readOnly.evaluate(el=>el===document.activeElement),'Read-only content remains keyboard focusable');
  assert.equal(await readOnly.inputValue(),readOnlyValue,'Read-only content must not accept typing');
  const disabled=main.getByRole('textbox',{name:'Disabled field',exact:true});
  const disabledSelect=main.getByRole('combobox',{name:'Disabled preview select',exact:true});
  for(const control of [disabled,disabledSelect]){
    assert.ok(await control.isDisabled());
    await control.evaluate(el=>el.focus());
    assert.equal(await control.evaluate(el=>el===document.activeElement),false,'Disabled controls must not take focus');
  }
  const check=main.getByRole('checkbox',{name:'Include work',exact:true});
  const wasIncluded=await check.isChecked();
  await check.focus();await page.keyboard.press('Space');
  assert.equal(await check.isChecked(),!wasIncluded,'Checkbox responds to the keyboard');
  const switchControl=main.getByRole('switch',{name:'Enable setting',exact:true});
  const wasChecked=await switchControl.isChecked();
  await switchControl.focus();await page.keyboard.press('Space');
  assert.equal(await switchControl.isChecked(),!wasChecked,'Switch responds to the keyboard');
  await main.getByRole('radio',{name:'Option one',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  assert.ok(await main.getByRole('radio',{name:'Option two',exact:true}).isChecked(),'Radio group supports arrow-key selection');
  await invalid.fill('Valid project');
  assert.notEqual(await invalid.getAttribute('aria-invalid'),'true','Correcting the required field clears its invalid state');
  await invalid.fill('');
  assert.equal(await invalid.getAttribute('aria-invalid'),'true','Clearing the required field restores its invalid state');
  assert.ok(await invalid.getAttribute('aria-describedby'),'Invalid state has an associated explanation');
  await main.locator('.design-field-grid').first().screenshot({path:'test-results/'+prefix+'design-system-controls.png',animations:'disabled'});
  await input.fill('A very long project title for responsive wrapping and keyboard editing');
  const originalActionLabel=await toggle.textContent();
  const longActionLabel='Review a long project action label with the delivery team';
  // Exercise longer content on the real shared action in this synthetic reference.
  await toggle.evaluate((el,label)=>{el.textContent=label;},longActionLabel);
  const longAction=main.getByRole('button',{name:longActionLabel,exact:true});
  await page.setViewportSize({width:720,height:450}); // 1440x900 at a 200% equivalent CSS viewport.
  await apply('light','blue');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Reflow at a 200% equivalent viewport');
  assert.ok(await longAction.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'Long action label remains readable without clipping');
  await prepareReferenceCapture();
  await page.screenshot({path:'test-results/'+prefix+'design-system-reflow.png',fullPage:true,animations:'disabled'});
  await longAction.evaluate((el,label)=>{el.textContent=label;},originalActionLabel);
  await main.getByRole('button',{name:'Open preview dialog',exact:true}).click();
  await dialog.waitFor();
  for(let i=0;i<10;i++){
    await page.keyboard.press('Tab');
    assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Dialog traps forward keyboard focus');
  }
  for(let i=0;i<10;i++){
    await page.keyboard.press('Shift+Tab');
    assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)),'Dialog traps backward keyboard focus');
  }
  await page.screenshot({path:'test-results/'+prefix+'design-system-dialog-keyboard.png',animations:'disabled'});
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await main.getByRole('button',{name:'Open preview dialog',exact:true}).evaluate(el=>el===document.activeElement),'Dialog restores keyboard focus');
  await page.setViewportSize({width:1440,height:900});
  if(engine==='chromium'){
    await page.emulateMedia({forcedColors:'active'});
    assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches),'Forced-colors emulation must be active');
    await assertIconCatalogue(main,'Forced colors');
    await input.focus();
    assert.equal((await style(input)).outline,'solid');assert.equal((await style(input)).ring,'1px');
    await page.keyboard.press('Tab');await primary.focus();
    assert.equal((await style(primary)).ring,'2px');
    await page.screenshot({path:'test-results/design-system-forced-colors.png',animations:'disabled'});
    await page.emulateMedia({forcedColors:'none'});
  }
  await apply(initial.theme,initial.accent);
  assert.deepEqual(errors,[]);
  console.log(engine+' UI reference: all canonical Astryx icons before Projects and throughout twelve accent/theme pairs, 16/20/24px sizes, accessible icon-only actions, control geometry and focus, keyboard skip navigation, selection, native keyboard controls, disabled/read-only fields, validity, long content, modal trapping, tablet/mobile/narrow reflow and system mode passed.');
}catch(error){await page.screenshot({path:'test-results/'+prefix+'design-system-failure.png',fullPage:true,animations:'disabled'}).catch(()=>{});throw error;}finally{await browser.close();}
