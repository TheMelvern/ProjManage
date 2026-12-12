import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium, firefox, webkit } from 'playwright';
const require=createRequire(import.meta.url);
const axePath=require.resolve('axe-core/axe.min.js');
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const output='test-results/route-compliance';
await mkdir(output,{recursive:true});
const findings=[], captures=[], surfaceCoverage=[];
const engines={chromium,firefox,webkit};
const publicRoutes=['/login','/signup','/forgot-password','/resend-verification','/verify-email','/accept-invitation','/reset-password'];
const routes=['/workplace','/my-work','/portfolio','/projects','/projects/new','/raid','/timesheets','/reports','/leave','/leave/team','/claims','/people/setup','/admin/parameters','/admin/users','/admin/audit','/admin/design-system','/notifications','/demo','/projects/approvals','/raid/approvals','/timesheets/approvals','/reports/approvals','/leave/approvals','/claims/approvals','/admin/users/approvals','/admin/parameters/approvals','/admin/audit/approvals','/people/setup/approvals'];
const accents=['blue','graphite','purple','teal','green','rose'];
const selected=process.env.PMO_TEST_BROWSER ? [process.env.PMO_TEST_BROWSER] : Object.keys(engines);

// The route matrix must be independently executable after a failed lifecycle.
// Only create missing fixtures through real maker/checker APIs in disposable CI.
const apiBase=process.env.PMO_TEST_API_URL||'http://127.0.0.1:3000/api';
async function request(path,token,method='GET',body){
  const response=await fetch(apiBase+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.ok(response.ok,method+' '+path+' failed '+response.status);
  return (await response.json()).data;
}
async function ensurePlanningFixtures(page){
  const maker=await page.evaluate(()=>localStorage.getItem('access_token'));
  assert.ok(maker,'Missing authenticated fixture maker');
  const existing=await request('/projects',maker);
  const missing=['Browser Agile Charter','Browser hybrid workflow'].filter(name=>!existing.some(p=>p.name===name));
  if(!missing.length)return;
  assert.equal(process.env.NODE_ENV,'test','Fixture creation must run in isolated CI');
  const checker=(await request('/auth/login',null,'POST',{email:'checker@pmo.test',password:'checker-test-password-123'})).accessToken;
  const story=(title,points,sprintNumber,plannedHours)=>({id:randomUUID(),title,description:'Route coverage fixture',itemType:'STORY',priority:'MEDIUM',parentId:null,storyPoints:points,sprintNumber,...(plannedHours==null?{}:{plannedHours})});
  for(const name of missing){
    const sprint=name==='Browser Agile Charter';
    const setup=sprint?{team:[],timeline:[],backlog:[story('Verify an email address',3,1),story('Future release',5,null)],sprints:[{number:1,name:'Sprint 1',startDate:null,endDate:null}]}:{team:[],timeline:[{title:'Release commitment',start:'2026-12-10',end:'2026-12-10'}],backlog:[story('Configured story',null,null,3.25)],sprints:[],workflowConfig:{workTypes:['EPIC','STORY','TASK','MILESTONE'],statusLabels:{TODO:'Prepared',IN_PROGRESS:'Building',BLOCKED:'Waiting',DONE:'Accepted'},estimateMode:'HOURS',views:['backlog','board','queue']}};
    const review=await request('/reviews/operations',maker,'POST',{kind:'PROJECT_CREATE',values:{name,deliveryMethod:sprint?'KANBAN':'HYBRID',planningApproach:sprint?'SPRINT':'FLOW'},summary:'Independent route fixture '+name,setup});
    const approved=await request('/reviews/'+review.id+'/decision',checker,'POST',{decision:'APPROVED'});
    assert.equal(approved.status,'APPROVED');
  }
}

const slug=s=>s.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'');
const issues=(scope,detail)=>{const finding={scope,...detail};findings.push(finding);console.error(JSON.stringify(finding));};
async function appearance(page,theme,accent){
  await page.evaluate(({theme,accent})=>{const el=document.documentElement;el.dataset.theme=theme;el.dataset.accent=accent;el.style.colorScheme=theme==='system'?'light dark':theme;},{theme,accent});
  // Wait for actual computed colours and paints, not merely attribute mutation.
  // CSS transitions/React profile hydration must finish before axe reads pixels.
  await page.waitForFunction(({theme,accent})=>{
    const root=document.documentElement,style=getComputedStyle(root);
    return root.dataset.theme===theme && root.dataset.accent===accent &&
      getComputedStyle(document.body).color===style.color;
  },{theme,accent},{timeout:10000});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await page.waitForTimeout(260);
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme,'Appearance changed unexpectedly during settling');
  assert.equal(await page.locator('html').getAttribute('data-accent'),accent,'Accent changed unexpectedly during settling');
}
async function shot(page,name){
  const file=output+'/'+slug(name)+'.png';
  await page.screenshot({path:file,animations:'disabled',caret:'hide'});
  captures.push(file);
}
async function open(page,path,authenticated=true){
  // Start exactly one document per route. A hash change immediately followed by a
  // reload cancels the first mount's authenticated requests (especially in WebKit).
  // Preserve real CORS enforcement and verify the new mount's authenticated profile.
  await page.waitForLoadState('networkidle',{timeout:20000});
  await page.goto('about:blank',{waitUntil:'load'});
  if(authenticated){
    const [profile]=await Promise.all([
      page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/profile')&&response.request().method()==='GET',{timeout:20000}),
      page.goto(frontend+'/#'+path,{waitUntil:'domcontentloaded'})
    ]);
    // Firefox exposes a successful conditional GET as HTTP 304 even though
    // the application receives the validated cached representation.
    const headers=await profile.request().allHeaders();
    assert.ok(/^Bearer\s+\S+$/.test(headers.authorization||''),'Profile request was not authenticated');
    assert.ok(profile.ok()||profile.status()===304,'Authenticated profile API failed: '+profile.status());
  }else await page.goto(frontend+'/#'+path,{waitUntil:'domcontentloaded'});
  await page.waitForLoadState('networkidle',{timeout:20000});
  await page.locator('main').first().waitFor({state:'visible',timeout:15000});
  if(authenticated){
    await page.locator('.app-content').waitFor({state:'visible'});
    await page.waitForFunction(()=>!document.querySelector('.permission-explainer')&&!Array.from(document.querySelectorAll('main [role=status]')).some(el=>/^Loading\b/.test(el.textContent?.trim()||'')),{},{timeout:12000});
  }
  assert.equal(new URL(page.url()).hash,'#'+path,'Unexpected route or selected-project redirect');
  await page.evaluate(()=>document.fonts.ready);
}
async function audit(page,scope,{axe=true,capture=true}={}){
  const viewport=await page.evaluate(()=>({width:innerWidth,documentWidth:document.documentElement.scrollWidth,main:document.querySelectorAll('main').length,overflow:[...document.querySelectorAll('main, main *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&!el.closest('.table-wrap,.scroll,.table-scroll,.timeline-scroll,.agile-scroll,.capacity-scroll,.delivery-scroll');}).slice(0,12).map(el=>({tag:el.tagName,className:String(el.className),right:Math.round(el.getBoundingClientRect().right)}))}));
  if(viewport.documentWidth>viewport.width+1) issues(scope,{rule:'page-overflow',...viewport});
  if(viewport.main!==1) issues(scope,{rule:'main-landmark-count',count:viewport.main});
  if(axe){
    if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({path:axePath});
    const violations=await page.evaluate(async()=>{
      const {violations}=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
      return violations.map(v=>({rule:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
    });
    for(const v of violations)issues(scope,v);
  }
  // Check the actual repaired card owners wherever each populated surface is
  // visible. Keep measured coverage in the report instead of inferring it from
  // an optional selector or a successful screenshot command.
  const surfaces=await page.evaluate(()=>{
    const selectors=['.premium-add-bar','.hub .information > div','.hub .work-row',
      '.app-content .item-form','.agile-flow-column','.sprint-group',
      '.user-access-dialog .user-access-details','.user-directory-page #users-directory .scroll',
      '.availability .absence-list article'].map(selector=>[selector,'12px']);
    selectors.push(['.audit-screen .action','4px']);
    return selectors.map(([selector,expected])=>{
      const radii=[...document.querySelectorAll(selector)].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;}).map(el=>{
        const s=getComputedStyle(el);return [s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius];
      });
      return {selector,expected,count:radii.length,unexpected:radii.filter(corners=>corners.some(value=>value!==expected))};
    }).filter(row=>row.count>0);
  });
  for(const surface of surfaces){
    surfaceCoverage.push({scope,selector:surface.selector,count:surface.count,expected:surface.expected});
    if(surface.unexpected.length)issues(scope,{rule:'surface-radius',...surface});
  }
  const tableFindings=await page.evaluate(()=>{
    const findings=[];
    for(const table of document.querySelectorAll('table.pmo-data-table')){
      if(!table.getBoundingClientRect().width)continue;
      if(getComputedStyle(table).fontVariantNumeric!=='tabular-nums')findings.push({rule:'data-table-numerals',message:'Shared table dates, times and numeric values require tabular numerals independently of alignment'});
      const region=table.closest('.pmo-table-region'),header=table.querySelector('thead th');
      if(!region||region.tabIndex!==0||region.getAttribute('role')!=='region'||!region.getAttribute('aria-label'))findings.push({rule:'data-table-scroll-region',message:'Shared tables require a named keyboard reachable local scroll region'});
      if(!header||!header.hasAttribute('scope'))findings.push({rule:'data-table-heading',message:'Shared tables require a scoped column heading'});
      if(header&&header.getBoundingClientRect().width>1&&getComputedStyle(header).textTransform==='uppercase')findings.push({rule:'data-table-heading-case',message:'Ordinary column headings must not be transformed to uppercase'});
      for(const cell of table.querySelectorAll('.pmo-data-numeric'))if(getComputedStyle(cell).fontVariantNumeric!=='tabular-nums')findings.push({rule:'data-table-numeric',message:'Numeric columns use tabular numerals'});
    }
    for(const metric of document.querySelectorAll('.pmo-metric')){
      if(!metric.getBoundingClientRect().width)continue;
      const value=metric.querySelector(':scope > strong');
      if(value&&getComputedStyle(value).fontVariantNumeric!=='tabular-nums')findings.push({rule:'metric-numeric',message:'Shared metric values use tabular numerals'});
      if(metric.matches('button')&&(!metric.hasAttribute('aria-pressed')||metric.getBoundingClientRect().height<44))findings.push({rule:'metric-filter',message:'Interactive metrics retain selection semantics and usable hit targets'});
    }
    return findings;
  });
  for(const finding of tableFindings)issues(scope,finding);
  if(capture)await shot(page,scope);
}

async function readyCalendar(page,calendar){
  await calendar.locator('.astryx-calendar[data-pmo-calendar="astryx"] [role="grid"]').waitFor({state:'visible'});
  const id=await calendar.getAttribute('id');
  await page.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')==='false',id);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const geometry=await calendar.evaluate(el=>{const r=el.getBoundingClientRect();return {
    open:el.matches(':popover-open'),focused:el.contains(document.activeElement),
    left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,
    clientWidth:el.clientWidth,scrollWidth:el.scrollWidth
  };});
  assert.ok(geometry.open&&geometry.focused,'Loaded Astryx calendar enters the top layer and receives focus');
  assert.ok(geometry.left>=-1&&geometry.top>=-1&&geometry.right<=geometry.width+1&&geometry.bottom<=geometry.height+1,
    'Calendar stays inside the real dialog viewport: '+JSON.stringify(geometry));
  assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,'Calendar must not clip horizontally');
}
async function openCalendar(page,scope,label){
  await scope.getByRole('button',{name:label,exact:true}).click();
  const calendar=scope.getByRole('dialog',{name:label,exact:true});await readyCalendar(page,calendar);return calendar;
}
async function calendarDay(calendar,iso){
  for(let attempt=0;attempt<36;attempt++){
    const day=calendar.locator('button[data-date="'+iso+'"]');
    if(await day.count())return day;
    const current=await calendar.locator('button[data-date]').first().getAttribute('data-date');
    assert.ok(current,'Calendar must expose ISO days');
    await calendar.getByRole('button',{name:iso.slice(0,7)>current.slice(0,7)?'Next month':'Previous month',exact:true}).click();
  }
  assert.fail('Calendar did not reach '+iso);
}
async function selectCalendarDate(page,scope,label,iso){
  const calendar=await openCalendar(page,scope,label),day=await calendarDay(calendar,iso);
  assert.notEqual(await day.getAttribute('aria-disabled'),'true','Fixture date must remain allowed: '+iso);
  await day.click();await calendar.waitFor({state:'hidden'});
}
async function assertTeamCalendar(page,size){
  const month=page.locator('.calendar-scroll.month-grid');
  const agenda=page.locator('.calendar-agenda');
  await agenda.waitFor({state:'visible'});
  if(size==='mobile'){
    assert.equal(await month.isVisible(),false,'Mobile Team Calendar retains its readable agenda layout');return;
  }
  await page.getByRole('region',{name:'Monthly team leave calendar',exact:true}).waitFor();
  assert.equal(await month.getAttribute('tabindex'),'0','Read-only month remains keyboard scrollable');
  assert.equal(await month.getByRole('columnheader').count(),7);
  assert.match((await month.getByRole('columnheader').first().textContent()).trim(),/^Mon/i,'Team month starts on Monday');
  assert.equal(await month.locator('.pmo-calendar-week').count(),6);
  const dates=await month.evaluate(el=>[...el.querySelectorAll('.pmo-calendar-cell[role="cell"]')].map(cell=>({
    iso:cell.dataset.date,label:cell.querySelector('time')?.getAttribute('aria-label'),dateTime:cell.querySelector('time')?.getAttribute('datetime'),
    buttons:cell.querySelectorAll('button').length
  })));
  assert.equal(dates.length,42);
  for(let index=0;index<dates.length;index++){
    const day=dates[index];assert.match(day.iso,/^\d{4}-\d{2}-\d{2}$/);assert.equal(day.dateTime,day.iso);
    assert.ok(day.label&&day.label.length>10,'Read-only dates have full accessible labels');assert.equal(day.buttons,0,'Event month dates are not selection controls');
    if(index)assert.equal(Date.parse(day.iso)-Date.parse(dates[index-1].iso),86400000,'Month grid dates are contiguous');
  }
  assert.equal(new Date(dates[0].iso+'T12:00:00Z').getUTCDay(),1);
  const title=page.locator('.pmo-calendar-title'),initial=await title.textContent();
  assert.equal(await title.getAttribute('aria-live'),'polite','Month navigation announces its heading');
  await page.getByRole('button',{name:'Next month',exact:true}).click();
  assert.notEqual(await title.textContent(),initial,'Next month updates the shared month state');
  await page.getByRole('button',{name:'Previous month',exact:true}).click();
  assert.equal(await title.textContent(),initial,'Previous month restores the visible month and summaries');
}
async function assertAuditDates(page){
  await selectCalendarDate(page,page,'From','2026-12-10');
  let calendar=await openCalendar(page,page,'To');await calendarDay(calendar,'2026-12-10');
  assert.equal(await calendar.locator('button[data-date="2026-12-09"]').getAttribute('aria-disabled'),'true','Audit To uses From as its inclusive minimum');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-10"]').getAttribute('aria-disabled'),'true');
  await calendar.locator('button[data-date="2026-12-20"]').click();await calendar.waitFor({state:'hidden'});
  calendar=await openCalendar(page,page,'From');
  assert.equal(await calendar.locator('button[data-date="2026-12-21"]').getAttribute('aria-disabled'),'true','Audit From uses To as its inclusive maximum');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-20"]').getAttribute('aria-disabled'),'true');
  await calendar.getByRole('button',{name:'Clear',exact:true}).click();await calendar.waitFor({state:'hidden'});
  calendar=await openCalendar(page,page,'To');
  assert.notEqual(await calendar.locator('button[data-date="2026-12-09"]').getAttribute('aria-disabled'),'true','Clearing From removes its reciprocal constraint');
  await calendar.getByRole('button',{name:'Clear',exact:true}).click();await calendar.waitFor({state:'hidden'});
}


async function assertReleaseLayout(page,path,width){
  if(path==='/my-work'){
    const badges=await page.locator('.personal-list a .record-state').evaluateAll(elements=>elements.map(el=>{
      const row=el.closest('a'),title=row.querySelector('strong'),r=el.getBoundingClientRect(),t=title?.getBoundingClientRect();
      const range=document.createRange();range.selectNodeContents(el);
      return {text:el.textContent?.trim(),lines:[...range.getClientRects()].filter(r=>r.width>0).length,left:r.left,right:r.right,titleRight:t?.right,viewport:innerWidth};
    }));
    assert.ok(badges.length,'Populated personal requests are required for badge acceptance');
    for(const badge of badges){
      if(badge.text==='Approved')assert.equal(badge.lines,1,'Approved must not split mid-word: '+JSON.stringify(badge));
      assert.ok(badge.right<=badge.viewport+1&&badge.left>=(badge.titleRight||0)-1,'Request title and state must not overlap or overflow');
    }
  }
  if(path==='/raid'&&width<=600){
    const label=await page.locator('.selector.filter-toolbar > label').boundingBox();
    const field=await page.locator('.selector.filter-toolbar > .smart-select').boundingBox();
    assert.ok(label&&field,'Actual project filter fixture required');
    assert.ok(label.height<40&&field.y-label.y-label.height<=16,'Standalone filter caption must not create a blank vertical block: '+JSON.stringify({label,field}));
    assert.ok(Math.abs(label.x-field.x)<=1,'Stacked caption and project field share their start edge');
    assert.ok(field.height>=44,'Project field retains its mobile target');
  }
  if(path==='/admin/users'){
    const controls=await page.locator('#users-directory .directory-row-actions button,#users-directory .directory-refresh').evaluateAll(elements=>elements.filter(el=>!el.disabled).map(el=>{
      const r=el.getBoundingClientRect();return {label:el.getAttribute('aria-label'),width:r.width,height:r.height};
    }));
    assert.ok(controls.length,'Populated user directory controls are required');
    for(const control of controls)assert.ok(control.width>=(width<=900?44:32)&&control.height>=(width<=900?44:32),'Directory action target: '+JSON.stringify(control));
    const value=page.locator('#users-directory .directory-controls .smart-value');
    assert.equal(await value.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'Default status filter text must be fully visible');
  }
  if(path==='/admin/audit'&&width<=600){
    const toolbar=await page.locator('.controls.filter-toolbar').boundingBox();
    const search=await page.locator('.controls.filter-toolbar .search-field-shell').boundingBox();
    assert.ok(toolbar&&search&&Math.abs(search.width-toolbar.width)<=1,'Audit search occupies the complete narrow toolbar row');
  }
  if(path==='/projects/new'){
    const card=await page.locator('.project-composer').evaluate(el=>({shadow:getComputedStyle(el).boxShadow,radius:getComputedStyle(el).borderTopLeftRadius}));
    assert.deepEqual(card,{shadow:'none',radius:'12px'},'In-page project form uses the shared panel, not floating elevation');
  }
}

async function checkRaidCategories(page,scope,width){
  const group=page.getByRole('group',{name:'RAID category',exact:true});
  await group.waitFor();
  const buttons=group.getByRole('button');
  const labels=['Risks','Issues','Decisions','Actions'];
  assert.equal(await buttons.count(),labels.length,'The actual register exposes four categories');
  const counts=await buttons.locator(':scope > span').allTextContents();
  assert.equal(counts.length,labels.length,'Every category retains its record count');
  const geometry=await buttons.evaluateAll(elements=>elements.map(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return {label:el.textContent.trim(),radius:s.borderTopLeftRadius,width:r.width,height:r.height,canonical:el.classList.contains('portal-action')};
  }));
  for(const control of geometry){
    assert.equal(control.canonical,true,'RAID categories use the shared action owner');
    assert.equal(control.radius,'6px','RAID category radius follows the action contract');
    assert.ok(control.width>=(width<=900?44:36)&&control.height>=(width<=900?44:36),'RAID category target: '+JSON.stringify(control));
  }
  try{
    for(let i=0;i<labels.length;i++){
      await buttons.nth(i).click();
      await page.getByText(labels[i]+' register',{exact:true}).waitFor();
      assert.equal(await group.locator('button[aria-pressed=true]').count(),1,'Only one RAID category is selected');
      assert.equal(await buttons.nth(i).getAttribute('aria-pressed'),'true','Selected category matches its register heading');
      assert.deepEqual(await buttons.locator(':scope > span').allTextContents(),counts,'Category switching must not change record counts');
    }
    await buttons.nth(0).click();
    await page.getByText('Risks register',{exact:true}).waitFor();
    await group.scrollIntoViewIfNeeded();
    // One real screenshot contains distinct selected, hovered and keyboard-focused actions.
    await buttons.nth(0).focus();
    await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    assert.equal(await buttons.nth(2).evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Keyboard navigation reaches the Decisions category with visible focus');
    await buttons.nth(1).hover();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const states=await buttons.evaluateAll(elements=>{
      const token=(el,name)=>{
        const probe=document.createElement('span');el.appendChild(probe);probe.style.color='var('+name+')';
        const value=getComputedStyle(probe).color;probe.remove();return value;
      };
      return elements.map(el=>({
        pressed:el.getAttribute('aria-pressed'),hovered:el.matches(':hover'),focused:el===document.activeElement,
        fill:getComputedStyle(el).backgroundColor,selection:token(el,'--pmo-selection-fill'),hover:token(el,'--pmo-hover-fill'),
        outline:getComputedStyle(el).outlineStyle,ring:getComputedStyle(el).outlineWidth
      }));
    });
    assert.equal(states[0].pressed,'true');assert.equal(states[0].fill,states[0].selection,'Selected category retains the shared selection surface');
    assert.equal(states[1].pressed,'false');assert.equal(states[1].hovered,true);
    assert.equal(states[1].fill,states[1].hover,'Unselected category uses the shared hover surface');
    assert.equal(states[2].focused,true);assert.deepEqual([states[2].outline,states[2].ring],['solid','2px'],'Keyboard category focus retains the system ring');
    assert.deepEqual(await buttons.locator(':scope > span').allTextContents(),counts,'Hover and focus must not alter counts');
    await audit(page,scope+' categories-selected-hover-focus');
  }finally{
    await buttons.nth(0).click();
    await page.getByText('Risks register',{exact:true}).waitFor();
    assert.equal(await group.locator('button[aria-pressed=true]').count(),1);
    assert.equal(await buttons.nth(0).getAttribute('aria-pressed'),'true','The read-only interaction check restores Risks');
    await buttons.nth(0).evaluate(el=>el.blur());
    await page.mouse.move(0,0);
    await page.evaluate(()=>window.scrollTo(0,0));
  }
}

async function checkNativeMemberPickers(page,name){
  // Exercise the popup in the selected native engine without submitting a charter.
  // Restore existing private browser drafts after all six disposable selection cases.
  const savedDrafts=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('pmo:project-draft:')));
  try{
    for(const width of [1440,390,320])for(const theme of ['light','dark']){
      const scope=name+' member popup '+theme+' '+width;
      await check(scope,async()=>{
        await page.evaluate(()=>{for(const key of Object.keys(sessionStorage))if(key.startsWith('pmo:project-draft:'))sessionStorage.removeItem(key);});
        await page.setViewportSize({width,height:width===1440?900:844});
        await open(page,'/projects/new');await appearance(page,theme,'blue');
        const trigger=page.getByRole('button',{name:'Add or manage project members',exact:true});
        const memberGlyph=trigger.locator('svg[data-icon-family="bootstrap"][data-icon-glyph]');
        const iconGeometry=async locator=>locator.evaluate(el=>{
          const wrapper=el.closest('.pmo-icon'),slot=wrapper.getBoundingClientRect(),glyph=el.getBoundingClientRect();
          return [wrapper.getAttribute('data-icon-purpose'),slot.width,slot.height,glyph.width,glyph.height];
        });
        assert.deepEqual(await iconGeometry(memberGlyph),['action',16,16,16,16],'Member trigger uses shared action slot and artwork geometry');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Closed native member picker uses its official outline glyph');
        await trigger.click();
        const popup=page.getByRole('dialog',{name:'Add project members',exact:true});
        await popup.waitFor({state:'visible'});
        const search=popup.getByLabel('Find team members',{exact:true});
        await search.waitFor({state:'visible'});
        await page.waitForFunction(()=>document.querySelector('.member-picker-body')?.matches(':popover-open'));
        assert.equal(await trigger.getAttribute('aria-haspopup'),'dialog');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus-fill','Expanded native member picker uses its official filled counterpart');
        assert.deepEqual(await iconGeometry(memberGlyph),['action',16,16,16,16],'Expanded artwork keeps the same action geometry');
        assert.equal(await trigger.getAttribute('aria-controls'),await popup.getAttribute('id'),'Member trigger names its actual popup');
        assert.equal(await search.evaluate(el=>el===document.activeElement),true,'Opening the member popup focuses its search field');
        const assertBounds=async()=>{
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const geometry=await popup.evaluate(el=>{
            const r=el.getBoundingClientRect(),v=window.visualViewport;
            return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
              viewportLeft:v?.offsetLeft||0,viewportTop:v?.offsetTop||0,
              viewportWidth:v?.width||innerWidth,viewportHeight:v?.height||innerHeight,
              clientWidth:el.clientWidth,scrollWidth:el.scrollWidth,
              position:getComputedStyle(el).position,open:el.matches(':popover-open')};
          });
          assert.equal(geometry.open,true,'Member picker uses the native top layer');
          assert.equal(geometry.position,'fixed');
          assert.ok(geometry.left>=geometry.viewportLeft-1&&geometry.top>=geometry.viewportTop-1&&
            geometry.right<=geometry.viewportLeft+geometry.viewportWidth+1&&
            geometry.bottom<=geometry.viewportTop+geometry.viewportHeight+1,
            'Member popup fits the visual viewport: '+JSON.stringify(geometry));
          assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,'Member popup has no horizontal clipping');
        };
        await assertBounds();
        const minimumTarget=(width<=900||await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))?44:32;
        const triggerHit=await trigger.boundingBox();
        assert.ok(triggerHit&&triggerHit.width>=minimumTarget&&triggerHit.height>=minimumTarget,'Member trigger supplies the independent '+minimumTarget+'px target');
        const row=popup.locator('.plan-member').filter({has:page.locator('input[type="checkbox"]:not(:checked):not(:disabled)')}).first();
        await row.waitFor({state:'visible'});
        const member=(await row.locator('.member-option-copy strong').textContent()).trim();
        assert.ok(member,'The native popup has an actual selectable workspace member');
        await row.getByRole('checkbox').check();
        const role=popup.getByRole('textbox',{name:'Project role for '+member,exact:true});
        const roleIcon=popup.locator('.plan-role-control .pmo-icon[data-icon="person_add"] svg').first();
        assert.deepEqual(await iconGeometry(roleIcon),['utility',18,18,16,16],'Member role retains its utility slot and canonical artwork');
        await role.fill('Native popup fixture');
        assert.equal(await role.evaluate(el=>el===document.activeElement),true,'Project role field receives focus');
        const focus=await role.evaluate(el=>{
          const style=getComputedStyle(el.closest('[data-field-focus]'));
          return [style.outlineStyle,style.outlineWidth];
        });
        assert.deepEqual(focus,['solid','1px'],'Focused member role retains its shared field focus ring');
        await assertBounds();await audit(page,scope);
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true,'Member popup Escape restores its trigger');
        assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Escape restores the native trigger outline');
        const remove=page.getByRole('button',{name:'Remove '+member+' from project team',exact:true});
        await remove.waitFor({state:'visible'});
        const removeHit=await remove.boundingBox();
        assert.ok(removeHit&&removeHit.width>=minimumTarget&&removeHit.height>=minimumTarget,'Member chip removal supplies the independent '+minimumTarget+'px target');
        assert.deepEqual(await iconGeometry(remove.locator('.pmo-icon svg')),['action',16,16,16,16],'Member removal uses shared action slot and artwork geometry');
        await trigger.click();await popup.waitFor({state:'visible'});
        assert.equal(await role.inputValue(),'Native popup fixture','Popup dismissal preserves the draft role');
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        await remove.click();
        assert.equal(await remove.count(),0,'Removing the chip removes the selected draft member');
        await trigger.click();await popup.waitFor({state:'visible'});
        const removedRow=popup.locator('.plan-member').filter({has:page.getByText(member,{exact:true})}).first();
        assert.equal(await removedRow.getByRole('checkbox').isChecked(),false,'Reopening reflects draft member removal');
        await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
      },page);
    }
  }finally{
    await page.keyboard.press('Escape').catch(()=>{});
    await page.evaluate(entries=>{
      for(const key of Object.keys(sessionStorage))if(key.startsWith('pmo:project-draft:'))sessionStorage.removeItem(key);
      for(const [key,value] of entries)sessionStorage.setItem(key,value);
    },savedDrafts);
  }
}

async function check(scope,fn,page){
  try{await fn();}catch(error){issues(scope,{rule:'test-error',message:String(error)});await shot(page,scope+'-failure').catch(()=>{});}
}
for(const name of selected){
  assert.ok(engines[name],'Unknown browser '+name);
  const browser=await engines[name].launch({headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    const page=await context.newPage();
    page.on('pageerror',error=>issues(name+' '+page.url(),{rule:'runtime-error',message:error.message}));
    for(const path of publicRoutes){
      await check(name+' public '+path,async()=>{
        await open(page,path,false);
        for(const theme of ['light','dark']) await check(name+' public '+path+' '+theme,async()=>{
          await appearance(page,theme,'blue');await audit(page,name+' public '+path+' '+theme);
        },page);
      },page);
    }
    await open(page,'/login',false);
    await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
    await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
    await page.getByRole('button',{name:/Sign In/i}).click();
    await page.waitForURL('**/#/portfolio',{timeout:15000});
    // Provision missing approved personal requests and planning records before
    // any route scan, even when an earlier lifecycle check could not complete.
    await ensurePlanningFixtures(page);
    await open(page,'/projects');
    await page.getByLabel('Search projects',{exact:true}).fill('E2E Delivery Project');
    const project=page.getByRole('link',{name:'E2E Delivery Project',exact:true});
    await project.waitFor({state:'visible'});
    const projectPath=(await project.getAttribute('href')).split('#')[1];
    assert.ok(projectPath?.startsWith('/projects/')&&projectPath.endsWith('/workspace'),'Expected seeded workspace link');
    const stablePath=path=>path.replaceAll(projectPath.split('/')[2],'seed-project');
    const projectRoutes=['info','timesheets','capacity','analytics','timeline','backlog','waterfall'].map(view=>projectPath+'?view='+view);
    const detailRoutes=['projects','raid','timesheets','reports'].map(area=>'/'+area+'/detail?projectId='+projectPath.split('/')[2]);
    for(const [size,width,height] of [['desktop',1440,900],['mobile',390,844]]){
      await page.setViewportSize({width,height});
      for(const path of [...routes,...projectRoutes,...detailRoutes]){
        const scope=name+' '+size+' '+stablePath(path);
        await check(scope,async()=>{
          await open(page,path);
          if(path==='/leave/team')await assertTeamCalendar(page,size);
          if(path==='/admin/audit'&&size==='desktop')await assertAuditDates(page);
          if(path.startsWith('/timesheets/detail?')){
            const region=page.getByRole('region',{name:'Approved time entries table'});
            await region.waitFor();
            assert.equal(await region.getAttribute('tabindex'),'0','Approved entries table must be keyboard reachable');
            await region.focus();
            assert.ok(await region.evaluate(el=>el===document.activeElement),'Could not focus approved entries table');
            await region.evaluate(el=>el.blur());
          }
          for(const theme of ['light','dark']) await check(scope+' '+theme,async()=>{
            await appearance(page,theme,'blue');await assertReleaseLayout(page,path,width);await audit(page,scope+' '+theme);
            if(path==='/raid')await checkRaidCategories(page,scope+' '+theme,width);
          },page);
        },page);
      }
    }
    // Narrow rechecks exercise the verified visual defects with real populated records.
    for(const path of ['/my-work','/raid','/admin/users','/admin/audit','/projects/new']){
      await page.setViewportSize({width:320,height:844});
      for(const theme of ['light','dark']){
        const scope=name+' release-narrow '+slug(path)+' '+theme;
        await check(scope,async()=>{
          await open(page,path);await appearance(page,theme,'blue');
          await assertReleaseLayout(page,path,320);await audit(page,scope);
        },page);
      }
    }
    await checkNativeMemberPickers(page,name);
    // Inspect the changed ProjectHub form through its real opening control.
    // Closing the empty composer leaves the approved fixture unchanged.
    for(const width of [1440,390])for(const theme of ['light','dark']){
      const scope=name+' work-item composer '+width+' '+theme;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});
        await open(page,projectPath+'?view=backlog');await appearance(page,theme,'blue');
        const trigger=page.getByRole('button',{name:/New work item$/}).first();
        await trigger.waitFor({state:'visible'});await trigger.click();
        const dialog=page.getByRole('dialog',{name:'Create a work item',exact:true});
        await dialog.waitFor({state:'visible'});
        assert.equal(await dialog.locator('form.item-form').count(),1,'The real ProjectHub work-item form must be rendered');
        await audit(page,scope);
        await dialog.getByRole('button',{name:'Close creation dialog',exact:true}).click();
        await dialog.waitFor({state:'hidden'});
      },page);
    }
    // Reuse the approved planning records retained or provisioned before scanning.
    for(const [projectName,stableName] of [['Browser Agile Charter','approved-sprint'],['Browser hybrid workflow','approved-hybrid']]){
      await page.setViewportSize({width:1440,height:900});
      await open(page,'/projects');
      await page.getByLabel('Search projects',{exact:true}).fill(projectName);
      const link=page.getByRole('link',{name:projectName,exact:true});
      await link.waitFor({state:'visible'});
      const fixturePath=(await link.getAttribute('href')).split('#')[1];
      assert.ok(fixturePath?.endsWith('/workspace'),'Missing approved project fixture '+projectName);
      for(const width of [1440,390])for(const theme of ['light','dark']){
        const scope=name+' '+stableName+' '+width+' '+theme;
        await check(scope,async()=>{
          await page.setViewportSize({width,height:844});
          await open(page,fixturePath+'?view=backlog');await appearance(page,theme,'blue');
          const plan=page.getByRole('region',{name:'Agile planning'});
          const tabs=plan.getByRole('navigation',{name:'Agile views'});
          await tabs.waitFor();
          const labels=await tabs.getByRole('button').allTextContents();
          assert.ok(labels.length>0,'No approved planning views rendered');
          if(stableName==='approved-sprint')assert.ok(labels.includes('Sprints'),'Sprint fixture lost sprint view');
          if(stableName==='approved-hybrid')assert.ok(labels.includes('Work queue'),'FLOW fixture lost queue view');
          for(const label of labels){
            await tabs.getByRole('button',{name:label,exact:true}).click();
            await audit(page,scope+' '+label);
          }
          // Recorded approval history is a separate collapsed data view. Use
          // the completed sprint produced by the real maker/checker lifecycle.
          if(stableName==='approved-sprint'){
            await open(page,fixturePath+'?view=analytics');await appearance(page,theme,'blue');
            const analytics=page.getByRole('region',{name:'Delivery analytics',exact:true});
            await analytics.getByRole('combobox',{name:'Analytics sprint',exact:true}).click();
            await analytics.getByRole('option',{name:'Onboarding pilot',exact:true}).click();
            const summary=analytics.locator('summary').filter({hasText:/^Recorded approval measurements \(/});
            await summary.waitFor({state:'visible'});
            await summary.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
            assert.ok(await summary.evaluate(el=>el===document.activeElement),'Approval-history disclosure is keyboard reachable');
            await page.keyboard.press('Enter');
            const history=analytics.getByRole('region',{name:'Recorded approval measurements',exact:true});
            await history.waitFor({state:'visible'});
            assert.ok(await history.locator('tbody tr').count()>0,'Real approved sprint history must be populated');
            await history.focus();
            assert.ok(await history.evaluate(el=>el===document.activeElement),'Recorded approval table scroll region is keyboard reachable');
            await audit(page,scope+' recorded-approval-history');
            await summary.focus();await page.keyboard.press('Enter');
            await history.waitFor({state:'hidden'});
          }
        },page);
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await open(page,'/workplace');
    const sidebar=page.getByRole('complementary',{name:'Primary navigation'});
    const nav=sidebar.getByRole('navigation',{name:'PMO modules'});
    for(const theme of ['light','dark'])for(const accent of accents){
      const scope=name+' shell '+theme+' '+accent;
      await check(scope,async()=>{
        await appearance(page,theme,accent);
        const current=nav.locator('[aria-current=page]');
        assert.equal(await current.count(),1);
        assert.equal(await current.getAttribute('aria-current'),'page');
        await audit(page,scope);
      },page);
    }
    await check(name+' collapsed and notification',async()=>{
      await appearance(page,'light','purple');
      await sidebar.getByRole('button',{name:'Collapse sidebar'}).click();
      await page.locator('.sidebar-collapsed').waitFor();
      await shot(page,name+' shell collapsed');
      await nav.getByRole('link',{name:'Project Delivery',exact:true}).click();
      await page.waitForURL('**/#/projects');
      assert.ok(await page.locator('.sidebar-collapsed').count(),'Rail expanded on normal navigation');
      await sidebar.getByRole('button',{name:'Expand sidebar'}).click();
      const guide=page.locator('.app-topbar').getByRole('link',{name:'Workspace guide'});
      await guide.focus();const guideTip=page.getByRole('tooltip',{name:'Open the workspace guide.'});await guideTip.waitFor();
      assert.equal(await guide.getAttribute('aria-describedby'),await guideTip.getAttribute('id'));
      await shot(page,name+' shell guide tooltip');await page.keyboard.press('Escape');await guideTip.waitFor({state:'hidden'});
      assert.ok(await guide.evaluate(el=>el===document.activeElement),'Guide tooltip Escape retains focus');
      const trigger=page.getByRole('button',{name:'Recent notifications'});
      await trigger.click();
      const dialog=page.getByRole('dialog',{name:'Recent notifications'});
      await dialog.waitFor();
      assert.ok(await dialog.evaluate(el=>el===document.activeElement),'Notification focus did not enter preview');
      const previewStyle=await dialog.evaluate(el=>{
        const s=getComputedStyle(el),r=el.getBoundingClientRect();
        return {radius:s.borderTopLeftRadius,inside:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};
      });
      assert.deepEqual(previewStyle,{radius:'6px',inside:true},'Notification preview uses canonical surface and fits viewport');
      await audit(page,name+' shell notifications');
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Notification Escape did not restore focus');
      const skip=page.getByRole('button',{name:'Skip to main content'});
      await skip.focus();await page.keyboard.press('Enter');
      assert.ok(await page.evaluate(()=>Boolean(document.activeElement?.closest('main'))),'Skip did not focus content');
      await sidebar.getByRole('button',{name:/Account menu for/}).click();
      await audit(page,name+' shell account');
      await sidebar.getByRole('button',{name:/Account menu for/}).press('Escape');
      await page.getByRole('searchbox',{name:'Search workspace'}).fill('E2E Delivery');
      await page.locator('.workspace-search-results a').first().waitFor();
      await shot(page,name+' shell search');
      await page.keyboard.press('Escape');
    },page);
    for(const theme of ['light','dark'])for(const width of [1440,390]){
      const scope=name+' real dialogs '+theme+' '+width;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});
        await open(page,'/admin/users');await appearance(page,theme,'rose');
        const edit=page.getByRole('button',{name:/Edit access for/}).first();
        await edit.click();
        const access=page.getByRole('dialog',{name:'Edit user access'});
        await access.waitFor();
        assert.ok(await access.getByRole('switch').count()>0,'Permission switches missing');
        await audit(page,scope+' edit access');
        await access.getByRole('button',{name:'Cancel',exact:true}).click();
        await access.waitFor({state:'hidden'});
        await page.getByRole('button',{name:'Add user',exact:true}).click();
        const add=page.getByRole('dialog',{name:'Add user'});
        await add.waitFor();
        const permission=add.locator('input[role="switch"]:not(:disabled)').first();
        await permission.waitFor({state:'visible'});
        const before=await permission.isChecked();
        const sample=()=>permission.evaluate(el=>{
          const s=getComputedStyle(el),probe=document.createElement('span');
          el.parentElement.appendChild(probe);
          probe.style.color='var(--pmo-accent)';const accent=getComputedStyle(probe).color;
          probe.style.color='var(--pmo-surface-alt)';const neutral=getComputedStyle(probe).color;
          probe.remove();const r=el.getBoundingClientRect(),label=el.closest('label').getBoundingClientRect();
          return {fill:s.backgroundColor,accent,neutral,checked:el.checked,width:r.width,height:r.height,target:label.height,focus:s.outlineStyle,ring:s.outlineWidth,offset:s.outlineOffset,focusVisible:el.matches(':focus-visible'),focused:el===document.activeElement};
        });
        // Reach the switch through actual keyboard navigation, not focus() after a pointer click.
        for(let i=0;i<12 && !await permission.evaluate(el=>el===document.activeElement);i++) await page.keyboard.press('Tab');
        assert.ok(await permission.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),'Permission switch is keyboard reachable with visible focus');
        await page.keyboard.press('Space');
        assert.equal(await permission.isChecked(),!before,'Real permission switch changes only draft state via keyboard');
        const toggled=await sample();
        assert.deepEqual([toggled.width,toggled.height],[36,20],'Permission switch shares canonical track geometry');
        assert.equal(toggled.fill,toggled.checked?toggled.accent:toggled.neutral,'Permission switch uses canonical state fill');
        assert.ok(toggled.focused&&toggled.focusVisible,'Keyboard activation retains visible focus');
        assert.deepEqual([toggled.focus,toggled.ring,toggled.offset],['solid','2px','2px'],'Permission switch retains canonical keyboard focus ring');
        assert.ok(toggled.target>=(width<=900?44:32),'Permission label supplies a full hit target');
        await page.keyboard.press('Space');
        assert.equal(await permission.isChecked(),before,'Second activation restores draft selection before cancellation');
        await audit(page,scope+' add user');
        await add.getByRole('button',{name:'Cancel',exact:true}).click();
        await add.waitFor({state:'hidden'});
        await open(page,'/leave');await appearance(page,theme,'teal');
        await page.getByRole('button',{name:'Request leave'}).click();
        const leave=page.getByRole('dialog',{name:'New leave request'});await leave.waitFor();
        await audit(page,scope+' leave request');
        // Leave permits weekend endpoints; working-day counting remains a domain rule.
        await selectCalendarDate(page,leave,'Start date','2026-12-20');
        const endCalendar=await openCalendar(page,leave,'End date');await calendarDay(endCalendar,'2026-12-20');
        assert.ok(await endCalendar.getByRole('button',{name:'Clear',exact:true}).isDisabled(),'Required Leave dates cannot be cleared');
        assert.equal(await endCalendar.locator('button[data-date="2026-12-19"]').getAttribute('aria-disabled'),'true','Leave end cannot precede its selected start');
        assert.notEqual(await endCalendar.locator('button[data-date="2026-12-20"]').getAttribute('aria-disabled'),'true','Same-day Leave endpoint remains available');
        await audit(page,scope+' leave calendar');
        await page.keyboard.press('Escape');await endCalendar.waitFor({state:'hidden'});
        assert.ok(await leave.isVisible(),'Calendar Escape preserves the parent Leave dialog');
        assert.ok(await leave.getByRole('button',{name:'End date',exact:true}).evaluate(el=>el===document.activeElement),'Nested calendar restores the correct date trigger');
        await selectCalendarDate(page,leave,'End date','2026-12-21');
        await leave.getByRole('button',{name:'Cancel',exact:true}).click();
        await leave.waitFor({state:'hidden'});
        await open(page,'/claims');await appearance(page,theme,'purple');
        const newClaim=page.getByRole('button',{name:'New claim',exact:true}).first();
        if(await newClaim.isEnabled()){
          await newClaim.click();
          const claim=page.getByRole('dialog',{name:'New expense claim'});
          await claim.waitFor();
          await audit(page,scope+' expense claim');
          const date=claim.getByRole('button',{name:'Expense date',exact:true});
          await date.click();
          const calendar=claim.getByRole('dialog',{name:'Expense date'});
          await readyCalendar(page,calendar);
          assert.ok(await calendar.getByRole('button',{name:'Clear',exact:true}).isDisabled(),'Expense date retains its required constraint');
          await shot(page,scope+' expense calendar');
          await page.keyboard.press('Escape');
          await calendar.waitFor({state:'hidden'});
          assert.ok(await claim.isVisible(),'Closing calendar dismissed its parent');
          assert.ok(await date.evaluate(el=>el===document.activeElement),'Expense calendar Escape restores its trigger');
          await claim.getByRole('button',{name:'Cancel',exact:true}).click();
          await claim.waitFor({state:'hidden'});
        }else issues(scope,{rule:'fixture-coverage',message:'Claim creation unavailable for seeded administrator; cannot verify claim dialog'});
      },page);
    }
    for(const width of [768,390,320])for(const theme of ['light','dark']){
      const scope=name+' drawer '+width+' '+theme;
      await check(scope,async()=>{
        await page.setViewportSize({width,height:844});await open(page,'/workplace');await appearance(page,theme,'teal');
        const toggle=page.getByRole('button',{name:'Toggle navigation'});
        await toggle.click();
        await page.locator('.app-sidebar.sidebar-open').waitFor();
        assert.ok(await page.locator('.app-content').getAttribute('inert')!==null);
        const close=sidebar.getByRole('button',{name:'Close navigation'});
        await close.focus();await page.keyboard.press('Shift+Tab');
        assert.ok(await sidebar.evaluate(el=>el.contains(document.activeElement)),'Drawer focus escaped');
        await page.keyboard.press('Tab');assert.ok(await close.evaluate(el=>el===document.activeElement),'Drawer focus did not wrap');
        await audit(page,scope);
        await page.keyboard.press('Escape');
        await page.locator('.app-sidebar[inert]').waitFor({state:'attached'});
        await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Toggle navigation');
        const recent=page.getByRole('button',{name:'Recent notifications'});
        await recent.click();const preview=page.getByRole('dialog',{name:'Recent notifications'});await preview.waitFor();
        assert.ok(await preview.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;}),'Notification preview fits '+width+'px viewport');
        await preview.getByText('Loading updates…',{exact:true}).waitFor({state:'hidden'});
        assert.equal(await preview.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),'6px');
        await shot(page,scope+' notification preview');
        await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
        assert.ok(await recent.evaluate(el=>el===document.activeElement),'Notification Escape restores focus on narrow layout');
      },page);
    }
    await check(name+' profile appearance persistence and dismissal',async()=>{
      await page.setViewportSize({width:1440,height:900});
      await open(page,'/workplace');
      const token=await page.evaluate(()=>localStorage.getItem('access_token'));
      const original=await request('/profile',token);
      const choose=async(theme,accent)=>{
        await sidebar.getByRole('button',{name:/Account menu for/}).click();
        await sidebar.getByRole('button',{name:'Manage profile',exact:true}).click();
        const dialog=page.getByRole('dialog',{name:'Profile management'});
        await dialog.getByRole('textbox',{name:'Full name'}).waitFor();
        const field=dialog.getByRole('textbox',{name:'Full name'});
        const geometry=await field.evaluate(el=>{
          const s=getComputedStyle(el),overlay=getComputedStyle(el.closest('.profile-overlay')),probe=document.createElement('span');
          el.parentElement.appendChild(probe);
          probe.style.color='var(--pmo-input)';const fill=getComputedStyle(probe).color;
          probe.style.color='var(--pmo-control-border)';const border=getComputedStyle(probe).color;probe.remove();
          return {radius:s.borderTopLeftRadius,fill:s.backgroundColor,expectedFill:fill,border:s.borderColor,expectedBorder:border,blur:overlay.backdropFilter||overlay.webkitBackdropFilter};
        });
        assert.equal(geometry.radius,'6px');assert.equal(geometry.fill,geometry.expectedFill);assert.equal(geometry.border,geometry.expectedBorder);
        assert.equal(geometry.blur,'none','Profile uses the shared scrim without decorative blur');
        await dialog.getByRole('button',{name:'Appearance',exact:true}).click();
        const active=dialog.getByRole('button',{name:'Appearance',exact:true});
        const idle=dialog.getByRole('button',{name:'Profile',exact:true});
        await page.mouse.move(0,0);
        const colours=await active.evaluate(el=>{
          const p=document.createElement('span');el.appendChild(p);
          p.style.color='var(--pmo-selection-fill)';const selected=getComputedStyle(p).color;p.remove();
          return {fill:getComputedStyle(el).backgroundColor,selected};
        });
        assert.equal(await active.getAttribute('aria-pressed'),'true');
        assert.equal(await idle.getAttribute('aria-pressed'),'false');
        assert.equal(colours.fill,colours.selected,'Selected settings navigation uses the shared selection fill');
        assert.notEqual(await idle.evaluate(el=>getComputedStyle(el).backgroundColor),colours.selected,'Unselected navigation is not primary or selected');
        await dialog.getByRole('button',{name:theme,exact:true}).click();
        await dialog.getByRole('button',{name:accent,exact:true}).click();
        await dialog.getByRole('button',{name:'Save appearance',exact:true}).click();
        await dialog.getByText('Appearance preferences saved.').waitFor();
        await page.waitForFunction(()=>document.querySelector('[aria-labelledby="profile-modal-heading"]')?.getAttribute('aria-busy')==='false');
        const profile=await request('/profile',token);
        assert.equal(profile.themeMode,theme.toLowerCase());
        assert.equal(profile.accentColor,accent.toLowerCase());
        await audit(page,name+' profile '+theme.toLowerCase()+' '+accent.toLowerCase());
        await dialog.getByRole('button',{name:'Close profile management'}).click();
        await dialog.waitFor({state:'hidden'});
      };
      const targetTheme=original.themeMode==='dark'?'Light':'Dark';
      const targetAccent=original.accentColor==='purple'?'Blue':'Purple';
      await choose(targetTheme,targetAccent);
      const title=s=>s[0].toUpperCase()+s.slice(1);
      await choose(title(original.themeMode||'system'),title(original.accentColor||'blue'));
    },page);
    await check(name+' forced colors and system',async()=>{
      await page.setViewportSize({width:1440,height:900});await open(page,'/workplace');
      for(const scheme of ['light','dark']){
        await page.emulateMedia({colorScheme:scheme,forcedColors:'active',reducedMotion:'reduce'});
        await appearance(page,'system','graphite');
        await audit(page,name+' forced-colors '+scheme,{axe:false});
      }
      await page.emulateMedia({forcedColors:'none'});
    },page);
    await context.close();
  }catch(error){issues(name,{rule:'browser-setup-or-lifecycle',message:String(error)});}
  finally{await browser.close();}
}
await writeFile(output+'/report-'+selected.join('-')+'.json',JSON.stringify({browsers:selected,findings,captures,surfaceCoverage},null,2));
const surfaceSummary=[...new Set(surfaceCoverage.map(row=>row.selector))].map(selector=>{
  const rows=surfaceCoverage.filter(row=>row.selector===selector);
  return {selector,expected:rows[0].expected,count:rows.reduce((total,row)=>total+row.count,0),
    distinctScopes:new Set(rows.map(row=>row.scope)).size};
});
console.log('PMO_SURFACE_COVERAGE '+JSON.stringify({browsers:selected,surfaces:surfaceSummary}));
console.log('Route compliance: '+captures.length+' screenshots, '+findings.length+' findings');
assert.equal(findings.length,0,'Route compliance findings remain; inspect report.json and screenshots. Do not merge.');
