import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { PrismaService } from './prisma.service';

@Injectable()
export class ThrottleService {
  private readonly logger = new Logger(ThrottleService.name);
  private nextCleanup=0;
  constructor(private readonly prisma:PrismaService) {}

  async limit(key:string, maximum:number, windowMs:number) {
    if(!Number.isSafeInteger(maximum)||maximum<1||!Number.isSafeInteger(windowMs)||windowMs<1)
      throw new Error('Invalid internal throttle policy');
    const secret=process.env.JWT_SECRET;
    if(!secret)throw new Error('Rate-limit secret unavailable');
    const keyHash=createHmac('sha256',secret).update('pmo-rate-limit:'+key).digest('hex');
    const result=await this.prisma.$queryRaw<Array<{count:number}>>`
      INSERT INTO "RateLimitBucket" ("keyHash","count","expiresAt")
      VALUES (${keyHash},1,CURRENT_TIMESTAMP+(${windowMs}::double precision*INTERVAL '1 millisecond'))
      ON CONFLICT ("keyHash") DO UPDATE SET
        "count"=CASE WHEN "RateLimitBucket"."expiresAt"<=CURRENT_TIMESTAMP THEN 1
          ELSE LEAST("RateLimitBucket"."count"+1,${maximum+1}) END,
        "expiresAt"=CASE WHEN "RateLimitBucket"."expiresAt"<=CURRENT_TIMESTAMP
          THEN CURRENT_TIMESTAMP+(${windowMs}::double precision*INTERVAL '1 millisecond')
          ELSE "RateLimitBucket"."expiresAt" END
      RETURNING "count"
    `;
    // Bounded cleanup uses the expiry index and does not lock active buckets.
    if(Date.now()>=this.nextCleanup){
      this.nextCleanup=Date.now()+60_000;
      try{
        await this.prisma.$executeRaw`
          DELETE FROM "RateLimitBucket" WHERE "keyHash" IN (
            SELECT "keyHash" FROM "RateLimitBucket" WHERE "expiresAt"<=CURRENT_TIMESTAMP
            ORDER BY "expiresAt" LIMIT 5000 FOR UPDATE SKIP LOCKED
          )
        `;
      }catch{this.logger.warn('Expired rate-limit bucket cleanup failed');}
    }
    if(result[0].count>maximum)throw new HttpException('Too many requests. Please retry later.',429);
  }
}
