import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { settleAppearance } from './appearance.mjs';

const base=process.env.PMO_TEST_API_URL || 'http://127.0.0.1:3000/api';
const frontend=process.env.PMO_TEST_FRONTEND_URL || 'http://localhost:5174';
async function request(path,token,method='GET',body) {
  const response=await fetch(base+path,{method,headers:{
    'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})
  },...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await response.json();
  assert.ok(response.ok,method+' '+path+': '+response.status+' '+JSON.stringify(data));
  return data.data;
}
const checker=(await request('/auth/login',null,'POST',{
  email:'checker@pmo.test',password:'checker-test-password-123'
})).accessToken;
const approvalKinds={
  projects:['PROJECT_CREATE','PROJECT_UPDATE','TASK_CREATE','TASK_UPDATE','SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE'],
  raid:['RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE','DECISION_CREATE','ACTION_CREATE','ACTION_UPDATE'],
  timesheets:['TIMESHEET_CREATE'],reports:['REPORT_PUBLISH'],leave:['LEAVE_REQUEST'],claims:['CLAIM_REQUEST'],
  admin:['REGISTRATION','PARAMETER_UPDATE','MEMBERSHIP_UPDATE']
};
async function approve(kind,matching) {
  const module=Object.keys(approvalKinds).find(key=>approvalKinds[key].includes(kind));
  assert.ok(module,'Missing approval module mapping for '+kind);
  const rows=await request('/reviews?module='+encodeURIComponent(module)+'&pageSize=150&scope=CHECK&status=PENDING',checker);
  assert.ok(rows.every(row=>approvalKinds[module].includes(row.kind)&&row.status==='PENDING'&&row.canDecide),module+' returned records outside the independent checker queue');
  const review=rows.find(r=>r.kind===kind && r.status==='PENDING' &&
    (!matching || r.summary.includes(matching)));
  assert.ok(review,'Missing pending '+kind+' '+(matching||''));
  const started=performance.now();
  try{
    const approved=await request('/reviews/'+review.id+'/decision',checker,'POST',{decision:'APPROVED'});
    assert.equal(approved.status,'APPROVED');
  }catch(error){
    if(kind==='TASK_UPDATE'){
      try{
        const proposed=review.proposed||{},values=proposed.values||{};
        const keys=['id','projectId','targetId','updatedAt','previousUpdatedAt','itemType','status','priority','storyPoints','sprintNumber','plannedHours','queueRank','parentId','dependsOnId','assigneeId','startDate','dueDate'];
        const safeFields=value=>Object.fromEntries(keys.filter(key=>Object.hasOwn(value||{},key)).map(key=>{
          const field=value[key];
          return [key,field===null||typeof field==='number'||typeof field==='boolean'?field:
            typeof field==='string'&&field.length<=80&&!/[\r\n]/.test(field)?field:'[non-scalar-or-long-value]'];
        }));
        const failure={reviewId:review.id,kind,statusBefore:review.status,
          elapsedMs:Math.round(performance.now()-started),
          responseStatus:Number(/\/decision: (\d{3})/.exec(String(error?.message))?.[1])||null,
          proposal:safeFields(proposed),valueKeys:Object.keys(values).sort().slice(0,40),values:safeFields(values)};
        // A bounded read records the persisted version after failure. Never retry the decision.
        try{
          assert.match(String(proposed.projectId),/^[0-9a-f-]{36}$/i);
          const response=await fetch(base+'/projects/'+proposed.projectId+'/tasks',{
            headers:{Authorization:'Bearer '+checker},signal:AbortSignal.timeout(3000)
          });
          failure.readbackStatus=response.status;
          if(response.ok){
            const result=await response.json();
            failure.persistedTask=safeFields(result.data?.find(task=>task.id===proposed.targetId)||{});
          }
        }catch(readbackError){failure.readbackUnavailable=readbackError?.name||'readback-error';}
        console.log('PMO_TASK_APPROVAL_FAILURE '+JSON.stringify(failure));
      }catch{console.log('PMO_TASK_APPROVAL_FAILURE '+JSON.stringify({reviewId:review.id,kind,diagnosticUnavailable:true}));}
    }
    throw error;
  }
}
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
const page=await context.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));

async function readyCalendar(on,calendar){
  await calendar.locator('.astryx-calendar[data-pmo-calendar="astryx"] [role="grid"]').waitFor({state:'visible'});
  const id=await calendar.getAttribute('id');
  await on.waitForFunction(id=>document.getElementById(id)?.getAttribute('aria-busy')==='false',id);
}
async function chooseDate(label,iso,scope=page){
  const trigger=scope.getByRole('button',{name:label,exact:true});await trigger.click();
  const calendar=scope.getByRole('dialog',{name:label,exact:true});await readyCalendar(page,calendar);
  for(let attempt=0;attempt<36;attempt++){
    const day=calendar.locator('button[data-date="'+iso+'"]');
    if(await day.count()){
      assert.notEqual(await day.getAttribute('aria-disabled'),'true','Fixture date is enabled: '+iso);
      await day.click();await calendar.waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Date selection restores its trigger');
      return;
    }
    const current=await calendar.locator('button[data-date]').first().getAttribute('data-date');
    assert.ok(current,'Real Calendar exposes ISO dates');
    await calendar.getByRole('button',{name:iso.slice(0,7)>current.slice(0,7)?'Next month':'Previous month',exact:true}).click();
  }
  assert.fail('Could not reach calendar date '+iso);
}


async function inspectProjectSubmissionLinks(on,reviewId){
  const success=on.locator('.success-card[role=status]');
  const track=success.getByRole('link',{name:'Track approval',exact:true});
  const back=success.getByRole('link',{name:'Back to projects',exact:true});
  await success.waitFor({state:'visible'});
  assert.ok(reviewId,'The real project submission returns its independent-review identifier');
  assert.equal(new URL(await track.getAttribute('href'),frontend).hash,'#/projects/approvals/'+encodeURIComponent(reviewId),'Track approval retains the actual pending request destination');
  assert.equal(new URL(await back.getAttribute('href'),frontend).hash,'#/projects','Back to projects retains its existing destination');
  assert.ok(await success.getByText('Your project charter is pending independent review. Once approved, its Project Workspace will appear among the project cards.',{exact:true}).isVisible(),'Success does not imply independent approval');
  const priorViewport=on.viewportSize();
  const prior=await on.locator('html').evaluate(el=>({theme:el.getAttribute('data-theme'),accent:el.getAttribute('data-accent'),colorScheme:el.style.colorScheme,
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,scrollX,scrollY}));
  const destinations=await success.getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('href')));
  try{
    await on.emulateMedia({reducedMotion:'reduce'});
    for(const width of [1440,390,320])for(const theme of ['light','dark']){
      await on.setViewportSize({width,height:width===1440?900:844});
      await on.locator('html').evaluate((el,theme)=>{el.dataset.theme=theme;el.dataset.accent='blue';el.style.colorScheme=theme;},theme);
      await success.scrollIntoViewIfNeeded();await settleAppearance(on);
      await track.focus();await on.keyboard.press('Shift+Tab');await on.keyboard.press('Tab');
      assert.equal(await track.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Track approval is keyboard reachable after real submission');
      await on.keyboard.press('Tab');
      assert.equal(await back.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,'Back to projects is the next real keyboard destination');
      const geometry=await success.getByRole('link').evaluateAll(links=>links.map(link=>{
        const r=link.getBoundingClientRect(),s=getComputedStyle(link);
        return {label:link.textContent.trim(),width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom,
          viewportWidth:innerWidth,viewportHeight:innerHeight,pageWidth:document.documentElement.scrollWidth,canonical:link.classList.contains('pmo-control'),
          radii:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius]};
      }));
      assert.equal(geometry.length,2,'Both real submission navigation actions remain present');
      for(const control of geometry){
        assert.ok(control.canonical&&control.width>=(width<=900?44:36)&&control.height>=(width<=900?44:36),'Submission navigation target: '+JSON.stringify(control));
        assert.deepEqual(control.radii,['6px','6px','6px','6px'],'Submission navigation uses the shared control radius');
        assert.ok(control.left>=0&&control.right<=control.viewportWidth+1&&control.top>=0&&control.bottom<=control.viewportHeight+1&&control.pageWidth<=control.viewportWidth+1,'Both submission navigation controls are completely visible without page overflow');
      }
      assert.deepEqual(await success.getByRole('link').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),destinations,'Appearance and viewport checks preserve both actual destinations');
      const filename='test-results/chromium-project-submitted-'+theme+'-'+width+'-focus.png';
      await on.screenshot({path:filename,animations:'disabled',caret:'hide'});
      console.log('PMO_PROJECT_SUBMISSION_STATE '+JSON.stringify({browser:'chromium',width,theme,filename,viewState:'submitted-awaiting-independent-review',geometry}));
    }
  }finally{
    if(priorViewport)await on.setViewportSize(priorViewport);
    await on.locator('html').evaluate((el,prior)=>{
      for(const name of ['theme','accent'])if(prior[name]===null)el.removeAttribute('data-'+name);else el.setAttribute('data-'+name,prior[name]);
      el.style.colorScheme=prior.colorScheme;window.scrollTo(prior.scrollX,prior.scrollY);
    },prior);
    await back.evaluate(el=>el.blur());await settleAppearance(on);
    await on.emulateMedia({reducedMotion:prior.reducedMotion?'reduce':'no-preference'});
  }
}

try {
  await page.goto(frontend+'/#/login',{waitUntil:'networkidle'});
  // Login uses the same design tokens and layout conventions as signup and dashboard.
  const layout=await page.locator('.auth-layout').evaluate(el=>getComputedStyle(el).display);
  assert.equal(layout,'grid','Unified PMO authentication layout CSS was not applied');
  const panel=await page.locator('.auth-form-card').evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.ok(panel.startsWith('rgba(255, 255, 255') || panel==='rgb(255, 255, 255)','Shared sign-in card surface was not applied');
  assert.equal(await page.locator('.auth-story').isVisible(),true,'Desktop sign-in should include the workspace introduction');
  const centered=await page.locator('.auth-layout').evaluate(el=>el.getBoundingClientRect());
  assert.ok(centered.width>900,'Desktop sign-in should use a spacious two-column layout');
  const loginType=await page.locator('#login-heading').evaluate(el=>({
    family:getComputedStyle(el).fontFamily,size:getComputedStyle(el).fontSize,
    weight:Number(getComputedStyle(el).fontWeight)
  }));
  assert.ok(loginType.family.includes('Inter'),'Authentication header must use Figma Inter typography');
  assert.equal(loginType.size,'26px','Authentication headings must use current display scale');
  assert.ok(loginType.weight>=400,'Authentication heading must remain legible');
  const loginInput=await page.locator('#login-email').evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(loginInput,'14px','Authentication input typography must match design system');

  await page.getByRole('link',{name:'Forgot password?'}).click();
  await page.getByRole('heading',{name:'Reset your password'}).waitFor();
  await page.getByRole('link',{name:'Resend verification'}).click();
  await page.getByRole('heading',{name:'Resend verification'}).waitFor();
  await page.getByRole('link',{name:'Back to sign in'}).click();
  await page.waitForURL('**/#/login');
  await page.getByRole('link',{name:'Create an account'}).click();
  await page.getByRole('heading',{name:'Create your account'}).waitFor();
  const signupSize=await page.getByRole('heading',{name:'Create your account'}).evaluate(el=>getComputedStyle(el).fontSize);
  assert.ok(Number.parseFloat(signupSize)>=24 && Number.parseFloat(signupSize)<=38,'Signup heading must use accessible display typography');
  const signupLabel=await page.getByText('Work email address',{exact:false}).first().evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(signupLabel,'13px','Signup labels should follow shared typography');
  await page.getByRole('link',{name:'Sign in'}).click();
  await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio',{timeout:15000});
  await page.getByRole('heading',{name:'Portfolio Overview'}).waitFor();
  // Profile badge opens management, and sidebar navigation scrolls independently.
  const sidebar = page.getByRole('complementary',{name:'Primary navigation'});
  async function openModule(name) {
    await sidebar.getByRole('link',{name,exact:true}).click();
  }
  const nav = sidebar.getByRole('navigation',{name:'PMO modules'});
  const navOverflow = await nav.evaluate(el=>getComputedStyle(el).overflowY);
  assert.equal(navOverflow,'auto','Sidebar navigation must scroll within the fixed sidebar');
  const sidebarHeight = await sidebar.evaluate(el=>Math.round(el.getBoundingClientRect().height));
  assert.equal(sidebarHeight,900,'Desktop sidebar must span the viewport height');
  assert.equal(await sidebar.getByRole('button',{name:'Sign out'}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Connected workflows'}).count(),0);
  await sidebar.getByRole('button',{name:/Account menu for/}).click();
  await sidebar.getByRole('button',{name:'Manage profile',exact:true}).click();
  const profileDialog = page.getByRole('dialog',{name:'Profile management'});
  await profileDialog.waitFor();
  await profileDialog.getByText('Department').waitFor();
  await profileDialog.getByLabel(/Upload profile picture/).waitFor();
  await profileDialog.getByLabel('Full name').fill('PMO Browser Administrator');
  await profileDialog.getByRole('button',{name:'Save changes'}).click();
  await profileDialog.getByText('Profile updated successfully.').waitFor();
  await page.getByRole('button',{name:/Account menu for PMO Browser Administrator/}).waitFor();
  await profileDialog.getByLabel('Full name').fill('PMO Administrator');
  await profileDialog.getByRole('button',{name:'Save changes'}).click();
  await profileDialog.getByText('Profile updated successfully.').waitFor();
  await profileDialog.getByRole('button',{name:'Appearance',exact:true}).click();
  await profileDialog.getByRole('button',{name:'Dark'}).click();
  await profileDialog.getByRole('button',{name:'Purple'}).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  assert.equal(await page.locator('html').getAttribute('data-accent'),'purple');
  await profileDialog.getByRole('button',{name:'Save appearance'}).click();
  await profileDialog.getByText('Appearance preferences saved.').waitFor();
  assert.deepEqual(await request('/profile',await page.evaluate(()=>localStorage.getItem('access_token'))).then(p=>[p.themeMode,p.accentColor]),['dark','purple']);
  await profileDialog.getByRole('button',{name:'Close profile management'}).click();
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark','Theme must persist on reload');
  assert.equal(await page.locator('html').getAttribute('data-accent'),'purple','Accent must persist on reload');
  const accentBackground=await page.locator('.app-sidebar .brand-symbol').evaluate(el=>getComputedStyle(el).backgroundColor);
  await sidebar.getByRole('button',{name:/Account menu for/}).click();
  await sidebar.getByRole('button',{name:'Sign out'}).click();
  await page.waitForURL('**/#/login',{timeout:15000});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark','Dark appearance must carry over to sign-in');
  assert.equal(await page.locator('html').getAttribute('data-accent'),'purple','Accent appearance must carry over to sign-in');
  assert.equal(await page.locator('.auth-primary').evaluate(el=>getComputedStyle(el).backgroundColor),accentBackground,'Sign-in primary button must use the same accent');
  await page.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await page.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await page.getByRole('button',{name:/Sign In/i}).click();
  await page.waitForURL('**/#/portfolio',{timeout:15000});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark','Theme must restore after signing back in');
  await sidebar.getByRole('button',{name:/Account menu for/}).click();
  await sidebar.getByRole('button',{name:'Manage profile',exact:true}).click();
  const preferencesDialog=page.getByRole('dialog',{name:'Profile management'});
  await preferencesDialog.getByRole('button',{name:'Appearance',exact:true}).click();
  await preferencesDialog.getByRole('button',{name:'Light'}).click();
  await preferencesDialog.getByRole('button',{name:'Blue'}).click();
  await preferencesDialog.getByRole('button',{name:'Save appearance'}).click();
  await preferencesDialog.getByText('Appearance preferences saved.').waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-labelledby="profile-modal-heading"]')?.getAttribute('aria-busy')==='false');
  assert.deepEqual(await request('/profile',await page.evaluate(()=>localStorage.getItem('access_token'))).then(p=>[p.themeMode,p.accentColor]),['light','blue']);
  await preferencesDialog.getByRole('button',{name:'Close profile management'}).click();
  await page.getByRole('dialog',{name:'Profile management'}).waitFor({state:'hidden'});

  // Shared shell: signout belongs in sidebar; profile and notifications stay in topbar.
  const topbar=page.locator('.app-topbar');
  assert.equal(await sidebar.getByRole('button',{name:'Sign out'}).count(),0);
  assert.equal(await topbar.getByRole('button',{name:'Sign out'}).count(),0);
  assert.equal(await topbar.locator('.profile-badge').count(),0,'Account identity belongs in the sidebar, not the top bar');
  assert.equal(await topbar.locator('.user-label, .profile-role').count(),0);
  assert.equal(await sidebar.getByRole('link',{name:'Notification Center'}).count(),0);
  assert.equal(await sidebar.getByRole('link',{name:'Connected Workflows'}).count(),0);
  assert.equal(await topbar.getByRole('button',{name:'Recent notifications'}).count(),1);

  const headingSize=await page.getByRole('heading',{name:'Portfolio Overview'}).evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(headingSize,'22px','Portfolio should use the shared page heading size');
  const portfolioH2=await page.getByRole('heading',{name:'Portfolio health'}).evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(portfolioH2,'16px','Portfolio should use the shared section heading size');
  const tableHeader=await page.locator('thead th').first().evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(tableHeader,'12px','Table headings should share type scale');

  await sidebar.getByRole('link',{name:'Home',exact:true}).click();
  const workplace = page.getByRole('main');
  await workplace.getByRole('heading',{name:'Workplace',exact:true}).waitFor();
  await workplace.getByRole('link',{name:'Explore sample workflow'}).click();
  for (const label of ['Inspect the work item','View the sample request','See the outcome']) {
    await page.getByRole('button',{name:label,exact:true}).click();
  }
  await page.getByRole('heading',{name:'The change appears in the project'}).waitFor();
  await page.getByRole('link',{name:'Back to Workplace',exact:true}).click();
  const shortcuts = workplace.getByRole('navigation',{name:'Workspace shortcuts'});
  await shortcuts.getByRole('link',{name:'Notifications',exact:true}).waitFor();
  assert.equal(await shortcuts.getByRole('link').count(),5);
  assert.equal(await sidebar.getByRole('link',{name:'Home',exact:true}).getAttribute('aria-current'),'page');
  const homeIcon=sidebar.getByRole('link',{name:'Home',exact:true}).locator('.pmo-icon');
  const deliveryIcon=sidebar.getByRole('link',{name:'Project Delivery',exact:true}).locator('.pmo-icon');
  assert.equal(await homeIcon.getAttribute('data-icon'),'home','Home uses the canonical semantic icon');
  assert.equal(await homeIcon.getAttribute('data-icon-selected'),'true','Current navigation retains explicit selection');
  assert.equal(await deliveryIcon.getAttribute('data-icon'),'delivery','Project Delivery uses a distinct project management icon');
  assert.equal(await deliveryIcon.getAttribute('data-icon-selected'),null,'Inactive navigation is not selected');
  assert.equal(await homeIcon.locator('svg').getAttribute('data-icon-glyph'),'house-fill');
  assert.equal(await deliveryIcon.locator('svg').getAttribute('data-icon-glyph'),'kanban-fill');
  assert.equal(await shortcuts.getByRole('link',{name:'Projects',exact:true}).locator('svg').getAttribute('data-icon-glyph'),'kanban-fill');
  await deliveryIcon.locator('..').hover();
  assert.equal(await deliveryIcon.locator('svg').getAttribute('data-icon-glyph'),'kanban-fill','Hover retains navigation silhouette without changing selection');
  const navGeometry=await deliveryIcon.evaluate(el=>({slot:el.getBoundingClientRect().width,glyph:el.querySelector('svg').getBoundingClientRect().width}));
  assert.deepEqual(navGeometry,{slot:18,glyph:16},'Navigation reserves an aligned slot with balanced artwork');
  assert.equal(await sidebar.evaluate(el=>Math.round(el.getBoundingClientRect().width)),240,'Expanded desktop sidebar uses the shared shell width');
  for(const icon of [homeIcon,deliveryIcon]){
    await icon.locator('svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]').waitFor();
    assert.equal(await icon.getAttribute('aria-hidden'),'true','Navigation icon does not duplicate its link name');
    assert.equal(await icon.locator('svg').getAttribute('focusable'),'false');
    const painted=await icon.locator('svg').evaluate(svg=>{
      const box=svg.getBBox(),rect=svg.getBoundingClientRect();
      return rect.width>0&&rect.height>0&&(box.width>0||box.height>0)&&svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use').length>0;
    });
    assert.ok(painted,'Navigation icon renders actual artwork before visiting Projects');
  }
  // All supported appearance palettes must maintain readable normal-text and primary-action contrast.
  const previousAppearance=await page.locator('html').evaluate(el=>({theme:el.dataset.theme,accent:el.dataset.accent}));
  const contrast=(a,b)=>{
    const luminance=hex=>{
      const s=hex.trim().replace('#','');
      const expanded=s.length===3?s.split('').map(c=>c+c).join(''):s;
      return [0,2,4].map(i=>parseInt(expanded.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
    };
    const l=[luminance(a),luminance(b)].sort((a,b)=>b-a);
    return (l[0]+.05)/(l[1]+.05);
  };
  for (const theme of ['light','dark']) for(const accent of ['blue','graphite','purple','teal','green','rose']) {
    const colors=await page.locator('html').evaluate((el,value)=>{
      el.dataset.theme=value.theme;el.dataset.accent=value.accent;
      const style=getComputedStyle(el);
      return ['--pmo-accent','--pmo-on-accent','--pmo-text','--pmo-muted','--pmo-surface'].map(key=>style.getPropertyValue(key));
    },{theme,accent});
    assert.ok(contrast(colors[0],colors[1])>=4.5,theme+' '+accent+' action contrast');
    assert.ok(contrast(colors[2],colors[4])>=4.5,theme+' '+accent+' text contrast');
    assert.ok(contrast(colors[3],colors[4])>=4.5,theme+' '+accent+' muted text contrast');
  }
  await page.locator('html').evaluate((el,value)=>{el.dataset.theme=value.theme;el.dataset.accent=value.accent;},previousAppearance);
  await page.screenshot({path:'test-results/desktop-workplace.png',fullPage:true});
  await workplace.getByRole('link',{name:'Open notification inbox'}).click();
  await page.getByRole('heading',{name:'Notification Center'}).waitFor();
  await sidebar.getByRole('link',{name:'Home',exact:true}).click();
  await workplace.getByRole('link',{name:'Project Delivery',exact:true}).click();
  await page.getByRole('heading',{name:'Project Delivery'}).waitFor();
  const projectTabs=page.getByRole('navigation',{name:'Project Delivery tabs'});
  const tabChrome=await projectTabs.evaluate(el=>({display:getComputedStyle(el).display,wrapping:getComputedStyle(el).flexWrap,background:getComputedStyle(el).backgroundColor,height:el.getBoundingClientRect().height}));
  assert.equal(tabChrome.display,'flex','Secondary module navigation must be flex-aligned');
  assert.equal(tabChrome.wrapping,'nowrap','Secondary navigation must stay on one line');
  assert.ok(tabChrome.height<=74,'Secondary navigation should remain compact');
  assert.ok(await projectTabs.locator('.module-tabs-track').isVisible(),'Module navigation must expose its route links');
  assert.equal(await projectTabs.getByRole('link',{name:'Project Delivery'}).getAttribute('aria-current'),'page');

  const projectHeading=await page.getByRole('heading',{name:'Project Delivery'}).evaluate(el=>getComputedStyle(el).fontSize);
  assert.equal(projectHeading,headingSize,'Operational areas should use the same heading scale');
  await page.getByText('E2E Delivery Project').first().waitFor({timeout:15000});
  await page.getByRole('link',{name:/Create project/}).click();
  await page.getByRole('heading',{name:'Create a project'}).waitFor();
  const composer=page.locator('.project-composer');
  assert.equal(await composer.getByText('Created by',{exact:true}).count(),0,'Create project should not render creator metadata');
  const composerFamily=await composer.evaluate(el=>getComputedStyle(el).fontFamily);
  const bodyFamily=await page.locator('body').evaluate(el=>getComputedStyle(el).fontFamily);
  assert.equal(composerFamily,bodyFamily,'Project composer must use the shared system typeface');
  assert.equal(await composer.getByText('Project setup',{exact:true}).count(),0,'Project setup wording should not be rendered');
  assert.equal(await composer.getByText('Set the core project details before building the workflow and schedule.',{exact:true}).count(),0,'Project information should not render redundant helper copy');
  assert.equal(await composer.locator('.composer-label-line .required-asterisk').count(),5,'Project information should expose five required markers');
  const clientTop=await page.getByLabel('Client / business unit').evaluate(el=>el.getBoundingClientRect().top);
  const membersTop=await page.getByText('Project members',{exact:false}).first().evaluate(el=>el.getBoundingClientRect().top);
  assert.ok(clientTop<membersTop,'Business metadata should appear before project members');
  const initialNext=page.getByRole('button',{name:'Next',exact:true});
  const projectName=page.getByRole('textbox',{name:'Project name',exact:true});
  const plannedStart=page.getByRole('button',{name:'Planned start date'});
  const priority=page.getByRole('combobox',{name:'Project priority'});
  const html=page.locator('html');
  const appearance=await html.evaluate(el=>({accent:el.dataset.accent,theme:el.dataset.theme}));
  async function focusRing(control) {
    return control.evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.outlineStyle,style.outlineWidth,style.outlineColor,style.outlineOffset,style.boxShadow];
    });
  }
  const outlines=[];
  for (const [accent,theme] of [['blue','light'],['purple','dark']]) {
    await html.evaluate((el,values)=>{el.dataset.accent=values.accent;el.dataset.theme=values.theme;},{accent,theme});
    await priority.click();
    const dropdownRing=await focusRing(priority);
    assert.equal(await page.getByRole('listbox',{name:'Project priority'}).locator('[aria-selected=true] .smart-check').count(),1,'Selected option has one check mark');
    assert.deepEqual(dropdownRing.slice(0,2),['solid','1px']);
    outlines.push(dropdownRing[2]);
    await priority.press('Escape');
    await projectName.focus();
    assert.deepEqual(await focusRing(projectName),dropdownRing,'Text input should use the dropdown focus ring');
    await plannedStart.click();
    const calendar=page.getByRole('dialog',{name:'Planned start date'});
    await readyCalendar(page,calendar);
    assert.equal(await plannedStart.getAttribute('aria-expanded'),'true');
    assert.equal(await plannedStart.evaluate(el=>el===document.activeElement),false,'Calendar moves focus to a date');
    assert.equal((await focusRing(plannedStart))[0],'none','Expanded trigger does not retain focus when a date has focus');
    await page.keyboard.press('Escape');
    assert.deepEqual(await focusRing(plannedStart),dropdownRing,'Closing calendar restores the common field ring');
    await initialNext.focus();
    assert.equal((await focusRing(plannedStart))[0],'none','Blur clears field focus');
  }
  assert.notEqual(outlines[0],outlines[1],'The focus ring should change with appearance');
  await html.evaluate((el,values)=>{el.dataset.accent=values.accent;el.dataset.theme=values.theme;},appearance);
  assert.equal(await initialNext.isEnabled(),true,'Next should stay actionable so validation can explain missing required fields');
  await initialNext.click();
  const inlineErrors=composer.locator('.pmo-field-error');
  assert.deepEqual(await inlineErrors.allTextContents(),[
    'Enter a project name with at least 2 characters.','Select a planned start date.',
    'Enter a client or business unit.','Enter a country.','Add at least one project member.',
  ]);
  for (const field of [projectName,plannedStart,page.getByLabel('Client / business unit'),
    page.getByLabel('Country'),page.getByRole('button',{name:'Add or manage project members'})]) {
    assert.equal(await field.getAttribute('aria-invalid'),'true');
    assert.ok(await field.evaluate(el=>(el.getAttribute('aria-describedby')||'').split(/\s+/).some(id=>document.getElementById(id)?.classList.contains('pmo-field-error'))),'Invalid fields must reference their error text');
  }
  assert.equal(await page.getByRole('alertdialog').count(),0,'Correctable fields should keep the form available');
  assert.equal(await projectName.evaluate(el=>el===document.activeElement),true,'Focus should move to the first invalid field');
  await projectName.fill('Approved Browser Project');
  assert.equal(await projectName.getAttribute('aria-invalid'),null,'Correcting a field should clear its error');
  await page.setViewportSize({width:375,height:667});
  await projectName.press('Enter');
  assert.equal(await plannedStart.evaluate(el=>el===document.activeElement),true,'Keyboard submission should focus the next invalid field');
  assert.equal(await inlineErrors.count(),4);
  assert.equal(await projectName.inputValue(),'Approved Browser Project');
  await page.screenshot({path:'test-results/mobile-project-validation.png',animations:'disabled'});
  await page.setViewportSize({width:1440,height:900});
  const discardDraft=page.getByRole('button',{name:'Discard draft',exact:true});
  await discardDraft.waitFor();
  assert.equal(await page.getByText('Draft saved in this browser tab',{exact:true}).count(),0,'Draft status copy should not be rendered');
  assert.equal(await page.getByText('Project details stay editable until the request is submitted for approval.',{exact:true}).count(),0,'Redundant project footer copy should not be rendered');
  const footer=page.locator('.charter-actions');
  const footerDisplay=await footer.evaluate(el=>getComputedStyle(el).display);
  assert.equal(footerDisplay,'flex','Project actions should use the aligned footer layout');
  const discardBox=await discardDraft.boundingBox();
  const nextBoxBeforeReload=await page.getByRole('button',{name:'Next',exact:true}).boundingBox();
  assert.ok(discardBox && nextBoxBeforeReload && discardBox.x < nextBoxBeforeReload.x,'Discard draft should sit immediately before the primary action');
  assert.ok(discardBox && nextBoxBeforeReload && nextBoxBeforeReload.x-(discardBox.x+discardBox.width)>=12,'Footer actions should keep visible spacing between secondary and primary actions');
  assert.ok(discardBox && nextBoxBeforeReload && Math.abs(discardBox.y-nextBoxBeforeReload.y)<8,'Footer actions should share the same baseline');
  await page.reload();
  assert.equal(await page.getByLabel('Project name').inputValue(),'Approved Browser Project');
  // A separate tab has no session draft. Explicit workspace save/load is
  // private and resumable without cloning sessionStorage.
  await page.getByText('Workspace draft',{exact:true}).click();
  await page.getByRole('button',{name:'Save to workspace',exact:true}).click();
  await page.getByText('Workspace draft saved. You can load it on another device.',{exact:true}).waitFor();
  const resumeTab=await context.newPage();
  try{
    await resumeTab.goto(page.url(),{waitUntil:'networkidle'});
    await resumeTab.getByRole('heading',{name:'Create a project'}).waitFor();
    assert.equal(await resumeTab.getByRole('textbox',{name:'Project name',exact:true}).inputValue(),'');
    await resumeTab.getByText('Workspace draft',{exact:true}).click();
    await resumeTab.getByRole('button',{name:'Load saved draft',exact:true}).click();
    await resumeTab.getByText('Workspace draft loaded.',{exact:true}).waitFor();
    assert.equal(await resumeTab.getByRole('textbox',{name:'Project name',exact:true}).inputValue(),'Approved Browser Project');
    resumeTab.once('dialog',dialog=>dialog.accept());
    await resumeTab.getByRole('button',{name:'Clear saved draft',exact:true}).click();
    await resumeTab.getByText('Workspace draft cleared.',{exact:true}).waitFor();
    assert.equal(await resumeTab.getByRole('textbox',{name:'Project name',exact:true}).inputValue(),'Approved Browser Project');
  }finally{await resumeTab.close();}
  await page.getByText('Workspace draft',{exact:true}).click();
  await page.getByLabel('Client / business unit').fill('E2E Business Unit');
  await page.getByLabel('Country').fill('Malaysia');
  assert.equal(await plannedStart.getAttribute('aria-required'),null,'A date-picker button cannot use aria-required');
  assert.ok(await plannedStart.evaluate(el=>(el.getAttribute('aria-describedby')||'').split(/\s+/).some(id=>document.getElementById(id)?.textContent?.trim()==='Required')),'Planned start must announce its required state');
  await plannedStart.click();
  await readyCalendar(page,page.getByRole('dialog',{name:'Planned start date'}));
  await page.getByRole('dialog',{name:'Planned start date'}).getByRole('button',{name:'Today'}).click();
  const nextStep = page.getByRole('button',{name:'Next',exact:true});
  const memberPickerTrigger=page.getByRole('button',{name:'Add or manage project members'});
  const memberTriggerBox=await memberPickerTrigger.boundingBox();
  assert.ok(memberTriggerBox && memberTriggerBox.width>=32 && memberTriggerBox.height>=32,'Compact desktop member action must provide at least a 32px target');
  const memberIcon=await memberPickerTrigger.locator('svg').boundingBox();
  assert.ok(memberIcon && memberIcon.width===16 && memberIcon.height===16,'Add Member uses canonical 16px action artwork');
  const memberIconSlot=await memberPickerTrigger.locator('.pmo-icon[data-icon-purpose="action"]').boundingBox();
  assert.ok(memberIconSlot && memberIconSlot.width===16 && memberIconSlot.height===16,'Member action slot is owned by the shared icon role');
  const memberGlyph=memberPickerTrigger.locator('.pmo-icon[data-icon="person_add"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]');
  await memberGlyph.waitFor();
  assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Closed member picker uses its official outline glyph');
  const memberIconSignature=await memberGlyph.evaluate(svg=>{
    const shapes=[...svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use')];
    const box=svg.getBBox();
    return {geometry:shapes.map(shape=>({tag:shape.tagName,attributes:[...shape.attributes].filter(attribute=>attribute.name!=='class').map(attribute=>[attribute.name,attribute.value])})),
      painted:shapes.length>0&&(box.width>0||box.height>0)};
  });
  assert.ok(memberIconSignature.painted,'Add Member renders the canonical person-plus artwork');
  await memberPickerTrigger.click();
  await page.getByRole('dialog',{name:'Add project members'}).waitFor();
  assert.equal(await memberPickerTrigger.getAttribute('aria-expanded'),'true');
  assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus-fill','Expanded member picker uses its official filled counterpart');
  await page.getByLabel('Project name').click();
  assert.equal(await page.getByRole('dialog',{name:'Add project members'}).count(),0,'Member picker should close on outside click');
  assert.equal(await memberPickerTrigger.getAttribute('aria-expanded'),'false');
  assert.equal(await memberGlyph.getAttribute('data-icon-glyph'),'person-plus','Closing restores the outline without changing its icon family');
  await memberPickerTrigger.click();
  await page.locator('.team-option input:enabled').first().check();
  const projectRole=page.locator('.plan-role input').first();
  const roleGlyph=page.locator('.plan-role-control .pmo-icon[data-icon="person_add"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]').first();
  await roleGlyph.waitFor();
  const roleIconBox=await roleGlyph.boundingBox(),roleIconSlot=await page.locator('.plan-role-control .pmo-icon[data-icon-purpose="utility"]').first().boundingBox();
  assert.ok(roleIconBox&&roleIconBox.width===16&&roleIconBox.height===16&&roleIconSlot&&roleIconSlot.width===18&&roleIconSlot.height===18,'Member role uses an 18px utility slot with 16px artwork');
  const roleIconSignature=await roleGlyph.evaluate(svg=>[...svg.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon,use')].map(shape=>({
    tag:shape.tagName,attributes:[...shape.attributes].filter(attribute=>attribute.name!=='class').map(attribute=>[attribute.name,attribute.value])
  })));
  assert.deepEqual(roleIconSignature,memberIconSignature.geometry,'Project role reuses the complete resting Add Member glyph');
  await projectRole.fill('Delivery lead');
  assert.equal(await projectRole.inputValue(),'Delivery lead','Selected member role should remain directly editable');
  const roleInputFocus=await projectRole.evaluate(el=>({outline:getComputedStyle(el).outlineStyle,shadow:getComputedStyle(el).boxShadow}));
  assert.equal(roleInputFocus.outline,'none','Role input should not draw a second focus outline');
  assert.equal(roleInputFocus.shadow,'none','Role input should leave focus treatment to its parent control');
  const roleControlFocus=await page.locator('.plan-role-control').first().evaluate(el=>({outline:getComputedStyle(el).outlineStyle,width:getComputedStyle(el).outlineWidth}));
  assert.equal(roleControlFocus.outline,'solid','Role control should expose one system focus surface');
  assert.equal(roleControlFocus.width,'1px','Role control focus outline should stay subtle');
  // These are actual Chromium captures of the open, populated member picker.
  // Reuse the current private form draft and restore appearance/viewport afterwards.
  const memberPopup=page.getByRole('dialog',{name:'Add project members'});
  const memberViewport=page.viewportSize();
  const memberAppearance=await page.locator('html').evaluate(el=>({
    theme:el.getAttribute('data-theme'),accent:el.getAttribute('data-accent'),colorScheme:el.style.colorScheme,
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
    scrollX,scrollY,
  }));
  const memberPopupFindings=[];
  const selectedMemberNames=await page.locator('.member-token > span').allTextContents();
  assert.ok(selectedMemberNames.length>0,'The populated fixture includes a selected member');
  const testedMemberName=selectedMemberNames[0];
  const testedRemove=page.getByRole('button',{name:'Remove '+testedMemberName+' from project team',exact:true});
  try{
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const width of [1440,390,320])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===1440?900:844});
      await page.locator('html').evaluate((el,theme)=>{
        el.dataset.theme=theme;el.dataset.accent='blue';el.style.colorScheme=theme;
      },theme);
      await projectRole.scrollIntoViewIfNeeded();
      await projectRole.focus();
      await settleAppearance(page);
      const geometry=await memberPopup.evaluate(el=>{
        const r=el.getBoundingClientRect(),s=getComputedStyle(el);
        const role=el.querySelector('.plan-role-control'),field=role?.querySelector('input');
        const rr=role?.getBoundingClientRect(),fr=field?.getBoundingClientRect();
        const trigger=el.parentElement?.querySelector('.member-picker-trigger'),tr=trigger?.getBoundingClientRect();
        return {
          left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,
          viewportWidth:innerWidth,viewportHeight:innerHeight,documentWidth:document.documentElement.scrollWidth,
          scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,
          position:s.position,overflowY:s.overflowY,topLayer:el.matches(':popover-open'),
          visibleLeft:visualViewport?.offsetLeft??0,visibleTop:visualViewport?.offsetTop??0,
          visibleRight:(visualViewport?.offsetLeft??0)+(visualViewport?.width??innerWidth),
          visibleBottom:(visualViewport?.offsetTop??0)+(visualViewport?.height??innerHeight),
          triggerWidth:tr?.width,triggerHeight:tr?.height,coarsePointer:matchMedia('(pointer:coarse)').matches,
          roleInside:!!rr&&!!fr&&rr.left>=r.left&&rr.right<=r.right+1&&fr.left>=rr.left&&fr.right<=rr.right+1,
          roleFocused:field===document.activeElement,
          focus:role?getComputedStyle(role).outlineStyle:null,
          ring:role?getComputedStyle(role).outlineWidth:null,
        };
      });
      const filename='test-results/chromium-project-member-picker-'+theme+'-'+width+'.png';
      await page.screenshot({path:filename,animations:'disabled',caret:'hide'});
      console.log('Project member popup '+JSON.stringify({browser:'chromium',theme,width,filename,geometry}));
      const contextLabel=theme+' '+width+'px';
      if(geometry.left<geometry.visibleLeft||geometry.right>geometry.visibleRight+1||geometry.top<geometry.visibleTop||geometry.bottom>geometry.visibleBottom+1)
        memberPopupFindings.push({case:contextLabel,rule:'member-popup-outside-viewport',geometry});
      if(geometry.position!=='fixed'||!geometry.topLayer)
        memberPopupFindings.push({case:contextLabel,rule:'member-popup-placement-context',geometry});
      if(geometry.width<=0||geometry.height<=0||geometry.scrollWidth>geometry.clientWidth+1||geometry.documentWidth>width+1)
        memberPopupFindings.push({case:contextLabel,rule:'member-popup-overflow',geometry});
      const memberMinimum=(width<=900||geometry.coarsePointer)?44:32;
      if(!(geometry.triggerWidth>=memberMinimum)||!(geometry.triggerHeight>=memberMinimum))
        memberPopupFindings.push({case:contextLabel,rule:'member-trigger-compact-target',expected:memberMinimum,geometry});
      if(!geometry.roleInside||!geometry.roleFocused||geometry.focus!=='solid'||geometry.ring!=='1px')
        memberPopupFindings.push({case:contextLabel,rule:'member-role-geometry-or-focus',geometry});
      assert.equal(await projectRole.inputValue(),'Delivery lead','Visual inspection must preserve the current draft role');
      assert.equal(await memberPickerTrigger.getAttribute('aria-expanded'),'true','Member popup stays expanded across appearance and viewport changes');
      await page.keyboard.press('Escape');
      await memberPopup.waitFor({state:'hidden'});
      assert.equal(await memberPickerTrigger.evaluate(el=>el===document.activeElement),true,'Escape returns focus to the member trigger');
      await page.locator('.member-token-field').scrollIntoViewIfNeeded();
      const chipGeometry=await testedRemove.evaluate(el=>{
        const r=el.getBoundingClientRect(),chip=el.closest('.member-token'),cr=chip.getBoundingClientRect();
        const icon=el.querySelector('.pmo-icon'),slot=icon?.getBoundingClientRect(),glyph=icon?.querySelector('svg')?.getBoundingClientRect();
        return {width:r.width,height:r.height,left:r.left,right:r.right,chipLeft:cr.left,chipRight:cr.right,
          documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,
          iconPurpose:icon?.getAttribute('data-icon-purpose'),iconWidth:slot?.width,iconHeight:slot?.height,glyphWidth:glyph?.width,glyphHeight:glyph?.height};
      });
      const chipFilename='test-results/chromium-project-member-chip-'+theme+'-'+width+'.png';
      await page.screenshot({path:chipFilename,animations:'disabled',caret:'hide'});
      console.log('Project selected member '+JSON.stringify({browser:'chromium',theme,width,filename:chipFilename,geometry:chipGeometry}));
      if(chipGeometry.width<memberMinimum||chipGeometry.height<memberMinimum)
        memberPopupFindings.push({case:contextLabel,rule:'member-removal-compact-target',expected:memberMinimum,geometry:chipGeometry});
      if(chipGeometry.iconPurpose!=='action'||chipGeometry.iconWidth!==16||chipGeometry.iconHeight!==16||chipGeometry.glyphWidth!==16||chipGeometry.glyphHeight!==16)
        memberPopupFindings.push({case:contextLabel,rule:'member-removal-icon-geometry',geometry:chipGeometry});
      if(chipGeometry.left<chipGeometry.chipLeft||chipGeometry.right>chipGeometry.chipRight+1||chipGeometry.documentWidth>width+1)
        memberPopupFindings.push({case:contextLabel,rule:'member-removal-overflow',geometry:chipGeometry});
      await memberPickerTrigger.click();
      await memberPopup.waitFor();
    }
    // In the actual 320px draft, removing one person must preserve another.
    // Add a temporary selection solely to prove isolation, then restore the initial team.
    const additionalCheckbox=memberPopup.locator('.team-option input:enabled:not(:checked)').first();
    assert.ok(await additionalCheckbox.count(),'An independent active fixture member is available');
    const additionalName=await additionalCheckbox.evaluate(el=>el.closest('.plan-member').querySelector('.member-option-copy strong').textContent);
    await additionalCheckbox.check();
    const expectedOthers=(await page.locator('.member-token > span').allTextContents()).filter(name=>name!==testedMemberName);
    await page.keyboard.press('Escape');await memberPopup.waitFor({state:'hidden'});
    await testedRemove.click();
    assert.equal(await testedRemove.count(),0,'Removal removes exactly the named selected member');
    assert.deepEqual((await page.locator('.member-token > span').allTextContents()).sort(),expectedOthers.sort(),'Other selected members survive chip removal');
    await page.screenshot({path:'test-results/chromium-project-member-removed-dark-320.png',animations:'disabled',caret:'hide'});
    await memberPickerTrigger.click();await memberPopup.waitFor();
    const originalMember=memberPopup.locator('.plan-member').filter({has:page.getByText(testedMemberName,{exact:true})});
    const extraMember=memberPopup.locator('.plan-member').filter({has:page.getByText(additionalName,{exact:true})});
    assert.equal(await originalMember.getByRole('checkbox').isChecked(),false,'Removed person is unselected in the actual popup');
    assert.equal(await extraMember.getByRole('checkbox').isChecked(),true,'Independent person remains selected in the actual popup');
    await page.screenshot({path:'test-results/chromium-project-member-removed-picker-dark-320.png',animations:'disabled',caret:'hide'});
    await originalMember.getByRole('checkbox').check();
    await page.getByRole('textbox',{name:'Project role for '+testedMemberName,exact:true}).fill('Delivery lead');
    await extraMember.getByRole('checkbox').uncheck();
    assert.deepEqual((await page.locator('.member-token > span').allTextContents()).sort(),[...selectedMemberNames].sort(),'The original draft team is restored after remove and add-back');
    assert.equal(await page.getByRole('textbox',{name:'Project role for '+testedMemberName,exact:true}).inputValue(),'Delivery lead','The original project role is restored before the existing submission flow');
  }finally{
    if(memberViewport)await page.setViewportSize(memberViewport);
    await page.locator('html').evaluate((el,prior)=>{
      for(const name of ['theme','accent']){
        if(prior[name]===null)el.removeAttribute('data-'+name);else el.setAttribute('data-'+name,prior[name]);
      }
      el.style.colorScheme=prior.colorScheme;
      window.scrollTo(prior.scrollX,prior.scrollY);
    },memberAppearance);
    await settleAppearance(page);
    await page.emulateMedia({reducedMotion:memberAppearance.reducedMotion?'reduce':'no-preference'});
  }
  assert.deepEqual(memberPopupFindings,[],'Member popup visual geometry/focus findings require remediation; all actual popup and selected-chip captures are retained');
  await memberPickerTrigger.click();
  assert.equal(await memberPickerTrigger.getAttribute('aria-expanded'),'false');
  const deliveryMethod=page.getByRole('combobox',{name:'Delivery method',exact:true});
  await deliveryMethod.click();
  assert.deepEqual(await page.getByRole('option').allTextContents(),['Agile','Waterfall','Hybrid']);
  await page.getByRole('option',{name:'Agile',exact:true}).click();
  await nextStep.click();
  const approachCards=page.locator('.planning-approach-picker');
  await approachCards.waitFor();
  assert.deepEqual(await approachCards.getByRole('radio').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label'))),['Sprint-based','Epic-based','Continuous flow','Flexible']);
  assert.equal(await nextStep.isEnabled(),false,'An Agile planning approach must be explicitly selected');
  const cardTheme=await page.locator('html').getAttribute('data-theme');
  for (const theme of ['light','dark']) {
    await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,theme);
    for(const [layout,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
      await page.setViewportSize({width,height});
      await approachCards.scrollIntoViewIfNeeded();
      assert.ok(await approachCards.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Planning cards fit '+layout+' in '+theme);
      await approachCards.screenshot({path:'test-results/planning-approach-'+layout+'-'+theme+'.png',animations:'disabled'});
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,cardTheme);
  await approachCards.getByRole('radio',{name:'Continuous flow',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  await page.getByRole('region',{name:'Continuous flow board'}).waitFor();
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Flexible',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  await page.getByRole('region',{name:'Work queue',exact:true}).waitFor();
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Epic-based',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Epics',exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Sprint-based',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  const scheduleViews=page.getByRole('navigation',{name:'Schedule views'});
  const scheduleTools=page.getByRole('group',{name:'Schedule tools'});
  const scheduleControls=page.locator('.schedule-controls');
  const agilePlan=page.getByRole('region',{name:'Agile planning'});
  const draftBoard=agilePlan.getByRole('region',{name:'Sprint backlog'});
  assert.equal(await draftBoard.getByRole('region',{name:'Sprint 1',exact:true}).count(),0,'Sprint creation must remain optional');
  await draftBoard.getByRole('button',{name:'Create sprint'}).click();
  await page.getByLabel('Sprint name').fill('Sprint 1');
  await page.getByRole('button',{name:'Save sprint'}).click();
  const draftSprint=draftBoard.getByRole('region',{name:'Sprint 1',exact:true});
  await draftSprint.getByRole('button',{name:'Add story'}).click();
  await page.getByLabel('Story title').fill('Draft sprint assignment');
  await page.getByRole('button',{name:'Save story'}).click();
  await draftSprint.getByRole('button',{name:'Draft sprint assignment'}).click();
  await page.getByRole('combobox',{name:'Story sprint'}).getByText('Sprint 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Remove story'}).click();
  await draftBoard.getByRole('region',{name:'Backlog',exact:true}).getByRole('button',{name:'Add story'}).waitFor();
  assert.equal(await draftBoard.getByRole('button',{name:'Start sprint'}).count(),0);
  await draftBoard.getByRole('button',{name:'Create sprint'}).click();
  await page.getByLabel('Sprint name').fill('Sprint 2');
  await page.getByRole('button',{name:'Save sprint'}).click();
  await draftBoard.getByRole('region',{name:'Sprint 2',exact:true}).waitFor();
  await draftBoard.getByRole('button',{name:'Create sprint'}).click();
  await page.getByLabel('Sprint name').fill('Future planning');
  await page.getByRole('button',{name:'Save sprint'}).click();
  const futureSprint=draftBoard.getByRole('region',{name:'Future planning',exact:true});
  await futureSprint.getByRole('button',{name:'Edit sprint'}).click();
  await page.getByLabel('Sprint name').fill('Future release');
  await page.getByRole('button',{name:'Sprint start date'}).click();
  await readyCalendar(page,page.getByRole('dialog',{name:'Sprint start date'}));
  await page.getByRole('dialog',{name:'Sprint start date'}).getByRole('button',{name:'Today'}).click();
  await page.getByRole('button',{name:'Sprint end date'}).click();
  await readyCalendar(page,page.getByRole('dialog',{name:'Sprint end date'}));
  await page.getByRole('dialog',{name:'Sprint end date'}).getByRole('button',{name:'Today'}).click();
  await page.getByRole('button',{name:'Save sprint'}).click();
  await draftBoard.getByRole('region',{name:'Future release',exact:true}).waitFor();
  await draftBoard.getByRole('button',{name:'Create sprint'}).click();
  await page.getByLabel('Sprint name').fill('Temporary sprint');
  await page.getByRole('button',{name:'Save sprint'}).click();
  const temporary=draftBoard.getByRole('region',{name:'Temporary sprint',exact:true});
  await temporary.getByRole('button',{name:'Add story'}).click();
  await page.getByLabel('Story title').fill('Preserve this story');
  await page.getByRole('button',{name:'Save story'}).click();
  await temporary.getByRole('button',{name:'Edit sprint'}).click();
  await page.getByRole('button',{name:'Remove sprint'}).click();
  await page.getByRole('button',{name:'Confirm removal'}).click();
  await temporary.waitFor({state:'hidden'});
  const draftUnassigned=draftBoard.getByRole('region',{name:'Backlog',exact:true});
  await draftUnassigned.getByRole('button',{name:'Preserve this story'}).click();
  await page.getByRole('button',{name:'Remove story'}).click();
  await agilePlan.getByRole('button',{name:'Timeline',exact:true}).click();
  await agilePlan.getByRole('columnheader',{name:'Epic ID'}).waitFor();
  await page.mouse.move(0,0);
  const actionStyle = button => button.evaluate(el => {
    const style = getComputedStyle(el);
    return ['height','padding','borderRadius','fontSize','fontWeight','lineHeight','boxShadow']
      .map(key=>style[key]);
  });
  const nextAction = page.getByRole('button',{name:'Next',exact:true});
  const sharedStyle = await actionStyle(nextAction);
  for (const label of ['Back','Discard draft','Add epic','Add story']) {
    assert.deepEqual(await actionStyle(page.getByRole('button',{name:label,exact:true})),sharedStyle,
      label+' should match the Next button dimensions and typography');
  }
  assert.equal(await agilePlan.getByRole('button',{name:'Add story'}).evaluate(el=>getComputedStyle(el).backgroundColor),
    await nextAction.evaluate(el=>getComputedStyle(el).backgroundColor));
  await agilePlan.getByRole('columnheader',{name:'Summary'}).waitFor();
  await agilePlan.getByRole('button',{name:'Team',exact:true}).click();
  await agilePlan.getByRole('columnheader',{name:'Team member'}).waitFor();
  await agilePlan.getByRole('button',{name:'Timeline',exact:true}).click();
  await agilePlan.getByRole('button',{name:'Add epic'}).click();
  await page.getByLabel('Epic title').fill('Customer onboarding');
  await page.getByRole('button',{name:'Save epic'}).click();
  await agilePlan.getByRole('button',{name:'Add story'}).click();
  await page.getByRole('button',{name:'Save story'}).click();
  await page.getByText('Enter a title with at least 2 characters.').waitFor();
  await page.getByLabel('Story title').fill('Verify an email address');
  await page.getByLabel('User story and acceptance criteria').fill('As a customer I can verify my email so I can activate my account.');
  await page.getByRole('combobox',{name:'Parent epic'}).click();
  await page.getByRole('option',{name:'Customer onboarding'}).click();
  await page.getByRole('combobox',{name:'Story points'}).click();
  await page.getByRole('option',{name:'5',exact:true}).click();
  await page.getByRole('button',{name:'Save story'}).click();
  await agilePlan.getByRole('button',{name:'Epics',exact:true}).click();
  const epicToggle=agilePlan.getByRole('button',{name:'Collapse Customer onboarding'});
  await epicToggle.click();
  await agilePlan.getByRole('button',{name:'Verify an email address'}).waitFor({state:'hidden'});
  await agilePlan.getByRole('button',{name:'Expand Customer onboarding'}).click();
  const agileRow=agilePlan.getByRole('row').filter({hasText:'Verify an email address'});
  await agileRow.getByText('Backlog',{exact:true}).waitFor();
  await agileRow.getByText('5 pts',{exact:true}).waitFor();
  await agileRow.getByRole('button',{name:'Verify an email address'}).click();
  await page.getByRole('combobox',{name:'Story sprint'}).click();
  await page.getByRole('option',{name:'Sprint 2',exact:true}).click();
  await page.getByRole('button',{name:'Save story'}).click();
  await agilePlan.getByRole('button',{name:'Timeline',exact:true}).click();
  await agilePlan.getByRole('columnheader',{name:/Sprint 2/}).waitFor();
  await agilePlan.getByRole('row',{name:/Customer onboarding/}).getByText('Verify an email address').waitFor();
  const searchEpics=agilePlan.getByRole('searchbox',{name:'Search epics and stories'});
  await searchEpics.fill('no such epic');
  await agilePlan.getByText('No matching epics or stories.').waitFor();
  await searchEpics.clear();
  await page.screenshot({path:'test-results/project-sprint-timeline.png',animations:'disabled'});
  await agilePlan.getByRole('button',{name:'Sprints',exact:true}).click();
  await draftBoard.getByRole('region',{name:'Sprint 2',exact:true}).getByRole('button',{name:'Verify an email address'}).waitFor();
  // Switching the planning approach changes the view, not the underlying work.
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Continuous flow',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  const flowBoard=agilePlan.getByRole('region',{name:'Continuous flow board'});
  await flowBoard.getByRole('button',{name:'Verify an email address'}).waitFor();
  const flowTheme=await page.locator('html').getAttribute('data-theme');
  for(const theme of ['light','dark']) {
    await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,theme);
    for(const [layout,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
      await page.setViewportSize({width,height});
      assert.ok(await flowBoard.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Flow board fits '+layout+' in '+theme);
      await flowBoard.screenshot({path:'test-results/planning-continuous-flow-'+layout+'-'+theme+'.png',animations:'disabled'});
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,flowTheme);
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Flexible',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  await agilePlan.getByRole('region',{name:'Work queue',exact:true}).getByRole('button',{name:'Verify an email address'}).waitFor();
  await page.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await approachCards.getByRole('radio',{name:'Sprint-based',exact:true}).check();
  await page.getByRole('button',{name:'Use selected approach',exact:true}).click();
  await draftBoard.getByRole('region',{name:'Sprint 2',exact:true}).getByRole('button',{name:'Verify an email address'}).waitFor();
  // Capture and assert responsive layout in both themes, without changing saved preferences.
  const draftTheme=await page.locator('html').getAttribute('data-theme');
  for (const theme of ['light','dark']) {
    await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,theme);
    for (const [layout,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
      await page.setViewportSize({width,height});
      await draftBoard.scrollIntoViewIfNeeded();
      assert.ok(await draftBoard.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Draft backlog must fit its '+layout+' container in '+theme);
      await draftBoard.getByRole('region',{name:'Future release',exact:true}).getByRole('button',{name:'Add story'}).click({trial:true});
      await draftBoard.screenshot({path:'test-results/draft-sprint-backlog-'+layout+'-'+theme+'.png',animations:'disabled'});
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,draftTheme);
  await nextStep.click();
  await agilePlan.getByText('Verify an email address').waitFor();

  // Reopen the saved Agile draft in another tab so both delivery methods can complete independently.
  const draftEntry = await page.evaluate(()=>Object.entries(sessionStorage).find(([key])=>key.startsWith('pmo:project-draft:')));
  assert.ok(draftEntry);
  const agilePage = await page.context().newPage();
  await agilePage.goto(frontend);
  await agilePage.evaluate(([key,value])=>sessionStorage.setItem(key,value),draftEntry);
  await agilePage.goto(page.url());
  await agilePage.getByRole('textbox',{name:'Project name',exact:true}).fill('Browser Agile Charter');
  const agileNext = agilePage.getByRole('button',{name:'Next',exact:true});
  await agileNext.click();
  await agilePage.getByRole('button',{name:'Verify an email address'}).waitFor();
  await agileNext.click();
  const agileSubmission=agilePage.waitForResponse(response=>response.url().includes('/reviews/operations')&&response.request().method()==='POST');
  await agilePage.getByRole('button',{name:'Submit project for approval'}).click();
  const agileSubmissionResponse=await agileSubmission;
  assert.ok(agileSubmissionResponse.ok(),'The existing Agile charter submission succeeds');
  const agileSubmissionBody=await agileSubmissionResponse.json();
  await agilePage.getByRole('heading',{name:'Project submitted for approval'}).waitFor();
  await inspectProjectSubmissionLinks(agilePage,agileSubmissionBody.data?.id);
  await approve('PROJECT_CREATE','Browser Agile Charter');
  const makerToken = await agilePage.evaluate(()=>localStorage.getItem('access_token'));
  const capacityMember=(await request('/projects/team-options',makerToken)).find(member=>member.name==='Role Test Member');
  assert.ok(capacityMember);
  const workflowConfig={workTypes:['EPIC','STORY','TASK','MILESTONE'],statusLabels:{TODO:'Ready',IN_PROGRESS:'Building',BLOCKED:'Waiting',DONE:'Accepted'},estimateMode:'HOURS',views:['backlog','board','queue']};
  await request('/reviews/operations',makerToken,'POST',{kind:'PROJECT_CREATE',values:{name:'Browser hybrid workflow',deliveryMethod:'HYBRID',planningApproach:'FLOW'},summary:'Create Browser hybrid workflow',setup:{team:[{userId:capacityMember.id,plannedHours:8,projectRole:'Engineer'}],timeline:[{title:'Release commitment',start:'2026-12-10',end:'2026-12-10'}],backlog:[{id:crypto.randomUUID(),title:'Configured story',description:'',itemType:'STORY',priority:'MEDIUM',parentId:null,storyPoints:null,plannedHours:3.25,sprintNumber:null}],sprints:[],workflowConfig}});
  await approve('PROJECT_CREATE','Browser hybrid workflow');
  const configured=(await request('/projects',makerToken)).find(project=>project.name==='Browser hybrid workflow');
  assert.ok(configured);
  const configuredPage=await page.context().newPage();
  await configuredPage.goto(frontend+'/#/projects/'+configured.id+'/workspace');
  const configuredPlan=configuredPage.getByRole('region',{name:'Agile planning'});
  await configuredPlan.getByRole('region',{name:'Ready',exact:true}).getByText('Configured story').waitFor();
  await configuredPlan.getByText(/3.25 h/).waitFor();
  const ready=configuredPlan.getByRole('region',{name:'Ready',exact:true});
  await ready.getByRole('button',{name:'Release commitment',exact:true}).waitFor();
  await configuredPlan.getByRole('button',{name:'Work queue',exact:true}).click();
  const queue=configuredPlan.getByRole('region',{name:'Work queue',exact:true});
  await queue.getByRole('button',{name:'Release commitment',exact:true}).click();
  await configuredPage.getByRole('spinbutton',{name:'Queue rank'}).fill('10');
  await configuredPage.getByRole('combobox',{name:'Work assignee'}).click();
  await configuredPage.getByRole('option',{name:'Role Test Member',exact:true}).click();
  await configuredPage.getByRole('spinbutton',{name:'Planned hours'}).fill('8');
  await configuredPage.getByRole('button',{name:'Submit changes for approval'}).click();
  await configuredPage.getByRole('dialog',{name:'Release commitment'}).getByText('Changes submitted for independent approval.').waitFor();
  await approve('TASK_UPDATE','Edit work item Release commitment');
  await configuredPage.reload();
  await configuredPage.getByRole('button',{name:'Work queue',exact:true}).click();
  await queue.getByText(/Rank 10/).waitFor();
  assert.equal(await queue.locator('.agile-flow-story').first().getByRole('button',{name:'Release commitment',exact:true}).count(),1);
  await configuredPage.screenshot({path:'test-results/ranked-work-queue.png',animations:'disabled'});
  await configuredPlan.getByRole('button',{name:'Board',exact:true}).click();
  const targetColumn=configuredPlan.getByRole('region',{name:'Building',exact:true});
  await ready.locator('.agile-flow-story').filter({hasText:'Release commitment'}).dragTo(targetColumn);
  await configuredPage.getByText('Status update submitted for independent approval.').waitFor();
  await ready.getByRole('button',{name:'Release commitment',exact:true}).waitFor();
  await approve('TASK_UPDATE','Update work item Release commitment');
  await configuredPage.reload();
  await targetColumn.getByRole('button',{name:'Release commitment',exact:true}).waitFor();
  assert.equal(await configuredPlan.getByRole('button',{name:'Epics',exact:true}).count(),0);
  await configuredPage.screenshot({path:'test-results/hybrid-workflow.png',animations:'disabled'});
  await configuredPage.getByRole('button',{name:'Project info',exact:true}).click();
  await configuredPage.locator('.workflow-summary').getByText('Planned hours',{exact:true}).waitFor();
  await configuredPage.getByRole('button',{name:'Change workflow settings',exact:true}).click();
  const configDialog=configuredPage.getByRole('dialog',{name:'Change workflow settings'});
  await configDialog.getByText('Advanced workflow settings',{exact:true}).click();
  await configDialog.getByRole('textbox',{name:'To do status label'}).fill('Prepared');
  // Retain the actual state even if a strict geometry assertion diagnoses a regression.
  await configuredPage.screenshot({path:'test-results/project-workflow-amendment.png',animations:'disabled'});
  // Native checkbox labels own their full target and keep their caption beside
  // the input, including inside the task dialog's ordinary grid-field layout.
  const workflowOptions=await configDialog.locator('.workflow-toggle.pmo-native-option').evaluateAll(labels=>labels.map(label=>{
    const input=label.querySelector('input[type="checkbox"]'),control=input.getBoundingClientRect(),target=label.getBoundingClientRect();
    const textNodes=[...label.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim());
    const rects=textNodes.flatMap(node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()];}).filter(rect=>rect.width>0);
    return {text:label.textContent.trim(),checked:input.checked,disabled:input.disabled,display:getComputedStyle(label).display,
      width:target.width,height:target.height,inputLeft:control.left,inputRight:control.right,
      inputCentre:(control.top+control.bottom)/2,
      captions:rects.map(rect=>({left:rect.left,right:rect.right,centre:(rect.top+rect.bottom)/2})),targetRight:target.right};
  }));
  assert.ok(workflowOptions.length>=10,'Actual workflow options must be present for layout acceptance');
  for(const option of workflowOptions){
    assert.ok(option.width>=32&&option.height>=32,'Desktop checkbox label supplies its compact target: '+JSON.stringify(option));
    assert.equal(option.captions.length,1,'Workflow option caption remains on one readable line: '+JSON.stringify(option));
    assert.ok(option.captions[0].left>=option.inputRight+7&&option.captions[0].right<=option.targetRight+1,
      'Workflow caption sits beside its checkbox and inside the label: '+JSON.stringify(option));
    assert.ok(Math.abs(option.captions[0].centre-option.inputCentre)<=4,
      'Workflow checkbox and caption share a row: '+JSON.stringify(option));
  }
  assert.equal(workflowOptions.find(option=>option.text==='Use custom project workflow')?.checked,true);
  for(const type of ['Task','Milestone']){
    const option=workflowOptions.find(option=>option.text===type);
    assert.ok(option?.checked&&option.disabled,'Hybrid required work types retain their checked/disabled state: '+type);
  }

  // The original viewport retains the upper form. Capture the scroll owner's
  // remaining content with overlap so no required planning choice is unseen.
  const workflowBody=configDialog.locator('.premium-compose-body');
  const workflowFocus=await configuredPage.evaluateHandle(()=>document.activeElement);
  const workflowDraft=async()=>configDialog.locator('input,[role="combobox"]').evaluateAll(controls=>controls.map(control=>({
    tag:control.tagName,type:control.getAttribute('type'),name:control.getAttribute('aria-label'),
    value:'value' in control?control.value:null,checked:'checked' in control?control.checked:null,
    disabled:'disabled' in control?control.disabled:null,text:control.getAttribute('role')==='combobox'?control.textContent.trim():null
  })));
  const workflowDraftBefore=await workflowDraft();
  const workflowScroll=await workflowBody.evaluate(body=>({top:body.scrollTop,left:body.scrollLeft,
    height:body.clientHeight,contentHeight:body.scrollHeight}));
  const workflowMaximum=Math.max(0,workflowScroll.contentHeight-workflowScroll.height);
  assert.ok(workflowScroll.height>192,'Expanded workflow has a measurable viewport for overlapping body inspection');
  const workflowPositions=[0];
  while(workflowPositions.at(-1)<workflowMaximum){
    workflowPositions.push(Math.min(workflowMaximum,workflowPositions.at(-1)+workflowScroll.height-96));
    assert.ok(workflowPositions.length<=4,'Workflow capture remains bounded and must not silently omit an extra body band');
  }
  const workflowViews=[],workflowSeen=new Set();
  let workflowTargets=[];
  try{
    for(const [index,position] of workflowPositions.entries()){
      await workflowBody.evaluate((body,top)=>body.scrollTo({top,left:0,behavior:'instant'}),position);
      await configuredPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const view=await workflowBody.evaluate(body=>{
        const bounds=body.getBoundingClientRect(),top=bounds.top+body.clientTop,left=bounds.left+body.clientLeft;
        const bottom=top+body.clientHeight,right=left+body.clientWidth;
        const targets=[...body.querySelectorAll('summary,.hint,legend,label,[role="combobox"]')]
          .filter(target=>{const rect=target.getBoundingClientRect();return rect.width>0&&rect.height>0;})
          .map((target,index)=>{
            const rect=target.getBoundingClientRect();
            return {index,text:target.textContent.replace(/\s+/g,' ').trim(),
              visible:rect.top>=top-1&&rect.bottom<=bottom+1&&rect.left>=left-1&&rect.right<=right+1};
          });
        return {top:body.scrollTop,left:body.scrollLeft,height:body.clientHeight,contentHeight:body.scrollHeight,targets};
      });
      assert.ok(Math.abs(view.top-position)<=1,'Workflow body reaches each planned capture band');
      assert.equal(view.height,workflowScroll.height,'Workflow viewport height remains stable while scrolling');
      assert.equal(view.contentHeight,workflowScroll.contentHeight,'Scrolling does not change the workflow draft layout');
      assert.equal(view.left,0,'Workflow controls require no horizontal panning');
      if(index){
        const previous=workflowViews.at(-1);
        assert.ok(previous.top+previous.height-view.top>=95,'Adjacent workflow captures retain at least 95px of actual overlap');
      }
      const names=view.targets.map(target=>target.text);
      if(index)assert.deepEqual(names,workflowTargets,'Every capture observes the same actual workflow controls');
      else workflowTargets=names;
      for(const target of view.targets)if(target.visible)workflowSeen.add(target.index);
      const filename=index===0&&Math.abs(workflowScroll.top)<=1?'project-workflow-amendment.png':
        'project-workflow-amendment-body-view-'+(index+1)+'.png';
      if(filename!=='project-workflow-amendment.png'){
        await configuredPage.screenshot({path:'test-results/'+filename,animations:'disabled'});
      }
      workflowViews.push({filename,top:view.top,height:view.height,visible:view.targets.filter(target=>target.visible).map(target=>target.text)});
      if(index===workflowPositions.length-1){
        for(const name of ['Board','Timeline','Team']){
          assert.ok(view.targets.some(target=>target.text===name&&target.visible),'Lower workflow view actually displays '+name);
        }
      }
    }
    assert.equal(workflowSeen.size,workflowTargets.length,'Every actual workflow caption, field, legend and summary appears fully in at least one capture');
    assert.ok(workflowViews.at(-1).top+workflowViews.at(-1).height>=workflowScroll.contentHeight-1,
      'The final workflow view includes the bottom of the actual scroll content');
    for(const name of ['Cancel','Submit workflow for approval']){
      const target=await configDialog.getByRole('button',{name,exact:true}).evaluate(button=>{
        const rect=button.getBoundingClientRect();
        return {width:rect.width,height:rect.height,contained:rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight};
      });
      assert.ok(target.contained&&target.width>=32&&target.height>=32,'Workflow footer remains visible and operable: '+name);
    }
    console.log('PMO_WORKFLOW_AMENDMENT_COVERAGE '+JSON.stringify({engine:'chromium',viewport:configuredPage.viewportSize(),
      contentHeight:workflowScroll.contentHeight,targets:workflowTargets,views:workflowViews}));
  }finally{
    await workflowBody.evaluate((body,prior)=>body.scrollTo({top:prior.top,left:prior.left,behavior:'instant'}),workflowScroll);
    await workflowFocus.evaluate(element=>{if(element instanceof HTMLElement&&element.isConnected)element.focus({preventScroll:true});});
  }
  assert.deepEqual(await workflowDraft(),workflowDraftBefore,'Visual body inspection preserves values, selections and required disabled work types');
  const workflowRestored=await workflowBody.evaluate(body=>({top:body.scrollTop,left:body.scrollLeft}));
  assert.deepEqual(workflowRestored,{top:workflowScroll.top,left:workflowScroll.left},'Workflow inspection restores the original scroll position');
  assert.ok(await workflowFocus.evaluate(element=>element===document.activeElement),'Workflow inspection restores the original focused field');
  await workflowFocus.dispose();
  await configDialog.getByRole('button',{name:'Submit workflow for approval'}).click();
  const pendingConfig=configuredPage.getByRole('link',{name:'Workflow settings change · Pending approval'});
  await pendingConfig.waitFor();
  assert.equal((await request('/projects/'+configured.id,makerToken)).workflowConfig.statusLabels.TODO,'Ready');
  await approve('PROJECT_UPDATE','Change workflow settings for Browser hybrid workflow');
  await configuredPage.reload();
  await configuredPage.locator('.workflow-summary').getByText(/Prepared/).waitFor();
  await configuredPage.getByRole('button',{name:'Backlog',exact:true}).click();
  await configuredPlan.getByRole('region',{name:'Prepared',exact:true}).getByText('Configured story').waitFor();
  await configuredPage.getByRole('button',{name:'Timeline',exact:true}).click();
  await configuredPage.getByText('Release commitment',{exact:true}).waitFor();
  await configuredPage.getByRole('button',{name:'Analytics',exact:true}).click();
  const analyticsPanel=configuredPage.getByRole('region',{name:'Delivery analytics'});
  await analyticsPanel.getByRole('region',{name:'Work status'}).waitFor();
  await analyticsPanel.getByText('No recorded sprint completion yet.').waitFor();
  await configuredPage.screenshot({path:'test-results/project-analytics-desktop.png',animations:'disabled'});
  await configuredPage.getByRole('button',{name:'Capacity',exact:true}).click();
  const capacityPanel=configuredPage.getByRole('region',{name:'Resource capacity'});
  await capacityPanel.getByRole('rowheader',{name:/Role Test Member/}).waitFor();
  const capacityTheme=await configuredPage.locator('html').getAttribute('data-theme');
  await configuredPage.screenshot({path:'test-results/project-capacity-desktop.png',animations:'disabled'});
  await configuredPage.locator('html').evaluate(el=>el.dataset.theme='dark');
  await configuredPage.screenshot({path:'test-results/project-capacity-desktop-dark.png',animations:'disabled'});
  await configuredPage.locator('html').evaluate((el,value)=>el.dataset.theme=value,capacityTheme);
  await configuredPage.setViewportSize({width:390,height:844});
  const assertCapacityHeading=async()=>{
    const heading=await capacityPanel.getByRole('columnheader',{name:'Available',exact:true}).evaluate(el=>{
      const range=document.createRange();range.selectNodeContents(el);
      const fragments=[...range.getClientRects()].filter(rect=>rect.width>0),cell=el.getBoundingClientRect();
      const region=el.closest('.pmo-table-region');
      return {lines:[...new Set(fragments.map(rect=>Math.round(rect.top)))].length,
        contained:fragments.every(rect=>rect.left>=cell.left-1&&rect.right<=cell.right+1),
        localScroll:region.scrollWidth>region.clientWidth,tabIndex:region.tabIndex};
    });
    assert.deepEqual(heading,{lines:1,contained:true,localScroll:true,tabIndex:0},
      'Available remains one whole word inside the locally scrollable capacity table');
  };
  await assertCapacityHeading();
  await configuredPage.screenshot({path:'test-results/project-capacity-mobile.png',fullPage:true,animations:'disabled'});
  await configuredPage.locator('html').evaluate(el=>el.dataset.theme='dark');
  await assertCapacityHeading();
  await configuredPage.screenshot({path:'test-results/project-capacity-mobile-dark.png',fullPage:true,animations:'disabled'});
  await configuredPage.locator('html').evaluate((el,value)=>el.dataset.theme=value,capacityTheme);
  assert.ok(await configuredPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Capacity page must not cause horizontal overflow');
  await configuredPage.close();
  const approvedAgile = (await request('/projects',makerToken)).find(project=>project.name==='Browser Agile Charter');
  assert.ok(approvedAgile);
  assert.equal(approvedAgile.planningApproach,'SPRINT');
  const workspaceSearch=agilePage.getByRole('searchbox',{name:'Search workspace'});
  await workspaceSearch.fill('Browser Agile Charter');
  const projectResult=agilePage.getByRole('region',{name:'Search results'}).getByRole('link',{name:'Browser Agile Charter',exact:true});
  await projectResult.waitFor();
  await workspaceSearch.press('ArrowDown');
  assert.equal(await projectResult.evaluate(el=>el===document.activeElement),true,'Keyboard search should focus the first result');
  assert.equal(await workspaceSearch.locator('..').evaluate(el=>getComputedStyle(el).outlineStyle),'none','Search input wrapper loses focus when result receives focus');
  await projectResult.press('Enter');
  await agilePage.getByRole('heading',{name:'Browser Agile Charter'}).waitFor();
  await workspaceSearch.fill('Verify an email address');
  await agilePage.getByRole('region',{name:'Search results'}).getByRole('link',{name:/Verify an email address/}).waitFor();
  await agilePage.screenshot({path:'test-results/workspace-search-desktop.png',animations:'disabled'});
  await agilePage.getByRole('region',{name:'Search results'}).getByRole('link',{name:/Verify an email address/}).click();
  const linkedStory=agilePage.getByRole('dialog',{name:'Verify an email address'});
  await linkedStory.waitFor();
  await linkedStory.getByRole('button',{name:'Cancel'}).click();
  await linkedStory.waitFor({state:'hidden'});
  assert.ok(!agilePage.url().includes('workItem='),'Closing a linked work item clears its URL selection');
  const liveBacklog = agilePage.getByRole('region',{name:'Agile planning'});
  await liveBacklog.getByRole('region',{name:'Future release',exact:true}).waitFor();
  const approvedSprintDetails=await request('/projects/'+approvedAgile.id,makerToken);
  const future=approvedSprintDetails.sprints.find(sprint=>sprint.name==='Future release');
  assert.ok(future.startDate && future.endDate,'Draft sprint dates must survive approval');
  assert.equal(future.startDate.slice(0,10),future.endDate.slice(0,10));
  assert.ok(!approvedSprintDetails.sprints.some(sprint=>sprint.name==='Temporary sprint'));
  const sprintTwo=liveBacklog.getByRole('region',{name:'Sprint 2',exact:true});
  const disclosure=sprintTwo.getByRole('button',{name:'Sprint 2',exact:true});
  await disclosure.click();
  assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
  assert.equal(await sprintTwo.getByRole('button',{name:'Verify an email address'}).count(),0);
  await disclosure.press('Enter');
  await sprintTwo.getByRole('button',{name:'Verify an email address'}).waitFor();
  await liveBacklog.getByLabel('Search sprint backlog').click();
  await liveBacklog.getByLabel('Search sprint backlog').fill('no matching story');
  assert.equal(await sprintTwo.getByRole('button',{name:'Verify an email address'}).count(),0);
  await liveBacklog.getByLabel('Search sprint backlog').fill('');
  await liveBacklog.screenshot({path:'test-results/approved-sprint-backlog.png',animations:'disabled'});
  await agilePage.setViewportSize({width:390,height:844});
  assert.ok(await liveBacklog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'The mobile backlog should fit its container');
  await agilePage.locator('.navigation-drawer .app-sidebar[inert]').waitFor({state:'attached'});
  await sprintTwo.getByRole('button',{name:'Verify an email address'}).click({trial:true});
  await liveBacklog.screenshot({path:'test-results/approved-sprint-backlog-mobile.png',animations:'disabled'});
  await agilePage.setViewportSize({width:1440,height:900});
  await liveBacklog.getByRole('button',{name:'Verify an email address'}).click();
  const liveStory = agilePage.getByRole('dialog',{name:'Verify an email address'});
  await liveStory.getByRole('combobox',{name:'Story points'}).getByText('5',{exact:true}).waitFor();
  await liveStory.getByRole('combobox',{name:'Story sprint'}).getByText('Sprint 2').waitFor();
  await liveStory.getByRole('combobox',{name:'Story sprint'}).click();
  await liveStory.getByRole('option',{name:'Backlog',exact:true}).click();
  await liveStory.getByRole('button',{name:'Submit changes for approval'}).click();
  await liveStory.getByText('Changes submitted for independent approval.').waitFor();
  await liveStory.getByRole('button',{name:'Cancel'}).click();
  await liveBacklog.getByRole('region',{name:'Sprint 2',exact:true}).getByRole('link',{name:/Move to Backlog.*Pending approval/}).waitFor();
  await approve('TASK_UPDATE','Verify an email address');
  await agilePage.reload();
  const unscheduled=liveBacklog.getByRole('region',{name:'Backlog',exact:true});
  await unscheduled.getByRole('button',{name:'Verify an email address'}).waitFor();
  await unscheduled.getByRole('button',{name:'Add story'}).click();
  const addStory = agilePage.getByRole('dialog',{name:'Add story'});
  assert.equal(await addStory.getByRole('textbox').count(),1);
  await addStory.getByLabel('Story title').fill('Recover my account');
  await addStory.getByRole('button',{name:'Submit story for approval'}).click();
  await agilePage.getByText('Story submitted for independent approval.').waitFor();
  await unscheduled.getByRole('link',{name:/Recover my account.*Pending approval/}).waitFor();
  await approve('TASK_CREATE','Recover my account');
  await agilePage.reload();
  const recoveryRow = unscheduled.locator('.sprint-story').filter({hasText:'Recover my account'});
  await recoveryRow.getByTitle('Unestimated').waitFor();
  await recoveryRow.getByRole('button',{name:'Recover my account'}).click();
  const recovery = agilePage.getByRole('dialog',{name:'Recover my account'});
  await recovery.getByLabel('User story and acceptance criteria').fill('A verified customer receives a recovery link.');
  await recovery.getByRole('combobox',{name:'Detail parent work item'}).click();
  await recovery.getByRole('option',{name:'Customer onboarding'}).click();
  await recovery.getByRole('combobox',{name:'Story points'}).click();
  await recovery.getByRole('option',{name:'3',exact:true}).click();
  await recovery.getByRole('combobox',{name:'Story sprint'}).click();
  await recovery.getByRole('option',{name:'Sprint 2',exact:true}).click();
  await recovery.getByRole('button',{name:'Submit changes for approval'}).click();
  await recovery.getByText('Changes submitted for independent approval.').waitFor();
  await approve('TASK_UPDATE','Recover my account');
  const approvedItems = await request('/projects/'+approvedAgile.id+'/tasks',makerToken);
  const refined = approvedItems.find(item=>item.title==='Recover my account');
  assert.equal(refined.parentId,approvedItems.find(item=>item.title==='Customer onboarding').id);
  assert.deepEqual([refined.storyPoints,refined.sprintNumber,refined.description],[3,2,'A verified customer receives a recovery link.']);
  await agilePage.reload();
  await liveBacklog.getByRole('button',{name:'Create sprint'}).click();
  const newSprint=agilePage.getByRole('dialog',{name:'Create sprint'});
  await newSprint.getByLabel('Sprint name').fill('Onboarding pilot');
  await newSprint.getByRole('button',{name:'Submit sprint for approval'}).click();
  await liveBacklog.getByRole('link',{name:/Onboarding pilot.*Pending approval/}).waitFor();
  await approve('SPRINT_CREATE','Onboarding pilot');
  await agilePage.reload();
  const pilot=liveBacklog.getByRole('region',{name:'Onboarding pilot',exact:true});
  await pilot.getByRole('button',{name:'Add story'}).click();
  await addStory.getByLabel('Story title').fill('Confirm pilot enrollment');
  await addStory.getByRole('button',{name:'Submit story for approval'}).click();
  await pilot.getByRole('link',{name:/Confirm pilot enrollment.*Pending approval/}).waitFor();
  await pilot.getByText(/Planned · 0 stories/).waitFor();
  assert.deepEqual(await pilot.locator('.sprint-estimate-value').allTextContents(),['0','0','0']);
  for(const label of ['To do','Active / blocked','Done'])await pilot.locator('.sprint-estimates').getByText(label,{exact:true}).waitFor();
  await approve('TASK_CREATE','Confirm pilot enrollment');
  await agilePage.reload();
  await pilot.getByRole('button',{name:'Confirm pilot enrollment'}).waitFor();
  await pilot.getByRole('button',{name:'Start sprint'}).click();
  await pilot.getByRole('link',{name:/Start Onboarding pilot.*Pending approval/}).waitFor();
  await approve('SPRINT_START','Onboarding pilot');
  await agilePage.reload();
  await pilot.getByRole('button',{name:'Complete sprint'}).click();
  await pilot.getByRole('link',{name:/Complete Onboarding pilot.*Pending approval/}).waitFor();
  await approve('SPRINT_COMPLETE','Onboarding pilot');
  await agilePage.reload();
  await unscheduled.getByRole('button',{name:'Confirm pilot enrollment'}).waitFor();
  await pilot.getByText(/Completed.*0 stories/).waitFor();
  await agilePage.getByRole('button',{name:'Analytics',exact:true}).click();
  const measuredAnalytics=agilePage.getByRole('region',{name:'Delivery analytics'});
  await measuredAnalytics.getByRole('combobox',{name:'Analytics sprint'}).click();
  await measuredAnalytics.getByRole('option',{name:'Onboarding pilot',exact:true}).click();
  await measuredAnalytics.getByRole('img',{name:/Burndown for Onboarding pilot/}).waitFor();
  await measuredAnalytics.getByRole('region',{name:'Sprint velocity'}).getByText('Onboarding pilot',{exact:false}).waitFor();
  const assertAnalyticsReadability=async label=>{
    await agilePage.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const chart=await measuredAnalytics.getByRole('img',{name:/Burndown for Onboarding pilot/}).evaluate(svg=>{
      const bounds=svg.getBoundingClientRect();
      return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,
        bounds:{left:bounds.left,right:bounds.right,top:bounds.top,bottom:bounds.bottom},
        series:[...svg.querySelectorAll('polyline')].map(line=>line.points.numberOfItems),
        points:svg.querySelectorAll('circle').length,
        labels:[...svg.querySelectorAll('text')].map(text=>{
          const rect=text.getBoundingClientRect(),matrix=text.getScreenCTM(),font=parseFloat(getComputedStyle(text).fontSize);
          return {text:text.textContent,left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,
            width:rect.width,height:rect.height,font,
            renderedX:matrix?font*Math.hypot(matrix.a,matrix.b):0,
            renderedY:matrix?font*Math.hypot(matrix.c,matrix.d):0};
        })};
    });
    assert.equal(chart.labels.length,7,label+' retains five axis values and both endpoint dates');
    assert.deepEqual(chart.series,[2,2],label+' retains both recorded measurements in each approved series');
    assert.equal(chart.points,2,label+' retains each measured remaining-value point');
    assert.ok(chart.pageWidth<=chart.viewport+1,label+' must not overflow the page');
    for(const text of chart.labels){
      // SVG CSS font-size alone misses the viewBox transform that caused the defect.
      assert.ok(text.renderedX>=11.9&&text.renderedY>=11.9,
        label+' chart text must render at the 12px caption minimum: '+JSON.stringify(text));
      assert.ok(text.width>0&&text.height>0&&text.left>=chart.bounds.left-1&&text.right<=chart.bounds.right+1&&
        text.top>=chart.bounds.top-1&&text.bottom<=chart.bounds.bottom+1,
        label+' chart text must fit its visible SVG: '+JSON.stringify(text));
    }
    for(let i=0;i<chart.labels.length;i++)for(let j=i+1;j<chart.labels.length;j++){
      const a=chart.labels[i],b=chart.labels[j];
      assert.ok(Math.min(a.right,b.right)-Math.max(a.left,b.left)<=.5||
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=.5,
        label+' chart labels must not overlap: '+a.text+' / '+b.text);
    }
    const scroll=await agilePage.evaluate(()=>({x:scrollX,y:scrollY}));
    const summary=measuredAnalytics.locator('summary').filter({hasText:'Recorded approval measurements'});
    await summary.click();
    const history=measuredAnalytics.getByRole('region',{name:'Recorded approval measurements',exact:true});
    const words=await history.evaluate(region=>({
      tabIndex:region.tabIndex,width:region.clientWidth,scrollWidth:region.scrollWidth,
      cells:[...region.querySelectorAll('tbody td:nth-child(2),tbody td:nth-child(3)')].map(cell=>{
        const range=document.createRange();range.selectNodeContents(cell);
        const fragments=[...range.getClientRects()].filter(rect=>rect.width>0),bounds=cell.getBoundingClientRect();
        return {text:cell.textContent.trim(),lines:new Set(fragments.map(rect=>Math.round(rect.top))).size,
          contained:fragments.every(rect=>rect.left>=bounds.left-1&&rect.right<=bounds.right+1)};
      })
    }));
    assert.deepEqual(words.cells.map(cell=>cell.text),['START','points','COMPLETE','points'],
      label+' preserves the recorded event and unit values');
    for(const cell of words.cells)assert.ok(cell.lines===1&&cell.contained,
      label+' short event/unit values must remain whole words: '+JSON.stringify(cell));
    if(chart.viewport<=390)assert.ok(words.tabIndex===0&&words.scrollWidth>words.width,
      label+' recorded measurements retain their keyboard-accessible local scroll region');
    await summary.click();
    await measuredAnalytics.getByRole('combobox',{name:'Analytics sprint'}).evaluate(el=>el.focus({preventScroll:true}));
    await agilePage.evaluate(value=>scrollTo({left:value.x,top:value.y,behavior:'instant'}),scroll);
    console.log('PMO_ANALYTICS_READABILITY '+JSON.stringify({label,viewport:chart.viewport,
      minimumRenderedFont:Math.min(...chart.labels.flatMap(text=>[text.renderedX,text.renderedY])),
      labels:chart.labels.length,series:chart.series,points:chart.points,history:words}));
  };
  const analyticsTheme=await agilePage.locator('html').getAttribute('data-theme');
  await assertAnalyticsReadability('desktop');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-desktop.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate(el=>el.dataset.theme='dark');
  await assertAnalyticsReadability('desktop dark');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-desktop-dark.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate((el,value)=>el.dataset.theme=value,analyticsTheme);
  await agilePage.setViewportSize({width:390,height:844});
  await assertAnalyticsReadability('390 light');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-mobile.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate(el=>el.dataset.theme='dark');
  await assertAnalyticsReadability('390 dark');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-mobile-dark.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate((el,value)=>el.dataset.theme=value,analyticsTheme);
  assert.ok(await agilePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Analytics must fit a mobile viewport');
  await agilePage.setViewportSize({width:320,height:844});
  await assertAnalyticsReadability('320 light');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-320.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate(el=>el.dataset.theme='dark');
  await assertAnalyticsReadability('320 dark');
  await agilePage.screenshot({path:'test-results/project-analytics-sprint-320-dark.png',fullPage:true,animations:'disabled'});
  await agilePage.locator('html').evaluate((el,value)=>el.dataset.theme=value,analyticsTheme);
  await agilePage.setViewportSize({width:1440,height:900});
  await agilePage.getByRole('button',{name:'Project info',exact:true}).click();
  await agilePage.getByRole('button',{name:'Change planning approach',exact:true}).click();
  await agilePage.getByRole('dialog',{name:'Change planning approach'}).getByRole('radio',{name:'Continuous flow',exact:true}).check();
  await agilePage.getByRole('button',{name:'Submit approach for approval'}).click();
  await agilePage.getByText('Planning approach submitted for independent approval.').waitFor();
  assert.equal((await request('/projects/'+approvedAgile.id,makerToken)).planningApproach,'SPRINT');
  await agilePage.getByRole('link',{name:'Planning approach change · Pending approval'}).waitFor();
  await approve('PROJECT_UPDATE','Change planning approach to Continuous flow');
  await agilePage.reload();
  await agilePage.getByRole('button',{name:'Backlog',exact:true}).click();
  await liveBacklog.getByRole('region',{name:'Continuous flow board'}).getByRole('button',{name:'Verify an email address'}).waitFor();
  assert.equal((await request('/projects/'+approvedAgile.id,makerToken)).planningApproach,'FLOW');
  await liveBacklog.getByRole('button',{name:'Sprints',exact:true}).click();
  await liveBacklog.getByRole('region',{name:'Future release',exact:true}).waitFor();
  await agilePage.close();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await deliveryMethod.click();
  await page.getByRole('option',{name:'Waterfall',exact:true}).click();
  await nextStep.click();
  await scheduleControls.getByRole('button',{name:'Add task'}).click();
  const taskEditor=page.getByRole('dialog',{name:'Edit work item'});
  const taskTitle=taskEditor.getByRole('textbox',{name:'Task name',exact:true});
  const taskDone=taskEditor.getByRole('button',{name:'Done',exact:true});
  assert.equal(await taskTitle.evaluate(el=>el===document.activeElement),true,'Add work should open and focus the task editor');
  await taskDone.click();
  await taskEditor.getByText('Enter a task name.',{exact:true}).waitFor();
  assert.equal(await taskTitle.getAttribute('aria-invalid'),'true');
  assert.equal(await taskTitle.evaluate(el=>el===document.activeElement),true,'An invalid task should focus its first invalid field');
  await taskTitle.fill('Discovery');
  assert.equal(await taskTitle.getAttribute('aria-invalid'),null);
  const taskStart=taskEditor.getByRole('button',{name:'Start date',exact:true});
  assert.ok(await taskStart.getAttribute('aria-describedby'),'Scheduled start retains its required-field description');
  await chooseDate('Start date','2026-12-01',taskEditor);
  await taskEditor.getByLabel('Duration (calendar days)',{exact:true}).fill('16');
  await taskEditor.getByLabel('Planned hours',{exact:true}).fill('8.25');
  const taskAssignee=taskEditor.getByRole('combobox',{name:'Assignee for task 1'});
  if ((await taskAssignee.innerText()).includes('Select an option')) {
    await taskAssignee.click();
    await page.getByRole('option').first().click();
  }
  const assignedName=await taskAssignee.locator('.smart-value').innerText();
  await taskDone.click();
  await taskEditor.waitFor({state:'hidden'});
  await scheduleViews.getByRole('button',{name:'List',exact:true}).click();
  const scheduleList=page.getByRole('table',{name:'Scheduled work'});
  const discoveryRow=scheduleList.getByRole('row').filter({hasText:'Discovery'});
  await discoveryRow.getByRole('cell',{name:assignedName,exact:true}).waitFor();
  assert.deepEqual(await scheduleList.getByRole('columnheader').allTextContents(),['Work item','Assignee','Dates','Estimate']);
  const listFilter=scheduleTools.getByRole('searchbox',{name:'Filter schedule'});
  await listFilter.fill('nonexistent work item');
  await page.getByText('No work matches your search.',{exact:true}).waitFor();
  await listFilter.clear();
  await discoveryRow.getByRole('button',{name:'Discovery',exact:true}).click();
  assert.equal(await taskTitle.inputValue(),'Discovery');
  await taskDone.click();
  await page.screenshot({path:'test-results/project-schedule-list.png',animations:'disabled'});
  await page.setViewportSize({width:375,height:760});
  const listBox=await scheduleList.boundingBox();
  assert.ok(listBox && listBox.x>=0 && listBox.x+listBox.width<=375,'The work list should reflow without horizontal overflow');
  await scheduleList.scrollIntoViewIfNeeded();
  await page.screenshot({path:'test-results/project-schedule-list-mobile.png',animations:'disabled'});
  await page.setViewportSize({width:1440,height:900});
  await scheduleViews.getByRole('button',{name:'Gantt',exact:true}).click();
  await page.locator('.gantt_container').waitFor();
  await page.locator('.schedule-today').waitFor({state:'attached'});
  assert.equal(await page.getByText('Unexpected Application Error!',{exact:true}).count(),0,'Waterfall Gantt should not fall through to the router error page');
  assert.equal(errors.some(message=>message.includes('addMarker')),false,'Community Gantt must not call the removed marker extension');
  assert.equal(await scheduleViews.getByRole('button',{name:'Sprint timeline',exact:true}).count(),0);
  assert.equal(await scheduleViews.getByRole('button',{name:'Gantt',exact:true}).getAttribute('aria-pressed'),'true');
  const gantt=page.locator('.compact-project-gantt .gantt_container');
  const treeToggle=gantt.locator('[data-pmo-tree-toggle]').first();
  const assertTreeIcon=async(expanded)=>{
    assert.equal(await treeToggle.getAttribute('aria-expanded'),String(expanded),'Gantt expander exposes its actual state');
    const glyph=treeToggle.locator('.pmo-icon[data-icon="'+(expanded?'expand_more':'chevron_right')+'"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]');
    await glyph.waitFor();
    assert.ok(await glyph.evaluate(svg=>{const box=svg.getBBox(),rect=svg.getBoundingClientRect();return rect.width>0&&rect.height>0&&(box.width>0||box.height>0);}),
      'Gantt expander renders its canonical directional icon');
  };
  await treeToggle.waitFor();await assertTreeIcon(true);
  await treeToggle.click();
  await gantt.getByText('Discovery',{exact:true}).waitFor({state:'hidden'});
  await assertTreeIcon(false);
  await page.screenshot({path:'test-results/project-gantt-icons-collapsed.png',animations:'disabled'});
  await treeToggle.click();
  await gantt.getByText('Discovery',{exact:true}).waitFor();
  await assertTreeIcon(true);
  const fullscreenButton=scheduleTools.getByRole('button',{name:'Full screen',exact:true});
  await fullscreenButton.locator('.pmo-icon[data-icon="fullscreen"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]').waitFor();
  await fullscreenButton.click();
  await page.waitForFunction(()=>document.fullscreenElement?.classList.contains('compact-project-gantt'));
  const exitFullscreen=page.getByRole('button',{name:'Exit full screen',exact:true});
  await exitFullscreen.locator('.pmo-icon[data-icon="fullscreen_exit"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]').waitFor();
  await page.screenshot({path:'test-results/project-gantt-icons-fullscreen.png',animations:'disabled'});
  await exitFullscreen.click();
  await page.waitForFunction(()=>document.fullscreenElement===null);
  await fullscreenButton.locator('.pmo-icon[data-icon="fullscreen"] svg.astryx-icon[data-icon-renderer="astryx"][data-icon-family="bootstrap"]').waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const bounds=await Promise.all([scheduleControls.boundingBox(),gantt.boundingBox()]);
  assert.ok(bounds[0] && bounds[1] && Math.abs(bounds[1].y-bounds[0].y-bounds[0].height)<=12,
    'The Gantt chart should begin immediately below its controls');
  assert.equal(await gantt.getByText('Status',{exact:true}).count(),0,'The timeline should omit the placeholder task status column');
  assert.ok(await scheduleControls.getByRole('button',{name:'Add task'}).isVisible(),'Add work should share the schedule toolbar');
  const filterToggle=scheduleTools.getByRole('button',{name:'Filter',exact:true});
  await filterToggle.click();
  const scheduleFilter=page.getByRole('searchbox',{name:'Filter schedule'});
  await scheduleFilter.fill('No matching schedule tasks');
  await gantt.getByText('Discovery',{exact:true}).waitFor({state:'hidden'});
  await filterToggle.click();
  await gantt.getByText('Discovery',{exact:true}).waitFor();
  await scheduleTools.getByLabel('Timeline scale').selectOption('Weeks');
  await scheduleTools.getByLabel('Timeline scale').selectOption('Auto');
  await scheduleControls.scrollIntoViewIfNeeded();
  await page.screenshot({path:'test-results/project-schedule-desktop.png',animations:'disabled'});
  await page.setViewportSize({width:375,height:760});
  await gantt.getByText('Date range',{exact:true}).waitFor({state:'hidden'});
  const mobileBounds=await Promise.all([scheduleControls.boundingBox(),gantt.boundingBox()]);
  assert.ok(mobileBounds.every(box=>box && box.x>=0 && box.x+box.width<=375),
    'Schedule controls and timeline should fit the mobile viewport');
  await scheduleControls.scrollIntoViewIfNeeded();
  await page.screenshot({path:'test-results/project-schedule-mobile.png',animations:'disabled'});
  await page.setViewportSize({width:1440,height:900});
  await gantt.getByText('Date range',{exact:true}).waitFor();
  const taskPicker= scheduleTools.locator('summary[aria-label="Edit task"]');
  await taskPicker.click();
  const discovery=scheduleTools.getByRole('button',{name:'Discovery',exact:true});
  await discovery.focus();await page.keyboard.press('Escape');await discovery.waitFor({state:'hidden'});
  assert.ok(await taskPicker.evaluate(el=>el===document.activeElement),'Schedule picker Escape restores the trigger');
  await taskPicker.click();
  await discovery.click();
  assert.equal(await taskTitle.evaluate(el=>el===document.activeElement),true,'Edit task should open and focus the selected editor');
  const invalidCount=await page.locator('#project-charter-form :invalid').count();
  const invalidDateCount=await taskEditor.locator('.date-trigger[aria-invalid="true"]').count();
  if (invalidCount||invalidDateCount) {
    const labels=['Task name','Planned hours','Duration (calendar days)','Start date'];
    const states=[];
    for (const label of labels) {
      const control=page.getByLabel(label,{exact:true});
      states.push(label+'='+await control.evaluate(el=>el instanceof HTMLInputElement?el.value:el.textContent?.trim())+' valid='+await control.evaluate(el=>el instanceof HTMLInputElement?el.checkValidity():el.getAttribute('aria-invalid')!=='true'));
    }
    throw new Error('Project schedule has '+invalidCount+' invalid native controls and '+invalidDateCount+' invalid date fields before Next: '+states.join('; '));
  }
  await taskDone.click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  try {
    await page.getByRole('heading',{name:'Review project'}).waitFor({timeout:5000});
  } catch {
    const validationMessage=await page.getByRole('alertdialog').textContent({timeout:1000}).catch(()=>null);
    throw new Error('Project schedule did not advance to review: '+(validationMessage || 'no validation message rendered'));
  }
  const submitProject=page.getByRole('button',{name:'Submit project for approval'});
  await page.route('**/reviews/operations',route=>route.fulfill({status:400,json:{message:['Review the project details.']}}),{times:1});
  await submitProject.click();
  const failedSubmission=page.getByRole('alertdialog',{name:'Couldn’t submit the project'});
  await failedSubmission.getByRole('listitem').getByText('Review the project details.').waitFor();
  assert.deepEqual(await failedSubmission.evaluate(el=>{
    const style=getComputedStyle(el,'::backdrop');
    const probe=document.createElement('span');probe.style.backgroundColor='var(--pmo-scrim)';el.append(probe);
    const scrim=getComputedStyle(probe).backgroundColor;probe.remove();
    return [style.backgroundColor===scrim,style.backdropFilter];
  }),[true,'none'],'The submission modal must use the shared scrim without decorative backdrop blur');
  await page.screenshot({path:'test-results/project-error-modal.png'});
  await page.keyboard.press('Escape');
  await failedSubmission.waitFor({state:'hidden'});
  const submitRequest=page.waitForResponse(r=>r.url().includes('/reviews/operations') && r.request().method()==='POST');
  await submitProject.click();
  const submitResult=await submitRequest;
  if (!submitResult.ok()) throw new Error('Project submission HTTP '+submitResult.status());
  await page.waitForTimeout(500);
  if (errors.length) throw new Error('Browser error after project submission: '+errors.join(' | '));
  const successHeading=page.getByRole('heading',{name:'Project submitted for approval'});
  if (!(await successHeading.isVisible().catch(()=>false))) {
    throw new Error('Project submission succeeded but success state did not render: '+(await page.getByRole('main').innerText()).slice(0,1200));
  }
  const reviewBrowser=await browser.newPage();
  try {
    await reviewBrowser.goto(frontend+'/#/login');
    await reviewBrowser.getByPlaceholder('name@company.com').fill('checker@pmo.test');
    await reviewBrowser.getByPlaceholder('••••••••').fill('checker-test-password-123');
    await reviewBrowser.getByRole('button',{name:/Sign In/i}).click();
    await reviewBrowser.waitForURL('**/#/portfolio');
    await reviewBrowser.goto(frontend+'/#/workplace');
    await reviewBrowser.getByRole('region',{name:'Needs attention'}).getByRole('link',{name:/Approved Browser Project/}).click();
    const approvalResponse=reviewBrowser.waitForResponse(r=>r.url().includes('/decision') && r.request().method()==='POST');
    await reviewBrowser.getByRole('button',{name:'Approve',exact:true}).dispatchEvent('click');
    const approvalResult=await approvalResponse;
    assert.ok(approvalResult.ok(),'Project approval decision should succeed');
    await reviewBrowser.waitForURL('**/#/projects/approvals?scope=CHECK');
    await reviewBrowser.getByRole('heading',{name:'Project approvals'}).waitFor();
  } finally { await reviewBrowser.close(); }
  const recentNotifications=page.getByRole('button',{name:'Recent notifications'});
  assert.equal(await recentNotifications.locator('svg').getAttribute('data-icon-glyph'),'bell','Closed notification panel uses outline');
  await recentNotifications.click();
  await page.getByRole('dialog',{name:'Recent notifications'}).waitFor();
  assert.equal(await recentNotifications.locator('svg').getAttribute('data-icon-glyph'),'bell-fill','Open notification panel uses filled glyph');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'Recent notifications'}).waitFor({state:'hidden'});
  assert.equal(await recentNotifications.locator('svg').getAttribute('data-icon-glyph'),'bell','Closing returns to outline');
  await recentNotifications.click();
  await page.getByRole('dialog',{name:'Recent notifications'}).waitFor();
  await page.getByRole('link',{name:/View details · Notification Center/}).click();
  await page.getByRole('heading',{name:'Notification Center'}).waitFor();
  await page.getByText('Request approved').first().waitFor({timeout:15000});
  await page.getByRole('button',{name:'Mark all read'}).click();
  await page.getByText('No notifications yet.').count().then(count => assert.equal(count,0));
  await openModule('Project Delivery');
  // Wait for the lazy directory route to commit before reloading it.
  await page.waitForURL('**/#/projects');
  await page.getByRole('heading',{name:'Project Delivery',exact:true}).waitFor();
  await page.reload();
  await page.getByLabel('Search projects',{exact:true}).fill('Approved Browser Project');
  await page.getByText('Approved Browser Project').first().waitFor({timeout:15000});
  await page.getByRole('table',{name:'Active projects',exact:true}).getByRole('link',{name:'Approved Browser Project',exact:true}).click();
  await page.getByRole('heading',{name:'Approved Browser Project'}).waitFor();
  await page.getByRole('button',{name:'Waterfall'}).click();
  await page.getByRole('button',{name:'+ New work item'}).click();
  await page.getByRole('combobox',{name:'Work item type'}).click();
  await page.getByRole('listbox',{name:'Work item type'}).getByRole('option',{name:'STORY'}).click();
  await page.getByPlaceholder('Task name').fill('Approved Browser Story');
  await page.getByRole('button',{name:'Submit work item for approval'}).click();
  await page.getByText(/Work item submitted for independent approval/).waitFor({timeout:15000});
  await approve('TASK_CREATE','Approved Browser Story');
  await page.reload();
  await page.getByRole('button',{name:'Backlog'}).click();
  await page.getByText('Approved Browser Story').waitFor({timeout:15000});
  await page.getByRole('button',{name:'Backlog',exact:true}).click();
  await page.getByText('Approved Browser Story').waitFor({timeout:15000});
  await page.getByRole('button',{name:'Approved Browser Story',exact:true}).click();
  const workDialog=page.getByRole('dialog',{name:'Approved Browser Story'});
  await workDialog.getByLabel('Detail priority').click();
  await workDialog.getByRole('option',{name:'HIGH'}).click();
  await workDialog.getByRole('button',{name:'Submit changes for approval'}).click();
  await workDialog.getByText('Changes submitted for independent approval.').waitFor();
  await approve('TASK_UPDATE','Approved Browser Story');
  await workDialog.getByRole('button',{name:'Cancel'}).click();
  await page.reload();
  await page.getByRole('button',{name:'Backlog',exact:true}).click();
  const storyRow=page.locator('.work-row').filter({hasText:'Approved Browser Story'});
  await storyRow.getByText(/HIGH priority/).waitFor();
  await storyRow.getByRole('combobox').click();
  await page.getByRole('option',{name:'In Progress',exact:true}).click();
  await page.getByText('Status update submitted for independent approval.').waitFor();
  await approve('TASK_UPDATE','Approved Browser Story');
  await page.reload();
  await page.getByRole('button',{name:'Backlog',exact:true}).click();
  await storyRow.getByRole('combobox').getByText('In Progress').waitFor();
  await page.getByRole('button',{name:'Timeline'}).click();
  await page.getByRole('combobox',{name:'Timeline scale'}).click();
  await page.getByRole('option',{name:'Quarter'}).click();
  await page.getByRole('button',{name:'Project info'}).click();
  await page.getByRole('button',{name:'Timesheets'}).click();
  await page.getByRole('main').getByRole('link',{name:'Project Delivery',exact:true}).click();
  await page.getByLabel('Search projects',{exact:true}).fill('Approved Browser Project');
  await page.getByRole('button',{name:'Quick view Approved Browser Project',exact:true}).click();
  await page.getByRole('dialog',{name:'Approved Browser Project',exact:true}).waitFor();
  await page.getByRole('button',{name:'Add delivery task'}).click();
  await page.getByRole('dialog',{name:'New delivery task'}).waitFor();
  await page.getByLabel('New task').fill('Approved Browser Task');
  await page.getByRole('button',{name:'Submit task'}).click();
  await page.getByText(/Task proposal submitted/).waitFor({timeout:15000});
  await approve('TASK_CREATE','Approved Browser Task');
  await page.reload();
  await page.getByLabel('Search projects',{exact:true}).fill('Approved Browser Project');
  await page.getByRole('button',{name:'Quick view Approved Browser Project',exact:true}).click();
  await page.getByRole('dialog',{name:'Approved Browser Project',exact:true}).waitFor();
  await page.getByText('Approved Browser Task').waitFor({timeout:15000});
  await page.getByRole('dialog',{name:'Approved Browser Project',exact:true}).getByRole('button',{name:'Close quick view',exact:true}).click();
  await page.getByRole('dialog',{name:'Approved Browser Project',exact:true}).waitFor({state:'hidden'});

  await openModule('RAID Register');
  await page.getByRole('heading',{name:'RAID Register'}).waitFor();
  await page.getByRole('button',{name:'Add risk'}).click();
  await page.getByRole('dialog',{name:'New risk'}).waitFor();
  await page.getByLabel('New risk title').fill('Approved Browser Risk');
  await page.getByRole('button',{name:'Submit item'}).click();
  await page.getByText(/RAID item submitted/).waitFor({timeout:15000});
  await approve('RISK_CREATE','Approved Browser Risk');
  await page.getByRole('button',{name:'Refresh'}).click();
  await page.getByText('Approved Browser Risk').waitFor({timeout:15000});

  await openModule('Timesheets');
  await page.getByRole('heading',{name:'Timesheets'}).waitFor();
  await page.getByRole('button',{name:/Log time/}).click();
  await page.getByRole('dialog',{name:'New time entry'}).waitFor();
  await page.getByLabel('Hours worked').fill('7.5');
  await page.getByLabel('Work completed').fill('Browser approval walkthrough');
  await page.getByRole('button',{name:'Submit for review'}).click();
  await page.getByText(/Timesheet submitted for independent approval/).waitFor({timeout:15000});
  await approve('TIMESHEET_CREATE','7.5 hours');
  await page.reload();
  await page.getByText('Browser approval walkthrough').waitFor({timeout:15000});

  await openModule('Executive Reports');
  await page.getByRole('heading',{name:'Executive status reports'}).waitFor();
  await page.getByText('Approved Browser Project').waitFor({timeout:15000});
  await page.getByRole('button',{name:'Submit snapshot for review'}).click();
  if (await page.getByRole('dialog',{name:'Submit executive snapshot'}).count())
    await page.getByRole('dialog',{name:'Submit executive snapshot'}).getByRole('button',{name:'Submit snapshot'}).click();
  await page.getByText(/Publication submitted/).waitFor({timeout:15000});
  await approve('REPORT_PUBLISH');
  await page.getByRole('button',{name:'Refresh snapshots'}).click();
  await page.getByRole('combobox',{name:'Approved executive snapshots'}).click();
  await page.getByRole('listbox',{name:'Approved executive snapshots'}).getByRole('option').first().click();
  assert.equal(await page.getByRole('button',{name:'Download CSV'}).isEnabled(),true);

  // Each business module owns its own maker-checker approval subtab.
  assert.equal(await sidebar.getByRole('link',{name:'Approval Center'}).count(),0);
  assert.equal(await sidebar.getByRole('link',{name:'Admin Parameters'}).count(),0);
  assert.equal(await sidebar.getByRole('link',{name:'Users',exact:true}).count(),1);
  assert.equal(await sidebar.getByRole('link',{name:'Audit & Security'}).count(),1);
  assert.equal(await sidebar.getByText('Administration',{exact:true}).count(),1);
  await page.getByRole('navigation',{name:'Executive Reports tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'Report approvals'}).waitFor();
  await page.getByText('Publication submitted').count().then(count=>assert.equal(count,0));
  await openModule('RAID Register');
  await page.getByRole('navigation',{name:'RAID Register tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'RAID approvals'}).waitFor();
  await page.getByRole('region',{name:'Approval requests'}).getByText('Approved Browser Risk').first().waitFor({timeout:15000});
  await openModule('Project Delivery');
  await page.getByRole('navigation',{name:'Project Delivery tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'Project approvals'}).waitFor();
  await page.getByRole('region',{name:'Approval requests'}).getByText('Approved Browser Project').first().waitFor({timeout:15000});
  await openModule('Timesheets');
  await page.getByRole('navigation',{name:'Timesheets tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'Timesheet approvals'}).waitFor();
  await page.getByRole('region',{name:'Approval requests'}).getByText('7.5 hours').first().waitFor({timeout:15000});

  await openModule('Leave Tracker');
  await page.getByRole('heading',{name:'Leave tracker'}).waitFor();
  assert.equal(await sidebar.getByRole('link',{name:'Team Calendar'}).count(),0);
  assert.equal(await page.getByRole('navigation',{name:'Leave Tracker tabs'}).getByRole('link',{name:'Team calendar'}).count(),1);
  assert.equal(await page.getByRole('heading',{name:'Connected workflows'}).count(),0);

  await page.getByRole('button',{name:'Request leave'}).click();
  await page.getByRole('dialog',{name:'New leave request'}).waitFor();
  await page.getByRole('combobox',{name:'Leave type'}).click();
  await page.getByRole('option',{name:'Annual leave'}).click();
  await chooseDate('Start date','2026-12-20');
  await chooseDate('End date','2026-12-21');
  await page.getByLabel('Reason and handover (required)').fill('Browser approved leave');
  await page.getByRole('button',{name:'Submit for review'}).click();
  await page.getByText(/Request submitted for independent approval/).waitFor({timeout:15000});
  await approve('LEAVE_REQUEST','2026-12-20');
  await page.reload();
  const approvedLeave = page.getByRole('region',{name:'Leave request history table'}).getByRole('row').filter({hasText:'Browser approved leave'});
  await approvedLeave.locator('summary').filter({hasText:'Request details'}).click();
  await page.getByText('Browser approved leave').waitFor({timeout:15000});
  await page.getByRole('navigation',{name:'Leave Tracker tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'Leave approvals'}).waitFor();
  await page.getByRole('region',{name:'Approval requests'}).getByText('2026-12-20').first().waitFor({timeout:15000});


  await openModule('Parameters');
  const adminTabs=page.getByRole('navigation',{name:'Parameters tabs'});
  await page.getByRole('heading',{name:'Admin Parameters'}).waitFor();
  await adminTabs.getByRole('link',{name:'Approvals'}).waitFor();
  await openModule('HR Policies');
  await page.getByRole('heading',{name:'HR Policies',exact:true}).waitFor();
  await openModule('Parameters');
  await page.getByRole('heading',{name:'Admin Parameters'}).waitFor();
  await page.getByRole('button',{name:'Propose change to Reporting currency'}).click();
  await page.getByRole('dialog',{name:'Change organization parameter'}).waitFor();
  await page.getByRole('combobox',{name:'Parameter'}).click();
  await page.getByRole('listbox',{name:'Parameter'}).getByRole('option',{name:/Currency/i}).click();
  await page.getByLabel('Proposed value').fill('MYR');
  await page.getByLabel('Change rationale (required)').fill('Browser report currency setting');
  await page.getByRole('button',{name:'Submit for check'}).click();
  await page.getByText(/Change request created/).waitFor({timeout:15000});
  await approve('PARAMETER_UPDATE','Browser report currency setting');
  await page.reload();
  await page.getByText('MYR',{exact:true}).first().waitFor({timeout:15000});
  await openModule('Users');
  await page.getByRole('heading',{name:'Users',exact:true}).waitFor();
  const users = page.getByRole('region',{name:'User directory'});
  await users.waitFor();
  assert.equal(await page.getByRole('button',{name:'Manage roles',exact:true}).count(),0);
  assert.equal(await users.getByRole('columnheader',{name:'Role',exact:true}).count(),0);
  const signInAccessUser = async () => (await request('/auth/login',null,'POST',{
    email:'role-member@pmo.test',password:'roles-test-password-123'
  })).accessToken;
  const beforeAccessChange = await signInAccessUser();
  const status = async (path, token) => (await fetch(base+path,{
    headers:{Authorization:'Bearer '+token}
  })).status;
  assert.equal(await status('/leave/team',beforeAccessChange),403);
  await page.getByRole('button',{name:'Edit access for Role Test Member'}).click();
  const assignment = page.getByRole('dialog',{name:'Edit user access'});
  const workflow = assignment.getByRole('table',{name:'User permissions'});
  assert.deepEqual(await workflow.getByRole('columnheader').allTextContents(),['Workflow','View','Create','Edit','Approve','Import','Export']);
  await workflow.getByRole('switch',{name:'Leave Tracker: View',exact:true}).check();
  await workflow.getByRole('switch',{name:'Project Delivery: Create',exact:true}).check();
  assert.equal(await workflow.getByRole('switch',{name:'Project Delivery: Approve',exact:true}).isChecked(),false);
  assert.equal(await assignment.getByRole('button',{name:'Submit for approval'}).isEnabled(),true);
  await assignment.getByRole('button',{name:'Submit for approval'}).click();
  await page.getByText(/Access changes submitted/).waitFor();
  assert.equal(await status('/leave/team',beforeAccessChange),403);
  await approve('MEMBERSHIP_UPDATE','Update workflow permissions');
  assert.equal(await status('/profile',beforeAccessChange),401);
  const afterAccessChange = await signInAccessUser();
  assert.equal(await status('/leave/team',afterAccessChange),200);
  assert.equal(await status('/admin/users',afterAccessChange),403);
  const accessProfile = await request('/profile',afterAccessChange);
  assert.ok(accessProfile.permissions.includes('projects.create'));
  assert.ok(!accessProfile.permissions.includes('projects.check'));
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('button',{name:'Edit access for Role Test Member'}).click();
  assert.equal(await workflow.getByRole('switch',{name:'Leave Tracker: View',exact:true}).isChecked(),true);
  await assignment.getByRole('button',{name:'Cancel',exact:true}).click();

  await openModule('Audit & Security');
  await page.getByRole('heading',{name:'Audit & Security'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Related administration controls'}).count(),0);
  await page.getByRole('navigation',{name:'Audit & Security tabs'}).getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('heading',{name:'Audit & Security approvals'}).waitFor();
  await openModule('Parameters');
  await adminTabs.getByRole('link',{name:'Approvals'}).click();
  await page.getByRole('region',{name:'Approval requests'}).getByText('Browser report currency setting').first().waitFor({timeout:15000});
  await adminTabs.getByRole('link',{name:'Approvals'}).waitFor();
  await openModule('Parameters');
  await page.getByRole('heading',{name:'Admin Parameters'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Connected administration workflows'}).count(),0);


  await mkdir('test-results',{recursive:true});
  await page.screenshot({path:'test-results/desktop-admin.png',fullPage:true});
  await sidebar.getByRole('button',{name:/Account menu for/}).click();
  await sidebar.getByRole('button',{name:'Sign out'}).click();
  await page.waitForURL('**/#/login',{timeout:15000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('access_token')),null);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light','Login must inherit the previously chosen appearance');
  assert.equal(await page.locator('html').getAttribute('data-accent'),'blue','Login must inherit the last accent color');
  // Exercise responsive mobile sidebar, navigation and leave form.
  const mobile=await browser.newPage({viewport:{width:390,height:844}});
  mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.goto(frontend+'/#/login',{waitUntil:'networkidle'});
  const mobileLayout=await mobile.locator('.auth-layout').evaluate(el=>getComputedStyle(el).display);
  assert.equal(mobileLayout,'grid','Mobile login should keep its centered single-card layout');
  assert.equal(await mobile.locator('.auth-story').isVisible(),false,'Mobile login must hide decorative brand panel');
  await mobile.getByPlaceholder('name@company.com').fill('admin@pmo.test');
  await mobile.getByPlaceholder('••••••••').fill('local-test-password-12345');
  await mobile.getByRole('button',{name:/Sign In/i}).click();
  await mobile.waitForURL('**/#/portfolio',{timeout:15000});
  await mobile.getByRole('button',{name:'Toggle navigation'}).click();
  const mobileNav = mobile.getByRole('complementary',{name:'Primary navigation'}).getByRole('navigation',{name:'PMO modules'});
  assert.equal(await mobileNav.evaluate(el=>getComputedStyle(el).overflowY),'auto');
  await mobile.getByRole('button',{name:/Account menu for/}).click();
  assert.ok(await mobile.getByRole('button',{name:'Sign out'}).isVisible());

  await mobile.getByRole('button',{name:/Account menu for/}).press('Escape');
  assert.equal(await mobile.getByRole('complementary',{name:'Primary navigation'}).getByRole('link',{name:'Notification Center'}).count(),0);

  await mobile.getByRole('link',{name:/Leave Tracker/}).click();
  await mobile.getByRole('heading',{name:'Leave tracker'}).waitFor();
  const mobileTabs=mobile.getByRole('navigation',{name:'Leave Tracker tabs'});
  assert.equal(await mobileTabs.evaluate(el=>getComputedStyle(el).flexWrap),'nowrap','Mobile second-line navigation must not wrap');
  assert.ok(await mobileTabs.locator('.module-tabs-track').isVisible(),'Mobile should retain the compact tab selector');
  assert.ok(await mobileTabs.locator('.module-tabs-track').evaluate(el=>el.scrollWidth>=el.clientWidth));

  const calendarTab = mobileTabs.getByRole('link',{name:'Team calendar'});
  await calendarTab.focus();
  await calendarTab.press('Enter');
  await mobile.waitForURL('**/#/leave/team');
  await mobileTabs.locator('a[aria-current=page]').getByText('Team calendar', {exact:true}).waitFor();
  assert.equal(await calendarTab.getAttribute('aria-current'),'page');
  await mobile.getByRole('button',{name:'Toggle navigation'}).click();
  // Register both data waits before navigation: the heading and policy shell mount
  // before the history/balances finish and are not a full-page capture readiness signal.
  const [mineResponse,balanceResponse]=await Promise.all([
    mobile.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/leave/mine')&&response.request().method()==='GET'),
    mobile.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/api/leave/balances')&&response.request().method()==='GET'),
    mobileNav.getByRole('link',{name:'Leave Tracker',exact:true}).click()
  ]);
  for(const response of [mineResponse,balanceResponse]){
    assert.ok(response.ok()||response.status()===304,'Leave capture data request failed: '+response.url());
    assert.equal(await response.finished(),null,'Leave capture data response must complete');
  }
  await mobile.getByRole('heading',{name:'Leave tracker'}).waitFor();
  await mobile.locator('.navigation-drawer .app-sidebar[inert]').waitFor({state:'attached'});
  const mobileHistory=mobile.getByRole('region',{name:'Leave request history table'});
  const mobileApproved=mobileHistory.getByRole('row').filter({hasText:'Browser approved leave'});
  await mobileApproved.locator('[data-label="Status"]').getByText('Approved',{exact:true}).waitFor();
  await mobileApproved.locator('[data-label="Submitted"]').waitFor({state:'visible'});
  assert.ok((await mobileApproved.locator('[data-label="Submitted"]').textContent()).trim(),'Loaded request exposes its submitted date');
  await mobile.getByRole('complementary',{name:'Organization policy'}).waitFor({state:'visible'});
  await mobile.waitForFunction(()=>!document.querySelector('.refresh-ledger')?.disabled&&
    ![...document.querySelectorAll('main [role="status"]')].some(el=>/^(?:Loading|Refreshing|Updating leave balances)/.test(el.textContent?.trim()||'')));
  const captureGeometry=await mobile.evaluate(async()=>{
    await document.fonts.ready;
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    window.scrollTo({top:0,left:0,behavior:'instant'});
    let previous='',stable=0;
    for(let frame=0;frame<120;frame++){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const ledger=document.querySelector('.ledger-panel'),policy=document.querySelector('aside.ledger-policy');
      if(!ledger||!policy)throw new Error('Loaded Leave capture landmarks are missing');
      const state={height:document.documentElement.scrollHeight,ledgerBottom:ledger.getBoundingClientRect().bottom+scrollY,policyBottom:policy.getBoundingClientRect().bottom+scrollY};
      const signature=JSON.stringify(state);
      stable=signature===previous?stable+1:0;previous=signature;
      if(stable>=3)return state;
    }
    throw new Error('Leave content did not reach a stable full-page height');
  });
  const leavePng=await mobile.screenshot({path:'test-results/mobile-leave.png',fullPage:true,animations:'disabled',scale:'css'});
  const capturedHeight=leavePng.readUInt32BE(20);
  const afterCapture=await mobile.evaluate(()=>({height:document.documentElement.scrollHeight,
    ledgerBottom:document.querySelector('.ledger-panel').getBoundingClientRect().bottom+scrollY,
    policyBottom:document.querySelector('aside.ledger-policy').getBoundingClientRect().bottom+scrollY}));
  assert.deepEqual(afterCapture,captureGeometry,'Full-page capture must retain the settled Leave layout');
  assert.ok(capturedHeight>=Math.ceil(Math.max(captureGeometry.height,captureGeometry.ledgerBottom,captureGeometry.policyBottom)),
    'Leave PNG must include the loaded request history and complete organization policy: '+JSON.stringify({capturedHeight,...captureGeometry}));
  const leaveLayout=await mobile.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('main *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(el=>({tag:el.tagName,cls:el.className,right:el.getBoundingClientRect().right}))}));
  assert.ok(leaveLayout.scrollWidth<=leaveLayout.width+1,'Leave tracker must not cause horizontal page overflow: '+JSON.stringify(leaveLayout));
  await mobile.getByRole('button',{name:'Request leave'}).click();
  await mobile.getByRole('dialog',{name:'New leave request'}).waitFor();
  assert.ok(await mobile.getByLabel('Leave duration').isVisible());
  await mobile.close();
  assert.deepEqual(errors,[],'Browser runtime exceptions');
  console.log('Playwright PASS: signup, portfolio, project/task, RAID, timesheet, published reporting, leave, admin + checker API approvals');
} finally {await browser.close();}
