import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(new URL(process.env.DATABASE_URL).pathname,'/pmo_browser');
const db=new PrismaClient();
try{
  const organization=await db.organization.create({data:{name:'Operational browser fixture'}});
  const passwordHash=await bcrypt.hash('operational-browser-test-password-123',12);
  const maker=await db.user.create({data:{email:'operational-maker@pmo.test',name:'Operational maker',passwordHash,emailVerifiedAt:new Date()}});
  const checker=await db.user.create({data:{email:'operational-checker@pmo.test',name:'Operational checker',passwordHash,emailVerifiedAt:new Date()}});
  await db.membership.createMany({data:[maker,checker].map(user=>({organizationId:organization.id,userId:user.id,role:'ADMIN'}))});
  const base={organizationId:organization.id,makerId:maker.id,kind:'PROJECT_CREATE',payload:{values:{name:'Synthetic charter',deliveryMethod:'KANBAN'}}};
  await db.reviewRequest.createMany({data:[
    {...base,summary:'Oldest pending approval',createdAt:new Date('2020-01-01')},
    ...Array.from({length:100},(_,i)=>({...base,summary:'Pending approval '+String(i+1).padStart(3,'0'),createdAt:new Date('2021-01-01')})),
    ...Array.from({length:160},(_,i)=>({...base,summary:'Approved history '+String(i+1).padStart(3,'0'),status:'APPROVED',checkerId:checker.id,createdAt:new Date('2022-01-01'),reviewedAt:new Date('2022-01-02')}))
  ]});
}finally{await db.$disconnect();}
