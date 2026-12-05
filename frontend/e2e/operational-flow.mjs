import assert from 'node:assert/strict';
import { chromium,firefox,webkit } from 'playwright';
import { mkdir } from 'node:fs/promises';

const selected=process.env.PMO_TEST_BROWSER||'chromium';
const engines={chromium,firefox,webkit};
assert.ok(engines[selected]);
const frontend=process.env.PMO_TEST_FRONTEND_URL||'http://localhost:5174';
const output='test-results/route-compliance';
await mkdir(output,{recursive:true});
const browser=await engines[selected].launch({headless:true});
const viewport={width:1440,height:900},errors=[];
const newContext=()=>browser.newContext({viewport,reducedMotion:'reduce'});
async function login(context){
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(frontend+'/#/login',{waitUntil:'networkidle'});
  await page.getByPlaceholder('name@company.com').fill('operational-checker@pmo.test');
  await page.getByPlaceholder('••••••••').fill('operational-browser-test-password-123');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await page.locator('.app-content').waitFor();
  return page;
}
async function open(page,path,title){
  await page.goto(frontend+'/#'+path,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  await page.evaluate(()=>document.fonts.ready);
}
async function capture(page,suffix){
  // Allow responsive styles and resize observers to settle before checking layout.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const layout=await page.evaluate(()=>{
    const width=document.documentElement.clientWidth;
    return {width,scrollWidth:document.documentElement.scrollWidth,
      offenders:[...document.querySelectorAll('body *')].filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.width>0&&rect.right>width+1&&getComputedStyle(el).position!=='fixed';
      }).slice(0,20).map(el=>({tag:el.tagName,classes:el.getAttribute('class'),right:Math.round(el.getBoundingClientRect().right)}))};
  });
  assert.ok(layout.scrollWidth<=layout.width+1,'Page overflows '+suffix+' '+JSON.stringify(layout));
  await page.screenshot({path:output+'/'+selected+'-operational-'+suffix+'.png',animations:'disabled',caret:'hide'});
}
// Verify the rendered row arrangement as well as document overflow.
async function assertApprovalLayout(page,state){
  const layout=await page.locator('main.review-page').evaluate(main=>({
    display:getComputedStyle(main).display,
    mobile:matchMedia('(max-width:620px)').matches,
    rows:[...main.querySelectorAll('.approval-row')].slice(0,3).map(row=>({
      display:getComputedStyle(row).display,
      parts:[...row.children].filter(child=>getComputedStyle(child).display!=='none').map(child=>{
        const rect=child.getBoundingClientRect();
        return {classes:child.getAttribute('class'),left:rect.left,right:rect.right,
          centerY:rect.top+rect.height/2,width:rect.width,height:rect.height};
      })
    }))
  }));
  const context=selected+' '+state+' '+JSON.stringify(layout);
  assert.equal(layout.display,'grid','Approval page must use its scoped grid: '+context);
  assert.equal(layout.rows.length,3,'Approval layout fixture is incomplete: '+context);
  for(const row of layout.rows){
    assert.equal(row.display,'grid','Approval records must render as rows: '+context);
    assert.equal(row.parts.length,layout.mobile?3:5,'Unexpected visible approval columns: '+context);
    for(const part of row.parts){
      assert.ok(part.width>0&&part.height>0,'Approval column is collapsed: '+context);
      assert.ok(Math.abs(part.centerY-row.parts[0].centerY)<=2,'Approval columns are vertically misaligned: '+context);
    }
    for(let i=1;i<row.parts.length;i++){
      assert.ok(row.parts[i].left>=row.parts[i-1].right-1,'Approval columns overlap or stack: '+context);
    }
  }
}
try{
  const context=await newContext(),page=await login(context);
  await open(page,'/projects/approvals?scope=CHECK&status=PENDING','Project approvals');
  await page.getByText('101 of 261 requests',{exact:true}).waitFor();
  const list=page.getByRole('region',{name:'Approval requests'});
  assert.equal(await list.getByRole('link').count(),100);
  assert.equal(await list.getByText('Oldest pending approval',{exact:true}).count(),0);
  assert.equal(await list.getByText(/^Approved history/).count(),0);
  await capture(page,'pending-desktop');
  await assertApprovalLayout(page,'pending-desktop');
  const more=page.getByRole('button',{name:'Load more requests',exact:true});
  await more.scrollIntoViewIfNeeded();
  await capture(page,'load-more-desktop');
  await more.click();
  await list.getByText('Oldest pending approval',{exact:true}).waitFor();
  assert.equal(await list.getByRole('link').count(),101);
  assert.equal(await more.count(),0);
  await page.getByRole('combobox',{name:'Request scope'}).click();
  await page.getByRole('option',{name:'All requests',exact:true}).click();
  await page.getByText('101 of 261 requests',{exact:true}).waitFor();
  await page.getByRole('button',{name:/^Approved\s*160$/}).click();
  await page.getByText('160 of 261 requests',{exact:true}).waitFor();
  assert.equal(await list.getByRole('link').count(),100);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.scrollTo(0,0));
  await capture(page,'approved-mobile');
  await assertApprovalLayout(page,'approved-mobile');
  await page.setViewportSize(viewport);
  await open(page,'/projects/new','Create a project');
  await page.getByRole('textbox',{name:'Project name',exact:true}).fill('Private operational draft');
  await page.getByText('Workspace draft',{exact:true}).click();
  await page.getByRole('button',{name:'Save to workspace',exact:true}).click();
  await page.getByText('Workspace draft saved. You can load it on another device.',{exact:true}).waitFor();
  await capture(page,'saved-draft-desktop');

  // A genuinely new browser context starts with no cookies or web storage.
  const other=await newContext();
  try{
    const resume=await login(other);
    await open(resume,'/projects/new','Create a project');
    const field=resume.getByRole('textbox',{name:'Project name',exact:true});
    assert.equal(await field.inputValue(),'');
    await resume.getByText('Workspace draft',{exact:true}).click();
    await resume.getByRole('button',{name:'Load saved draft',exact:true}).click();
    await resume.getByText('Workspace draft loaded.',{exact:true}).waitFor();
    assert.equal(await field.inputValue(),'Private operational draft');
    await resume.setViewportSize({width:390,height:844});
    await capture(resume,'resumed-draft-mobile');
    resume.once('dialog',dialog=>dialog.accept());
    await resume.getByRole('button',{name:'Clear saved draft',exact:true}).click();
    await resume.getByText('Workspace draft cleared.',{exact:true}).waitFor();
    assert.equal(await field.inputValue(),'Private operational draft');
  }finally{await other.close();}
  assert.deepEqual(errors,[]);
  console.log('PASS '+selected+' full approval paging and independent-device draft lifecycle');
}finally{await browser.close();}
