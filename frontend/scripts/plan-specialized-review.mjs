import assert from 'node:assert/strict';
import {appendFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {CHUNK_OVERHEAD_BYTES,MAX_LOG_BYTES,PART_LENGTH,expectedJpeg,jpegDimensions,payloadSize,provenance,regularFile,seal,sha256,validateManifest,validatePlan} from './specialized-review-contract.mjs';

const [reviewArg,planArg,sourceRunId,sourceConclusion,headSha,baseSha]=process.argv.slice(2);
assert.ok(reviewArg&&planArg,'Usage: plan-specialized-review.mjs <reviewDir> <planDir> <sourceRunId> <sourceConclusion> <headSha> <baseSha>');
const reviewDir=resolve(reviewArg),planDir=resolve(planArg),source={sourceRunId,sourceConclusion,headSha,baseSha};
provenance(source);
const manifestBytes=await regularFile(join(reviewDir,'manifest.json'));
const manifest=JSON.parse(manifestBytes.toString('utf8')),coverage=validateManifest(manifest,source);
const plan={schemaVersion:1,kind:'pmo-specialized-review-plan',...source,sourceManifestSha256:sha256(manifestBytes),
  ...coverage,maxLogBytes:MAX_LOG_BYTES,requiresVisualReview:true,imageCount:manifest.results.length,chunks:[]};
const images=[];
for(const metadata of [...manifest.results].sort((a,b)=>a.filename<b.filename?-1:a.filename>b.filename?1:0)){
  const bytes=await regularFile(join(reviewDir,metadata.filename)),dimensions=jpegDimensions(bytes);
  assert.deepEqual(dimensions,expectedJpeg(metadata),'JPEG dimensions disagree with its review panel: '+metadata.filename);
  const jpegSha256=sha256(bytes);
  if(metadata.jpegSha256!==undefined)assert.equal(jpegSha256,metadata.jpegSha256,'Source JPEG hash mismatch: '+metadata.filename);
  if(metadata.jpegBytes!==undefined)assert.equal(bytes.length,metadata.jpegBytes,'Source JPEG byte count mismatch: '+metadata.filename);
  const encodedLength=4*Math.ceil(bytes.length/3),parts=Math.ceil(encodedLength/PART_LENGTH);
  images.push({metadata,jpegSha256,jpegBytes:bytes.length,jpegWidth:dimensions.width,jpegHeight:dimensions.height,encodedLength,parts});
}
let chunk=null;
for(const image of images){
  if(!chunk)chunk={id:'chunk-'+String(plan.chunks.length+1).padStart(4,'0'),images:[],rawPayloadBytes:0,estimatedOutputBytes:CHUNK_OVERHEAD_BYTES};
  let size=payloadSize(plan,chunk.id,image);
  assert.ok(size.estimatedOutputBytes+CHUNK_OVERHEAD_BYTES<=MAX_LOG_BYTES,'One JPEG exceeds the review log budget: '+image.metadata.filename);
  if(chunk.images.length&&chunk.estimatedOutputBytes+size.estimatedOutputBytes>MAX_LOG_BYTES){
    plan.chunks.push(chunk);
    chunk={id:'chunk-'+String(plan.chunks.length+1).padStart(4,'0'),images:[],rawPayloadBytes:0,estimatedOutputBytes:CHUNK_OVERHEAD_BYTES};
    size=payloadSize(plan,chunk.id,image);
  }
  chunk.images.push({...image,...size});chunk.rawPayloadBytes+=size.rawPayloadBytes;chunk.estimatedOutputBytes+=size.estimatedOutputBytes;
}
if(chunk)plan.chunks.push(chunk);
const signed=seal(plan,'planSha256');validatePlan(signed);
await mkdir(planDir,{recursive:true});
await writeFile(join(planDir,'plan.json'),JSON.stringify(signed,null,2)+'\n');
const outputs={matrix:JSON.stringify({include:signed.chunks.map(chunk=>({chunkId:chunk.id}))}),
  sourceRunId,sourceConclusion,headSha,baseSha,chunkCount:String(signed.chunks.length),imageCount:String(signed.imageCount),planSha256:signed.planSha256};
if(process.env.GITHUB_OUTPUT)await appendFile(process.env.GITHUB_OUTPUT,Object.entries(outputs).map(([key,value])=>key+'='+value).join('\n')+'\n');
console.log('Specialized review plan: '+signed.imageCount+' images, '+signed.chunks.length+' bounded chunks; source '+sourceRunId+' '+sourceConclusion+'. Actual image inspection remains required.');
