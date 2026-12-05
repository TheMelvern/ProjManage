// System integrity regressions exercise the real API and a disposable PostgreSQL tenant.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {PrismaClient,Prisma} from '@prisma/client';
import bcryptjs from 'bcryptjs';
const {hash}=bcryptjs;
assert.equal(process.env.NODE_ENV,'test','Only run in the disposable test environment');
const db=new PrismaClient();
const base='http://127.0.0.1:'+(process.env.API_PORT||'3000')+'/api';
const pw='integrity-fixture-password-123';
const failures=[],passed=[];
const suffix=randomUUID();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function req(method,path,token,body,status){
  const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const json=await res.json();
  if(status!==undefined)assert.equal(res.status,status,method+' '+path+' expected '+status+' got '+res.status+' '+JSON.stringify(json));
  return {status:res.status,data:json.data};
}
async function test(name,fn){
  try{await fn();passed.push(name);console.log('PASS '+name)}
  catch(e){failures.push({name,error:String(e)});console.error('FAIL '+name+': '+e.stack)}
}
const date=d=>d.toISOString().slice(0,10);
function weekday(year,month,ordinal=0){
  const d=new Date(Date.UTC(year,month,1));
  while(d.getUTCDay()===0||d.getUTCDay()===6)d.setUTCDate(d.getUTCDate()+1);
  d.setUTCDate(d.getUTCDate()+ordinal*7);
  return date(d);
}
let org,other,admin,checker,member,memberRow,outsider,project,memberKey;
async function user(organizationId,label,role){
  const u=await db.user.create({data:{email:label.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+suffix+'@pmo.test',name:label,passwordHash:await hash(pw,12),emailVerifiedAt:new Date()}});
  await db.membership.create({data:{organizationId,userId:u.id,role}});
  const token=(await req('POST','/auth/login',null,{email:u.email,password:pw},201)).data.accessToken;
  return {u,token};
}
const submit=(kind,projectId,values,targetId,token=admin)=>req('POST','/reviews/operations',token,{kind,projectId,values,...(targetId?{targetId}:{}),summary:'Integrity regression '+kind},201);
const decision=(id,status)=>req('POST','/reviews/'+id+'/decision',checker,{decision:'APPROVED'},status);
const param=(key,value)=>db.organizationParameter.upsert({where:{organizationId_key:{organizationId:org.id,key}},create:{organizationId:org.id,key,value,updatedBy:memberRow.id},update:{value,updatedBy:memberRow.id}});
try{
  org=await db.organization.create({data:{name:'Integrity '+suffix}});
  other=await db.organization.create({data:{name:'Separate tenant '+suffix}});
  admin=(await user(org.id,'Integrity maker','ADMIN')).token;
  const c=await user(org.id,'Integrity checker','ADMIN');checker=c.token;
  const m=await user(org.id,'Integrity member','MEMBER');member=m.token;memberRow=m.u;
  outsider=(await user(other.id,'Integrity outsider','MEMBER')).token;
  memberKey={organizationId_userId:{organizationId:org.id,userId:memberRow.id}};
  project=await db.project.create({data:{organizationId:org.id,name:'Integrity project'}});
  await test('Timesheet reads enforce explicit capabilities and tenant boundaries',async()=>{
    await db.timesheetEntry.createMany({data:[{projectId:project.id,userId:memberRow.id,workDate:new Date('2026-01-05'),hours:2},{projectId:project.id,userId:c.u.id,workDate:new Date('2026-01-05'),hours:3}]});
    const path='/projects/'+project.id+'/timesheets';
    try{
      await db.membership.update({where:memberKey,data:{permissionOverride:['raid.view','portfolio.view']}});
      await req('GET',path,member,undefined,403);
      await db.membership.update({where:memberKey,data:{permissionOverride:['timesheets.submit']}});
      const own=(await req('GET',path,member,undefined,200)).data;
      assert.equal(own.length,1);assert.equal(own[0].userId,memberRow.id);
      await db.membership.update({where:memberKey,data:{permissionOverride:['timesheets.team']}});
      assert.equal((await req('GET',path,member,undefined,200)).data.length,2);
      await req('GET',path,outsider,undefined,404);
    }finally{await db.membership.update({where:memberKey,data:{permissionOverride:Prisma.DbNull}});}
  });
  const records={
    RISK_UPDATE:{model:db.risk,record:await db.risk.create({data:{projectId:project.id,title:'Risk fixture',description:'Old description',ownerName:'Old owner',mitigation:'Old mitigation',targetDate:new Date('2026-01-05')}}),clear:{description:null,ownerName:null,mitigation:null,targetDate:null}},
    ISSUE_UPDATE:{model:db.issue,record:await db.issue.create({data:{projectId:project.id,title:'Issue fixture',description:'Old description',ownerName:'Old owner',resolution:'Old resolution',targetDate:new Date('2026-01-05')}}),clear:{description:null,ownerName:null,resolution:null,targetDate:null}},
    ACTION_UPDATE:{model:db.actionItem,record:await db.actionItem.create({data:{projectId:project.id,title:'Action fixture',ownerName:'Old owner',dueDate:new Date('2026-01-05')}}),clear:{ownerName:null,dueDate:null}}
  };
  for(const [kind,{model,record,clear}] of Object.entries(records)){
    await test(kind+' rejects unsupported task statuses',async()=>{
      for(const status of ['TODO','BLOCKED','DONE'])await req('POST','/reviews/operations',admin,{kind,projectId:project.id,targetId:record.id,values:{status},summary:'Invalid register status'},400);
    });
    await test(kind+' applies explicitly cleared fields only after approval',async()=>{
      const review=(await submit(kind,project.id,clear,record.id)).data;
      const before=await model.findUnique({where:{id:record.id}});
      for(const field of Object.keys(clear))assert.notEqual(before[field],null);
      await decision(review.id,201);
      const after=await model.findUnique({where:{id:record.id}});
      for(const field of Object.keys(clear))assert.equal(after[field],null,field+' was not cleared');
    });
    await test(kind+' rejects a concurrent stale source version',async()=>{
      const a=(await submit(kind,project.id,{title:'Concurrent amendment A'},record.id)).data;
      const b=(await submit(kind,project.id,{title:'Concurrent amendment B'},record.id)).data;
      let attempts;
      // Force overlapping approval reads against a real PostgreSQL row lock.
      const table=kind==='RISK_UPDATE'?'Risk':kind==='ISSUE_UPDATE'?'Issue':'ActionItem';
      await db.$transaction(async tx=>{
        await tx.$queryRawUnsafe('SELECT id FROM "'+table+'" WHERE id=$1 FOR UPDATE',record.id);
        attempts=[decision(a.id),decision(b.id)];
        await delay(300);
      });
      const results=await Promise.all(attempts);
      assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,409]);
      const loser=results[0].status===409?a:b;
      assert.equal((await db.reviewRequest.findUnique({where:{id:loser.id}})).status,'PENDING');
      const winner=results[0].status===201?'Concurrent amendment A':'Concurrent amendment B';
      assert.equal((await model.findUnique({where:{id:record.id}})).title,winner);
    });
  }
  await test('Future and impossible calendar dates cannot enter timesheet approval',async()=>{
    const tomorrow=date(new Date(Date.now()+86400000));
    for(const workDate of [tomorrow,'2026-02-30','2026-02-30T00:00:00.000Z','December 1 2025']){
      await req('POST','/reviews/operations',member,{kind:'TIMESHEET_CREATE',projectId:project.id,values:{workDate,hours:1},summary:'Invalid work date'},400);
    }
  });
  await test('Concurrent failed logins enforce the account lock and reset its counter after expiry',async()=>{
    const {u}=await user(org.id,'Integrity login lock','MEMBER');
    const results=await Promise.all(Array.from({length:5},()=>req('POST','/auth/login',null,{email:u.email,password:'invalid-integrity-password'})));
    assert.ok(results.every(x=>[401,429].includes(x.status)));
    const locked=await db.user.findUnique({where:{id:u.id}});
    assert.ok(locked.failedLogins>=5,'Failed login increments were lost: '+locked.failedLogins);
    assert.ok(locked.lockedUntil>new Date(),'Account did not lock');
    await req('POST','/auth/login',null,{email:u.email,password:pw},429);
    await db.user.update({where:{id:u.id},data:{lockedUntil:new Date(Date.now()-1000)}});
    await req('POST','/auth/login',null,{email:u.email,password:'invalid-integrity-password'},401);
    const retry=await db.user.findUnique({where:{id:u.id}});
    assert.equal(retry.failedLogins,1);assert.equal(retry.lockedUntil,null);
    await req('POST','/auth/login',null,{email:u.email,password:pw},201);
  });
  const year=new Date().getUTCFullYear();
  await test('Next-year leave uses next-year entitlement, not the exhausted current year',async()=>{
    await param('leaveAnnualEntitlement','1');
    const used=weekday(year,0);
    await db.reviewRequest.create({data:{organizationId:org.id,makerId:memberRow.id,checkerId:c.u.id,kind:'LEAVE_REQUEST',status:'APPROVED',summary:'Current year leave fixture',payload:{type:'ANNUAL',startDate:used,endDate:used,dayType:'FULL',reason:'Fixture'}}});
    const next=weekday(year+1,0);
    const pending=(await req('POST','/leave',member,{type:'ANNUAL',startDate:next,endDate:next,reason:'Next calendar year'},201)).data;
    await decision(pending.id,201);
    await req('POST','/leave',member,{type:'ANNUAL',startDate:weekday(year+1,0,1),endDate:weekday(year+1,0,1),reason:'Excess next-year leave'},400);
  });
  await test('Concurrent overlapping leave proposals cannot create two pending absences',async()=>{
    const day=weekday(year+1,1);
    const body={type:'UNPAID',startDate:day,endDate:day,reason:'Overlap regression'};
    const results=await Promise.all([req('POST','/leave',member,body),req('POST','/leave',member,body)]);
    assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,400]);
  });
  await test('Approval rejects leave made non-working by a later holiday policy',async()=>{
    const day=weekday(year+1,2);
    const pending=(await req('POST','/leave',member,{type:'UNPAID',startDate:day,endDate:day,reason:'Holiday policy changed'},201)).data;
    await param('leavePublicHolidays',day);
    await decision(pending.id,409);
    assert.equal((await db.reviewRequest.findUnique({where:{id:pending.id}})).status,'PENDING');
  });
  await test('Concurrent registration submissions cannot duplicate pending applications',async()=>{
    const body={email:'registration-'+suffix+'@pmo.test',name:'Registration fixture',organization:org.name,password:pw};
    const results=await Promise.all([req('POST','/auth/register',null,body),req('POST','/auth/register',null,body)]);
    assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,409]);
    assert.equal(await db.reviewRequest.count({where:{organizationId:org.id,kind:'REGISTRATION',summary:body.email,status:'PENDING'}}),1);
  });
  await test('Parameter proposals reject invalid risk threshold and session duration',async()=>{
    for(const [key,value] of [['riskEscalationThreshold','INVALID'],['sessionTimeoutMinutes','4'],['sessionTimeoutMinutes','481'],['sessionTimeoutMinutes','not-a-number']])
      await req('POST','/admin/parameters/proposals',admin,{key,value,summary:'Invalid approved policy'},400);
  });
  await test('Directly assigned independent checkers receive their review notification',async()=>{
    const direct=await user(org.id,'Direct review member','UNASSIGNED');
    await db.membership.update({where:{organizationId_userId:{organizationId:org.id,userId:direct.u.id}},data:{permissionOverride:['raid.check']}});
    const review=(await submit('RISK_CREATE',project.id,{title:'Direct checker notification'})).data;
    const inbox=(await req('GET','/notifications',direct.token,undefined,200)).data;
    assert.ok(inbox.items.some(item=>item.kind==='REVIEW_PENDING'&&item.link?.endsWith('/'+review.id)),'Authorized direct checker was not notified');
    await req('POST','/reviews/'+review.id+'/decision',direct.token,{decision:'APPROVED'},201);
  });
  await test('User access changes preserve independent administrative governance at submission and approval',async()=>{
    const people=(await req('GET','/admin/users',admin,undefined,200)).data;
    const target=people.find(x=>x.userId===c.u.id);
    assert.ok(target);
    const keys=(await req('GET','/admin/users/capabilities',admin,undefined,200)).data.filter(x=>x.configurable).map(x=>x.key);
    const body={membershipId:target.membershipId,permissions:keys.filter(key=>key!=='adminreviews.approve'),previousEffectivePermissions:target.permissions,reason:'Remove approval capability'};
    await req('POST','/admin/users/proposals',admin,body,409);
    const third=await user(org.id,'Third admin fixture','ADMIN');
    const pending=(await req('POST','/admin/users/proposals',admin,body,201)).data;
    // Intervening approved membership status change is represented by the isolated database fixture.
    await db.membership.update({where:{organizationId_userId:{organizationId:org.id,userId:third.u.id}},data:{status:'SUSPENDED'}});
    await decision(pending.id,409);
    assert.equal((await db.reviewRequest.findUnique({where:{id:pending.id}})).status,'PENDING');
  });
  await test('Project amendments reject null required fields and whitespace-only names or reasons',async()=>{
    for(const input of [{status:null},{health:null},{name:null},{name:'  '},{description:'Valid content',summary:'     '}]){
      await req('POST','/reviews/projects',admin,{projectId:project.id,summary:'Invalid project amendment',...input},400);
    }
    await db.project.update({where:{id:project.id},data:{client:'Old client',description:'Old project description'}});
    const pending=(await req('POST','/reviews/projects',admin,{projectId:project.id,client:null,description:null,summary:'Clear optional project fields'},201)).data;
    const before=await db.project.findUnique({where:{id:project.id}});
    assert.equal(before.client,'Old client');
    await decision(pending.id,201);
    const after=await db.project.findUnique({where:{id:project.id}});
    assert.equal(after.client,null);assert.equal(after.description,null);
  });
  await test('Approved escalation policy affects live and immutable published report metrics',async()=>{
    const reportProject=await db.project.create({data:{organizationId:org.id,name:'Escalation fixture'}});
    await db.risk.createMany({data:[{projectId:reportProject.id,title:'Medium',severity:'MEDIUM'},{projectId:reportProject.id,title:'High',severity:'HIGH'},{projectId:reportProject.id,title:'Low',severity:'LOW'},{projectId:reportProject.id,title:'Closed critical',severity:'CRITICAL',status:'CLOSED'}]});
    await param('riskEscalationThreshold','MEDIUM');
    const live=(await req('GET','/reports/portfolio',admin,undefined,200)).data;
    assert.equal(live.riskEscalationThreshold,'MEDIUM');
    const row=live.projects.find(x=>x.id===reportProject.id);
    assert.equal(row.highRisks,1);assert.equal(row.escalatedRisks,2);
    const pending=(await submit('REPORT_PUBLISH',undefined,{})).data;
    await param('riskEscalationThreshold','HIGH');
    await decision(pending.id,201);
    const released=(await req('GET','/reports/published',admin,undefined,200)).data.find(x=>x.id===pending.id).snapshot;
    assert.equal(released.riskEscalationThreshold,'MEDIUM');
    assert.equal(released.projects.find(x=>x.id===reportProject.id).escalatedRisks,2);
    const later=(await req('GET','/reports/portfolio',admin,undefined,200)).data;
    assert.equal(later.projects.find(x=>x.id===reportProject.id).escalatedRisks,1);
  });
  await test('Team availability retains half-day sessions and actual working dates',async()=>{
    const from=weekday(year+1,3);
    const d=new Date(from);d.setUTCDate(d.getUTCDate()+7);const to=date(d);
    const holiday=new Date(from);holiday.setUTCDate(holiday.getUTCDate()+1);
    const holidayDay=date(holiday);
    await param('leavePublicHolidays',holidayDay);
    const half=(await req('POST','/leave',member,{type:'UNPAID',startDate:from,endDate:from,dayType:'AM',reason:'Morning appointment'},201)).data;
    await decision(half.id,201);
    const other=await user(org.id,'Availability member','MEMBER');
    const full=(await req('POST','/leave',other.token,{type:'UNPAID',startDate:from,endDate:to,dayType:'FULL',reason:'Planned absence'},201)).data;
    await decision(full.id,201);
    const records=(await req('GET','/leave/team',checker,undefined,200)).data;
    assert.equal(records.find(x=>x.id===half.id).dayType,'AM');
    assert.deepEqual(records.find(x=>x.id===half.id).workingDates,[from]);
    const working=records.find(x=>x.id===full.id).workingDates;
    assert.ok(working.includes(from)&&working.includes(to)&&!working.includes(holidayDay));
    assert.ok(working.every(day=>![0,6].includes(new Date(day).getUTCDay())));
  });
  await test('New passwords cannot be silently truncated by bcrypt',async()=>{
    const p=await user(org.id,'Password length fixture','MEMBER');
    const overlong='密'.repeat(25);
    await req('POST','/profile/change-password',p.token,{currentPassword:pw,newPassword:overlong},400);
    await req('GET','/profile',p.token,undefined,200);
  });
  await test('Concurrent password changes cannot both overwrite the proven current credential',async()=>{
    const p=await user(org.id,'Password race fixture','MEMBER');
    const changes=['new-integrity-password-A','new-integrity-password-B'];
    const results=await Promise.all(changes.map(newPassword=>req('POST','/profile/change-password',p.token,{currentPassword:pw,newPassword})));
    assert.equal(results.filter(x=>x.status===201).length,1);
    assert.ok(results.every(x=>[201,401,409].includes(x.status)));
    const final=await db.user.findUnique({where:{id:p.u.id}});
    assert.equal(final.sessionVersion,p.u.sessionVersion+1);
    await req('GET','/profile',p.token,undefined,401);
    await req('POST','/auth/login',null,{email:p.u.email,password:changes[results.findIndex(x=>x.status===201)]},201);
  });
  await test('Partial task relationship changes cannot make a parent its own dependency',async()=>{
    const a=await db.task.create({data:{projectId:project.id,title:'Parent and dependency fixture'}});
    const b=await db.task.create({data:{projectId:project.id,title:'Partial edit fixture',parentId:a.id}});
    const body={kind:'TASK_UPDATE',projectId:project.id,targetId:b.id,values:{dependsOnId:a.id},summary:'Conflicting relationships'};
    await req('POST','/reviews/operations',admin,body,400);
    const valid=(await submit('TASK_UPDATE',project.id,{parentId:null,dependsOnId:a.id},b.id)).data;
    await decision(valid.id,201);
    const saved=await db.task.findUnique({where:{id:b.id}});
    assert.equal(saved.parentId,null);assert.equal(saved.dependsOnId,a.id);
  });
  await test('Operation updates require a non-empty change and a meaningful rationale',async()=>{
    const a=await db.actionItem.create({data:{projectId:project.id,title:'No-op fixture'}});
    const base={kind:'ACTION_UPDATE',projectId:project.id,targetId:a.id,summary:'Valid rationale'};
    await req('POST','/reviews/operations',admin,{...base,values:{}},400);
    await req('POST','/reviews/operations',admin,{...base,summary:'     ',values:{title:'New title'}},400);
  });
  await test('Submission and audit records roll back together if activity cannot be written',async()=>{
    const count=await db.reviewRequest.count({where:{organizationId:org.id}});
    const notifications=await db.notification.count({where:{organizationId:org.id}});
    // Scoped failure injection in the disposable CI database only.
    await db.$executeRawUnsafe(`CREATE FUNCTION integrity_reject_activity() RETURNS trigger LANGUAGE plpgsql AS $integrity$ BEGIN IF NEW."organizationId" = '${org.id}' AND NEW.action = 'REVIEW_SUBMITTED' THEN RAISE EXCEPTION 'fixture audit failure'; END IF; RETURN NEW; END; $integrity// System integrity regressions exercise the real API and a disposable PostgreSQL tenant.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {PrismaClient,Prisma} from '@prisma/client';
import bcryptjs from 'bcryptjs';
const {hash}=bcryptjs;
assert.equal(process.env.NODE_ENV,'test','Only run in the disposable test environment');
const db=new PrismaClient();
const base='http://127.0.0.1:'+(process.env.API_PORT||'3000')+'/api';
const pw='integrity-fixture-password-123';
const failures=[],passed=[];
const suffix=randomUUID();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function req(method,path,token,body,status){
  const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const json=await res.json();
  if(status!==undefined)assert.equal(res.status,status,method+' '+path+' expected '+status+' got '+res.status+' '+JSON.stringify(json));
  return {status:res.status,data:json.data};
}
async function test(name,fn){
  try{await fn();passed.push(name);console.log('PASS '+name)}
  catch(e){failures.push({name,error:String(e)});console.error('FAIL '+name+': '+e.stack)}
}
const date=d=>d.toISOString().slice(0,10);
function weekday(year,month,ordinal=0){
  const d=new Date(Date.UTC(year,month,1));
  while(d.getUTCDay()===0||d.getUTCDay()===6)d.setUTCDate(d.getUTCDate()+1);
  d.setUTCDate(d.getUTCDate()+ordinal*7);
  return date(d);
}
let org,other,admin,checker,member,memberRow,outsider,project,memberKey;
async function user(organizationId,label,role){
  const u=await db.user.create({data:{email:label.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+suffix+'@pmo.test',name:label,passwordHash:await hash(pw,12),emailVerifiedAt:new Date()}});
  await db.membership.create({data:{organizationId,userId:u.id,role}});
  const token=(await req('POST','/auth/login',null,{email:u.email,password:pw},201)).data.accessToken;
  return {u,token};
}
const submit=(kind,projectId,values,targetId,token=admin)=>req('POST','/reviews/operations',token,{kind,projectId,values,...(targetId?{targetId}:{}),summary:'Integrity regression '+kind},201);
const decision=(id,status)=>req('POST','/reviews/'+id+'/decision',checker,{decision:'APPROVED'},status);
const param=(key,value)=>db.organizationParameter.upsert({where:{organizationId_key:{organizationId:org.id,key}},create:{organizationId:org.id,key,value,updatedBy:memberRow.id},update:{value,updatedBy:memberRow.id}});
try{
  org=await db.organization.create({data:{name:'Integrity '+suffix}});
  other=await db.organization.create({data:{name:'Separate tenant '+suffix}});
  admin=(await user(org.id,'Integrity maker','ADMIN')).token;
  const c=await user(org.id,'Integrity checker','ADMIN');checker=c.token;
  const m=await user(org.id,'Integrity member','MEMBER');member=m.token;memberRow=m.u;
  outsider=(await user(other.id,'Integrity outsider','MEMBER')).token;
  memberKey={organizationId_userId:{organizationId:org.id,userId:memberRow.id}};
  project=await db.project.create({data:{organizationId:org.id,name:'Integrity project'}});
  await test('Timesheet reads enforce explicit capabilities and tenant boundaries',async()=>{
    await db.timesheetEntry.createMany({data:[{projectId:project.id,userId:memberRow.id,workDate:new Date('2026-01-05'),hours:2},{projectId:project.id,userId:c.u.id,workDate:new Date('2026-01-05'),hours:3}]});
    const path='/projects/'+project.id+'/timesheets';
    try{
      await db.membership.update({where:memberKey,data:{permissionOverride:['raid.view','portfolio.view']}});
      await req('GET',path,member,undefined,403);
      await db.membership.update({where:memberKey,data:{permissionOverride:['timesheets.submit']}});
      const own=(await req('GET',path,member,undefined,200)).data;
      assert.equal(own.length,1);assert.equal(own[0].userId,memberRow.id);
      await db.membership.update({where:memberKey,data:{permissionOverride:['timesheets.team']}});
      assert.equal((await req('GET',path,member,undefined,200)).data.length,2);
      await req('GET',path,outsider,undefined,404);
    }finally{await db.membership.update({where:memberKey,data:{permissionOverride:Prisma.DbNull}});}
  });
  const records={
    RISK_UPDATE:{model:db.risk,record:await db.risk.create({data:{projectId:project.id,title:'Risk fixture',description:'Old description',ownerName:'Old owner',mitigation:'Old mitigation',targetDate:new Date('2026-01-05')}}),clear:{description:null,ownerName:null,mitigation:null,targetDate:null}},
    ISSUE_UPDATE:{model:db.issue,record:await db.issue.create({data:{projectId:project.id,title:'Issue fixture',description:'Old description',ownerName:'Old owner',resolution:'Old resolution',targetDate:new Date('2026-01-05')}}),clear:{description:null,ownerName:null,resolution:null,targetDate:null}},
    ACTION_UPDATE:{model:db.actionItem,record:await db.actionItem.create({data:{projectId:project.id,title:'Action fixture',ownerName:'Old owner',dueDate:new Date('2026-01-05')}}),clear:{ownerName:null,dueDate:null}}
  };
  for(const [kind,{model,record,clear}] of Object.entries(records)){
    await test(kind+' rejects unsupported task statuses',async()=>{
      for(const status of ['TODO','BLOCKED','DONE'])await req('POST','/reviews/operations',admin,{kind,projectId:project.id,targetId:record.id,values:{status},summary:'Invalid register status'},400);
    });
    await test(kind+' applies explicitly cleared fields only after approval',async()=>{
      const review=(await submit(kind,project.id,clear,record.id)).data;
      const before=await model.findUnique({where:{id:record.id}});
      for(const field of Object.keys(clear))assert.notEqual(before[field],null);
      await decision(review.id,201);
      const after=await model.findUnique({where:{id:record.id}});
      for(const field of Object.keys(clear))assert.equal(after[field],null,field+' was not cleared');
    });
    await test(kind+' rejects a concurrent stale source version',async()=>{
      const a=(await submit(kind,project.id,{title:'Concurrent amendment A'},record.id)).data;
      const b=(await submit(kind,project.id,{title:'Concurrent amendment B'},record.id)).data;
      let attempts;
      // Force overlapping approval reads against a real PostgreSQL row lock.
      const table=kind==='RISK_UPDATE'?'Risk':kind==='ISSUE_UPDATE'?'Issue':'ActionItem';
      await db.$transaction(async tx=>{
        await tx.$queryRawUnsafe('SELECT id FROM "'+table+'" WHERE id=$1 FOR UPDATE',record.id);
        attempts=[decision(a.id),decision(b.id)];
        await delay(300);
      });
      const results=await Promise.all(attempts);
      assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,409]);
      const loser=results[0].status===409?a:b;
      assert.equal((await db.reviewRequest.findUnique({where:{id:loser.id}})).status,'PENDING');
      const winner=results[0].status===201?'Concurrent amendment A':'Concurrent amendment B';
      assert.equal((await model.findUnique({where:{id:record.id}})).title,winner);
    });
  }
  await test('Future and impossible calendar dates cannot enter timesheet approval',async()=>{
    const tomorrow=date(new Date(Date.now()+86400000));
    for(const workDate of [tomorrow,'2026-02-30','2026-02-30T00:00:00.000Z','December 1 2025']){
      await req('POST','/reviews/operations',member,{kind:'TIMESHEET_CREATE',projectId:project.id,values:{workDate,hours:1},summary:'Invalid work date'},400);
    }
  });
  await test('Concurrent failed logins enforce the account lock and reset its counter after expiry',async()=>{
    const {u}=await user(org.id,'Integrity login lock','MEMBER');
    const results=await Promise.all(Array.from({length:5},()=>req('POST','/auth/login',null,{email:u.email,password:'invalid-integrity-password'})));
    assert.ok(results.every(x=>[401,429].includes(x.status)));
    const locked=await db.user.findUnique({where:{id:u.id}});
    assert.ok(locked.failedLogins>=5,'Failed login increments were lost: '+locked.failedLogins);
    assert.ok(locked.lockedUntil>new Date(),'Account did not lock');
    await req('POST','/auth/login',null,{email:u.email,password:pw},429);
    await db.user.update({where:{id:u.id},data:{lockedUntil:new Date(Date.now()-1000)}});
    await req('POST','/auth/login',null,{email:u.email,password:'invalid-integrity-password'},401);
    const retry=await db.user.findUnique({where:{id:u.id}});
    assert.equal(retry.failedLogins,1);assert.equal(retry.lockedUntil,null);
    await req('POST','/auth/login',null,{email:u.email,password:pw},201);
  });
  const year=new Date().getUTCFullYear();
  await test('Next-year leave uses next-year entitlement, not the exhausted current year',async()=>{
    await param('leaveAnnualEntitlement','1');
    const used=weekday(year,0);
    await db.reviewRequest.create({data:{organizationId:org.id,makerId:memberRow.id,checkerId:c.u.id,kind:'LEAVE_REQUEST',status:'APPROVED',summary:'Current year leave fixture',payload:{type:'ANNUAL',startDate:used,endDate:used,dayType:'FULL',reason:'Fixture'}}});
    const next=weekday(year+1,0);
    const pending=(await req('POST','/leave',member,{type:'ANNUAL',startDate:next,endDate:next,reason:'Next calendar year'},201)).data;
    await decision(pending.id,201);
    await req('POST','/leave',member,{type:'ANNUAL',startDate:weekday(year+1,0,1),endDate:weekday(year+1,0,1),reason:'Excess next-year leave'},400);
  });
  await test('Concurrent overlapping leave proposals cannot create two pending absences',async()=>{
    const day=weekday(year+1,1);
    const body={type:'UNPAID',startDate:day,endDate:day,reason:'Overlap regression'};
    const results=await Promise.all([req('POST','/leave',member,body),req('POST','/leave',member,body)]);
    assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,400]);
  });
  await test('Approval rejects leave made non-working by a later holiday policy',async()=>{
    const day=weekday(year+1,2);
    const pending=(await req('POST','/leave',member,{type:'UNPAID',startDate:day,endDate:day,reason:'Holiday policy changed'},201)).data;
    await param('leavePublicHolidays',day);
    await decision(pending.id,409);
    assert.equal((await db.reviewRequest.findUnique({where:{id:pending.id}})).status,'PENDING');
  });
  await test('Concurrent registration submissions cannot duplicate pending applications',async()=>{
    const body={email:'registration-'+suffix+'@pmo.test',name:'Registration fixture',organization:org.name,password:pw};
    const results=await Promise.all([req('POST','/auth/register',null,body),req('POST','/auth/register',null,body)]);
    assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[201,409]);
    assert.equal(await db.reviewRequest.count({where:{organizationId:org.id,kind:'REGISTRATION',summary:body.email,status:'PENDING'}}),1);
  });
  await test('Parameter proposals reject invalid risk threshold and session duration',async()=>{
    for(const [key,value] of [['riskEscalationThreshold','INVALID'],['sessionTimeoutMinutes','4'],['sessionTimeoutMinutes','481'],['sessionTimeoutMinutes','not-a-number']])
      await req('POST','/admin/parameters/proposals',admin,{key,value,summary:'Invalid approved policy'},400);
  });
  await test('Directly assigned independent checkers receive their review notification',async()=>{
    const direct=await user(org.id,'Direct review member','UNASSIGNED');
    await db.membership.update({where:{organizationId_userId:{organizationId:org.id,userId:direct.u.id}},data:{permissionOverride:['raid.check']}});
    const review=(await submit('RISK_CREATE',project.id,{title:'Direct checker notification'})).data;
    const inbox=(await req('GET','/notifications',direct.token,undefined,200)).data;
    assert.ok(inbox.items.some(item=>item.kind==='REVIEW_PENDING'&&item.link?.endsWith('/'+review.id)),'Authorized direct checker was not notified');
    await req('POST','/reviews/'+review.id+'/decision',direct.token,{decision:'APPROVED'},201);
  });
  await test('User access changes preserve independent administrative governance at submission and approval',async()=>{
    const people=(await req('GET','/admin/users',admin,undefined,200)).data;
    const target=people.find(x=>x.userId===c.u.id);
    assert.ok(target);
    const keys=(await req('GET','/admin/users/capabilities',admin,undefined,200)).data.filter(x=>x.configurable).map(x=>x.key);
    const body={membershipId:target.membershipId,permissions:keys.filter(key=>key!=='adminreviews.approve'),previousEffectivePermissions:target.permissions,reason:'Remove approval capability'};
    await req('POST','/admin/users/proposals',admin,body,409);
    const third=await user(org.id,'Third admin fixture','ADMIN');
    const pending=(await req('POST','/admin/users/proposals',admin,body,201)).data;
    // Intervening approved membership status change is represented by the isolated database fixture.
    await db.membership.update({where:{organizationId_userId:{organizationId:org.id,userId:third.u.id}},data:{status:'SUSPENDED'}});
    await decision(pending.id,409);
    assert.equal((await db.reviewRequest.findUnique({where:{id:pending.id}})).status,'PENDING');
  });
  await test('Project amendments reject null required fields and whitespace-only names or reasons',async()=>{
    for(const input of [{status:null},{health:null},{name:null},{name:'  '},{description:'Valid content',summary:'     '}]){
      await req('POST','/reviews/projects',admin,{projectId:project.id,summary:'Invalid project amendment',...input},400);
    }
    await db.project.update({where:{id:project.id},data:{client:'Old client',description:'Old project description'}});
    const pending=(await req('POST','/reviews/projects',admin,{projectId:project.id,client:null,description:null,summary:'Clear optional project fields'},201)).data;
    const before=await db.project.findUnique({where:{id:project.id}});
    assert.equal(before.client,'Old client');
    await decision(pending.id,201);
    const after=await db.project.findUnique({where:{id:project.id}});
    assert.equal(after.client,null);assert.equal(after.description,null);
  });
  await test('Approved escalation policy affects live and immutable published report metrics',async()=>{
    const reportProject=await db.project.create({data:{organizationId:org.id,name:'Escalation fixture'}});
    await db.risk.createMany({data:[{projectId:reportProject.id,title:'Medium',severity:'MEDIUM'},{projectId:reportProject.id,title:'High',severity:'HIGH'},{projectId:reportProject.id,title:'Low',severity:'LOW'},{projectId:reportProject.id,title:'Closed critical',severity:'CRITICAL',status:'CLOSED'}]});
    await param('riskEscalationThreshold','MEDIUM');
    const live=(await req('GET','/reports/portfolio',admin,undefined,200)).data;
    assert.equal(live.riskEscalationThreshold,'MEDIUM');
    const row=live.projects.find(x=>x.id===reportProject.id);
    assert.equal(row.highRisks,1);assert.equal(row.escalatedRisks,2);
    const pending=(await submit('REPORT_PUBLISH',undefined,{})).data;
    await param('riskEscalationThreshold','HIGH');
    await decision(pending.id,201);
    const released=(await req('GET','/reports/published',admin,undefined,200)).data.find(x=>x.id===pending.id).snapshot;
    assert.equal(released.riskEscalationThreshold,'MEDIUM');
    assert.equal(released.projects.find(x=>x.id===reportProject.id).escalatedRisks,2);
    const later=(await req('GET','/reports/portfolio',admin,undefined,200)).data;
    assert.equal(later.projects.find(x=>x.id===reportProject.id).escalatedRisks,1);
  });
  await test('Team availability retains half-day sessions and actual working dates',async()=>{
    const from=weekday(year+1,3);
    const d=new Date(from);d.setUTCDate(d.getUTCDate()+7);const to=date(d);
    const holiday=new Date(from);holiday.setUTCDate(holiday.getUTCDate()+1);
    const holidayDay=date(holiday);
    await param('leavePublicHolidays',holidayDay);
    const half=(await req('POST','/leave',member,{type:'UNPAID',startDate:from,endDate:from,dayType:'AM',reason:'Morning appointment'},201)).data;
    await decision(half.id,201);
    const other=await user(org.id,'Availability member','MEMBER');
    const full=(await req('POST','/leave',other.token,{type:'UNPAID',startDate:from,endDate:to,dayType:'FULL',reason:'Planned absence'},201)).data;
    await decision(full.id,201);
    const records=(await req('GET','/leave/team',checker,undefined,200)).data;
    assert.equal(records.find(x=>x.id===half.id).dayType,'AM');
    assert.deepEqual(records.find(x=>x.id===half.id).workingDates,[from]);
    const working=records.find(x=>x.id===full.id).workingDates;
    assert.ok(working.includes(from)&&working.includes(to)&&!working.includes(holidayDay));
    assert.ok(working.every(day=>![0,6].includes(new Date(day).getUTCDay())));
  });
  await test('New passwords cannot be silently truncated by bcrypt',async()=>{
    const p=await user(org.id,'Password length fixture','MEMBER');
    const overlong='密'.repeat(25);
    await req('POST','/profile/change-password',p.token,{currentPassword:pw,newPassword:overlong},400);
    await req('GET','/profile',p.token,undefined,200);
  });
  await test('Concurrent password changes cannot both overwrite the proven current credential',async()=>{
    const p=await user(org.id,'Password race fixture','MEMBER');
    const changes=['new-integrity-password-A','new-integrity-password-B'];
    const results=await Promise.all(changes.map(newPassword=>req('POST','/profile/change-password',p.token,{currentPassword:pw,newPassword})));
    assert.equal(results.filter(x=>x.status===201).length,1);
    assert.ok(results.every(x=>[201,401,409].includes(x.status)));
    const final=await db.user.findUnique({where:{id:p.u.id}});
    assert.equal(final.sessionVersion,p.u.sessionVersion+1);
    await req('GET','/profile',p.token,undefined,401);
    await req('POST','/auth/login',null,{email:p.u.email,password:changes[results.findIndex(x=>x.status===201)]},201);
  });
  await test('Partial task relationship changes cannot make a parent its own dependency',async()=>{
    const a=await db.task.create({data:{projectId:project.id,title:'Parent and dependency fixture'}});
    const b=await db.task.create({data:{projectId:project.id,title:'Partial edit fixture',parentId:a.id}});
    const body={kind:'TASK_UPDATE',projectId:project.id,targetId:b.id,values:{dependsOnId:a.id},summary:'Conflicting relationships'};
    await req('POST','/reviews/operations',admin,body,400);
    const valid=(await submit('TASK_UPDATE',project.id,{parentId:null,dependsOnId:a.id},b.id)).data;
    await decision(valid.id,201);
    const saved=await db.task.findUnique({where:{id:b.id}});
    assert.equal(saved.parentId,null);assert.equal(saved.dependsOnId,a.id);
  });
  await test('Operation updates require a non-empty change and a meaningful rationale',async()=>{
    const a=await db.actionItem.create({data:{projectId:project.id,title:'No-op fixture'}});
    const base={kind:'ACTION_UPDATE',projectId:project.id,targetId:a.id,summary:'Valid rationale'};
    await req('POST','/reviews/operations',admin,{...base,values:{}},400);
    await req('POST','/reviews/operations',admin,{...base,summary:'     ',values:{title:'New title'}},400);
  });
  await test('Submission and audit records roll back together if activity cannot be written',async()=>{
    const count=await db.reviewRequest.count({where:{organizationId:org.id}});
    const notifications=await db.notification.count({where:{organizationId:org.id}});
    // Scoped failure injection in the disposable CI database only.
    await db.$executeRawUnsafe(`CREATE FUNCTION integrity_reject_activity() RETURNS trigger LANGUAGE plpgsql AS $integrity$ BEGIN IF NEW."organizationId" = '${org.id}' AND NEW.action = 'REVIEW_SUBMITTED' THEN RAISE EXCEPTION 'fixture audit failure'; END IF; );
    try{
      await db.$executeRawUnsafe('CREATE TRIGGER integrity_reject_activity BEFORE INSERT ON "AuditEvent" FOR EACH ROW EXECUTE FUNCTION integrity_reject_activity()');
      await req('POST','/reviews/operations',admin,{kind:'RISK_CREATE',projectId:project.id,values:{title:'Rollback risk'},summary:'Audit rollback fixture'},500);
      await req('POST','/reviews/projects',admin,{projectId:project.id,name:'Rollback project',summary:'Audit rollback fixture'},500);
      await req('POST','/admin/parameters/proposals',admin,{key:'riskEscalationThreshold',value:'LOW',summary:'Audit rollback fixture'},500);
      assert.equal(await db.reviewRequest.count({where:{organizationId:org.id}}),count);
      assert.equal(await db.notification.count({where:{organizationId:org.id}}),notifications);
    }finally{
      await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS integrity_reject_activity ON "AuditEvent"');
      await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS integrity_reject_activity()');
    }
  });
  await test('Bootstrap is idempotent and cannot reset an existing credential',async()=>{
    const before=await db.user.findUnique({where:{id:c.u.id}});
    const membershipCount=await db.membership.count({where:{userId:before.id}});
    execFileSync('npm',['run','db:seed'],{cwd:process.cwd(),env:{...process.env,BOOTSTRAP_ADMIN_EMAIL:before.email,BOOTSTRAP_ADMIN_PASSWORD:'different-bootstrap-fixture-password',BOOTSTRAP_REVIEWER_EMAIL:'',BOOTSTRAP_REVIEWER_PASSWORD:''},stdio:'pipe',timeout:30000});
    const after=await db.user.findUnique({where:{id:before.id}});
    assert.equal(after.passwordHash,before.passwordHash);
    assert.equal(after.sessionVersion,before.sessionVersion);
    assert.equal(await db.membership.count({where:{userId:before.id}}),membershipCount);
  });
  // Check persisted invariants after the full existing API lifecycle and the new regressions.
  await test('Database invariant: task references stay within their project and form an acyclic graph',async()=>{
    const tasks=await db.task.findMany({select:{id:true,projectId:true,parentId:true,dependsOnId:true,startDate:true,dueDate:true}});
    const byId=new Map(tasks.map(t=>[t.id,t]));
    const visiting=new Set(),done=new Set();
    function visit(id){
      if(done.has(id))return;
      assert.ok(!visiting.has(id),'Circular work item graph: '+id);
      const item=byId.get(id);assert.ok(item,'Missing referenced work item');
      visiting.add(id);
      if(item.parentId&&item.dependsOnId)assert.notEqual(item.parentId,item.dependsOnId);
      for(const link of [item.parentId,item.dependsOnId]){
        if(!link)continue;
        assert.equal(byId.get(link)?.projectId,item.projectId,'Cross-project work relationship');
        visit(link);
      }
      if(item.startDate&&item.dueDate)assert.ok(item.startDate<=item.dueDate,'Invalid work date range');
      visiting.delete(id);done.add(id);
    }
    for(const task of tasks)visit(task.id);
  });
  await test('Database invariant: sprint assignment and active-sprint lifecycle remain consistent',async()=>{
    const sprints=await db.sprint.findMany();
    const active=new Set(),keys=new Set(sprints.map(s=>s.projectId+':'+s.number));
    for(const sprint of sprints){
      if(sprint.startDate&&sprint.endDate)assert.ok(sprint.startDate<=sprint.endDate);
      if(sprint.status==='ACTIVE'){
        assert.ok(!active.has(sprint.projectId),'Multiple active sprints');active.add(sprint.projectId);
      }
    }
    const assigned=await db.task.findMany({where:{sprintNumber:{not:null}},select:{projectId:true,sprintNumber:true}});
    for(const task of assigned)assert.ok(keys.has(task.projectId+':'+task.sprintNumber),'Missing sprint assignment');
  });
  await test('Database invariant: approved hours stay within per-entry and daily limits',async()=>{
    const rows=await db.timesheetEntry.findMany({include:{project:{select:{organizationId:true}}}});
    const daily=new Map();
    for(const row of rows){
      const hours=Number(row.hours);
      assert.ok(hours>=0.25&&hours<=24&&Number.isInteger(hours*4),'Invalid entry hours');
      const key=[row.project.organizationId,row.userId,date(row.workDate)].join(':');
      daily.set(key,(daily.get(key)||0)+hours);
    }
    for(const hours of daily.values())assert.ok(hours<=24,'Daily approved hours exceed 24');
  });
  await test('Database invariant: independent reviews and single pending registration per organization and email',async()=>{
    const reviews=await db.reviewRequest.findMany({select:{organizationId:true,makerId:true,checkerId:true,kind:true,status:true,summary:true}});
    const registrations=new Set();
    for(const row of reviews){
      if(row.makerId&&row.checkerId)assert.notEqual(row.makerId,row.checkerId,'Self-reviewed request');
      if(row.kind==='REGISTRATION'&&row.status==='PENDING'){
        const key=row.organizationId+':'+row.summary.toLowerCase();
        assert.ok(!registrations.has(key),'Duplicate pending registration');registrations.add(key);
      }
    }
  });
}finally{await db.$disconnect();}
console.log(JSON.stringify({passed,failures},null,2));
assert.equal(failures.length,0,'System integrity regressions failed');
