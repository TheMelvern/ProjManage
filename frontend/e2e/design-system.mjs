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
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const appearance=()=>page.locator('html').evaluate(el=>({theme:el.dataset.theme,accent:el.dataset.accent}));
const apply=async(theme,accent,checkFieldMotion=false)=>{
  await page.locator('html').evaluate((el,p)=>{el.dataset.theme=p.theme;el.dataset.accent=p.accent;el.style.colorScheme=p.theme==='system'?'light dark':p.theme;},{theme,accent});
  if(checkFieldMotion)await assertFieldMotion(page.locator('main'),'Theme change '+theme+'/'+accent);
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
// The approved filled variants must be present in the actual rendered catalogue.
const filledIconContract = {
  person_outline: 'person-fill',
  person_add: 'person-plus-fill',
  side_panel: 'layout-sidebar',
  help_outline: 'question-circle-fill',
  add: 'plus-lg',
  add_circle: 'plus-circle-fill',
  add_task: 'file-earmark-plus-fill',
  admin_panel_settings: 'shield-fill-check',
  arrow_back: 'arrow-left',
  arrow_forward: 'arrow-right',
  assignment_ind: 'clipboard-check-fill',
  badge: 'person-vcard-fill',
  calendar_month: 'calendar3-fill',
  delete: 'trash-fill',
  edit: 'pencil-fill',
  check: 'check-lg',
  checklist: 'list-check',
  chevron_left: 'caret-left-fill',
  chevron_right: 'caret-right-fill',
  close: 'x-lg',
  create_new_folder: 'folder-plus',
  dark_mode: 'moon-fill',
  dashboard: 'grid-1x2-fill',
  delivery: 'kanban-fill',
  description: 'file-earmark-text-fill',
  devices: 'pc-display',
  download: 'download',
  event_available: 'calendar-check-fill',
  event_note: 'calendar-event-fill',
  expand_less: 'caret-up-fill',
  expand_more: 'caret-down-fill',
  fact_check: 'clipboard-check-fill',
  filter_list_off: 'x-circle-fill',
  flag: 'flag-fill',
  folder: 'folder-fill',
  folder_open: 'folder2-open',
  groups: 'people-fill',
  home: 'house-fill',
  hourglass_empty: 'hourglass',
  info: 'info-circle-fill',
  light_mode: 'sun-fill',
  lock: 'lock-fill',
  lock_open: 'unlock-fill',
  lock_outline: 'lock-fill',
  logout: 'box-arrow-right',
  mail: 'envelope-fill',
  menu: 'list',
  monitoring: 'graph-up',
  notifications: 'bell-fill',
  notifications_active: 'bell-fill',
  policy: 'shield-fill',
  receipt_long: 'receipt',
  refresh: 'arrow-clockwise',
  save: 'floppy-fill',
  schedule: 'clock-fill',
  search: 'search',
  shield_lock: 'shield-lock-fill',
  summarize: 'file-earmark-bar-graph-fill',
  task_alt: 'check-circle-fill',
  tune: 'sliders',
  verified_user: 'shield-fill-check',
  visibility: 'eye-fill',
  visibility_off: 'eye-slash-fill',
  warning_amber: 'exclamation-triangle-fill',
  bookmark: 'bookmark-fill',
  fullscreen: 'arrows-fullscreen',
  fullscreen_exit: 'fullscreen-exit',
  unread: 'circle-fill',
};
const outlineIconContract = {
  person_outline: 'person',
  person_add: 'person-plus',
  side_panel: 'layout-sidebar',
  help_outline: 'question-circle',
  add: 'plus-lg',
  add_circle: 'plus-circle',
  add_task: 'file-earmark-plus',
  admin_panel_settings: 'shield-check',
  arrow_back: 'arrow-left',
  arrow_forward: 'arrow-right',
  assignment_ind: 'clipboard-check',
  badge: 'person-vcard',
  calendar_month: 'calendar3',
  delete: 'trash',
  edit: 'pencil',
  check: 'check-lg',
  checklist: 'list-check',
  chevron_left: 'caret-left',
  chevron_right: 'caret-right',
  close: 'x-lg',
  create_new_folder: 'folder-plus',
  dark_mode: 'moon',
  dashboard: 'grid-1x2',
  delivery: 'kanban',
  description: 'file-earmark-text',
  devices: 'pc-display',
  download: 'download',
  event_available: 'calendar-check',
  event_note: 'calendar-event',
  expand_less: 'caret-up',
  expand_more: 'caret-down',
  fact_check: 'clipboard-check',
  filter_list_off: 'x-circle',
  flag: 'flag',
  folder: 'folder',
  folder_open: 'folder2-open',
  groups: 'people',
  home: 'house',
  hourglass_empty: 'hourglass',
  info: 'info-circle',
  light_mode: 'sun',
  lock: 'lock',
  lock_open: 'unlock',
  lock_outline: 'lock',
  logout: 'box-arrow-right',
  mail: 'envelope',
  menu: 'list',
  monitoring: 'graph-up',
  notifications: 'bell',
  notifications_active: 'bell',
  policy: 'shield',
  receipt_long: 'receipt',
  refresh: 'arrow-clockwise',
  save: 'floppy',
  schedule: 'clock',
  search: 'search',
  shield_lock: 'shield-lock',
  summarize: 'file-earmark-bar-graph',
  task_alt: 'check-circle',
  tune: 'sliders',
  verified_user: 'shield-check',
  visibility: 'eye',
  visibility_off: 'eye-slash',
  warning_amber: 'exclamation-triangle',
  bookmark: 'bookmark',
  fullscreen: 'arrows-fullscreen',
  fullscreen_exit: 'fullscreen-exit',
  unread: 'circle-fill',
};
async function assertAstryxIcons(scope,label){
  // Avoid re-resolving the named role in Firefox's main world: https://github.com/microsoft/playwright/issues/43967.
  const icons=await scope.evaluate(root=>[...root.querySelectorAll('.pmo-icon')].filter(el=>{
    const rect=el.getBoundingClientRect(),s=getComputedStyle(el);
    return rect.width>0&&rect.height>0&&s.visibility!=='hidden'&&!el.closest('[hidden],[inert]');
  }).map(el=>{
    const svg=el.querySelector('svg'),style=getComputedStyle(el);
    const rect=svg?.getBoundingClientRect();
    const shapes=svg?[...svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use')]:[];
    const painted=shapes.map(shape=>shape.getBoundingClientRect()).filter(box=>box.width>0||box.height>0);
    const glyph=painted.length?{
      width:Math.max(...painted.map(box=>box.right))-Math.min(...painted.map(box=>box.left)),
      height:Math.max(...painted.map(box=>box.bottom))-Math.min(...painted.map(box=>box.top))
    }:{width:0,height:0};
    const svgStyle=svg?getComputedStyle(svg):null;
    return {name:el.dataset.icon,selected:el.hasAttribute('data-icon-selected'),variant:el.dataset.iconVariant,purpose:el.dataset.iconPurpose,slotWidth:el.getBoundingClientRect().width,slotHeight:el.getBoundingClientRect().height,missing:el.dataset.iconMissing,hidden:el.getAttribute('aria-hidden'),
      renderer:svg?.getAttribute('data-icon-renderer'),astryx:svg?.classList.contains('astryx-icon'),
      family:svg?.getAttribute('data-icon-family'),glyph:svg?.getAttribute('data-icon-glyph'),bootstrap:svg?.classList.contains('bi'),
      focusable:svg?.getAttribute('focusable'),tabStop:el.tabIndex>=0||!!el.querySelector('[tabindex]:not([tabindex="-1"])'),
      width:rect?.width||0,height:rect?.height||0,glyphWidth:glyph.width,glyphHeight:glyph.height,
      shapeCount:shapes.length,ink:svgStyle?.color||'',ownerInk:style.color,
      fill:svgStyle?.fill||'',stroke:svgStyle?.stroke||''};
  }));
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
    assert.equal(icon.family,'bootstrap',context+' official Bootstrap glyph family');
    assert.ok(icon.bootstrap&&icon.glyph,context+' named Bootstrap SVG');
    assert.equal(icon.fill,icon.ink,context+' native filled paths inherit currentColor');
    assert.equal(icon.stroke,'none',context+' no synthetic stroke');
    const filled=icon.selected||['navigation','shortcut','status'].includes(icon.purpose)||icon.name==='unread';
    assert.equal(icon.variant,filled?'filled':'outline',context+' visual role and state');
    const expected=(filled?filledIconContract:outlineIconContract)[icon.name];
    assert.ok(expected,context+' known state-specific glyph');
    assert.equal(icon.glyph,expected,context+' approved role/state artwork');
    if(icon.name==='unread')assert.equal(icon.glyph,'circle-fill',context+' solid unread marker');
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
  assert.ok(icons.every(icon=>!icon.selected),label+' catalogue defaults to outline');
  const surface=await catalogue.evaluate(el=>getComputedStyle(el.closest('.design-section')).backgroundColor);
  for(const icon of icons)assert.ok(contrast(icon.ink,surface)>=3,label+' '+icon.name+' visible icon contrast');
  for(const [purpose,slot,glyph] of [['action',16,16],['navigation',18,16],['shortcut',28,22],['utility',18,16],['status',16,16],['disclosure',12,12],['unread',8,8]]){
    const sample=main.locator('[data-icon-sample="'+purpose+'"]');
    const [icon]=await assertAstryxIcons(sample,label+' '+purpose+' sample');
    assert.equal(icon.purpose,purpose,label+' canonical icon purpose');
    assert.equal(icon.slotWidth,slot,label+' canonical slot width');
    assert.equal(icon.slotHeight,slot,label+' canonical slot height');
    assert.equal(icon.width,glyph,label+' canonical glyph width');
    assert.equal(icon.height,glyph,label+' canonical glyph height');
  }
}


async function assertFieldMotion(main,label,mode='reduce',exerciseFocus=false){
  const result=await main.evaluate((root,{exerciseFocus})=>{
    const owners=[
      ['Plain field',root.querySelector('[aria-labelledby="design-fields"] input')],
      ['Description textarea',root.querySelector('[aria-labelledby="design-fields"] textarea')],
      ['Wrapped search field',root.querySelector('.search-field-shell')],
      ['Smart select',root.querySelector('.smart-trigger[aria-label="Preview delivery method"]')],
      ['Date trigger',root.querySelector('.date-trigger[aria-label="Preview planned date"]')]
    ];
    const inspect=(phase,focused=true)=>owners.map(([name,owner])=>({
      name,phase,focused,property:owner?getComputedStyle(owner).transitionProperty:null,
      live:owner?owner.getAnimations().filter(animation=>animation instanceof CSSTransition&&
        (animation.pending||!['finished','idle'].includes(animation.playState))).map(animation=>animation.transitionProperty):null
    }));
    const samples=inspect('current');
    if(exerciseFocus){
      const previous=document.activeElement;
      try{
        for(const [name,owner] of owners){
          const control=owner?.matches('input,button,textarea')?owner:owner?.querySelector('input');
          control?.focus({preventScroll:true});
          samples.push(...inspect('focus '+name,Boolean(control&&document.activeElement===control)));
        }
      }finally{if(previous instanceof HTMLElement)previous.focus({preventScroll:true});}
      samples.push(...inspect('restored focus'));
    }
    return {reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,samples};
  },{exerciseFocus});
  assert.equal(result.reduced,mode==='reduce',label+' uses the requested motion preference');
  for(const sample of result.samples){
    const description=label+' '+sample.name+' '+sample.phase;
    assert.ok(sample.focused,description+' receives focus');
    if(mode==='reduce'){
      assert.equal(sample.property,'none',description+' disables field transition properties');
      assert.deepEqual(sample.live,[],description+' creates no native field transitions');
    }else{
      const properties=(sample.property||'').split(',').map(value=>value.trim());
      assert.ok(properties.includes('border-color')&&properties.includes('background-color'),
        description+' retains normal border and background transitions: '+sample.property);
    }
  }
}

async function assertInheritedTransitionSettling(main){
  const initial=await resolve('text'),target=await resolve('accent');
  assert.notEqual(initial,target,'Inherited transition fixture needs two distinct real theme colors');
  try{
    const unanimated=await main.evaluate((root,{initial,target})=>{
      const probe=document.createElement('div');probe.dataset.transitionCascade='';
      probe.setAttribute('aria-hidden','true');
      probe.style.cssText='position:fixed;left:16px;top:16px;padding:4px;background:var(--pmo-panel);pointer-events:none';
      probe.innerHTML='<table><tbody><tr><td><span>Inherited color cascade</span></td></tr></tbody></table>';
      const nodes=[probe,...probe.querySelectorAll('*')];
      for(const node of nodes)node.style.setProperty('color','inherit','important');
      probe.style.setProperty('color',initial,'important');root.appendChild(probe);
      for(const node of nodes)getComputedStyle(node).color;
      // Reduced motion must not introduce transitions on otherwise static descendants.
      probe.style.setProperty('color',target,'important');
      return {colors:nodes.map(node=>getComputedStyle(node).color),
        live:probe.getAnimations({subtree:true}).filter(animation=>animation instanceof CSSTransition&&
          (animation.pending||!['finished','idle'].includes(animation.playState))).length};
    },{initial,target});
    for(const color of unanimated.colors)assert.equal(color,target,'Unauthored inherited colors reach their target immediately under reduced motion');
    assert.equal(unanimated.live,0,'Reduced motion must not create native transitions on static table descendants');
    const started=await main.evaluate((root,{initial,target})=>{
      const probe=root.querySelector('[data-transition-cascade]');
      const nodes=[probe,...probe.querySelectorAll('*')];
      probe.style.setProperty('color',initial,'important');
      for(const node of nodes){
        if(getComputedStyle(node).color!==initial)throw new Error('Static inherited fixture must reset before authoring transitions');
      }
      for(const node of nodes){
        // Long but finite native transitions prove that the helper finishes the
        // actual effects instead of merely waiting for reduced-motion durations.
        node.style.setProperty('transition','color 10s linear','important');
      }
      for(const node of nodes)getComputedStyle(node).color;
      probe.style.setProperty('color',target,'important');
      return probe.getAnimations({subtree:true}).filter(animation=>animation instanceof CSSTransition).length;
    },{initial,target});
    assert.ok(started>0,'The inherited table fixture must create real native CSS transitions');
    await settleAppearance(page);
    const settled=await main.evaluate(root=>{
      const probe=root.querySelector('[data-transition-cascade]');
      return {colors:[probe,...probe.querySelectorAll('*')].map(node=>getComputedStyle(node).color),
        live:probe.getAnimations({subtree:true}).filter(animation=>animation instanceof CSSTransition&&
          (animation.pending||!['finished','idle'].includes(animation.playState))).length};
    });
    for(const color of settled.colors)assert.equal(color,target,'Every inherited table level reaches the final color after paint confirmation');
    assert.equal(settled.live,0,'No pending/running transition remains in the inherited table cascade');
  }finally{
    await main.evaluate(root=>root.querySelector('[data-transition-cascade]')?.remove());
  }
}

async function readyCalendar(calendar){
  await calendar.locator('.astryx-calendar[data-pmo-calendar="astryx"] [role="grid"]').waitFor({state:'visible'});
  const id=await calendar.getAttribute('id');
  await page.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')==='false',id);
  await settlePaint();
  assert.ok(await calendar.evaluate(el=>el.matches(':popover-open')),'Calendar uses the native top layer');
  assert.equal(await calendar.getByRole('gridcell').count(),42,'Calendar retains six Monday-first weeks');
}
async function assertCalendarFits(calendar,label){
  const box=await calendar.evaluate(el=>{
    const r=el.getBoundingClientRect(),v=visualViewport;
    return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:el.clientWidth,scrollWidth:el.scrollWidth,
      viewportLeft:v?.offsetLeft||0,viewportTop:v?.offsetTop||0,viewportWidth:v?.width||innerWidth,viewportHeight:v?.height||innerHeight};
  });
  assert.ok(box.left>=box.viewportLeft-1&&box.top>=box.viewportTop-1&&
    box.right<=box.viewportLeft+box.viewportWidth+1&&box.bottom<=box.viewportTop+box.viewportHeight+1,
    label+' calendar remains inside the viewport: '+JSON.stringify(box));
  assert.ok(box.scrollWidth<=box.width+1,label+' calendar has no horizontal clipping');
}
async function calendarFocus(iso){
  await page.waitForFunction(iso=>document.activeElement?.getAttribute('data-date')===iso,iso);
  assert.notEqual(await page.locator('button[data-date="'+iso+'"]:focus').getAttribute('aria-disabled'),'true','Focus lands on an enabled date');
}
async function chooseCalendarDate(calendar,iso){
  for(let attempt=0;attempt<36;attempt++){
    const day=calendar.locator('button[data-date="'+iso+'"]');
    if(await day.count()){
      assert.notEqual(await day.getAttribute('aria-disabled'),'true','Requested fixture date must be selectable: '+iso);
      await day.click();await calendar.waitFor({state:'hidden'});return;
    }
    const current=await calendar.locator('button[data-date]').first().getAttribute('data-date');
    assert.ok(current,'Calendar must expose ISO dates after lazy loading');
    await calendar.getByRole('button',{name:iso.slice(0,7)>current.slice(0,7)?'Next month':'Previous month',exact:true}).click();
  }
  assert.fail('Calendar could not reach '+iso);
}
async function assertCalendarBehavior(main,date){
  const output=name=>main.getByLabel(name,{exact:true});
  const open=async(label='Preview planned date')=>{
    await main.getByRole('button',{name:label,exact:true}).click();
    const calendar=main.getByRole('dialog',{name:label,exact:true});await readyCalendar(calendar);return calendar;
  };
  let calendar=await open();
  const selected=calendar.locator('button[data-date="2026-12-15"]');
  assert.equal(await selected.getAttribute('data-selected'),'selected');
  assert.equal(await selected.locator('..').getAttribute('aria-selected'),'true','Selection belongs to the gridcell');
  await calendarFocus('2026-12-15');
  assert.equal(await calendar.locator('button[data-date][tabindex="0"]').count(),1,'One roving day tab stop');
  for(const iso of ['2026-12-10','2026-12-20'])assert.notEqual(await calendar.locator('button[data-date="'+iso+'"]').getAttribute('aria-disabled'),'true','Inclusive endpoint '+iso);
  for(const iso of ['2026-12-09','2026-12-21']){
    const blocked=calendar.locator('button[data-date="'+iso+'"]');
    assert.equal(await blocked.getAttribute('aria-disabled'),'true','Out-of-bounds day '+iso);
    await blocked.click({force:true});
    assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Disabled activation cannot change the date');
    assert.equal(await date.getAttribute('aria-expanded'),'true');
  }
  const today=await page.evaluate(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
  const todayAllowed=today>='2026-12-10'&&today<='2026-12-20';
  const todayButton=calendar.getByRole('button',{name:'Today',exact:true});
  assert.equal(await todayButton.isDisabled(),!todayAllowed,'Today uses the same inclusive date constraints');
  if(!todayAllowed){
    await todayButton.evaluate(el=>el.click());
    assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Unavailable Today cannot change the date');
  }
  await selected.focus();
  // Prop changes are intentional here; a pointer click outside would dismiss the popup.
  await main.getByRole('button',{name:'Use later date bounds',exact:true}).evaluate(el=>el.click());
  await page.waitForFunction(()=>document.querySelector('.date-popover button[data-date="2026-12-15"]')?.getAttribute('aria-disabled')==='true');
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','New bounds preserve the caller value');
  await page.waitForFunction(()=>document.activeElement?.matches('.date-popover button[data-date]:not([aria-disabled="true"])'));
  const narrowed=await calendar.evaluate(el=>[...el.querySelectorAll('button[data-date]:not([aria-disabled="true"])')].map(day=>day.dataset.date));
  assert.deepEqual(narrowed,['2026-12-16','2026-12-17','2026-12-18'],'Open calendar applies new limits');
  await main.getByRole('button',{name:'Use January date bounds',exact:true}).evaluate(el=>el.click());
  await page.waitForFunction(()=>document.activeElement?.matches('.date-popover button[data-date^="2027-01-"]:not([aria-disabled="true"])'));
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Cross-month focus recovery must not select a date');
  await assertCalendarFits(calendar,'Changed month');
  await main.getByRole('button',{name:'Restore date bounds',exact:true}).evaluate(el=>el.click());
  await page.waitForFunction(()=>document.activeElement?.matches('.date-popover button[data-date^="2026-12-"]:not([aria-disabled="true"])'));
  await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
  assert.ok(await date.evaluate(el=>el===document.activeElement),'Escape restores the date trigger');
  calendar=await open();
  await calendar.getByRole('button',{name:'Clear',exact:true}).click();await calendar.waitFor({state:'hidden'});
  assert.equal((await output('Preview date value').textContent()).trim(),'empty','Optional Clear emits an empty date');
  assert.ok(await date.evaluate(el=>el===document.activeElement),'Clear restores focus');
  calendar=await open();await chooseCalendarDate(calendar,'2026-12-15');
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Calendar emits the exact local ISO day');
  calendar=await open('Required bounded date');
  const required=main.getByRole('button',{name:'Required bounded date',exact:true});
  assert.ok(await required.getAttribute('aria-describedby'),'Required field describes its requirement');
  const clear=calendar.getByRole('button',{name:'Clear',exact:true});
  assert.ok(await clear.isDisabled(),'Required dates cannot be cleared');
  await clear.evaluate(el=>el.click());
  assert.equal((await output('Required date value').textContent()).trim(),'2026-12-15');
  await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
  const disabled=main.getByRole('button',{name:'Disabled planned date',exact:true});
  assert.ok(await disabled.isDisabled(),'Disabled date trigger is native disabled');
  await disabled.evaluate(el=>{el.focus();el.click();});
  assert.equal(await disabled.evaluate(el=>el===document.activeElement),false);
  assert.equal(await disabled.getAttribute('aria-expanded'),'false');
  calendar=await open('Monday closure date');
  const monday=calendar.locator('button[data-date="2026-12-14"]');
  assert.equal(await monday.getAttribute('aria-disabled'),'true','Local-date predicate closes Monday');
  const beforeHover=await monday.evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.backgroundImage];});
  await monday.hover();
  assert.deepEqual(await monday.evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.backgroundImage];}),beforeHover,'Disabled day has no hover surface');
  await monday.click({force:true});
  assert.equal((await output('Monday closure value').textContent()).trim(),'2026-12-15','Predicate also guards activation');
  await calendar.locator('button[data-date="2026-12-13"]').focus();await page.keyboard.press('ArrowRight');await calendarFocus('2026-12-15');
  await page.keyboard.press('ArrowLeft');await calendarFocus('2026-12-13');
  await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
  await main.getByRole('button',{name:'Use wide date bounds',exact:true}).click();
  calendar=await open();await calendarFocus('2026-12-15');
  for(const [key,iso] of [['ArrowRight','2026-12-16'],['ArrowLeft','2026-12-15'],['ArrowDown','2026-12-22'],['ArrowUp','2026-12-15'],['Home','2026-12-14'],['End','2026-12-20'],['Control+Home','2026-12-01'],['Control+End','2026-12-31'],['PageUp','2026-11-30'],['PageDown','2026-12-30'],['Shift+PageUp','2025-12-30'],['Shift+PageDown','2026-12-30'],['Meta+Home','2026-12-01'],['Meta+End','2026-12-31']]){
    await page.keyboard.press(key);await calendarFocus(iso);
    assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Navigation alone does not select: '+key);
  }
  await page.keyboard.press('Enter');await calendar.waitFor({state:'hidden'});
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-31','Enter selects the focused date');
  calendar=await open();await calendar.locator('button[data-date="2026-12-15"]').focus();await page.keyboard.press('Space');await calendar.waitFor({state:'hidden'});
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Space selects the focused date');
  calendar=await open();
  const wideToday=calendar.getByRole('button',{name:'Today',exact:true});
  const withinWide=today>='2025-01-01'&&today<='2027-12-31';
  assert.equal(await wideToday.isDisabled(),!withinWide);
  if(withinWide){
    await wideToday.click();await calendar.waitFor({state:'hidden'});
    assert.equal((await output('Preview date value').textContent()).trim(),today,'Today emits the browser-local ISO date');
    calendar=await open();await chooseCalendarDate(calendar,'2026-12-15');
  }else{await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});}
  await main.getByRole('button',{name:'Restore date bounds',exact:true}).click();
  calendar=await open();await main.getByRole('textbox',{name:'Text input',exact:true}).focus();await calendar.waitFor({state:'hidden'});
  assert.equal(await date.getAttribute('aria-expanded'),'false','Focus departure dismisses the popup without stealing focus');
  calendar=await open();await main.getByRole('heading',{name:'Calendars',exact:true}).click();await calendar.waitFor({state:'hidden'});
  assert.equal((await output('Preview date value').textContent()).trim(),'2026-12-15','Outside dismissal preserves the date');
}


async function assertDeferredCalendarCancellation(){
  // Isolate this held request so it cannot warm the existing before/after-CSS
  // checks or convert the timing suite's real first opening into a cached one.
  const delayedContext=await browser.newContext({
    storageState:await context.storageState(),viewport:{width:1440,height:900},reducedMotion:'reduce'
  });
  const delayedPage=await delayedContext.newPage();
  const delayedErrors=[];delayedPage.on('pageerror',error=>delayedErrors.push(error.message));
  const chunk=/\/assets\/PmoCalendarPopover-[^/?]+\.js(?:\?|$)/;
  let release;
  const held=new Promise(resolve=>{release=resolve;});
  const continuations=[];let requests=0;
  const hold=route=>{
    requests++;
    const continuation=held.then(()=>route.continue());
    continuations.push(continuation);
    return continuation;
  };
  await delayedPage.route(chunk,hold);
  try{
    await delayedPage.goto(frontend+'/#/admin/design-system');
    const main=delayedPage.getByRole('main',{name:'Design system'});await main.waitFor({state:'visible',timeout:30000});
    const date=main.getByRole('button',{name:'Preview planned date',exact:true});
    const calendar=main.getByRole('dialog',{name:'Preview planned date',exact:true});
    assert.equal(requests,0,'The Calendar module is not requested before a field opens');
    const requested=delayedPage.waitForRequest(request=>chunk.test(request.url()),{timeout:10000});
    await Promise.all([date.click(),requested]);
    await calendar.getByRole('status').filter({hasText:'Loading calendar…'}).waitFor({state:'visible'});
    assert.equal(await calendar.getAttribute('aria-busy'),'true','Deferred loading is announced on the real popup');
    assert.equal(await calendar.locator('.astryx-calendar').count(),0,'The held module cannot render a partial calendar');
    assert.ok(await calendar.evaluate(el=>el.matches(':popover-open')),'Loading retains the native top layer');
    await delayedPage.screenshot({path:'test-results/'+prefix+'calendar-loading.png',animations:'disabled'});
    await delayedPage.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
    assert.ok(await date.evaluate(el=>el===document.activeElement),'Escape restores the loading field trigger');
    const input=main.getByRole('textbox',{name:'Text input',exact:true});
    await input.focus();
    const response=delayedPage.waitForResponse(result=>chunk.test(result.url()),{timeout:10000});
    release();
    const [loaded]=await Promise.all([response,Promise.all(continuations)]);
    assert.ok(loaded.ok(),'The deferred Calendar module must load successfully');
    await loaded.finished();
    // The entry response can finish before its imported dependencies evaluate.
    // This isolated cancellation check waits for the complete loading network;
    // the separately measured performance contexts never use network idle.
    await delayedPage.waitForLoadState('networkidle',{timeout:10000});
    await delayedPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await date.getAttribute('aria-expanded'),'false','Late module resolution must not reopen a closed field');
    assert.equal(await calendar.count(),0,'Cancelled loading leaves no hidden popup mounted');
    assert.ok(await input.evaluate(el=>el===document.activeElement),'Late module resolution must not steal the new target focus');
    await date.click();
    await calendar.locator('.astryx-calendar[data-pmo-calendar="astryx"] [role="grid"]').waitFor({state:'visible'});
    const popupId=await calendar.getAttribute('id');
    await delayedPage.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')==='false',popupId);
    assert.equal(requests,1,'Reopening reuses the single cached module request');
    assert.ok(await calendar.evaluate(el=>el.contains(document.activeElement)),'The loaded Calendar establishes focus on reopening');
    await delayedPage.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
    assert.ok(await date.evaluate(el=>el===document.activeElement),'Loaded Calendar Escape restores the same field');
    assert.deepEqual(delayedErrors,[]);
    console.log(engine+' Calendar deferred loading: announced busy state, cancelled opening without focus theft, one cached request and reopened focus passed.');
  }catch(error){
    await delayedPage.screenshot({path:'test-results/'+prefix+'calendar-loading-failure.png',animations:'disabled'}).catch(()=>{});
    throw error;
  }finally{
    // Await this handler's continuation before removing it: unroute must never
    // race an outstanding route.continue().
    release();await Promise.allSettled(continuations);
    await delayedPage.unroute(chunk,hold);
    await delayedContext.close();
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
  const viewNavigation=main.getByRole('navigation',{name:'Preview view navigation'});
  const scheduleNavigation=main.getByRole('navigation',{name:'Preview schedule views'});
  const activeView=()=>viewNavigation.locator('[aria-pressed=true]');
  const activeSegment=()=>scheduleNavigation.locator('[aria-pressed=true]');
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
  await assertInheritedTransitionSettling(main);
  for(const theme of ['light','dark'])for(const accent of ['blue','graphite','purple','teal','green','rose']){
    await apply(theme,accent);
    await assertIconCatalogue(main,theme+' '+accent);
    assert.equal(await activeView().count(),1);
    assert.equal(await activeView().evaluate(el=>getComputedStyle(el).borderBottomColor),await resolve('accent'));
    assert.equal((await style(activeSegment())).fill,await resolve('selection-fill'));
    assert.equal((await style(activeSegment())).ink,await resolve('accent-ink'));
    if(theme==='light'&&accent==='blue'){
      const preview=main.getByRole('button',{name:'Preview active icons',exact:true});
      await preview.click();
      assert.equal(await preview.getAttribute('aria-pressed'),'true');
      const activeIcons=await assertAstryxIcons(main.locator('[data-icon-catalogue]'),'All active icon variants');
      assert.equal(activeIcons.length,68);
      assert.ok(activeIcons.every(icon=>icon.selected),'Preview marks every icon selected');
      await preview.click();
      assert.equal(await preview.getAttribute('aria-pressed'),'false');
      await assertIconCatalogue(main,'Restored default icon variants');
    }
    await page.mouse.move(0,0);await page.evaluate(()=>document.activeElement?.blur());
    const currentNav=page.locator('.sidebar-links a[aria-current="page"]').first();
    const currentIcon=currentNav.locator('.pmo-icon');
    assert.equal(await currentIcon.getAttribute('data-icon-selected'),'true','Current navigation marks its selected icon');
    const inactive=page.locator('.sidebar-links a:not([aria-current="page"]) .pmo-icon').first();
    assert.equal((await style(inactive)).ink,await resolve('muted'),theme+' '+accent+' inactive navigation is muted');
    const inactiveName=await inactive.getAttribute('data-icon');
    assert.equal(await inactive.locator('svg').getAttribute('data-icon-glyph'),filledIconContract[inactiveName],'Inactive navigation retains its filled silhouette');
    const help=page.locator('.app-topbar .topbar-icon .pmo-icon');
    const bell=page.locator('.app-topbar .notification-shortcut .pmo-icon');
    for(const [control,glyph] of [[help,'question-circle'],[bell,'bell']]){
      const [icon]=await assertAstryxIcons(control.locator('..'),theme+' '+accent+' header utility');
      assert.equal(icon.glyph,glyph,'Header uses lightweight utility artwork');
      assert.equal(icon.purpose,'utility');
      assert.equal(icon.ink,await resolve('muted'),'Header utility uses neutral ink');
      assert.deepEqual([icon.slotWidth,icon.width],[18,16],'Header utility geometry');
    }
    const selectedStyle=await style(currentNav);
    const currentGlyph=currentIcon.locator('svg.astryx-icon[data-icon-renderer="astryx"]');
    assert.equal(await currentGlyph.evaluate(el=>getComputedStyle(el).color),selectedStyle.ink,'Selected icon inherits its current link foreground');
    assert.equal(await currentNav.evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(0, 0, 0, 0)','Selected navigation has no visible border');
    const currentName=await currentIcon.getAttribute('data-icon');
    assert.equal(await currentGlyph.getAttribute('data-icon-glyph'),filledIconContract[currentName],'Current route uses active glyph');
    await currentNav.hover();
    assert.equal(await currentGlyph.evaluate(el=>getComputedStyle(el).color),(await style(currentNav)).ink,'Hovered selection keeps one icon foreground owner');
    await page.mouse.move(0,0);await currentNav.focus();await input.focus();await settleAppearance(page);
    const afterFocus=await style(currentNav);
    assert.equal(await currentNav.getAttribute('aria-current'),'page','Navigation selection survives focus transfer');
    assert.deepEqual([afterFocus.fill,afterFocus.ink],[selectedStyle.fill,selectedStyle.ink],'Current navigation treatment survives focus transfer');
    const a=await style(primary),b=await style(secondary),c=await style(danger);
    assert.equal(a.radius,'6px');assert.equal(a.height,36);assert.equal(b.height,36);
    assert.ok(contrast(a.fill,a.ink)>=4.5,theme+' '+accent+' primary contrast');
    assert.ok(contrast(b.fill,b.ink)>=4.5,theme+' '+accent+' secondary contrast');
    assert.ok(contrast(c.fill,c.ink)>=4.5,theme+' '+accent+' danger contrast');
    for(const key of ['info','success','warning','danger']){
      assert.ok(contrast(await resolve(key+'-ink'),await resolve(key+'-soft'))>=4.5,theme+' '+key+' semantic text contrast');
      const badge=main.locator('[data-feedback-components] .record-state[data-tone="'+key+'"]');
      const notice=main.locator('[data-feedback-components] .pmo-inline-notice[data-tone="'+key+'"]');
      for(const component of [badge,notice]){
        const actual=await style(component);
        assert.equal(actual.fill,await resolve(key+'-soft'));
        assert.equal(actual.ink,await resolve(key+'-ink'));
        assert.equal(actual.border,await resolve(key+'-border'));
        assert.ok(contrast(actual.fill,actual.ink)>=4.5,theme+' '+key+' rendered semantic contrast');
      }
      assert.equal((await style(badge)).radius,'4px');
      assert.equal((await style(notice)).radius,'6px');
    }
    const field=await style(input);assert.ok(contrast(field.border,field.fill)>=3,theme+' field border contrast');
    for(const control of [input,select,date]){const actual=await style(control);assert.equal(actual.radius,'6px','Canonical field radius');assert.ok(actual.height>=36&&actual.height<=38,'Desktop working field uses compact geometry: '+JSON.stringify(actual));}
    const empty=main.locator('[data-feedback-preview] .portal-empty');
    assert.equal(await empty.locator('.empty-state-symbol').count(),1,'One meaningful empty-state icon');
    assert.equal(await empty.locator('.empty-illustration').count(),0,'No decorative empty-state artwork');
    assert.ok(await empty.evaluate(el=>el.getBoundingClientRect().height<220),'Empty state is compact');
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
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3','Closed picker uses outline');
    await date.click();const calendar=main.getByRole('dialog',{name:'Preview planned date'});await readyCalendar(calendar);
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3-fill','Open picker uses filled glyph');
    if(theme==='light'&&accent==='blue')await assertFieldMotion(main,'After lazy Calendar CSS');
    const day=calendar.locator('button[data-date="2026-12-15"][data-selected="selected"]');
    assert.equal(await day.locator('..').getAttribute('aria-selected'),'true');
    const selectedDay=await style(day);assert.equal(selectedDay.fill,await resolve('accent'));assert.equal(selectedDay.ink,await resolve('on-accent'));
    assert.ok(contrast(selectedDay.fill,selectedDay.ink)>=4.5,theme+' '+accent+' selected calendar text contrast');
    assert.equal((await style(date)).outline,'none');
    await page.keyboard.press('ArrowRight');await calendarFocus('2026-12-16');await page.keyboard.press('ArrowLeft');await calendarFocus('2026-12-15');
    const focusedDay=await style(day);assert.equal(focusedDay.outline,'solid');assert.equal(focusedDay.ring,'2px');
    assert.equal(focusedDay.height,selectedDay.height,'Calendar focus does not resize the day');
    await day.hover();assert.equal((await style(day)).fill,await resolve('accent'));assert.equal((await style(day)).ink,await resolve('on-accent'));
    await assertCalendarFits(calendar,theme+' '+accent);
    await calendar.screenshot({path:'test-results/'+prefix+'calendar-'+theme+'-'+accent+'.png',animations:'disabled'});
    await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});assert.equal(await date.getAttribute('aria-expanded'),'false');
    assert.ok(await date.evaluate(el=>el===document.activeElement));
    await prepareReferenceCapture();
    await main.screenshot({path:'test-results/'+prefix+'design-system-'+theme+'-'+accent+'.png',animations:'disabled'});
  }
  await apply('light','blue',true);
  await assertCalendarBehavior(main,date);
  try{
    await page.emulateMedia({reducedMotion:'no-preference'});
    await assertFieldMotion(main,'Normal motion after Calendar load','no-preference');
  }finally{await page.emulateMedia({reducedMotion:'reduce'});}
  await assertFieldMotion(main,'Reduced motion focus changes','reduce',true);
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
  const detailsView=viewNavigation.getByRole('button',{name:'Details',exact:true});
  await detailsView.click();assert.equal(await activeView().textContent(),'Details');
  const listView=scheduleNavigation.getByRole('button',{name:'List',exact:true});
  await listView.focus();await page.keyboard.press('Space');
  assert.equal(await activeSegment().textContent(),'List');
  await listView.hover();assert.equal((await style(listView)).fill,await resolve('selection-strong'));
  await page.mouse.move(0,0);await input.focus();
  assert.equal((await style(listView)).fill,await resolve('selection-fill'));
  assert.equal(await detailsView.evaluate(el=>getComputedStyle(el).borderBottomColor),await resolve('accent'));
  await main.getByRole('button',{name:'Open preview dialog'}).click();const dialog=page.getByRole('dialog',{name:'Preview dialog'});await dialog.waitFor();
  await dialog.getByRole('combobox',{name:'Dialog method'}).click();await page.keyboard.press('Escape');assert.ok(await dialog.isVisible());await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.ok(await main.getByRole('button',{name:'Open preview dialog'}).evaluate(el=>el===document.activeElement));
  for(const width of [768,390,320])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:844});await apply(theme,'blue');
    await assertIconCatalogue(main,width+'px '+theme);
    for(const control of [primary,input,select,date,activeView(),activeSegment()])assert.ok((await style(control)).height>=44,'Narrow viewport retains 44px target');
    await date.scrollIntoViewIfNeeded();
    await date.evaluate(el=>{const r=el.getBoundingClientRect();window.scrollBy(0,r.bottom-innerHeight+28);});
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3','Closed picker uses outline');
    await date.click();const calendar=main.getByRole('dialog',{name:'Preview planned date'});await readyCalendar(calendar);
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3-fill','Open picker uses filled glyph');
    await assertCalendarFits(calendar,width+'px '+theme);
    await page.screenshot({path:'test-results/'+prefix+'calendar-'+width+'-'+theme+'.png',animations:'disabled'});
    await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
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
  const feedback=main.locator('[data-feedback-components]');
  assert.equal(await feedback.locator('.pmo-skeleton > span').count(),3,'Skeleton uses three decorative placeholders');
  assert.equal(await feedback.locator('.pmo-skeleton').getAttribute('aria-hidden'),'true');
  assert.equal(await feedback.locator('.pmo-loading-label').getAttribute('role'),null,'Static demonstration is not a live loading announcement');
  assert.equal(await feedback.locator('.pmo-loading-spinner').evaluate(el=>getComputedStyle(el).animationName),'none','Reduced motion stops spinner animation');
  const filterChip=feedback.getByRole('button',{name:'Remove Status filter'});
  assert.equal((await style(filterChip)).radius,'6px','Filter uses the shared control radius');
  await filterChip.focus();await page.keyboard.press('Enter');
  assert.ok(await feedback.getByRole('status').filter({hasText:'3 of 3 example records'}).evaluate(el=>el===document.activeElement),'Filter removal focuses result count');
  await feedback.getByRole('button',{name:'Restore example filter'}).click();await filterChip.waitFor();
  await feedback.getByRole('button',{name:'Clear filters',exact:true}).click();await filterChip.waitFor({state:'hidden'});
  await feedback.getByRole('button',{name:'Restore example filter'}).click();
  const choice=main.getByRole('radio',{name:'Epic-based',exact:true});
  await choice.focus();await page.keyboard.press('Space');
  assert.ok(await choice.isChecked(),'Planning card radio remains keyboard operable');
  const choiceCard=choice.locator('xpath=ancestor::label');
  assert.equal(await choiceCard.getAttribute('data-selected'),'true');
  await page.mouse.move(0,0);await input.focus();
  assert.equal((await style(choiceCard)).fill,await resolve('selection-fill'),'Selected planning card retains its independent visual state');
  await main.getByRole('radio',{name:'Sprint-based',exact:true}).check();
  const toastTrigger=feedback.getByRole('button',{name:'Preview toast'});
  await toastTrigger.click();
  const toast=feedback.locator('.pmo-toast');
  await toast.getByRole('status').getByText('Preview saved. No project data was changed.').waitFor();
  await toast.screenshot({path:'test-results/'+prefix+'design-system-toast.png',animations:'disabled'});
  await toast.getByRole('button',{name:'Dismiss message'}).click();
  await toast.waitFor({state:'hidden'});
  assert.ok(await toastTrigger.evaluate(el=>el===document.activeElement),'Toast dismissal restores the preview trigger');
  const tooltipTrigger=feedback.getByRole('button',{name:'Preview tooltip'});
  const tooltip=feedback.getByRole('tooltip');
  await page.mouse.move(0,0);await tooltipTrigger.focus();await tooltip.waitFor();
  assert.equal(await tooltipTrigger.getAttribute('aria-describedby'),await tooltip.getAttribute('id'));
  assert.ok(await tooltip.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;}),'Tooltip remains inside viewport');
  await page.screenshot({path:'test-results/'+prefix+'design-system-tooltip.png',animations:'disabled'});
  await page.keyboard.press('Escape');await tooltip.waitFor({state:'hidden'});
  assert.ok(await tooltipTrigger.evaluate(el=>el===document.activeElement),'Tooltip Escape retains trigger focus');
  await input.focus();await page.mouse.move(0,0);
  await tooltipTrigger.hover();await tooltip.waitFor();
  await tooltip.hover();assert.ok(await tooltip.isVisible(),'Tooltip remains hoverable');
  await page.mouse.move(0,0);await tooltip.waitFor({state:'hidden'});
  await feedback.screenshot({path:'test-results/'+prefix+'design-system-feedback.png',animations:'disabled'});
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
  // Deliberate 200% text-only resizing of the synthetic reference. This is
  // distinct from native browser zoom (release-zoom.mjs) and the viewport check.
  const textTokens=['page','display','metric','section','subsection','body','label','caption','kicker','button'].map(role=>'--pmo-type-'+role);
  const savedTextTokens=await main.evaluate((root,tokens)=>tokens.map(key=>({key,value:root.style.getPropertyValue(key),priority:root.style.getPropertyPriority(key),computed:getComputedStyle(root).getPropertyValue(key)})),textTokens);
  const sizingControls=[primary,input,select,date];
  const normalFonts=await Promise.all(sizingControls.map(control=>control.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))));
  try{
    for(const token of savedTextTokens)assert.ok(Number.isFinite(parseFloat(token.computed)),token.key+' has a measurable text size');
    await main.evaluate((root,tokens)=>{for(const token of tokens)root.style.setProperty(token.key,parseFloat(token.computed)*2+'px');},savedTextTokens);
    await toggle.evaluate((el,label)=>{el.textContent=label;},longActionLabel);
    const scaledAction=main.getByRole('button',{name:longActionLabel,exact:true});
    for(const theme of ['light','dark']){
      await apply(theme,'blue');
      for(let i=0;i<sizingControls.length;i++){
        const actual=await sizingControls[i].evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
        assert.ok(Math.abs(actual-normalFonts[i]*2)<.1,'Reference control text actually doubles, '+i+' '+theme+': '+actual);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'200% text-only resize preserves page reflow '+theme);
      for(const control of [primary,scaledAction,select,date]){
        assert.ok(await control.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'200% text-only resize keeps control labels unclipped '+theme);
      }
      assert.ok(await input.evaluate(el=>el.scrollHeight<=el.clientHeight+1),'200% input text retains vertical room; native horizontal text scrolling remains available');
      for(const control of [scaledAction,input,select,date]){
        await control.scrollIntoViewIfNeeded();await control.focus();
        await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
        const focus=await control.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return{active:el===document.activeElement,visible:el.matches(':focus-visible'),outline:s.outlineStyle,width:parseFloat(s.outlineWidth),left:r.left,right:r.right,top:r.top,bottom:r.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight};});
        assert.ok(focus.active&&focus.visible,'200% text control remains reachable by real Tab traversal');
        assert.ok(focus.outline!=='none'&&focus.width>=1,'200% text control retains a visible keyboard indicator');
        assert.ok(focus.left>=-1&&focus.top>=-1&&focus.right<=focus.viewportWidth+1&&focus.bottom<=focus.viewportHeight+1,'Focused enlarged control is not clipped by the viewport: '+JSON.stringify(focus));
      }
      await main.locator('.design-field-grid').first().screenshot({path:'test-results/'+prefix+'design-system-text-200-'+theme+'-controls.png',animations:'disabled'});
      await scaledAction.scrollIntoViewIfNeeded();await scaledAction.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
      await page.screenshot({path:'test-results/'+prefix+'design-system-text-200-'+theme+'-focus.png',animations:'disabled'});
    }
    await scaledAction.evaluate((el,label)=>{el.textContent=label;},originalActionLabel);
  }finally{
    await main.evaluate((root,tokens)=>{for(const token of tokens){if(token.value)root.style.setProperty(token.key,token.value,token.priority);else root.style.removeProperty(token.key);}},savedTextTokens);
  }
  for(let i=0;i<sizingControls.length;i++)assert.ok(Math.abs(await sizingControls[i].evaluate(el=>parseFloat(getComputedStyle(el).fontSize))-normalFonts[i])<.1,'Original text metrics restored');
  await apply('light','blue');
  if(engine==='chromium'){
    await page.emulateMedia({forcedColors:'active'});
    assert.ok(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches),'Forced-colors emulation must be active');
    await assertIconCatalogue(main,'Forced colors');
    await input.focus();
    assert.equal((await style(input)).outline,'solid');assert.equal((await style(input)).ring,'1px');
    await page.keyboard.press('Tab');await primary.focus();
    assert.equal((await style(primary)).ring,'2px');
    await page.screenshot({path:'test-results/design-system-forced-colors.png',animations:'disabled'});
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3','Closed picker uses outline');
    await date.click();const calendar=main.getByRole('dialog',{name:'Preview planned date'});await readyCalendar(calendar);
    assert.equal(await date.locator('svg').getAttribute('data-icon-glyph'),'calendar3-fill','Open picker uses filled glyph');
    await page.keyboard.press('ArrowRight');await calendarFocus('2026-12-16');
    const forcedDay=calendar.locator('button[data-date="2026-12-16"]');
    assert.equal((await style(forcedDay)).outline,'solid');assert.equal((await style(forcedDay)).ring,'2px');
    await assertCalendarFits(calendar,'Forced colors');
    await calendar.screenshot({path:'test-results/calendar-forced-colors.png',animations:'disabled'});
    await page.keyboard.press('Escape');await calendar.waitFor({state:'hidden'});
    await page.emulateMedia({forcedColors:'none'});
  }
  await apply(initial.theme,initial.accent,true);
  await assertFieldMotion(main,'Final restored appearance');
  assert.deepEqual(errors,[]);
  await assertDeferredCalendarCancellation();
  console.log(engine+' UI reference: all canonical Bootstrap icons through Astryx before Projects and throughout twelve accent/theme pairs, purpose-specific slots and artwork sizes, accessible icon-only actions, control geometry and focus, keyboard skip navigation, selection, native keyboard controls, disabled/read-only fields, validity, long content, modal trapping, actual Astryx Calendar constraints/ISO selection/keyboard/dynamic bounds/clear/today, viewport-safe popup, tablet/mobile/narrow reflow and system mode passed.');
}catch(error){await page.screenshot({path:'test-results/'+prefix+'design-system-failure.png',fullPage:true,animations:'disabled'}).catch(()=>{});throw error;}finally{await browser.close();}
