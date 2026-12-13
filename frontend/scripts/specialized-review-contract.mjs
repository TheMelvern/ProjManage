import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat,readFile} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';

export const PART_LENGTH=6000;
export const MAX_LOG_BYTES=3*1024*1024;
export const LOG_PREFIX_BYTES=64;
// Reserve checkout, setup, artifact transfer, chunk markers, and cleanup in every job log.
export const CHUNK_OVERHEAD_BYTES=64*1024;
export const sha256=value=>createHash('sha256').update(value).digest('hex');
export const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']'
  :value!==null&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}'
  :JSON.stringify(value);
export function recordDigest(record,key){
  const unsigned={...record};delete unsigned[key];return sha256(canonical(unsigned));
}
export const seal=(record,key)=>({...record,[key]:recordDigest(record,key)});
export const integer=(value,label,min=0)=>assert.ok(Number.isSafeInteger(value)&&value>=min,label+' must be an integer >= '+min);
export const commit=(value,label)=>assert.match(value,/^[a-f0-9]{40}$/,label+' must be an exact commit SHA');
export const digest=(value,label)=>assert.match(value,/^[a-f0-9]{64}$/,label+' must be a SHA-256 digest');
export function provenance(value){
  assert.match(value.sourceRunId,/^[1-9][0-9]*$/,'Source run ID must be numeric');
  integer(Number(value.sourceRunId),'Source run ID',1);
  assert.ok(['success','failure','cancelled','timed_out','action_required','neutral','skipped','stale','startup_failure'].includes(value.sourceConclusion),'Unknown source run conclusion');
  commit(value.headSha,'Head');commit(value.baseSha,'Base');
}
export function relativeImage(file,extension){
  assert.equal(typeof file,'string','Image filename must be text');
  assert.ok(file.length>0&&file.length<4096&&!file.includes('\\'),'Invalid image path');
  assert.ok(file.split('/').every(part=>/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)&&part!=='.'&&part!=='..'),'Unsafe image path '+file);
  assert.ok(file.endsWith(extension),'Unexpected image extension '+file);
}
export function imageFilename(file){
  relativeImage(file,'.jpg');
  assert.equal(basename(file),file,'Review JPEG must be a basename');
  assert.ok(file.length<=255,'Review filename exceeds the filesystem limit');
}
export async function regularFile(path){
  const stat=await lstat(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'Expected a regular file: '+path);
  return readFile(path);
}
function dimensions(value,label){
  assert.ok(Array.isArray(value)&&value.length===2,label+' must contain width and height');
  value.forEach(n=>integer(n,label,1));
}
export function metadata(meta,headSha,baseSha){
  assert.ok(meta&&typeof meta==='object'&&!Array.isArray(meta),'Missing image metadata');
  imageFilename(meta.filename);relativeImage(meta.source,'.png');
  assert.equal(meta.headSha,headSha,'Image head differs from manifest');
  assert.equal(meta.baseSha,baseSha,'Image base differs from manifest');
  assert.equal(typeof meta.baselineAvailable,'boolean','Missing baseline availability');
  assert.equal(typeof meta.diagnostic,'boolean','Missing diagnostic attribution');
  integer(meta.panel,'Panel',1);integer(meta.panels,'Panel count',1);
  assert.ok(meta.panel<=meta.panels,'Panel index exceeds its count');
  dimensions(meta.after,'Candidate dimensions');
  if(meta.baselineAvailable)dimensions(meta.before,'Baseline dimensions');
  else assert.equal(meta.before,null,'Candidate-only image cannot claim baseline dimensions');
  if(meta.baselineFile!=null)relativeImage(meta.baselineFile,'.png');
  if(meta.missingBaseline!==undefined)assert.equal(typeof meta.missingBaseline,'boolean');
  // Legacy diagnostic manifests may omit these fields. New generators always
  // provide both; a candidate-only state explicitly has no baseline PNG hash.
  if(meta.candidatePngSha256!==undefined||meta.baselinePngSha256!==undefined){
    digest(meta.candidatePngSha256,'Candidate PNG hash');
    if(meta.baselineAvailable)digest(meta.baselinePngSha256,'Baseline PNG hash');
    else assert.equal(meta.baselinePngSha256,null,'Candidate-only image cannot claim a baseline PNG hash');
  }
  if(meta.jpegSha256!==undefined)digest(meta.jpegSha256,'Manifest JPEG hash');
  if(meta.jpegBytes!==undefined)integer(meta.jpegBytes,'Manifest JPEG bytes',1);
}
export function expectedJpeg(meta){
  const scaled=([w,h])=>({width:Math.round(w*Math.min(1,900/w)),height:h*Math.min(1,900/w)});
  const after=scaled(meta.after),before=meta.before?scaled(meta.before):null;
  const height=Math.max(after.height,before?.height??0),panels=Math.max(1,Math.ceil(height/1100));
  assert.equal(meta.panels,panels,'Panel count does not cover the full source screenshot');
  return {width:Math.max(after.width,before?.width??0)*(before?2:1)+(before?36:24),
    height:Math.ceil(Math.min(1100,height-(meta.panel-1)*1100))+88};
}
export function jpegDimensions(bytes){
  assert.ok(bytes.length>=12&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9,'Invalid JPEG boundary markers');
  let offset=2,frame;
  const frameMarkers=new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
  while(offset<bytes.length-2){
    assert.equal(bytes[offset++],0xff,'Invalid JPEG segment marker');
    while(bytes[offset]===0xff)offset++;
    const marker=bytes[offset++];
    assert.ok(marker!==0&&marker!==0xd9,'JPEG ended before its scan');
    if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;
    assert.ok(offset+2<=bytes.length,'Truncated JPEG segment');
    const length=bytes.readUInt16BE(offset);
    assert.ok(length>=2&&offset+length<=bytes.length,'Invalid JPEG segment length');
    if(frameMarkers.has(marker)){
      assert.ok(length>=8,'Truncated JPEG frame');
      frame={width:bytes.readUInt16BE(offset+5),height:bytes.readUInt16BE(offset+3)};
      integer(frame.width,'JPEG width',1);integer(frame.height,'JPEG height',1);
    }
    if(marker===0xda){assert.ok(frame,'JPEG has no frame dimensions');return frame;}
    offset+=length;
  }
  throw new Error('JPEG has no scan data');
}
export function validateManifest(manifest,source){
  assert.ok(manifest&&Array.isArray(manifest.results)&&manifest.results.length>0,'Review manifest is empty');
  assert.equal(manifest.requiresVisualReview,true,'Review requirement is missing');
  assert.equal(manifest.headSha,source.headSha,'Manifest is not the requested head');
  assert.equal(manifest.baseSha,source.baseSha,'Manifest is not the requested base');
  if(manifest.sourceRunId!=null)assert.equal(String(manifest.sourceRunId),source.sourceRunId,'Manifest belongs to a different source run');
  assert.equal(typeof manifest.completeRegressionInventory,'boolean','Inventory completeness must be explicit');
  integer(manifest.missingRegressionCaptures,'Missing regression captures');
  assert.ok(manifest.missingPilotBaselines===undefined||Array.isArray(manifest.missingPilotBaselines),'Invalid pilot baseline inventory');
  const missingPilot=new Set(manifest.missingPilotBaselines??[]),filenames=new Set(),groups=new Map();
  for(const meta of manifest.results){
    metadata(meta,source.headSha,source.baseSha);expectedJpeg(meta);
    assert.ok(!filenames.has(meta.filename),'Duplicate review filename '+meta.filename);filenames.add(meta.filename);
    const group=groups.get(meta.source)??{panels:meta.panels,seen:new Set(),
      candidatePngSha256:meta.candidatePngSha256,baselinePngSha256:meta.baselinePngSha256};
    assert.equal(meta.candidatePngSha256,group.candidatePngSha256,'Source panels claim different candidate PNG hashes');
    assert.equal(meta.baselinePngSha256,group.baselinePngSha256,'Source panels claim different baseline PNG hashes');
    assert.equal(group.panels,meta.panels,'Inconsistent panel count');
    assert.ok(!group.seen.has(meta.panel),'Duplicate source panel');group.seen.add(meta.panel);groups.set(meta.source,group);
    if(/^astryx-pilot\/pilot\/(?:chromium|firefox|webkit)-(?:directory|edit)-(?:light|dark)-(?:blue|graphite|purple|teal|green|rose)-(?:1440|768|390|320)\.png$/.test(meta.source)&&!meta.baselineAvailable)missingPilot.add(meta.source);
    if(meta.missingBaseline)missingPilot.add(meta.source);
  }
  for(const [name,group] of groups)assert.equal(group.seen.size,group.panels,'Missing full-height panel for '+name);
  const missingPilotBaselines=[...missingPilot].sort();
  return {completeRegressionInventory:manifest.completeRegressionInventory&&manifest.missingRegressionCaptures===0&&missingPilotBaselines.length===0,
    missingRegressionCaptures:manifest.missingRegressionCaptures,missingPilotBaselines};
}
export function emittedMetadata(plan,chunkId,image){
  return {...image.metadata,parts:image.parts,inline:true,sourceRunId:plan.sourceRunId,sourceConclusion:plan.sourceConclusion,
    planSha256:plan.planSha256??'0'.repeat(64),chunkId,jpegSha256:image.jpegSha256,jpegBytes:image.jpegBytes};
}
export function payloadSize(plan,chunkId,image){
  let raw=Buffer.byteLength('PMO_SPECIAL_META '+JSON.stringify(emittedMetadata(plan,chunkId,image))+'\n');
  for(let i=0;i<image.parts;i++){
    const characters=Math.min(PART_LENGTH,image.encodedLength-i*PART_LENGTH);
    raw+=Buffer.byteLength('PMO_SPECIAL_PART '+image.metadata.filename+' '+i+' ')+characters+1;
  }
  return {rawPayloadBytes:raw,estimatedOutputBytes:raw+(image.parts+1)*LOG_PREFIX_BYTES};
}
export function validatePlan(plan){
  assert.equal(plan.schemaVersion,1);assert.equal(plan.kind,'pmo-specialized-review-plan');provenance(plan);
  digest(plan.sourceManifestSha256,'Manifest hash');digest(plan.planSha256,'Plan hash');
  assert.equal(plan.planSha256,recordDigest(plan,'planSha256'),'Plan hash mismatch');
  assert.equal(plan.maxLogBytes,MAX_LOG_BYTES);assert.equal(plan.requiresVisualReview,true);
  assert.equal(typeof plan.completeRegressionInventory,'boolean');integer(plan.missingRegressionCaptures,'Missing captures');
  assert.ok(Array.isArray(plan.missingPilotBaselines));integer(plan.imageCount,'Image count',1);
  assert.ok(Array.isArray(plan.chunks)&&plan.chunks.length>0,'No review chunks');
  let total=0;const filenames=new Set();
  for(const [index,chunk] of plan.chunks.entries()){
    assert.equal(chunk.id,'chunk-'+String(index+1).padStart(4,'0'),'Chunk order changed');
    assert.ok(Array.isArray(chunk.images)&&chunk.images.length>0,'Empty chunk');
    let raw=0,estimated=CHUNK_OVERHEAD_BYTES;
    for(const image of chunk.images){
      metadata(image.metadata,plan.headSha,plan.baseSha);
      assert.ok(!filenames.has(image.metadata.filename),'Image occurs in more than one chunk');filenames.add(image.metadata.filename);
      digest(image.jpegSha256,'JPEG hash');integer(image.jpegBytes,'JPEG bytes',1);
      if(image.metadata.jpegSha256!==undefined)assert.equal(image.jpegSha256,image.metadata.jpegSha256,'Source JPEG fingerprint differs');
      if(image.metadata.jpegBytes!==undefined)assert.equal(image.jpegBytes,image.metadata.jpegBytes,'Source JPEG byte count differs');
      const expected=expectedJpeg(image.metadata);
      assert.deepEqual([image.jpegWidth,image.jpegHeight],[expected.width,expected.height],'JPEG metadata dimensions differ');
      assert.equal(image.encodedLength,4*Math.ceil(image.jpegBytes/3),'Encoded length is wrong');
      assert.equal(image.parts,Math.ceil(image.encodedLength/PART_LENGTH),'Part count is wrong');
      const size=payloadSize(plan,chunk.id,image);
      assert.equal(image.rawPayloadBytes,size.rawPayloadBytes);assert.equal(image.estimatedOutputBytes,size.estimatedOutputBytes);
      raw+=size.rawPayloadBytes;estimated+=size.estimatedOutputBytes;total++;
    }
    assert.equal(chunk.rawPayloadBytes,raw);assert.equal(chunk.estimatedOutputBytes,estimated);
    assert.ok(estimated<=MAX_LOG_BYTES,'Chunk exceeds the complete log-output budget');
  }
  assert.equal(total,plan.imageCount,'Plan does not cover its entire inventory');
  return plan;
}
export async function loadPlan(planDir){
  return validatePlan(JSON.parse((await regularFile(join(resolve(planDir),'plan.json'))).toString('utf8')));
}
export function receiptFor(plan,chunk){
  return seal({schemaVersion:1,kind:'pmo-specialized-review-receipt',chunkId:chunk.id,planSha256:plan.planSha256,
    sourceRunId:plan.sourceRunId,sourceConclusion:plan.sourceConclusion,headSha:plan.headSha,baseSha:plan.baseSha,
    sourceManifestSha256:plan.sourceManifestSha256,completeRegressionInventory:plan.completeRegressionInventory,
    rawPayloadBytes:chunk.rawPayloadBytes,estimatedOutputBytes:chunk.estimatedOutputBytes,imageCount:chunk.images.length,
    requiresVisualReview:true,images:chunk.images.map(image=>({metadata:image.metadata,jpegSha256:image.jpegSha256,
      jpegBytes:image.jpegBytes,jpegWidth:image.jpegWidth,jpegHeight:image.jpegHeight,encodedLength:image.encodedLength,parts:image.parts}))},'receiptSha256');
}
