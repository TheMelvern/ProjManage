import assert from 'node:assert/strict';
import {readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {loadPlan,receiptFor,recordDigest,regularFile} from './specialized-review-contract.mjs';

const [planArg,receiptsArg]=process.argv.slice(2);
assert.ok(planArg&&receiptsArg,'Usage: verify-specialized-review-chunks.mjs <planDir> <receiptsDir>');
const planDir=resolve(planArg),receiptsDir=resolve(receiptsArg),plan=await loadPlan(planDir);
const names=(await readdir(receiptsDir)).sort(),expected=plan.chunks.map(chunk=>chunk.id+'.json').sort();
assert.deepEqual(names,expected,'Every planned chunk requires exactly one receipt; unexpected receipts are forbidden');
const images=new Set();
for(const chunk of plan.chunks){
  const receipt=JSON.parse((await regularFile(join(receiptsDir,chunk.id+'.json'))).toString('utf8'));
  assert.equal(receipt.receiptSha256,recordDigest(receipt,'receiptSha256'),'Receipt digest changed');
  assert.deepEqual(receipt,receiptFor(plan,chunk),'Receipt hash, provenance or image coverage differs from plan');
  for(const image of receipt.images){
    assert.ok(!images.has(image.metadata.filename),'Duplicate emitted image '+image.metadata.filename);
    images.add(image.metadata.filename);
  }
}
assert.equal(images.size,plan.imageCount,'Not every review JPEG was emitted exactly once');
assert.equal(plan.sourceConclusion,'success','Diagnostic images may be inspected, but a failed source run cannot pass final review delivery');
assert.equal(plan.completeRegressionInventory,true,'Incomplete regression inventory cannot pass final review delivery');
assert.equal(plan.missingRegressionCaptures,0,'Baseline regression captures remain missing');
assert.deepEqual(plan.missingPilotBaselines,[],'Required exact-base pilot comparisons remain missing');
const result={schemaVersion:1,planSha256:plan.planSha256,sourceRunId:plan.sourceRunId,sourceConclusion:plan.sourceConclusion,
  headSha:plan.headSha,baseSha:plan.baseSha,imageCount:images.size,chunkCount:plan.chunks.length,
  completeRegressionInventory:true,deliveryVerified:true,requiresVisualReview:true,
  note:'All planned JPEG bytes were emitted exactly once. This receipt verifies delivery; actual screenshot inspection and acceptance are separate requirements.'};
await writeFile(join(planDir,'verification.json'),JSON.stringify(result,null,2)+'\n');
console.log('Specialized review delivery verified: '+images.size+' images, '+plan.chunks.length+' chunks. Actual image inspection and acceptance remain required.');
