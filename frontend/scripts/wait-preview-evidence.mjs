import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const [origin,expectedCommit,pidArg]=process.argv.slice(2);
assert.ok(origin&&expectedCommit&&pidArg,'Usage: node scripts/wait-preview-evidence.mjs <origin> <source-commit> <preview-pid>');
assert.match(expectedCommit,/^[0-9a-f]{40}$/);
const pid=Number(pidArg);
assert.ok(Number.isSafeInteger(pid)&&pid>1,'Expected a recorded direct Vite process PID');
const deadline=Date.now()+45000;
let lastError='Preview did not respond';
while(Date.now()<deadline){
  try{process.kill(pid,0);}catch(error){throw new Error('Preview process '+pid+' exited before serving '+expectedCommit+': '+String(error));}
  try{
    const response=await fetch(new URL('/pmo-evidence-commit.json',origin),{signal:AbortSignal.timeout(2000),cache:'no-store'});
    assert.equal(response.status,200,'Preview provenance HTTP status');
    const identity=await response.json();
    assert.equal(identity.schemaVersion,1,'Preview provenance schema');
    assert.equal(identity.appCommit,expectedCommit,'Wrong source commit is serving the approved origin');
    assert.equal(identity.workflowRunId,process.env.GITHUB_RUN_ID,'Preview belongs to another workflow run');
    assert.match(identity.indexSha256,/^[0-9a-f]{64}$/);
    assert.match(identity.packageLockSha256,/^[0-9a-f]{64}$/);
    console.log('Verified preview '+origin+' at '+expectedCommit+' from workflow '+identity.workflowRunId);
    process.exit(0);
  }catch(error){lastError=String(error);}
  await delay(500);
}
throw new Error('Preview did not serve exact commit '+expectedCommit+' within 45 seconds: '+lastError);
