import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {CHUNK_OVERHEAD_BYTES,LOG_PREFIX_BYTES,PART_LENGTH,emittedMetadata,jpegDimensions,loadPlan,receiptFor,regularFile,sha256,validateManifest} from './specialized-review-contract.mjs';

const [reviewArg,planArg,chunkId]=process.argv.slice(2);
assert.ok(reviewArg&&planArg&&chunkId,'Usage: emit-specialized-review-chunk.mjs <reviewDir> <planDir> <chunkId>');
const reviewDir=resolve(reviewArg),planDir=resolve(planArg),plan=await loadPlan(planDir);
const chunk=plan.chunks.find(item=>item.id===chunkId);
assert.ok(chunk,'Requested chunk is not in the immutable plan');
const manifestBytes=await regularFile(join(reviewDir,'manifest.json'));
assert.equal(sha256(manifestBytes),plan.sourceManifestSha256,'Downloaded source manifest differs from plan');
const manifest=JSON.parse(manifestBytes.toString('utf8')),coverage=validateManifest(manifest,plan);
assert.deepEqual(coverage,{completeRegressionInventory:plan.completeRegressionInventory,missingRegressionCaptures:plan.missingRegressionCaptures,missingPilotBaselines:plan.missingPilotBaselines},'Source coverage changed');
const allPlanned=plan.chunks.flatMap(item=>item.images.map(image=>image.metadata));
assert.deepEqual([...allPlanned].sort((a,b)=>a.filename<b.filename?-1:1),[...manifest.results].sort((a,b)=>a.filename<b.filename?-1:1),'Plan does not match every manifest result');
const output=line=>new Promise((resolve,reject)=>process.stdout.write(line+'\n',error=>error?reject(error):resolve()));
let payloadBytes=0;
const receipt=receiptFor(plan,chunk);
const header='PMO_SPECIAL_CHUNK '+JSON.stringify({chunkId,planSha256:plan.planSha256,sourceRunId:plan.sourceRunId,sourceConclusion:plan.sourceConclusion,headSha:plan.headSha,baseSha:plan.baseSha,imageCount:chunk.images.length,estimatedOutputBytes:chunk.estimatedOutputBytes});
const footer='Specialized chunk '+chunkId+': '+chunk.images.length+' JPEGs emitted; receipt '+receipt.receiptSha256+'. Visual inspection remains required.';
assert.ok(Buffer.byteLength(header+'\n'+footer+'\n')+2*LOG_PREFIX_BYTES<=CHUNK_OVERHEAD_BYTES,'Chunk header/footer exceed their log reserve');
await output(header);
for(const image of chunk.images){
  const bytes=await regularFile(join(reviewDir,image.metadata.filename));
  assert.equal(bytes.length,image.jpegBytes,'JPEG byte count changed');
  assert.equal(sha256(bytes),image.jpegSha256,'JPEG hash changed');
  assert.deepEqual(jpegDimensions(bytes),{width:image.jpegWidth,height:image.jpegHeight},'JPEG dimensions changed');
  const encoded=bytes.toString('base64');
  assert.equal(encoded.length,image.encodedLength,'JPEG encoding length changed');
  const metaLine='PMO_SPECIAL_META '+JSON.stringify(emittedMetadata(plan,chunkId,image));
  payloadBytes+=Buffer.byteLength(metaLine+'\n');await output(metaLine);
  for(let part=0;part<image.parts;part++){
    const line='PMO_SPECIAL_PART '+image.metadata.filename+' '+part+' '+encoded.slice(part*PART_LENGTH,(part+1)*PART_LENGTH);
    payloadBytes+=Buffer.byteLength(line+'\n');await output(line);
  }
}
assert.equal(payloadBytes,chunk.rawPayloadBytes,'Emitted log payload differs from its budgeted plan');
const receiptDir=join(planDir,'receipts');
await mkdir(receiptDir,{recursive:true});
await writeFile(join(receiptDir,chunkId+'.json'),JSON.stringify(receipt,null,2)+'\n');
await output(footer);
