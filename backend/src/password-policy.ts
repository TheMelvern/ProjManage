import { BadRequestException } from '@nestjs/common';

// bcrypt silently truncates input beyond 72 UTF-8 bytes. Apply the limit only
// to newly chosen credentials, not legacy login or current-password verification.
export function validateNewPassword(password:string){
  if(Buffer.byteLength(password,'utf8')>72)throw new BadRequestException('Password must not exceed 72 UTF-8 bytes');
}
