import { BadRequestException, Body, ConflictException, Controller, Post, Req } from '@nestjs/common';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { hash } from 'bcryptjs';
import type { Request } from 'express';
import { PrismaService } from './prisma.service';
import { ThrottleService } from './throttle.service';
import { validateNewPassword } from './password-policy';
import { lockRoleAssignments } from './role-permissions';
import { notifyReviewers } from './review-notifications';

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(140) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
  @IsString() @MinLength(2) organization!: string;
}

@Controller('auth')
export class RegistrationController {
  constructor(private readonly prisma: PrismaService, private readonly throttle: ThrottleService) {}

  // Requests never issue a token. Organization administrators independently approve membership.
  @Post('register')
  async register(@Body() input: RegisterDto, @Req() req: Request) {
    await this.throttle.limit('register:' + req.ip, 5, 600_000);
    const email = input.email.trim().toLowerCase();
    const org = await this.prisma.organization.findFirst({ where: { name: { equals: input.organization.trim(), mode: 'insensitive' } } });
    if (!org) throw new BadRequestException('Organization not found. Ask your administrator for the correct organization name.');
    validateNewPassword(input.password);
    const passwordHash = await hash(input.password, 12);
    const request = await this.prisma.$transaction(async tx=>{
      await lockRoleAssignments(tx,org.id);
      const existing=await tx.user.findUnique({where:{email}});
      if(existing)throw new ConflictException('This email already has an account. Sign in or contact your administrator.');
      const pending=await tx.reviewRequest.findFirst({where:{organizationId:org.id,kind:'REGISTRATION',status:'PENDING',summary:email}});
      if(pending)throw new ConflictException('A registration request for this email is pending approval');
      const created=await tx.reviewRequest.create({data:{organizationId:org.id,kind:'REGISTRATION',summary:email,
        payload:{email,name:input.name.trim(),passwordHash}}});
      await notifyReviewers(tx,org.id,null,'New account registration awaiting approval','REGISTRATION',created.id);
      return created;
    });
    return { success: true, data: { id: request.id, status: request.status, message: 'Registration submitted for administrator approval' } };
  }
}

