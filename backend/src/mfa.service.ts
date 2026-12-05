import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { compare } from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';
import { ThrottleService } from './throttle.service';
import { recordActivity } from './portal-activity';
type Principal={userId:string;organizationId:string;sessionVersion:number};

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
function base32(secret: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, out = '';
  for (const octet of secret) {
    value = (value << 8) | octet;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
function totp(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(counter).digest();
  const offset = h[h.length - 1] & 15;
  const num = ((h[offset] & 0x7f) << 24) | ((h[offset + 1] & 0xff) << 16) |
    ((h[offset + 2] & 0xff) << 8) | (h[offset + 3] & 0xff);
  return String(num % 1000000).padStart(6, '0');
}
function matchingStep(secret: Buffer, input: string, lastStep: number | null = null): number | null {
  if (!/^\d{6}$/.test(input)) return null;
  const now = Math.floor(Date.now() / 30000);
  for (let step = now - 1; step <= now + 1; step++) {
    if (lastStep != null && step <= lastStep) continue;
    const expected = Buffer.from(totp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(input))) return step;
  }
  return null;
}


@Injectable()
export class MfaService {
  constructor(private readonly prisma:PrismaService,private readonly throttle:ThrottleService){}
  private key(){
    const raw=process.env.MFA_ENCRYPTION_KEY||'';
    if(!/^[a-fA-F0-9]{64}$/.test(raw))throw new ServiceUnavailableException('Authenticator protection is not configured');
    return Buffer.from(raw,'hex');
  }
  private encrypt(userId:string,secret:Buffer){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key(),iv);
    cipher.setAAD(Buffer.from('pmo-mfa-v1:'+userId));
    const encrypted=Buffer.concat([cipher.update(secret),cipher.final()]);
    return 'v1.'+Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
  }
  private decrypt(userId:string,value:string){
    try{
      if(!value.startsWith('v1.'))throw new Error('Unsupported ciphertext');
      const bytes=Buffer.from(value.slice(3),'base64url');
      if(bytes.length!==48)throw new Error('Invalid ciphertext');
      const cipher=createDecipheriv('aes-256-gcm',this.key(),bytes.subarray(0,12));
      cipher.setAAD(Buffer.from('pmo-mfa-v1:'+userId));
      cipher.setAuthTag(bytes.subarray(12,28));
      return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]);
    }catch{throw new ServiceUnavailableException('Authenticator protection unavailable; contact your administrator');}
  }
  private async lock(tx:Prisma.TransactionClient,userId:string){
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
    return tx.user.findUnique({where:{id:userId}});
  }
  private assertPrincipal(user:{sessionVersion:number;emailVerifiedAt:Date|null}|null,p:Principal){
    if(!user||user.sessionVersion!==p.sessionVersion||!user.emailVerifiedAt)
      throw new UnauthorizedException('Authentication state changed; sign in again');
  }
  async status(userId:string){
    const [user,remaining]=await Promise.all([
      this.prisma.user.findUnique({where:{id:userId},select:{mfaEnabledAt:true,mfaPendingCreatedAt:true}}),
      this.prisma.mfaRecoveryCode.count({where:{userId,consumedAt:null}})
    ]);
    if(!user)throw new UnauthorizedException('Account unavailable');
    return {success:true,data:{available:/^[a-fA-F0-9]{64}$/.test(process.env.MFA_ENCRYPTION_KEY||''),enabled:Boolean(user.mfaEnabledAt),enabledAt:user.mfaEnabledAt,recoveryCodesRemaining:remaining}};
  }
  async beginEnrollment(p:Principal,password:string){
    await this.throttle.limit('mfa-enroll:'+p.userId,5,15*60_000);
    const initial=await this.prisma.user.findUnique({where:{id:p.userId}});
    if(!initial?.passwordHash||!(await compare(password,initial.passwordHash)))throw new UnauthorizedException('Password confirmation required');
    const secret=randomBytes(20),printable=base32(secret),ciphertext=this.encrypt(p.userId,secret);
    await this.prisma.$transaction(async tx=>{
      const current=await this.lock(tx,p.userId);
      this.assertPrincipal(current,p);
      if(!current||current.passwordHash!==initial.passwordHash)throw new UnauthorizedException('Credential changed; sign in again');
      if(current.mfaEnabledAt)throw new ConflictException('Authenticator protection already enabled');
      await tx.user.update({where:{id:p.userId},data:{mfaPendingCiphertext:ciphertext,mfaPendingCreatedAt:new Date(),mfaPendingVersion:p.sessionVersion}});
    });
    return {success:true,data:{secret:printable,otpauthUri:'otpauth://totp/'+encodeURIComponent('PMO Portal:'+initial.email)+'?secret='+printable+'&issuer='+encodeURIComponent('PMO Portal')+'&algorithm=SHA1&digits=6&period=30',expiresInSeconds:600}};
  }
  async confirmEnrollment(p:Principal,code:string){
    await this.throttle.limit('mfa-confirm:'+p.userId,10,15*60_000);
    const recovery=Array.from({length:8},()=>randomBytes(10).toString('hex').toUpperCase());
    await this.prisma.$transaction(async tx=>{
      const user=await this.lock(tx,p.userId);
      this.assertPrincipal(user,p);
      if(!user||user.mfaEnabledAt)throw new ConflictException('Authenticator protection already enabled');
      if(!user.mfaPendingCiphertext||!user.mfaPendingCreatedAt||user.mfaPendingVersion!==p.sessionVersion||user.mfaPendingCreatedAt.getTime()<=Date.now()-600_000)
        throw new BadRequestException('Authenticator setup expired; start again');
      const step=matchingStep(this.decrypt(user.id,user.mfaPendingCiphertext),code);
      if(step===null)throw new UnauthorizedException('Invalid authenticator code');
      await tx.user.update({where:{id:user.id},data:{mfaCiphertext:user.mfaPendingCiphertext,mfaPendingCiphertext:null,mfaPendingCreatedAt:null,mfaPendingVersion:null,mfaEnabledAt:new Date(),mfaLastStep:step,sessionVersion:{increment:1}}});
      await tx.mfaRecoveryCode.deleteMany({where:{userId:user.id}});
      await tx.mfaRecoveryCode.createMany({data:recovery.map(value=>({userId:user.id,codeHash:digest(value)}))});
      await tx.mfaChallenge.deleteMany({where:{userId:user.id}});
      await recordActivity(tx,{organizationId:p.organizationId,actorId:user.id,action:'MFA_ENABLED',entityType:'USER',entityId:user.id});
    });
    return {success:true,data:{enabled:true,recoveryCodes:recovery}};
  }
  async createChallenge(userId:string,organizationId:string,sessionVersion:number){
    this.key();
    await this.throttle.limit('mfa-create:'+userId,10,5*60_000);
    const token=randomBytes(32).toString('hex');
    await this.prisma.$transaction(async tx=>{
      const user=await this.lock(tx,userId);
      if(!user||!user.mfaEnabledAt||!user.emailVerifiedAt||user.sessionVersion!==sessionVersion)
        throw new UnauthorizedException('Authentication state changed; sign in again');
      await tx.mfaChallenge.deleteMany({where:{userId,OR:[{expiresAt:{lte:new Date()}},{consumedAt:{not:null}},{sessionVersion:{not:sessionVersion}}]}});
      await tx.mfaChallenge.create({data:{userId,organizationId,sessionVersion,tokenHash:digest(token),expiresAt:new Date(Date.now()+300_000)}});
    });
    return {success:true,data:{requiresMfa:true,challengeToken:token,expiresInSeconds:300}};
  }
  // All callers hold the same User row lock; a TOTP time step or recovery code
  // cannot be used twice, even across different challenges or API processes.
  private async useCode(tx:Prisma.TransactionClient,user:{id:string;mfaCiphertext:string|null;mfaLastStep:number|null},code:string){
    if(!user.mfaCiphertext)return false;
    if(/^\d{6}$/.test(code)){
      const step=matchingStep(this.decrypt(user.id,user.mfaCiphertext),code,user.mfaLastStep);
      if(step===null)return false;
      await tx.user.update({where:{id:user.id},data:{mfaLastStep:step}});
      return true;
    }
    const normalized=code.replace(/-/g,'').toUpperCase();
    if(!/^[0-9A-F]{20}$/.test(normalized))return false;
    this.key();
    return (await tx.mfaRecoveryCode.updateMany({where:{userId:user.id,codeHash:digest(normalized),consumedAt:null},data:{consumedAt:new Date()}})).count===1;
  }
  async completeChallenge(token:string,code:string){
    if(!/^[a-f0-9]{64}$/.test(token))throw new UnauthorizedException('Invalid or expired authentication challenge');
    const hash=digest(token);
    const first=await this.prisma.mfaChallenge.findUnique({where:{tokenHash:hash}});
    if(!first)throw new UnauthorizedException('Invalid or expired authentication challenge');
    await this.throttle.limit('mfa-complete:'+first.userId,20,5*60_000);
    const result=await this.prisma.$transaction(async tx=>{
      const user=await this.lock(tx,first.userId);
      const challenge=await tx.mfaChallenge.findUnique({where:{tokenHash:hash}});
      if(!user||!user.mfaEnabledAt||!user.emailVerifiedAt||!challenge||challenge.consumedAt||challenge.expiresAt<=new Date()||
          challenge.attempts>=5||user.sessionVersion!==challenge.sessionVersion)
        throw new UnauthorizedException('Invalid or expired authentication challenge');
      const member=await tx.membership.findUnique({where:{organizationId_userId:{organizationId:challenge.organizationId,userId:user.id}}});
      if(!member||member.status!=='ACTIVE')throw new UnauthorizedException('Workspace membership unavailable');
      if(!await this.useCode(tx,user,code)){
        await tx.mfaChallenge.update({where:{id:challenge.id},data:{attempts:{increment:1}}});
        return null;
      }
      await tx.mfaChallenge.update({where:{id:challenge.id},data:{consumedAt:new Date()}});
      await tx.mfaChallenge.deleteMany({where:{userId:user.id,id:{not:challenge.id},consumedAt:null}});
      return {userId:user.id,organizationId:challenge.organizationId,sessionVersion:challenge.sessionVersion};
    });
    if(!result)throw new UnauthorizedException('Authenticator or recovery code incorrect');
    return result;
  }
  async disable(p:Principal,password:string,code:string){
    await this.throttle.limit('mfa-disable:'+p.userId,5,15*60_000);
    const initial=await this.prisma.user.findUnique({where:{id:p.userId}});
    if(!initial?.passwordHash||!(await compare(password,initial.passwordHash)))throw new UnauthorizedException('Password confirmation required');
    const disabled=await this.prisma.$transaction(async tx=>{
      const user=await this.lock(tx,p.userId);
      this.assertPrincipal(user,p);
      if(!user?.mfaEnabledAt||user.passwordHash!==initial.passwordHash)throw new UnauthorizedException('Authentication state changed; sign in again');
      if(!await this.useCode(tx,user,code))return false;
      await tx.user.update({where:{id:user.id},data:{mfaCiphertext:null,mfaEnabledAt:null,mfaLastStep:null,mfaPendingCiphertext:null,mfaPendingCreatedAt:null,mfaPendingVersion:null,sessionVersion:{increment:1}}});
      await tx.mfaChallenge.deleteMany({where:{userId:user.id}});
      await tx.mfaRecoveryCode.deleteMany({where:{userId:user.id}});
      await recordActivity(tx,{organizationId:p.organizationId,actorId:user.id,action:'MFA_DISABLED',entityType:'USER',entityId:user.id});
      return true;
    });
    if(!disabled)throw new UnauthorizedException('Invalid authenticator or recovery code');
    return {success:true,data:{disabled:true}};
  }
}
