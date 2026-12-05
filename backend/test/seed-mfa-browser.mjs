import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(new URL(process.env.DATABASE_URL).pathname,'/pmo_browser');
const db=new PrismaClient();
try{
  const org=await db.organization.findFirstOrThrow({where:{name:'PMO Development'}});
  const email='authenticator-browser@pmo.test';
  const user=await db.user.create({data:{email,name:'Authenticator browser fixture',passwordHash:await bcrypt.hash('mfa-browser-test-password-123',12),emailVerifiedAt:new Date()}});
  await db.membership.create({data:{organizationId:org.id,userId:user.id,role:'MEMBER'}});
}finally{await db.$disconnect();}
