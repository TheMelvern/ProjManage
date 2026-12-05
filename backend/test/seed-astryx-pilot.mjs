import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';

assert.equal(process.env.NODE_ENV,'test','Astryx fixtures are restricted to disposable browser CI');
const database=new URL(process.env.DATABASE_URL);
assert.equal(database.pathname,'/pmo_browser','Astryx fixtures require the disposable browser database');
assert.ok(['127.0.0.1','localhost'].includes(database.hostname),'Astryx fixtures require the local CI database');
const db=new PrismaClient();
try{
  assert.equal(await db.organization.count({where:{name:'Astryx pilot browser fixture'}}),0,'Do not replace an existing fixture organization');
  const passwordHash=await bcrypt.hash('astryx-pilot-browser-password-123',12);
  const fixedDate=new Date('2026-01-01T00:00:00.000Z');
  const result=await db.$transaction(async tx=>{
    const organization=await tx.organization.create({data:{name:'Astryx pilot browser fixture',createdAt:fixedDate,updatedAt:fixedDate}});
    const users=[];
    for(const [role,email,name] of [
      ['ADMIN','astryx-maker@pmo.test','Astryx pilot maker'],
      ['ADMIN','astryx-checker@pmo.test','Astryx pilot checker'],
      ['MEMBER','astryx-viewer@pmo.test','Astryx pilot viewer']
    ]){
      const user=await tx.user.create({data:{email,name,passwordHash,emailVerifiedAt:fixedDate,createdAt:fixedDate}});
      await tx.membership.create({data:{organizationId:organization.id,userId:user.id,role}});
      users.push(user);
    }
    const projects=[];
    const health=['UNKNOWN','GREEN','AMBER','RED'];
    for(let index=0;index<12;index++){
      projects.push(await tx.project.create({data:{
        organizationId:organization.id,
        name:'Pilot project '+String(index+1).padStart(2,'0')+(index===11?' — International delivery and accessibility review':''),
        client:'Pilot customer '+(index%3+1),
        description:'Deterministic Astryx pilot delivery record '+String(index+1).padStart(2,'0')+'. Project changes require independent approval.',
        status:'ACTIVE',
        health:index===11?'GREEN':health[index%health.length],
        deliveryMethod:'KANBAN',
        startDate:fixedDate,
        targetEndDate:new Date('2027-03-15T00:00:00.000Z'),
        createdAt:fixedDate,
        updatedAt:new Date(Date.UTC(2026,0,index+1))
      }}));
    }
    await tx.task.create({data:{
      projectId:projects[11].id,
      title:'Pilot delivery task',
      status:'TODO',
      dueDate:new Date('2027-02-15T00:00:00.000Z'),
      createdAt:fixedDate,
      updatedAt:fixedDate
    }});
    return {organizationId:organization.id,projectCount:projects.length,firstProjectId:projects[11].id,userCount:users.length};
  });
  console.log('Astryx browser fixture: '+JSON.stringify(result));
}finally{await db.$disconnect();}
