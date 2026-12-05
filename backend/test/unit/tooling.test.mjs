import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {validateNewPassword}=require('../../dist/password-policy.js');
const {riskThreshold,escalatedRiskCount}=require('../../dist/report-metrics.js');
test('UTF-8 password byte bound preserves complete bcrypt input',()=>{
  assert.doesNotThrow(()=>validateNewPassword('a'.repeat(72)));
  assert.doesNotThrow(()=>validateNewPassword('密'.repeat(24)));
  assert.throws(()=>validateNewPassword('a'.repeat(73)));
  assert.throws(()=>validateNewPassword('密'.repeat(25)));
});
test('Escalation policy preserves only open risks at or above configured severity',()=>{
  assert.equal(riskThreshold('invalid'),'HIGH');
  const rows=[{status:'OPEN',severity:'MEDIUM'},{status:'OPEN',severity:'HIGH'},{status:'CLOSED',severity:'CRITICAL'}];
  assert.equal(escalatedRiskCount(rows,'MEDIUM'),2);
  assert.equal(escalatedRiskCount(rows,'HIGH'),1);
});
