export function validateRuntimeConfig(env:NodeJS.ProcessEnv){
  const port=Number(env.API_PORT||3000);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('API_PORT must be 1-65535');
  if(!env.JWT_SECRET||env.JWT_SECRET.length<32)throw new Error('JWT_SECRET must have at least 32 characters');
  if(!env.DATABASE_URL)throw new Error('DATABASE_URL is required');
  const origin=new URL(env.FRONTEND_ORIGIN||'http://localhost:5174');
  if(origin.origin!==(env.FRONTEND_ORIGIN||'http://localhost:5174')||!['http:','https:'].includes(origin.protocol))
    throw new Error('FRONTEND_ORIGIN must be a single HTTP(S) origin without path');
  if(env.MFA_ENCRYPTION_KEY&&!/^[a-fA-F0-9]{64}$/.test(env.MFA_ENCRYPTION_KEY))
    throw new Error('MFA_ENCRYPTION_KEY must be 32 bytes encoded as hex');
  if(env.NODE_ENV==='production'){
    if(origin.protocol!=='https:')throw new Error('Production frontend origin must use HTTPS');
    if(/replace|local-ci|local-browser|example|change.me/i.test(env.JWT_SECRET))throw new Error('Production JWT_SECRET must not be a fixture or placeholder');
    if(!env.RESEND_API_KEY||!env.MAIL_FROM)throw new Error('Production requires configured verification and recovery email');
    if(new URL(env.MAIL_API_URL||'https://api.resend.com/emails').protocol!=='https:')throw new Error('Production mail API must use HTTPS');
  }
  return {port,frontendOrigin:origin.origin};
}
