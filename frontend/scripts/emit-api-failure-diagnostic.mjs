import assert from 'node:assert/strict';
import { open, stat } from 'node:fs/promises';

const prefix='PMO_API_FAILURE_DIAGNOSTIC ';
const maxInputBytes=1024*1024,maxOutputBytes=32*1024,maxEvents=160;
const sensitiveEnvironment=/TOKEN|SECRET|PASSWORD|ENCRYPTION_KEY|API_KEY|DATABASE_URL|PRIVATE_KEY|CREDENTIAL/i;
const exceptionClasses=[
  'PrismaClientKnownRequestError','PrismaClientUnknownRequestError','PrismaClientValidationError',
  'PrismaClientInitializationError','PrismaClientRustPanicError','TypeError','RangeError','ReferenceError','SyntaxError','Error'
];
const knownFacts=[
  [/Transaction API error/i,'Transaction API error'],
  [/Transaction already closed/i,'Transaction already closed'],
  [/expired transaction/i,'Transaction expired'],
  [/Unable to start a transaction in the given time/i,'Transaction could not start within its deadline'],
  [/deadlock detected/i,'Database deadlock detected'],
  [/write conflict or a deadlock/i,'Database write conflict or deadlock'],
  [/Unique constraint failed/i,'Unique constraint failed'],
  [/Foreign key constraint failed/i,'Foreign key constraint failed'],
  [/Null constraint violation/i,'Null constraint violation'],
  [/check constraint|A constraint failed on the database/i,'Database check constraint failed'],
  [/Record to update not found/i,'Record to update not found'],
  [/Timed out fetching a new connection from the connection pool/i,'Connection pool deadline exceeded'],
  [/Cannot read properties of undefined/i,'Cannot read properties of undefined'],
  [/Cannot read properties of null/i,'Cannot read properties of null']
];
function omitKnownSecrets(raw,secrets){
  let result=raw.replace(/\u001b\[[0-9;]*m/g,'');
  const values=[...new Set(secrets.flatMap(value=>[value,JSON.stringify(value).slice(1,-1)]))]
    .filter(value=>value.length>=4).sort((a,b)=>b.length-a.length);
  for(const value of values)result=result.split(value).join('[omitted-environment-value]');
  return result;
}
function formatDiagnostic(raw,metadata,secrets){
  const input=omitKnownSecrets(raw,secrets).split(/\r?\n/),events=[];
  const add=(inputLine,event)=>events.push({inputLine,...event});
  for(let index=0;index<input.length;index++){
    const line=input[index],inputLine=index+1;
    // Never print a source line or arbitrary message/payload value. These records
    // reconstruct only fixed exception facts and constrained code/stack metadata.
    const trimmed=line.trim(),handler=trimmed.indexOf('[ExceptionsHandler]');
    const errorLine=handler>=0?trimmed.slice(handler+'[ExceptionsHandler]'.length).trim():trimmed;
    const className=exceptionClasses.find(name=>new RegExp('^'+name+'(?::|\\s*$)').test(errorLine));
    if(className)add(inputLine,{type:'exception-class',name:className});
    const message=className?errorLine.slice(className.length).replace(/^:\s*/,''):errorLine;
    const prismaCode=/^\s*code\s*:\s*['"](P[12]\d{3})['"]/.exec(line);
    if(prismaCode)add(inputLine,{type:'prisma-code',code:prismaCode[1]});
    const sqlCode=/^\s*code\s*:\s*['"](23503|23505|23514|40001|40P01)['"]/.exec(line);
    if(sqlCode)add(inputLine,{type:'sqlstate',code:sqlCode[1]});
    const fixedMessageStart=/^(?:Transaction API error|Transaction already closed|A query cannot be executed|Unable to start a transaction|deadlock detected|Transaction failed due to a write conflict|Unique constraint failed|Foreign key constraint failed|Null constraint violation|A constraint failed on the database|Record to update not found|Timed out fetching a new connection|Cannot read properties of (?:undefined|null))/i;
    if(fixedMessageStart.test(message))for(const [pattern,fact] of knownFacts)if(pattern.test(message))add(inputLine,{type:'fixed-error-fact',message:fact});
    const timing=/^\s*(?:Transaction API error: Transaction already closed: A query cannot be executed on an expired transaction\.\s*)?The timeout for this transaction was (\d{1,9}) ms, however (\d{1,9}) ms passed since the start of the transaction\./.exec(message);
    if(timing)add(inputLine,{type:'transaction-timing',timeoutMs:Number(timing[1]),elapsedMs:Number(timing[2])});
    const version=/^\s*clientVersion\s*:\s*['"](\d{1,3}\.\d{1,3}\.\d{1,3})['"]/.exec(line);
    if(version)add(inputLine,{type:'prisma-client-version',version:version[1]});
    const invocation=/^Invalid\s+\x60(?:(?:this\.)?prisma|tx)\.([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\(\)\x60\s+invocation/.exec(message);
    if(invocation&&['task','reviewRequest','project','sprint','sprintMetric','notification','auditLog','user','membership'].includes(invocation[1])&&
      ['findFirst','findUnique','findMany','create','createMany','update','updateMany','delete','deleteMany','count'].includes(invocation[2]))
      add(inputLine,{type:'prisma-operation',model:invocation[1],operation:invocation[2]});
    const stack=/^\s*at\s+(?:(?:async|new)\s+)?(?:([A-Za-z_$][\w.$<>]*)\s+\()?((?:file:\/\/)?\/[A-Za-z0-9_@./-]*\/backend\/(?:dist|src|node_modules)\/[A-Za-z0-9_@./-]+\.(?:[cm]?js|ts)):(\d{1,7}):(\d{1,7})\)?\s*$/.exec(line);
    if(stack){
      const file=stack[2].slice(stack[2].lastIndexOf('/backend/')+1);
      add(inputLine,{type:'repository-stack-frame',function:stack[1]||null,file,line:Number(stack[3]),column:Number(stack[4])});
    }
  }
  const record={
    schemaVersion:2,...metadata,maxInputBytes,maxOutputBytes,
    policy:'Allowlisted normalized exception evidence only; raw log lines, payloads, credentials and arbitrary messages are omitted.',
    inputLines:input.length,matchedEvents:events.length,omittedEvents:Math.max(0,events.length-maxEvents),
    events:events.slice(-maxEvents)
  };
  let output=prefix+JSON.stringify(record);
  while(Buffer.byteLength(output)>maxOutputBytes&&record.events.length){
    record.events.pop();record.omittedEvents++;
    output=prefix+JSON.stringify(record);
  }
  assert.ok(Buffer.byteLength(output)<=maxOutputBytes,'Diagnostic must stay within its byte budget');
  return output;
}

if(process.argv[2]==='--self-test'){
  const envSecret='CI_DIAGNOSTIC_ENV_SECRET';
  const sentinels=['ARRAY_SECRET_A','ARRAY_SECRET_B','NESTED_SECRET_A','NESTED_SECRET_B',
    'MULTILINE_ARRAY_SECRET_A','MULTILINE_ARRAY_SECRET_B','MULTILINE_OBJECT_SECRET_A','MULTILINE_OBJECT_SECRET_B',
    'fixture-private-key-material','MII_MID_PEM_SECRET_CONTINUATION','MII_MORE_PRIVATE_KEY_MATERIAL',
    'private-database-password','Private fixture phrase'];
  const fixture=[
    '[Nest] 1 ERROR [ExceptionsHandler] PrismaClientKnownRequestError:',
    'Transaction API error: Transaction already closed: A query cannot be executed on an expired transaction.',
    'The timeout for this transaction was 5000 ms, however 6123 ms passed since the start of the transaction.',
    "code: 'P2028',","clientVersion: '5.22.0',",
    "recoveryCodes:['A','B','ARRAY_SECRET_A','ARRAY_SECRET_B'],",
    "credentials:{primary:'NESTED_SECRET_A',secondary:'NESTED_SECRET_B'},",
    'recoveryCodes:[',"'MULTILINE_ARRAY_SECRET_A',","{nested:'MULTILINE_ARRAY_SECRET_B'}",'],',
    'credentials:{',"primary:{nested:'MULTILINE_OBJECT_SECRET_A'},","secondary:'MULTILINE_OBJECT_SECRET_B'",'},',
    'newPassword: "Private fixture phrase",','privateSecret: '+envSecret,
    'postgresql://fixture-user:private-database-password@localhost:5432/pmo',
    '-----BEGIN PRIVATE KEY-----','fixture-private-key-material','-----END PRIVATE KEY-----',
    'at ReviewDecisionService.decide (/home/runner/work/ProjManage/ProjManage/backend/dist/review-decisions.service.js:174:20)'
  ].join('\n');
  const output=formatDiagnostic(fixture,{context:'self-test'},[envSecret]);
  for(const value of [envSecret,...sentinels])assert.ok(!output.includes(value),'Diagnostic emitted an arbitrary credential value');
  const parsed=JSON.parse(output.slice(prefix.length));
  const scalarValues=value=>value&&typeof value==='object'?Object.values(value).flatMap(scalarValues):[value];
  assert.ok(!scalarValues(parsed).some(value=>value==='A'||value==='B'),'Diagnostic emitted a collection element');
  assert.ok(!parsed.events.some(event=>'text'in event),'Raw source lines must never be emitted');
  for(const value of ['PrismaClientKnownRequestError','P2028','Transaction already closed','ReviewDecisionService.decide'])
    assert.ok(output.includes(value),'Diagnostic lost the useful exception evidence');
  assert.ok(parsed.events.some(event=>event.timeoutMs===5000&&event.elapsedMs===6123),'Transaction timing remains useful');
  const midBlock='MII_MID_PEM_SECRET_CONTINUATION\nMII_MORE_PRIVATE_KEY_MATERIAL\n-----END PRIVATE KEY-----\n'+fixture;
  const tailOutput=formatDiagnostic(midBlock,{context:'self-test',readStartByte:1048576,inputLineNumbersRelativeToReadTail:true},[]);
  for(const value of [envSecret,...sentinels])assert.ok(!tailOutput.includes(value),'A read tail exposed a collection or PEM fragment');
  const oversized=Array.from({length:400},()=>fixture).join('\n');
  assert.ok(Buffer.byteLength(formatDiagnostic(oversized,{context:'self-test'},[envSecret]))<=maxOutputBytes);
  console.log('API failure diagnostic contract passed: allowlisted exception facts, collection/PEM omission, bounded output and retained code/stack.');
}else{
  const path=process.argv[2];
  assert.ok(path,'Usage: node scripts/emit-api-failure-diagnostic.mjs <server-log> | --self-test');
  const metadata={
    context:'failed-business-lifecycle',source:'disposable-actions-api-log',
    candidateSha:/^[0-9a-f]{40}$/.test(process.env.PMO_ASTRYX_CANDIDATE_SHA||'')?process.env.PMO_ASTRYX_CANDIDATE_SHA:null,
    workflowRunId:/^\d+$/.test(process.env.GITHUB_RUN_ID||'')?process.env.GITHUB_RUN_ID:null,
    jobEngine:['chromium','firefox','webkit'].includes(process.env.PMO_TEST_BROWSER)?process.env.PMO_TEST_BROWSER:null
  };
  const secrets=Object.entries(process.env).filter(([key,value])=>sensitiveEnvironment.test(key)&&typeof value==='string').map(([,value])=>value);
  let file;
  try{
    const info=await stat(path),start=Math.max(0,info.size-maxInputBytes);
    file=await open(path,'r');
    const buffer=Buffer.alloc(Math.min(info.size,maxInputBytes));
    const {bytesRead}=await file.read(buffer,0,buffer.length,start);
    let raw=buffer.subarray(0,bytesRead).toString('utf8');
    if(start>0)raw=raw.includes('\n')?raw.slice(raw.indexOf('\n')+1):'';
    console.log(formatDiagnostic(raw,{...metadata,available:true,sourceBytes:info.size,readStartByte:start,inputLineNumbersRelativeToReadTail:start>0},secrets));
  }catch(error){
    const code=['ENOENT','EACCES','EISDIR','EBADF','EIO'].includes(error?.code)?error.code:'diagnostic-read-error';
    console.log(prefix+JSON.stringify({...metadata,available:false,errorCode:code}));
  }finally{
    if(file)await file.close();
  }
}
