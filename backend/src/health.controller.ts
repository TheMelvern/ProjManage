import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma:PrismaService){}
  @Get()
  health(){return {status:'ok'};}
  @Get('ready')
  async ready(){
    try{await this.prisma.$queryRaw`SELECT 1`;return {status:'ready'};}
    catch{throw new ServiceUnavailableException('Database is not ready');}
  }
}
