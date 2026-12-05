import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { ThrottleService } from './throttle.service';
import { EmailTokenService } from './email-token.service';
import { MfaService } from './mfa.service';
import type { Request } from 'express';

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
}
class EmailDto {
  @IsEmail() email!: string;
}
class TokenDto {
  @IsString() @MinLength(32) @MaxLength(128) token!: string;
}
class ResetPasswordDto extends TokenDto {
  @IsString() @MinLength(12) @MaxLength(128) password!: string;
}
class MfaPasswordDto {
  @IsString() @MinLength(1) @MaxLength(1024) password!:string;
}
class MfaCodeDto {
  @IsString() @MinLength(6) @MaxLength(32) code!:string;
}
class MfaCompleteDto extends MfaCodeDto {
  @IsString() @MinLength(64) @MaxLength(64) challengeToken!:string;
}
class MfaDisableDto extends MfaCodeDto {
  @IsString() @MinLength(1) @MaxLength(1024) password!:string;
}
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly throttle: ThrottleService,
    private readonly tokens: EmailTokenService, private readonly mfa:MfaService) {}
  @Post('login')
  async login(@Body() body: LoginDto, @Req() req: Request) {
    await this.throttle.limit('login:' + req.ip, 100, 60_000);
    return this.auth.login(body.email, body.password);
  }

  @Post('verify-email')
  verifyEmail(@Body() body: TokenDto) {
    return this.tokens.verifyEmail(body.token);
  }

  @Post('resend-verification')
  async resendVerification(@Body() body: EmailDto, @Req() req: Request) {
    await this.throttle.limit('resend:' + req.ip, 5, 15 * 60_000);
    return this.tokens.resendVerification(body.email);
  }

  @Post('request-password-reset')
  async requestReset(@Body() body: EmailDto, @Req() req: Request) {
    await this.throttle.limit('forgot:' + req.ip, 5, 15 * 60_000);
    return this.tokens.requestReset(body.email);
  }

  @Post('accept-invitation')
  async acceptInvitation(@Body() body: ResetPasswordDto, @Req() req: Request) {
    await this.throttle.limit('invite:' + req.ip, 10, 15 * 60_000);
    return this.tokens.resetPassword(body.token, body.password, 'INVITE');
  }

  @Post('reset-password')
  async resetPassword(@Body() body: ResetPasswordDto, @Req() req: Request) {
    await this.throttle.limit('reset:' + req.ip, 10, 15 * 60_000);
    return this.tokens.resetPassword(body.token, body.password);
  }

  @Get('mfa/status')
  @UseGuards(AuthGuard)
  status(@Req() req:AuthenticatedRequest){return this.mfa.status(req.principal.userId);}

  @Post('mfa/enroll')
  @UseGuards(AuthGuard)
  enroll(@Req() req:AuthenticatedRequest,@Body() body:MfaPasswordDto){return this.mfa.beginEnrollment(req.principal,body.password);}

  @Post('mfa/confirm')
  @UseGuards(AuthGuard)
  confirm(@Req() req:AuthenticatedRequest,@Body() body:MfaCodeDto){return this.mfa.confirmEnrollment(req.principal,body.code);}

  @Post('mfa/complete')
  async complete(@Req() req:Request,@Body() body:MfaCompleteDto){
    await this.throttle.limit('mfa-ip:'+req.ip,60,60_000);
    return this.auth.completeMfa(body.challengeToken,body.code);
  }

  @Post('mfa/disable')
  @UseGuards(AuthGuard)
  disable(@Req() req:AuthenticatedRequest,@Body() body:MfaDisableDto){return this.mfa.disable(req.principal,body.password,body.code);}

  @Post('logout')
  @UseGuards(AuthGuard)
  logout(@Req() req: AuthenticatedRequest) { return this.auth.logout(req.principal.userId); }
}
