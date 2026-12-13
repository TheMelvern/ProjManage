import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { PrismaClient, Prisma } from '@prisma/client';
import bcryptjs from 'bcryptjs';
import { createServer } from 'node:http';

const db = new PrismaClient();
const delivered = [];
const mailServer = createServer((req,res)=>{
  let text='';
  req.on('data',chunk=>text+=chunk);
  req.on('end',()=>{
    try { delivered.push(JSON.parse(text)); res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'local-ci-mock'})); }
    catch { res.writeHead(400);res.end(); }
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

const tokenFromMail = (email,kind) => {
  const message=delivered.filter(e=>e.to?.includes(email) && e.subject?.includes(kind)).at(-1);
  assert.ok(message,'Missing email for '+email+' '+kind);
  const match=/[?&]token=([a-f0-9]{64})/.exec(message.text);
  assert.ok(match,'Missing one-time token in delivered link');
  return match[1];
};
const base = 'http://127.0.0.1:' + (process.env.API_PORT || '3000') + '/api';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const jsonHeaders = { 'Content-Type': 'application/json' };

async function request(method, path, token, body, expected) {
  const res = await fetch(base + path, {
    method, headers: { ...jsonHeaders, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  let result;
  try { result = await res.json(); } catch { result = null; }
  if (expected !== undefined) {
    assert.equal(res.status, expected, method + ' ' + path + ' expected ' + expected +
      ' but got ' + res.status + ': ' + JSON.stringify(result));
  }
  return { status: res.status, data: result?.data, body: result };
}
async function login(email, password) {
  const resp = await request('POST','/auth/login',null,{ email,password },201);
  assert.ok(resp.data?.accessToken);
  return resp.data.accessToken;
}
async function proposal(token, kind, projectId, values, summary, targetId) {
  return (await request('POST','/reviews/operations',token,{
    kind, projectId, values, summary, ...(targetId ? { targetId } : {})
  },201)).data;
}
async function approve(token, id) {
  return (await request('POST','/reviews/' + id + '/decision',token,{ decision:'APPROVED' },201)).data;
}
let ready = false;
for (let i=0;i<35;i++) {
  try { if ((await fetch(base+'/health')).ok) { ready=true; break; } } catch {}
  await delay(1000);
}
assert.ok(ready, 'API did not start');
try {
  await listenForTestMail(mailServer);
  await request('GET','/projects',null,undefined,401);
  // Signup must be mounted: invalid payload is 400, never an endpoint 404.
  await request('POST','/auth/register',null,{},400);
  const maker=await login('admin@pmo.test','local-test-password-12345');
  const organization=await db.organization.findFirst({where:{name:'PMO Development'}});
  assert.ok(organization);
  const suffix=String(Date.now());
  const memberUser=await db.user.create({data:{
    email:'member-'+suffix+'@pmo.test',name:'Team Member',
    emailVerifiedAt:new Date(),
    passwordHash:await bcryptjs.hash('member-password-123456',12)
  }});
  await db.membership.create({data:{userId:memberUser.id,organizationId:organization.id,role:'MEMBER'}});
  const member=await login(memberUser.email,'member-password-123456');
  const checkerUser=await db.user.create({data:{
    email:'checker-'+suffix+'@pmo.test',name:'Independent Reviewer',
    emailVerifiedAt:new Date(),
    passwordHash:await bcryptjs.hash('checker-password-12345',12)
  }});
  await db.membership.create({data:{userId:checkerUser.id,organizationId:organization.id,role:'ADMIN'}});
  const checker=await login(checkerUser.email,'checker-password-12345');
  const outsiderOrg=await db.organization.create({data:{name:'Other tenant '+suffix}});
  const outsiderUser=await db.user.create({data:{
    email:'outsider-'+suffix+'@pmo.test',name:'External User',
    emailVerifiedAt:new Date(),
    passwordHash:await bcryptjs.hash('outsider-password-1234',12)
  }});
  await db.membership.create({data:{userId:outsiderUser.id,organizationId:outsiderOrg.id,role:'MEMBER'}});
  const outsider=await login(outsiderUser.email,'outsider-password-1234');

  // Profile API limits modifications to the current authenticated identity.
  await request('GET', '/profile', null, undefined, 401);
  const account = (await request('GET', '/profile', member, undefined, 200)).data;
  assert.equal(account.id, memberUser.id);
  assert.equal(account.email, memberUser.email);
  assert.equal(account.organization, organization.name);
  assert.equal(account.department,null);
  assert.equal(account.organizationId,organization.id);
  assert.equal(account.avatarDataUrl,null);
  await request('POST','/profile/avatar',member,{dataUrl:'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='},400);
  await request('POST','/profile/avatar',member,{dataUrl:'data:image/png;base64,AAAA'},400);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5HkAAAAASUVORK5CYII=','base64');
  const avatar='data:image/png;base64,'+png.toString('base64');
  const uploaded=(await request('POST','/profile/avatar',member,{dataUrl:avatar},201)).data;
  assert.equal(uploaded.avatarDataUrl,avatar);
  assert.equal((await request('GET','/profile',member,undefined,200)).data.avatarDataUrl,avatar);
  assert.equal((await request('GET','/profile',outsider,undefined,200)).data.avatarDataUrl,null);
  await db.membership.update({where:{organizationId_userId:{organizationId:organization.id,userId:memberUser.id}},
    data:{department:'Project Delivery'}});
  assert.equal((await request('GET','/profile',member,undefined,200)).data.department,'Project Delivery');
  assert.equal(account.passwordHash, undefined);
  await request('PATCH', '/profile', member, {name:' '}, 400);
  const renamed = (await request('PATCH', '/profile', member, {name:'Updated Team Member'}, 200)).data;
  assert.equal(renamed.name, 'Updated Team Member');
  assert.equal((await request('GET','/profile',member,undefined,200)).data.name, 'Updated Team Member');
  assert.equal((await request('GET','/profile',outsider,undefined,200)).data.id, outsiderUser.id);
  await request('PATCH', '/profile', member, {name:'Team Member'}, 200);

  // Notification endpoints reject anonymous and tenant-crossing access.
  await request('GET','/notifications',null,undefined,401);
  const emptyInbox=(await request('GET','/notifications',member,undefined,200)).data;
  assert.equal(emptyInbox.unread,0);
  // Account registration remains pending until second administrator approval.
  const registrant='new-'+suffix+'@pmo.test';
  const signup=await request('POST','/auth/register',null,{
    name:'New Colleague',email:registrant,password:'new-user-password-1234',
    organization:'PMO Development'
  },201);
  assert.equal(signup.data.status,'PENDING');
  await request('POST','/auth/login',null,{email:registrant,password:'new-user-password-1234'},401);
  // The approval API applies category filtering server-side, preserving tenant and role guards.
  await request('GET','/reviews?module=unknown',maker,undefined,400);
  const adminQueue=(await request('GET','/reviews?module=admin',maker,undefined,200)).data;
  assert.ok(adminQueue.some(r=>r.id===signup.data.id));
  assert.ok(adminQueue.every(r=>['REGISTRATION','PARAMETER_UPDATE','MEMBERSHIP_UPDATE'].includes(r.kind)));
  const projectQueue=(await request('GET','/reviews?module=projects',maker,undefined,200)).data;
  assert.ok(projectQueue.every(r=>['PROJECT_CREATE','PROJECT_UPDATE','TASK_CREATE','TASK_UPDATE','SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE'].includes(r.kind)));
  await request('GET','/reviews?module=admin',member,undefined,403);
  const queue=await request('GET','/reviews',maker,undefined,200);
  assert.ok(queue.data.some(r=>r.id===signup.data.id));
  const visible=queue.data.find(r=>r.id===signup.data.id);
  assert.equal(visible.proposed,undefined,'Password must never appear in API review payload');
  await approve(checker,signup.data.id);
  await request('POST','/auth/login',null,{email:registrant,password:'new-user-password-1234'},403);
  const firstLink=tokenFromMail(registrant,'Verify');
  await request('POST','/auth/resend-verification',null,{email:registrant},201);
  const verificationToken=tokenFromMail(registrant,'Verify');
  assert.notEqual(firstLink,verificationToken);
  await request('POST','/auth/verify-email',null,{token:firstLink},400);
  await request('POST','/auth/verify-email',null,{token:verificationToken},201);
  await request('POST','/auth/verify-email',null,{token:verificationToken},400);
  const registrantSession=await login(registrant,'new-user-password-1234');

  // Project creation cannot be performed directly or by a MEMBER.
  await request('POST','/projects',maker,{name:'Bypass project'},403);
  await request('POST','/reviews/operations',member,{
    kind:'PROJECT_CREATE',values:{name:'Unauthorized'},summary:'Unauthorized project'
  },403);
  const projectProposal=await proposal(maker,'PROJECT_CREATE',undefined,{
    name:'Approved Project '+suffix,client:'Example customer'
  },'Create approved integration project');
  await request('POST','/reviews/'+projectProposal.id+'/decision',maker,{decision:'APPROVED'},403);
  const preProjects=(await request('GET','/projects',maker,undefined,200)).data;
  assert.ok(!preProjects.some(x=>x.name==='Approved Project '+suffix));
  // Maker receives outcome only after independent checker action.
  const checkerBefore=(await request('GET','/notifications',checker,undefined,200)).data;
  assert.ok(checkerBefore.items.some(n=>n.kind==='REVIEW_PENDING'));
  await approve(checker,projectProposal.id);
  const makerInbox=(await request('GET','/notifications',maker,undefined,200)).data;
  const decisionNotice=makerInbox.items.find(n=>n.kind==='REVIEW_DECISION' && n.body.includes('Create approved integration project'));
  assert.ok(decisionNotice,'Maker must receive an approved-decision notification');
  assert.ok(makerInbox.items.some(item=>item.kind==='ACTIVITY' && item.title==='Request submitted' && item.body==='New project'));
  const checkerActivity=(await request('GET','/notifications',checker,undefined,200)).data;
  assert.ok(checkerActivity.items.some(item=>item.kind==='ACTIVITY' && item.title==='Request approved' && item.body==='New project'));
  assert.equal(decisionNotice.link,'/projects/approvals/'+projectProposal.id);
  const outsiderInbox=(await request('GET','/notifications',outsider,undefined,200)).data;
  assert.ok(!outsiderInbox.items.some(n=>n.id===decisionNotice.id));
  const otherMemberInbox=(await request('GET','/notifications',member,undefined,200)).data;
  assert.ok(!otherMemberInbox.items.some(n=>n.id===decisionNotice.id));
  const unauthorizedRead=await request('PATCH','/notifications/'+decisionNotice.id+'/read',outsider,{},200);
  assert.equal(unauthorizedRead.data.updated,0);
  const notified=(await request('GET','/notifications',maker,undefined,200)).data;
  assert.ok(notified.items.some(n=>n.id===decisionNotice.id && !n.readAt));
  const marked=await request('PATCH','/notifications/'+decisionNotice.id+'/read',maker,{},200);
  assert.equal(marked.data.updated,1);
  assert.equal((await request('PATCH','/notifications/'+decisionNotice.id+'/read',maker,{},200)).data.updated,0);
  const projects=(await request('GET','/projects',maker,undefined,200)).data;
  const project=projects.find(x=>x.name==='Approved Project '+suffix);
  assert.ok(project,'Project not effective after approval');
  await request('GET','/projects/'+project.id,outsider,undefined,404);
  const searchPath='/projects/search?q='+encodeURIComponent(project.name);
  assert.ok((await request('GET',searchPath,maker,undefined,200)).data.projects.some(item=>item.id===project.id));
  assert.deepEqual((await request('GET',searchPath,outsider,undefined,200)).data,{projects:[],tasks:[]});
  assert.deepEqual((await request('GET','/projects/search?q=%25%25',maker,undefined,200)).data,{projects:[],tasks:[]});
  await request('GET','/projects/search?q=x',maker,undefined,400);
  await request('GET','/projects/search?q=x',null,undefined,401);
  // Explicit read revocations apply server-side, including direct API access.
  const membershipKey={organizationId_userId:{organizationId:organization.id,userId:memberUser.id}};
  await db.membership.update({where:membershipKey,data:{permissionOverride:['timesheets.submit']}});
  try {
    for(const path of ['/projects','/projects/summary','/projects/'+project.id,'/projects/'+project.id+'/tasks',
      '/projects/'+project.id+'/raid','/reports/portfolio','/reports/published','/reports/projects/'+project.id])
      await request('GET',path,member,undefined,403);
    await request('GET',searchPath,member,undefined,403);
    const options=(await request('GET','/projects/options',member,undefined,200)).data;
    assert.ok(options.some(item=>item.id===project.id));
    assert.ok(options.every(item=>Object.keys(item).sort().join(',')==='id,name'));
    await request('GET','/projects/'+project.id+'/timesheets',member,undefined,200);
    await db.membership.update({where:membershipKey,data:{permissionOverride:['raid.view','portfolio.view']}});
    await request('GET','/projects/'+project.id+'/raid',member,undefined,200);
    await request('GET','/reports/portfolio',member,undefined,200);
    await request('GET','/projects/'+project.id,member,undefined,403);
    await request('GET','/reports/projects/'+project.id,member,undefined,403);
  } finally { await db.membership.update({where:membershipKey,data:{permissionOverride:Prisma.DbNull}}); }
  await request('GET','/projects/'+project.id,member,undefined,200);
  await request('POST','/projects/'+project.id+'/tasks',maker,{title:'Bypass task'},403);

  // Charter approval materializes real epics and stories, including an unsized backlog story.
  const epic = {id:randomUUID(), itemType:'EPIC', title:'Customer onboarding', description:'', priority:'HIGH'};
  const story = {id:randomUUID(), itemType:'STORY', title:'Verify an email address', parentId:epic.id,
    description:'A customer can activate an account.', priority:'HIGH', storyPoints:5, sprintNumber:2};
  const unsized = {...story,id:randomUUID(), title:'Recover an account', storyPoints:null, sprintNumber:null};
  const charter = {kind:'PROJECT_CREATE', values:{name:'Agile charter '+suffix, deliveryMethod:'KANBAN'},
    summary:'Create Agile charter',setup:{team:[],timeline:[],backlog:[story,epic,unsized]}};
  for (const invalid of [{...story,parentId:randomUUID()},{...story,storyPoints:-1},{...story,sprintNumber:1.5}]) {
    await request('POST','/reviews/operations',maker,{...charter, setup:{...charter.setup,backlog:[epic,invalid]}},400);
  }
  const agileReview = (await request('POST','/reviews/operations',maker,charter,201)).data;
  await approve(checker,agileReview.id);
  const agileProject = (await request('GET','/projects',maker,undefined,200)).data.find(p=>p.name===charter.values.name);
  assert.equal(agileProject.planningApproach,'SPRINT','Legacy Agile clients retain sprint-first planning');
  const agileTasks = (await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data;
  const approvedStory = agileTasks.find(task=>task.title===story.title);
  assert.equal(approvedStory.parentId,agileTasks.find(task=>task.itemType==='EPIC').id);
  assert.equal(approvedStory.storyPoints,5);
  assert.equal(approvedStory.sprintNumber,2);
  assert.equal(approvedStory.plannedHours,null);
  assert.equal(agileTasks.find(task=>task.title===unsized.title).storyPoints,null);
  // ProjectHub.saveDetails submits only the changed sprint field. Keeping the
  // existing five-point estimate is a separate path from the zero-point replan below.
  const preserveEstimate = await proposal(maker,'TASK_UPDATE',agileProject.id,
    {sprintNumber:null},'Edit work item '+approvedStory.title,approvedStory.id);
  // POST returns only the submission receipt; the authorized detail read exposes
  // the persisted proposal that the checker will decide.
  const pendingPreserveEstimate=(await request('GET','/reviews?id='+preserveEstimate.id,maker,undefined,200)).data;
  assert.equal(pendingPreserveEstimate.length,1,'The maker can read the exact submitted backlog proposal');
  assert.equal(pendingPreserveEstimate[0].id,preserveEstimate.id);
  assert.equal(pendingPreserveEstimate[0].kind,'TASK_UPDATE');
  assert.equal(pendingPreserveEstimate[0].status,'PENDING');
  assert.deepEqual(pendingPreserveEstimate[0].proposed.values,{sprintNumber:null});
  assert.equal(pendingPreserveEstimate[0].proposed.previousUpdatedAt,approvedStory.updatedAt);
  const whilePending=(await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data.find(task=>task.id===approvedStory.id);
  assert.deepEqual(whilePending,approvedStory,'A pending backlog proposal must not change approved task data');
  const preservedReview=await approve(checker,preserveEstimate.id);
  assert.equal(preservedReview.status,'APPROVED');
  assert.notEqual(preservedReview.checkerId,preservedReview.makerId,'The backlog move requires an independent checker');
  const preservedStory=(await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data.find(task=>task.id===approvedStory.id);
  const {updatedAt:originalVersion,...originalStoryFields}=approvedStory;
  const {updatedAt:preservedVersion,...preservedStoryFields}=preservedStory;
  assert.deepEqual(preservedStoryFields,{...originalStoryFields,sprintNumber:null},
    'The exact UI backlog payload clears sprint membership and preserves five points and every other approved field');
  assert.ok(Date.parse(preservedVersion)>=Date.parse(originalVersion),'Approved move exposes a non-regressing task version');
  const restoreSprint=await proposal(maker,'TASK_UPDATE',agileProject.id,{sprintNumber:2},'Restore integration sprint membership',approvedStory.id);
  await approve(checker,restoreSprint.id);
  const restoredStory=(await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data.find(task=>task.id===approvedStory.id);
  const {updatedAt:restoredVersion,...restoredStoryFields}=restoredStory;
  assert.deepEqual(restoredStoryFields,originalStoryFields,'Restoring Sprint 2 must also preserve the five-point story');
  assert.ok(Date.parse(restoredVersion)>=Date.parse(preservedVersion),'Restored membership exposes a non-regressing task version');
  console.log('PASS exact UI partial TASK_UPDATE moves a five-point story to Backlog only after independent approval');
  const replan = await proposal(maker,'TASK_UPDATE',agileProject.id,{sprintNumber:null,storyPoints:0},'Move story to backlog',approvedStory.id);
  await approve(checker,replan.id);
  const replanned = (await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data.find(task=>task.id===approvedStory.id);
  assert.equal(replanned.sprintNumber,null);
  assert.equal(replanned.storyPoints,0);
  const sprintOp = (kind,values) => ({kind,projectId:agileProject.id,summary:'Manage integration sprint',values});
  await request('POST','/reviews/operations',maker,sprintOp('SPRINT_CREATE',{name:'Bad dates',startDate:'2026-12-20',dueDate:'2026-12-04'}),400);
  await request('POST','/reviews/operations',maker,sprintOp('SPRINT_CREATE',{name:'Invalid date',startDate:'2026-99-01'}),400);
  await request('POST','/reviews/operations',maker,sprintOp('SPRINT_COMPLETE',{sprintNumber:2}),409);
  await request('POST','/reviews/operations',maker,sprintOp('TASK_CREATE',{title:'Invalid sprint story',itemType:'STORY',sprintNumber:99}),400);
  const editSprint=await proposal(maker,'SPRINT_EDIT',agileProject.id,{sprintNumber:2,name:'Verification sprint',startDate:'2026-12-04',dueDate:'2026-12-17'},'Schedule verification sprint');
  const staleEdit=await proposal(maker,'SPRINT_EDIT',agileProject.id,{sprintNumber:2,name:'Old schedule'},'Edit prior sprint schedule');
  await approve(checker,editSprint.id);
  await request('POST','/reviews/'+staleEdit.id+'/decision',checker,{decision:'APPROVED'},409);
  const scheduled=(await request('GET','/projects/'+agileProject.id,maker,undefined,200)).data.sprints[0];
  assert.equal(scheduled.name,'Verification sprint');
  assert.equal(scheduled.endDate.slice(0,10),'2026-12-17');
  const startSprint=await proposal(maker,'SPRINT_START',agileProject.id,{sprintNumber:2},'Start integration sprint');
  const myPending=(await request('GET','/reviews?module=projects&pendingProject='+agileProject.id,maker,undefined,200)).data;
  assert.ok(myPending.some(r=>r.id===startSprint.id));
  assert.ok(myPending.every(r=>r.status==='PENDING' && r.proposed.projectId===agileProject.id));
  assert.equal((await request('GET','/reviews?module=projects&pendingProject='+agileProject.id,outsider,undefined,200)).data.length,0);
  await approve(checker,startSprint.id);
  const analyticsPath='/projects/'+agileProject.id+'/analytics';
  await request('GET',analyticsPath,outsider,undefined,404);
  const baseline=(await request('GET',analyticsPath,maker,undefined,200)).data;
  assert.equal(baseline.sprints[0].history[0].kind,'START');
  assert.equal(baseline.sprints[0].history[0].total,0);
  const metricStory=await proposal(maker,'TASK_CREATE',agileProject.id,{title:'Measured sprint story',itemType:'STORY',storyPoints:5,sprintNumber:2},'Measured sprint story');
  assert.equal((await request('GET',analyticsPath,maker,undefined,200)).data.sprints[0].history.length,1);
  await approve(checker,metricStory.id);
  const measuredTask=(await request('GET','/projects/'+agileProject.id+'/tasks',maker,undefined,200)).data.find(task=>task.title==='Measured sprint story');
  const inProgress=await proposal(maker,'TASK_UPDATE',agileProject.id,{status:'IN_PROGRESS'},'Start measured story',measuredTask.id);
  await approve(checker,inProgress.id);
  const done=await proposal(maker,'TASK_UPDATE',agileProject.id,{status:'DONE'},'Complete measured story',measuredTask.id);
  await approve(checker,done.id);
  const measured=(await request('GET',analyticsPath,maker,undefined,200)).data;
  assert.equal(measured.cycleTime.count,1);
  assert.equal(measured.sprints[0].history.at(-1).remaining,0);
  assert.equal(measured.sprints[0].history.at(-1).completed,5);
  assert.equal((await request('GET','/projects/'+agileProject.id,maker,undefined,200)).data.sprints[0].status,'ACTIVE');
  await request('POST','/reviews/operations',maker,sprintOp('SPRINT_START',{sprintNumber:2}),409);
  const complete=await proposal(maker,'SPRINT_COMPLETE',agileProject.id,{sprintNumber:2},'Complete integration sprint');
  await approve(checker,complete.id);
  const closed=(await request('GET',analyticsPath,maker,undefined,200)).data;
  assert.equal(closed.velocity[0].completed,5);assert.equal(closed.velocity[0].committed,0);assert.equal(closed.sprints[0].history.at(-1).kind,'COMPLETE');
  await request('POST','/reviews/operations',maker,sprintOp('TASK_CREATE',{title:'Closed sprint story',itemType:'STORY',sprintNumber:2}),400);

  // Explicit draft sprint records survive approval, including empty and undated sprints.
  const explicitCharter = {...charter, values:{...charter.values,name:'Explicit sprint charter '+suffix},
    setup:{...charter.setup,sprints:[
      {number:2,name:'Custom delivery',startDate:'2026-12-04',endDate:'2026-12-18'},
      {number:7,name:'Empty future sprint',startDate:null,endDate:null}
    ]}};
  for (const sprints of [
    [],
    [{number:3,name:'Unknown assignment'}],
    [{number:2,name:'Valid'},{number:2,name:'Duplicate'}],
    [{number:2,name:'Wrong date',startDate:'2026-02-30'}],
    [{number:2,name:'Reversed dates',startDate:'2026-12-20',endDate:'2026-12-04'}]
  ]) await request('POST','/reviews/operations',maker,{...explicitCharter,setup:{...explicitCharter.setup,sprints}},400);
  const explicitReview=(await request('POST','/reviews/operations',maker,explicitCharter,201)).data;
  assert.ok(!(await request('GET','/projects',maker,undefined,200)).data.some(p=>p.name===explicitCharter.values.name));
  await approve(checker,explicitReview.id);
  const explicitProject=(await request('GET','/projects',maker,undefined,200)).data.find(p=>p.name===explicitCharter.values.name);
  const explicitSprints=(await request('GET','/projects/'+explicitProject.id,maker,undefined,200)).data.sprints;
  assert.equal(explicitSprints.length,2);
  const delivery=explicitSprints.find(s=>s.number===2);
  assert.equal(delivery.name,'Custom delivery');
  assert.equal(delivery.startDate.slice(0,10),'2026-12-04');
  assert.equal(delivery.endDate.slice(0,10),'2026-12-18');
  assert.equal(delivery.status,'PLANNED');
  const empty=explicitSprints.find(s=>s.number===7);
  assert.equal(empty.name,'Empty future sprint');
  assert.equal(empty.startDate,null);
  assert.equal(empty.endDate,null);
  const explicitTasks=(await request('GET','/projects/'+explicitProject.id+'/tasks',maker,undefined,200)).data;
  assert.equal(explicitTasks.find(t=>t.title===story.title).sprintNumber,2);
  assert.equal(explicitTasks.find(t=>t.title===unsized.title).sprintNumber,null);

  // All four planning approaches use the same data, with no automatic sprint creation.
  for(const planningApproach of ['SPRINT','EPIC','FLOW','FLEXIBLE']) {
    const values={name:'Planning approach '+planningApproach+' '+suffix,deliveryMethod:'KANBAN',planningApproach};
    const response=(await request('POST','/reviews/operations',maker,{kind:'PROJECT_CREATE',values,summary:'Create planning approach '+planningApproach,setup:{team:[],timeline:[],backlog:[{...unsized,id:randomUUID(),parentId:null}],sprints:[]}},201)).data;
    await approve(checker,response.id);
    const created=(await request('GET','/projects',maker,undefined,200)).data.find(p=>p.name===values.name);
    assert.equal(created.planningApproach,planningApproach);
    const full=(await request('GET','/projects/'+created.id,maker,undefined,200)).data;
    assert.equal(full.sprints.length,0);
    assert.equal(full.tasks.length,1);
  }
  for(const values of [
    {name:'Invalid approach '+suffix,deliveryMethod:'KANBAN',planningApproach:'UNKNOWN'},
    {name:'Waterfall with Agile approach '+suffix,deliveryMethod:'WATERFALL',planningApproach:'FLOW'}
  ]) await request('POST','/reviews/operations',maker,{kind:'PROJECT_CREATE',values,summary:'Reject invalid planning approach'},400);
  const hybridValues={name:'Hybrid delivery '+suffix,deliveryMethod:'HYBRID',planningApproach:'SPRINT'};
  const workflowConfig={workTypes:['EPIC','STORY','TASK','MILESTONE'],statusLabels:{TODO:'Ready',IN_PROGRESS:'Building',BLOCKED:'Waiting',DONE:'Accepted'},estimateMode:'HOURS',views:['backlog','queue','board','timeline']};
  const hybridSetup={team:[{userId:memberUser.id,plannedHours:24,projectRole:'Engineer'}],timeline:[{title:'Release milestone',start:'2026-12-10',end:'2026-12-10'}],backlog:[{...unsized,id:randomUUID(),parentId:null,plannedHours:3.25}],sprints:[],workflowConfig};
  await request('POST','/reviews/operations',maker,{kind:'PROJECT_CREATE',values:hybridValues,summary:'Invalid workflow',setup:{...hybridSetup,workflowConfig:{...workflowConfig,statusLabels:{TODO:'Ready',IN_PROGRESS:'Ready',BLOCKED:'Waiting',DONE:'Accepted'}}}},400);
  const hybridProposal=(await request('POST','/reviews/operations',maker,{kind:'PROJECT_CREATE',values:hybridValues,summary:'Create hybrid delivery charter',setup:hybridSetup},201)).data;
  assert.ok(!(await request('GET','/projects',maker,undefined,200)).data.some(item=>item.name===hybridValues.name));
  await approve(checker,hybridProposal.id);
  const hybridProject=(await request('GET','/projects',maker,undefined,200)).data.find(item=>item.name===hybridValues.name);
  assert.equal(hybridProject.deliveryMethod,'HYBRID');
  assert.equal(hybridProject.planningApproach,'SPRINT');
  const hybridDetail=(await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data;
  assert.ok(hybridDetail.tasks.some(item=>item.title==='Release milestone'&&item.startDate.slice(0,10)==='2026-12-10'));
  const hybridStory=hybridDetail.tasks.find(item=>item.itemType==='STORY');
  assert.equal(hybridStory.plannedHours,3.25);
  assert.equal(hybridStory.storyPoints,null);
  assert.equal(hybridDetail.workflowConfig.estimateMode,'HOURS');
  assert.equal(hybridDetail.workflowConfig.statusLabels.IN_PROGRESS,'Building');
  await request('POST','/reviews/operations',maker,{kind:'TASK_CREATE',projectId:hybridProject.id,summary:'Disabled bug',values:{title:'Disabled bug',itemType:'BUG'}},400);
  await request('POST','/reviews/operations',maker,{kind:'TASK_UPDATE',projectId:hybridProject.id,targetId:hybridStory.id,summary:'Invalid points',values:{storyPoints:5}},400);
  const hoursReview=await proposal(maker,'TASK_UPDATE',hybridProject.id,{plannedHours:4.5},'Estimate hybrid story',hybridStory.id);
  await approve(checker,hoursReview.id);
  const afterHours=(await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data;
  assert.equal(afterHours.tasks.find(item=>item.id===hybridStory.id).plannedHours,4.5);
  const datedCommitment=hybridDetail.tasks.find(item=>item.title==='Release milestone');
  const capacityPath='/projects/'+hybridProject.id+'/capacity?week=2026-12-16';
  await request('GET',capacityPath,member,undefined,403);
  await request('GET',capacityPath,outsider,undefined,403);
  await request('GET','/projects/'+hybridProject.id+'/capacity?week=2026-99-01',maker,undefined,400);
  await request('POST','/reviews/operations',maker,{kind:'TASK_UPDATE',projectId:hybridProject.id,targetId:datedCommitment.id,summary:'Invalid external assignee',values:{assigneeId:outsiderUser.id}},400);
  const assign=await proposal(maker,'TASK_UPDATE',hybridProject.id,{assigneeId:memberUser.id,plannedHours:24,startDate:'2026-12-14',dueDate:'2026-12-18'},'Allocate dated work',datedCommitment.id);
  const other=await proposal(maker,'TASK_CREATE',hybridProject.id,{title:'Another dated work item',itemType:'TASK',assigneeId:memberUser.id,plannedHours:8,startDate:'2026-12-14',dueDate:'2026-12-18'},'Allocate additional work');
  assert.equal((await request('GET',capacityPath,maker,undefined,200)).data.rows[0].plannedProjectHours,0);
  assert.ok(!(await request('GET','/notifications',member,undefined,200)).data.items.some(item=>item.kind==='WORK_ASSIGNED'&&item.body==='Release milestone'));
  await approve(checker,assign.id);await approve(checker,other.id);
  const assignedNotice=(await request('GET','/notifications',member,undefined,200)).data.items.find(item=>item.kind==='WORK_ASSIGNED'&&item.body==='Release milestone');
  assert.equal(assignedNotice.link,'/projects/'+hybridProject.id+'/workspace?workItem='+datedCommitment.id);
  const assignedStory=await proposal(maker,'TASK_UPDATE',hybridProject.id,{assigneeId:memberUser.id},'Assign undated story',hybridStory.id);
  await approve(checker,assignedStory.id);
  const capacity=(await request('GET',capacityPath,maker,undefined,200)).data;
  assert.equal(capacity.weekStart,'2026-12-14');assert.equal(capacity.rows[0].availableHours,40);
  assert.equal(capacity.rows[0].plannedProjectHours,32);
  assert.equal(capacity.rows[0].remainingPlannedHours,8);
  assert.equal(capacity.rows[0].unscheduledProjectHours,4.5);
  const otherProject=await db.project.create({data:{organizationId:organization.id,name:'Other capacity project '+suffix,status:'ACTIVE'}});
  await db.task.create({data:{projectId:otherProject.id,title:'Other work',assigneeId:memberUser.id,plannedHours:12,startDate:new Date('2026-12-14'),dueDate:new Date('2026-12-18')}});
  const crossCapacity=(await request('GET',capacityPath,maker,undefined,200)).data.rows[0];
  assert.equal(crossCapacity.plannedOtherHours,12);
  assert.equal(crossCapacity.remainingPlannedHours,-4);
  await request('POST','/reviews/operations',maker,{kind:'TASK_UPDATE',projectId:hybridProject.id,targetId:datedCommitment.id,summary:'Invalid partial date',values:{dueDate:'2026-12-09'}},400);
  await request('POST','/reviews/operations',maker,{kind:'TASK_UPDATE',projectId:hybridProject.id,targetId:hybridStory.id,summary:'Invalid rank',values:{queueRank:0}},400);
  const rankReview=await proposal(maker,'TASK_UPDATE',hybridProject.id,{queueRank:10},'Rank hybrid story',hybridStory.id);
  assert.equal((await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data.tasks.find(item=>item.id===hybridStory.id).queueRank,null);
  await approve(checker,rankReview.id);
  assert.equal((await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data.tasks.find(item=>item.id===hybridStory.id).queueRank,10);
  // Workflow amendments are governed and cannot invalidate approved or concurrently submitted work.
  await request('POST','/reviews/projects',maker,{projectId:hybridProject.id,workflowConfig:{...workflowConfig,estimateMode:'POINTS'},summary:'Incompatible estimate unit'},400);
  await request('POST','/reviews/projects',maker,{projectId:hybridProject.id,workflowConfig:null,summary:'Incompatible default workflow'},400);
  const queuedEpic=await proposal(maker,'TASK_CREATE',hybridProject.id,{title:'Epic pending config change',itemType:'EPIC'},'Epic pending configuration change');
  const changedConfig={...workflowConfig,workTypes:workflowConfig.workTypes.filter(type=>type!=='EPIC'),statusLabels:{...workflowConfig.statusLabels,TODO:'Prepared'}};
  const configReview=(await request('POST','/reviews/projects',maker,{projectId:hybridProject.id,workflowConfig:changedConfig,summary:'Change hybrid workflow settings'},201)).data;
  assert.equal((await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data.workflowConfig.statusLabels.TODO,'Ready');
  await approve(checker,configReview.id);
  assert.equal((await request('GET','/projects/'+hybridProject.id,maker,undefined,200)).data.workflowConfig.statusLabels.TODO,'Prepared');
  await request('POST','/reviews/'+queuedEpic.id+'/decision',checker,{decision:'APPROVED'},400);
  assert.equal((await db.reviewRequest.findUnique({where:{id:queuedEpic.id}})).status,'PENDING');
  // SLA is evaluated from the organization policy and pending request timestamp.
  const slaReview=await proposal(maker,'TASK_CREATE',hybridProject.id,{title:'Old pending work',itemType:'TASK'},'SLA pending fixture');
  await db.reviewRequest.update({where:{id:slaReview.id},data:{createdAt:new Date(Date.now()-10*86400000)}});
  const sla=(await request('GET','/reviews?id='+slaReview.id,checker,undefined,200)).data[0];
  assert.equal(sla.approvalOverdue,true);assert.ok(sla.approvalDueAt);
  await request('POST','/reviews/'+slaReview.id+'/decision',checker,{decision:'REJECTED',comment:'Close SLA test fixture'},201);
  assert.equal((await request('GET','/reviews?id='+slaReview.id,checker,undefined,200)).data[0].approvalOverdue,false);
  const waterfallValues={name:'Waterfall planning '+suffix,deliveryMethod:'WATERFALL'};
  const waterfallReview=(await request('POST','/reviews/operations',maker,{kind:'PROJECT_CREATE',values:waterfallValues,summary:'Create Waterfall charter'},201)).data;
  await approve(checker,waterfallReview.id);
  const waterfallProject=(await request('GET','/projects',maker,undefined,200)).data.find(p=>p.name===waterfallValues.name);
  assert.equal(waterfallProject.planningApproach,null);
  await request('POST','/reviews/projects',maker,{projectId:waterfallProject.id,planningApproach:'FLOW',summary:'Reject Waterfall approach'},400);
  await request('POST','/reviews/projects',maker,{projectId:explicitProject.id,planningApproach:'UNKNOWN',summary:'Reject unknown approach'},400);
  const approachReview=(await request('POST','/reviews/projects',maker,{projectId:explicitProject.id,planningApproach:'FLOW',summary:'Switch to flow planning'},201)).data;
  assert.equal((await request('GET','/projects/'+explicitProject.id,maker,undefined,200)).data.planningApproach,'SPRINT');
  await approve(checker,approachReview.id);
  const changedApproach=(await request('GET','/projects/'+explicitProject.id,maker,undefined,200)).data;
  assert.equal(changedApproach.planningApproach,'FLOW');
  assert.deepEqual(changedApproach.sprints,explicitSprints);
  assert.deepEqual(changedApproach.tasks.map(t=>t.id).sort(),explicitTasks.map(t=>t.id).sort());

  // Project status and health changes are approved independently.
  await request('PATCH','/projects/'+project.id,maker,{status:'ACTIVE'},403);
  const statusReview=(await request('POST','/reviews/projects',maker,{
    projectId:project.id,status:'ACTIVE',health:'GREEN',summary:'Ready for delivery'
  },201)).data;
  assert.equal((await request('GET','/projects/'+project.id,maker,undefined,200)).data.status,'PLANNING');
  await approve(checker,statusReview.id);
  assert.equal((await request('GET','/projects/'+project.id,maker,undefined,200)).data.status,'ACTIVE');

  // Two distinct amendments with the same source version cannot both be applied.
  const raceA=(await request('POST','/reviews/projects',maker,{projectId:project.id,description:'Concurrent A',summary:'Concurrent amendment A'},201)).data;
  const raceB=(await request('POST','/reviews/projects',maker,{projectId:project.id,description:'Concurrent B',summary:'Concurrent amendment B'},201)).data;
  const results=await Promise.all([raceA,raceB].map(review=>request('POST','/reviews/'+review.id+'/decision',checker,{decision:'APPROVED'})));
  assert.deepEqual(results.map(result=>result.status).sort((a,b)=>a-b),[201,409]);
  const winner=results.findIndex(result=>result.status===201);
  assert.equal((await request('GET','/projects/'+project.id,maker,undefined,200)).data.description,winner===0?'Concurrent A':'Concurrent B');
  const loser=[raceA,raceB][1-winner];
  assert.equal((await db.reviewRequest.findUnique({where:{id:loser.id}})).status,'PENDING');

  // A large but valid charter remains bounded by domain constraints, not the ordinary 100 KB parser.
  const largeCharter={kind:'PROJECT_CREATE',summary:'Verify larger valid project charter',values:{name:'Larger charter '+suffix,deliveryMethod:'KANBAN',planningApproach:'FLEXIBLE'},
    setup:{team:[],timeline:[],sprints:[],backlog:Array.from({length:100},(_,i)=>({id:randomUUID(),itemType:'STORY',title:'Large charter story '+i,description:'測'.repeat(500),priority:'MEDIUM',parentId:null,storyPoints:null,sprintNumber:null}))}};
  assert.ok(Buffer.byteLength(JSON.stringify(largeCharter))>100*1024);
  const largeReview=(await request('POST','/reviews/operations',maker,largeCharter,201)).data;
  await request('POST','/reviews/'+largeReview.id+'/decision',checker,{decision:'REJECTED',comment:'Reject size regression fixture without creating a project'},201);
  assert.ok(!(await request('GET','/projects',maker,undefined,200)).data.some(item=>item.name===largeCharter.values.name));

  // Task lifecycle, versioned updates and progress.
  const t=await proposal(maker,'TASK_CREATE',project.id,{title:'Create migration plan'},'Create approved task');
  await approve(checker,t.id);
  const tasks=(await request('GET','/projects/'+project.id+'/tasks',maker,undefined,200)).data;
  const task=tasks.find(x=>x.title==='Create migration plan');
  assert.ok(task);
  await request('PATCH','/projects/'+project.id+'/tasks/'+task.id,maker,{status:'DONE'},403);
  const taskUpdate=await proposal(maker,'TASK_UPDATE',project.id,{status:'DONE'},'Complete delivery task',task.id);
  await approve(checker,taskUpdate.id);
  const updatedTasks=(await request('GET','/projects/'+project.id+'/tasks',maker,undefined,200)).data;
  assert.equal(updatedTasks.find(x=>x.id===task.id).status,'DONE');

  // RAID risks, issues, decisions and actions cannot bypass checker.
  for (const path of ['risks','issues','decisions','actions']) {
    await request('POST','/projects/'+project.id+'/raid/'+path,maker,{title:'Bypass'},403);
  }
  const raidTypes=[
    ['RISK_CREATE',{title:'Supplier delay',severity:'HIGH'},'risks'],
    ['ISSUE_CREATE',{title:'Integration test blocked',severity:'MEDIUM'},'issues'],
    ['DECISION_CREATE',{title:'Adopt phased rollout'},'decisions'],
    ['ACTION_CREATE',{title:'Confirm vendor readiness'},'actions']
  ];
  for(const [kind,values] of raidTypes){
    const item=await proposal(maker,kind,project.id,values,'Add approved '+kind.toLowerCase());
    await approve(checker,item.id);
  }
  let raid=(await request('GET','/projects/'+project.id+'/raid',maker,undefined,200)).data;
  assert.equal(raid.risks.length,1);
  assert.equal(raid.issues.length,1);
  assert.equal(raid.decisions.length,1);
  assert.equal(raid.actions.length,1);
  const riskUpdate=await proposal(maker,'RISK_UPDATE',project.id,{
    status:'IN_PROGRESS',mitigation:'Weekly vendor sync'
  },'Mitigate supplier delay',raid.risks[0].id);
  await approve(checker,riskUpdate.id);
  raid=(await request('GET','/projects/'+project.id+'/raid',maker,undefined,200)).data;
  assert.equal(raid.risks[0].status,'IN_PROGRESS');

  // Timesheet entry by staff is invisible until approved by an independent checker.
  await request('POST','/projects/'+project.id+'/timesheets',member,{
    workDate:'2026-10-15T00:00:00.000Z',hours:7.5
  },403);
  const time=await proposal(member,'TIMESHEET_CREATE',project.id,{
    workDate:'2026-10-15T00:00:00.000Z',hours:7.5,
    description:'Task planning'
  },'Submit 7.5 hours of project effort');
  await request('POST','/reviews/'+time.id+'/decision',member,{decision:'APPROVED'},403);
  await approve(checker,time.id);
  const timeCapacity=(await request('GET','/projects/'+hybridProject.id+'/capacity?week=2026-10-15',maker,undefined,200)).data.rows[0];
  assert.equal(timeCapacity.approvedHours,7.5);assert.equal(timeCapacity.approvedProjectHours,0);
  const logged=(await request('GET','/projects/'+project.id+'/timesheets',member,undefined,200)).data;
  assert.ok(logged.some(e=>Number(e.hours)===7.5));
  const firstDay=await proposal(member,'TIMESHEET_CREATE',project.id,{workDate:'2026-10-16T00:00:00Z',hours:13},'First concurrent time entry');
  const secondDay=await proposal(member,'TIMESHEET_CREATE',hybridProject.id,{workDate:'2026-10-16T15:00:00Z',hours:13},'Second concurrent time entry');
  const daily=await Promise.all([firstDay,secondDay].map(item=>request('POST','/reviews/'+item.id+'/decision',checker,{decision:'APPROVED'})));
  assert.deepEqual(daily.map(item=>item.status).sort((a,b)=>a-b),[201,409]);
  assert.equal(Number((await db.timesheetEntry.aggregate({where:{userId:memberUser.id,workDate:{gte:new Date('2026-10-16'),lt:new Date('2026-10-17')}},_sum:{hours:true}}))._sum.hours),13);

  // Executive report publication captures a snapshot and requires a PMO checker.
  const live=(await request('GET','/reports/portfolio',maker,undefined,200)).data;
  assert.equal(live.projects.find(p=>p.id===project.id).progressPercent,100);
  const publication=await proposal(maker,'REPORT_PUBLISH',undefined,{},'Portfolio snapshot '+suffix);
  await approve(checker,publication.id);
  const published=(await request('GET','/reports/published',maker,undefined,200)).data;
  assert.ok(published.find(p=>p.id===publication.id)?.snapshot?.projects.some(p=>p.id===project.id));

  // Leave entitlement balances and team availability.
  const y=new Date().getUTCFullYear();
  const start=y+'-12-14',end=y+'-12-15';
  const beforeBalance=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.ok(beforeBalance.remaining.ANNUAL>=2);
  const leave=(await request('POST','/leave',member,{
    type:'ANNUAL',startDate:start,endDate:end,reason:'Planned absence'
  },201)).data;
  await request('POST','/leave',member,{
    type:'ANNUAL',startDate:start,endDate:end,reason:'Duplicate absence'
  },400);
  const pendingBal=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.equal(pendingBal.used.ANNUAL,beforeBalance.used.ANNUAL);
  await approve(checker,leave.id);
  const afterBal=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.equal(afterBal.used.ANNUAL,beforeBalance.used.ANNUAL+2);
  await request('GET','/leave/team',member,undefined,403);
  const team=(await request('GET','/leave/team',checker,undefined,200)).data;
  assert.ok(team.some(x=>x.id===leave.id));
  // Complementary AM/PM leave can be approved on the same workday.
  const morning=(await request('POST','/leave',member,{
    type:'ANNUAL',startDate:y+'-12-16',endDate:y+'-12-16',
    dayType:'AM',reason:'Medical appointment AM'
  },201)).data;
  const afternoon=(await request('POST','/leave',member,{
    type:'ANNUAL',startDate:y+'-12-16',endDate:y+'-12-16',
    dayType:'PM',reason:'Personal appointment PM'
  },201)).data;
  await approve(checker,morning.id);
  await approve(checker,afternoon.id);
  const halfBal=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.equal(halfBal.used.ANNUAL,beforeBalance.used.ANNUAL+3);
  const leaveAdjusted=(await request('GET',capacityPath,maker,undefined,200)).data.rows[0];
  assert.equal(leaveAdjusted.leaveHours,24);assert.equal(leaveAdjusted.availableHours,16);assert.equal(leaveAdjusted.remainingPlannedHours,-28);

  // Cancellation is maker-only, only before approval, and must not spend leave balance.
  const cancelling = (await request('POST','/leave',member,{
    type:'ANNUAL',startDate:y+'-12-17',endDate:y+'-12-17',
    reason:'Cancelled annual leave request'
  },201)).data;
  await request('POST','/leave/'+cancelling.id+'/cancel',outsider,{},404);
  const beforeCancel=(await request('GET','/leave/balances',member,undefined,200)).data.used.ANNUAL;
  const cancelled=await request('POST','/leave/'+cancelling.id+'/cancel',member,{},201);
  assert.equal(cancelled.data.status,'CANCELLED');
  await request('POST','/leave/'+cancelling.id+'/cancel',member,{},409);
  await request('POST','/reviews/'+cancelling.id+'/decision',checker,{decision:'APPROVED'},409);
  assert.equal((await request('GET','/leave/balances',member,undefined,200)).data.used.ANNUAL,beforeCancel);
  assert.ok((await request('GET','/leave/mine',member,undefined,200)).data.some(r=>r.id===cancelling.id&&r.status==='CANCELLED'));

  // Governed admin parameters, user roles, audited decisions.
  await request('GET','/admin/parameters',member,undefined,403);
  const param=(await request('POST','/admin/parameters/proposals',maker,{
    key:'currency',value:'MYR',summary:'Set report currency'
  },201)).data;
  await approve(checker,param.id);
  const parameters=(await request('GET','/admin/parameters',maker,undefined,200)).data;
  assert.equal(parameters.find(x=>x.key==='currency').value,'MYR');
  // Approved holiday policy changes leave-day counting consistently at application and review time.
  const holidayDate=y+'-12-18';
  const holidayReview=(await request('POST','/admin/parameters/proposals',maker,{
    key:'leavePublicHolidays',value:holidayDate,summary:'Configure company public holiday'
  },201)).data;
  await approve(checker,holidayReview.id);
  const balanceWithHoliday=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.ok(balanceWithHoliday.holidays.includes(holidayDate));
  await request('POST','/leave',member,{
    type:'ANNUAL',startDate:holidayDate,endDate:holidayDate,reason:'Holiday must not be booked'
  },400);
  const holidaySpanning=(await request('POST','/leave',member,{
    type:'ANNUAL',startDate:holidayDate,endDate:y+'-12-21',reason:'One eligible weekday only'
  },201)).data;
  await approve(checker,holidaySpanning.id);
  const afterHolidayLeave=(await request('GET','/leave/balances',member,undefined,200)).data;
  assert.equal(afterHolidayLeave.used.ANNUAL,balanceWithHoliday.used.ANNUAL+1);
  const users=(await request('GET','/admin/users',maker,undefined,200)).data;
  const target=users.find(x=>x.userId===memberUser.id);
  assert.ok(target);
  const membership=(await request('POST','/admin/users/proposals',maker,{
    membershipId:target.membershipId,role:'PROJECT_MANAGER',reason:'Authorize delivery management'
  },201)).data;
  await approve(checker,membership.id);
  const changed=(await request('GET','/admin/users',maker,undefined,200)).data;
  assert.equal(changed.find(x=>x.userId===memberUser.id).role,'PROJECT_MANAGER');
  const audit=(await request('GET','/admin/audit',maker,undefined,200)).data;
  assert.ok(audit.some(e=>e.entityId===membership.id));
  await request('GET','/admin/audit',outsider,undefined,403);
  await request('POST','/reviews/'+membership.id+'/decision',checker,{decision:'APPROVED'},409);
  // Role changes revoke the old JWT and require a new login.
  await request('GET','/projects',member,undefined,401);
  const refreshedMember=await login(memberUser.email,'member-password-123456');
  await request('GET','/projects',refreshedMember,undefined,200);
  const claimBody = {
    category:'TRAVEL', expenseDate:new Date().toISOString().slice(0,10),
    amountMinor:4250, description:'Client visit taxi', receiptReference:'TEST-001'
  };
  await request('POST','/claims',maker,{...claimBody,amountMinor:0},400);
  const claim = (await request('POST','/claims',maker,claimBody,201)).data;
  assert.equal(claim.status,'PENDING');
  const ownClaims = (await request('GET','/claims',maker,undefined,200)).data.claims;
  assert.equal(ownClaims.find(item=>item.id===claim.id).expense.amountMinor,4250);
  assert.equal((await request('GET','/reviews?module=claims&id='+claim.id,refreshedMember,undefined,200)).data.length,0);
  assert.equal((await request('GET','/reviews?module=claims&id='+claim.id,outsider,undefined,200)).data.length,0);
  await request('POST','/reviews/'+claim.id+'/decision',maker,{decision:'APPROVED'},403);
  await request('POST','/reviews/'+claim.id+'/decision',outsider,{decision:'APPROVED'},403);
  await request('POST','/reviews/'+claim.id+'/decision',refreshedMember,{decision:'APPROVED'},403);
  await approve(checker,claim.id);
  const reviewedClaim = (await request('GET','/reviews?module=claims&id='+claim.id,maker,undefined,200)).data[0];
  assert.equal(reviewedClaim.status,'APPROVED');
  assert.equal(reviewedClaim.proposed.receiptReference,'TEST-001');
  assert.ok(await db.auditEvent.findFirst({where:{entityId:claim.id,action:'REVIEW_APPROVED'}}));
  await db.membership.delete({where:{organizationId_userId:{
    organizationId:organization.id,userId:memberUser.id
  }}});
  await request('GET','/projects',refreshedMember,undefined,401);
  assert.equal((await request('GET','/projects',outsider,undefined,200)).data.length,0);
  const checkAll=await request('PATCH','/notifications/read-all',checker,{},200);
  assert.ok(checkAll.data.updated>=1);
  const afterAll=(await request('GET','/notifications',checker,undefined,200)).data;
  assert.equal(afterAll.unread,0);
  await request('POST','/auth/request-password-reset',null,{email:'does-not-exist-'+suffix+'@pmo.test'},201);
  const beforeUnknown=delivered.length;
  await request('POST','/auth/request-password-reset',null,{email:'absent-'+suffix+'@pmo.test'},201);
  assert.equal(delivered.length,beforeUnknown);
  await request('POST','/auth/request-password-reset',null,{email:registrant},201);
  const expiredToken=tokenFromMail(registrant,'Reset');
  const { createHash } = await import('node:crypto');
  await db.emailToken.update({
    where: { tokenHash: createHash('sha256').update(expiredToken).digest('hex') },
    data: { expiresAt: new Date(Date.now()-1000) }
  });
  await request('POST','/auth/reset-password',null,{token:expiredToken,password:'rejected-expired-password'},400);
  await request('POST','/auth/request-password-reset',null,{email:registrant},201);
  const resetToken=tokenFromMail(registrant,'Reset');
  await request('POST','/auth/verify-email',null,{token:resetToken},400);
  await request('POST','/auth/reset-password',null,{token:resetToken,password:'updated-password-123456'},201);
  await request('GET','/projects',registrantSession,undefined,401);
  await request('POST','/auth/reset-password',null,{token:resetToken,password:'another-password-123456'},400);
  await request('POST','/auth/login',null,{email:registrant,password:'new-user-password-1234'},401);
  await login(registrant,'updated-password-123456');
  const freshLogin=await login(checkerUser.email,'checker-password-12345');
  await request('POST','/auth/logout',freshLogin,{},201);
  await request('GET','/projects',freshLogin,undefined,401);
  const lockedUser=await db.user.create({data:{
    email:'locked-'+suffix+'@pmo.test',name:'Login Protection Test',
    emailVerifiedAt:new Date(),
    passwordHash:await bcryptjs.hash('correct-password-1234',12)
  }});
  await db.membership.create({data:{organizationId:organization.id,userId:lockedUser.id,role:'MEMBER'}});
  for(let i=0;i<5;i++)await request('POST','/auth/login',null,{
    email:lockedUser.email,password:'invalid-password-1234'
  },401);
  await request('POST','/auth/login',null,{
    email:lockedUser.email,password:'correct-password-1234'
  },429);
  // Password changes require current-password proof and invalidate prior JWTs.
  await request('POST','/profile/change-password',outsider,{
    currentPassword:'not-correct',newPassword:'changed-password-123456'
  },401);
  await request('POST','/profile/change-password',outsider,{
    currentPassword:'outsider-password-1234',newPassword:'changed-password-123456'
  },201);
  await request('GET','/profile',outsider,undefined,401);
  await request('POST','/auth/login',null,{
    email:outsiderUser.email,password:'outsider-password-1234'
  },401);
  const updatedOutsider=await login(outsiderUser.email,'changed-password-123456');
  assert.equal((await request('GET','/profile',updatedOutsider,undefined,200)).data.id,outsiderUser.id);
  const approvalGroups={
    projects:['PROJECT_CREATE','PROJECT_UPDATE','TASK_CREATE','TASK_UPDATE','SPRINT_CREATE','SPRINT_EDIT','SPRINT_START','SPRINT_COMPLETE'],
    raid:['RISK_CREATE','RISK_UPDATE','ISSUE_CREATE','ISSUE_UPDATE','DECISION_CREATE','ACTION_CREATE','ACTION_UPDATE'],
    timesheets:['TIMESHEET_CREATE'],leave:['LEAVE_REQUEST'],claims:['CLAIM_REQUEST'],
    reports:['REPORT_PUBLISH'],admin:['REGISTRATION','PARAMETER_UPDATE','MEMBERSHIP_UPDATE']
  };
  for (const [module,kinds] of Object.entries(approvalGroups)) {
    const items=(await request('GET','/reviews?module='+module,maker,undefined,200)).data;
    assert.ok(items.every(item=>kinds.includes(item.kind)),'Wrong category in '+module+' approvals');
  }
  const refreshedChecker=await login(checkerUser.email,'checker-password-12345');
  const managerAdmin=(await request('GET','/reviews?module=admin',refreshedChecker,undefined,200)).data;
  assert.ok(managerAdmin.every(item=>approvalGroups.admin.includes(item.kind)));
  console.log('PASS: claims, tenant isolation, registration, projects/tasks, RAID, timesheets, reports, leave, parameters, users, role approvals, audit, JWT revocation');
} finally {
  try { await db.$disconnect(); }
  finally {
    if(mailServer.listening)await new Promise((resolve,reject)=>mailServer.close(error=>error?reject(error):resolve()));
  }
}
