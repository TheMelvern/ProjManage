import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,relative,join,sep} from 'node:path';
import {chromium} from 'playwright';
import {inventory} from './capture-inventory.mjs';

const [baselineArg,candidateArg,reportArg,outputArg,baseSha,headSha]=process.argv.slice(2);
const inline=process.env.PMO_EMIT_SPECIAL_INLINE==='true',sourceRunId=process.env.GITHUB_RUN_ID||null;
if(sourceRunId)assert.match(sourceRunId,/^[1-9][0-9]*$/);
for(const sha of [baseSha,headSha])assert.match(sha,/^[a-f0-9]{40}$/);
assert.ok([baselineArg,candidateArg,reportArg,outputArg].every(Boolean));
const baseline=resolve(baselineArg),candidate=resolve(candidateArg),output=resolve(outputArg);
const report=JSON.parse(await readFile(reportArg,'utf8'));
// Emit available diagnostic views before failing the unchanged completeness gate.
const files=await inventory(candidate),pairs=new Map(report.pairs.map(row=>[row.name,row]));
// Pilot characterization captures the exact base in this same run. Its paired
// directory/edit states live under a separate root from the historical artifact.
let pilotComparison;
try{pilotComparison=JSON.parse(await readFile(join(candidate,'astryx-pilot/visual-comparison.json'),'utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const pilotPairs=new Map((pilotComparison?.pairs??[]).map(row=>[row.name,row]));
const verifiedPilotReports=new Map(),missingPilotBaselines=[];
let pairedPilotStates=0;
async function pilotReports(engine){
  if(verifiedPilotReports.has(engine))return verifiedPilotReports.get(engine);
  const reports={};
  for(const mode of ['baseline','pilot']){
    const data=JSON.parse(await readFile(join(candidate,'astryx-pilot',mode,'report-'+engine+'.json'),'utf8'));
    assert.equal(data.browser,engine,'Pilot baseline attribution requires the same actual engine');
    assert.equal(data.mode,mode,'Pilot mode attribution mismatch');
    assert.equal(data.appCommit,mode==='baseline'?baseSha:headSha,'Pilot screenshot source commit mismatch');
    reports[mode]=data;
  }
  verifiedPilotReports.set(engine,reports);
  return reports;
}
const core=['workplace','my-work','portfolio','projects','projects-new','raid','timesheets','reports','leave','leave-team','claims','admin-users','admin-parameters','admin-audit','notifications','login'];
function selected(name){
  if(!name.endsWith('.png'))return false;
  if(name.startsWith('astryx-pilot/baseline/'))return false;
  if(name.startsWith('astryx-pilot/pilot/'))return /\/chromium-/.test(name);
  if(name.startsWith('route-compliance/')){
    if(!name.startsWith('route-compliance/chromium-')&&!/^route-compliance\/(?:firefox|webkit)-(?:member-popup-|mfa-|wizard-steps-)/.test(name))return false;
    // The 64 required route sheets already contain these exact resting views.
    if(core.some(route=>new RegExp('^route-compliance/chromium-(desktop|mobile)-'+route+'-(light|dark)\\.png$').test(name)))return false;
    return true;
  }
  if(/^(firefox|webkit)-/.test(name)&&!/^(?:firefox|webkit)-(?:design-system-text-200-|calendar-)/.test(name))return false;
  if(name.startsWith('ui-route-'))return /^ui-route-(signup|forgot-password|resend-verification|verify-email|accept-invitation|reset-password)-(light|dark)-(1440|390)\.png$/.test(name);
  // Palette/reflow full-page reference atlases are redundant with the focused
  // control, feedback, calendar and interaction captures; retain every other
  // actual Chromium specialized state, including public/zoom/performance probes.
  if(/^design-system-(?:(?:light|dark)-(?:blue|graphite|green|purple|rose|teal)|(?:320|390|768)-(?:light|dark))\.png$/.test(name))return false;
  return true;
}
function checkedPath(root,file){
  const path=resolve(root,file),rel=relative(root,path);
  assert.ok(rel&&!rel.startsWith('..'+sep)&&rel!=='..','Screenshot escapes fixture directory');
  return path;
}
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true}),results=[];
try{
 const page=await browser.newPage();
 for(const [name,candidateFile] of [...files].filter(([name])=>selected(name)).sort(([a],[b])=>a.localeCompare(b))){
  const pilotName=name.startsWith('astryx-pilot/pilot/')?name.slice('astryx-pilot/pilot/'.length):null;
  const pilotPair=pilotName?pilotPairs.get(pilotName):null;
  const pair=pilotPair?null:pairs.get(name);
  let baselineSource=null,baselineFile=null,before=null;
  const missingBaseline=!!pilotName&&/^(?:chromium|firefox|webkit)-(?:directory|edit)-(?:light|dark)-(?:blue|graphite|purple|teal|green|rose)-(?:1440|768|390|320)\.png$/.test(pilotName)&&!pilotPair&&!pair;
  if(pilotPair){
    const engine=pilotName.split('-')[0],reports=await pilotReports(engine);
    assert.ok(reports.baseline.captures.includes(pilotPair.baselineFile),'Unreported exact-base pilot capture');
    assert.ok(reports.pilot.captures.includes(pilotPair.candidateFile),'Unreported candidate pilot capture');
    assert.equal(checkedPath(join(candidate,'astryx-pilot/pilot'),pilotPair.candidateFile),checkedPath(candidate,candidateFile),'Pilot pair points to a different candidate state');
    baselineFile='astryx-pilot/baseline/'+pilotPair.baselineFile;
    before=await readFile(checkedPath(join(candidate,'astryx-pilot/baseline'),pilotPair.baselineFile));
    baselineSource='in-run-exact-base-pilot';
    pairedPilotStates++;
  }else if(pair){
    baselineFile=pair.baselineFile;
    before=await readFile(checkedPath(baseline,baselineFile));
    baselineSource='passing-exact-base-artifact';
  }
  if(missingBaseline)missingPilotBaselines.push(name);
  const after=await readFile(checkedPath(candidate,candidateFile));
  // Every numbered panel shares the fingerprint of its complete original PNG.
  const baselinePngSha256=before?createHash('sha256').update(before).digest('hex'):null;
  const candidatePngSha256=createHash('sha256').update(after).digest('hex');
  const sheets=await page.evaluate(async({before,after,name,baseSha,headSha,missingBaseline})=>{
   const load=src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src='data:image/png;base64,'+src;});
   const a=before?await load(before):null,b=await load(after),maxWidth=900,band=1100;
   const scale=im=>Math.min(1,maxWidth/im.width);
   const count=Math.max(1,Math.ceil(Math.max(a?a.height*scale(a):0,b.height*scale(b))/band));
   const output=[];
   for(let part=0;part<count;part++){
    const aw=a?Math.round(a.width*scale(a)):0,bw=Math.round(b.width*scale(b)),column=Math.max(aw,bw);
    const height=Math.min(band,Math.max(a?a.height*scale(a):0,b.height*scale(b))-part*band);
    const canvas=document.createElement('canvas');canvas.width=(a?column*2+36:column+24);canvas.height=Math.ceil(height)+88;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#e9ebef';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#26272b';
    ctx.font='bold 14px sans-serif';ctx.fillText(name+' · panel '+(part+1)+'/'+count,12,20);
    ctx.font='13px sans-serif';ctx.fillText(a?'Base '+baseSha.slice(0,8):missingBaseline?'Missing required exact-base capture':'New state: no historical capture',12,42);
    if(a)ctx.fillText('Candidate '+headSha.slice(0,8),column+24,42);
    else ctx.fillText('Candidate '+headSha.slice(0,8),12,canvas.height-10);
    const draw=(im,x)=>{const ratio=scale(im),sy=part*band/ratio,sh=Math.min(band/ratio,im.height-sy);if(sh>0)ctx.drawImage(im,0,sy,im.width,sh,x,56,im.width*ratio,sh*ratio);};
    if(a)draw(a,12);draw(b,a?column+24:12);
    output.push({part,panels:count,encoded:canvas.toDataURL('image/jpeg',.82).split(',')[1],before:a?[a.width,a.height]:null,after:[b.width,b.height]});
   }
   return output;
  },{before:before?.toString('base64')||null,after:after.toString('base64'),name,baseSha,headSha,missingBaseline});
  for(const sheet of sheets){
   const filename=name.replace(/[^a-z0-9.-]/gi,'-').replace('.png','')+'-panel-'+(sheet.part+1)+'.jpg';
   const jpeg=Buffer.from(sheet.encoded,'base64');
   await writeFile(join(output,filename),jpeg);
   const meta={filename,source:name,baseSha,headSha,diagnostic:/failure/.test(name)||missingBaseline,baselineAvailable:!!before,baselineSource,baselineFile,baselinePngSha256,candidatePngSha256,missingBaseline,panel:sheet.part+1,panels:sheet.panels,before:sheet.before,after:sheet.after,
     jpegBytes:jpeg.length,jpegSha256:createHash('sha256').update(jpeg).digest('hex')};
   results.push(meta);
   const parts=Math.ceil(sheet.encoded.length/6000);
   console.log('PMO_SPECIAL_META '+JSON.stringify({...meta,parts,inline}));
   if(inline)for(let i=0;i<parts;i++)console.log('PMO_SPECIAL_PART '+filename+' '+i+' '+sheet.encoded.slice(i*6000,(i+1)*6000));
  }
 }
}finally{await browser.close();}
assert.ok(results.length>50,'Specialized state coverage unexpectedly empty');
await writeFile(join(output,'manifest.json'),JSON.stringify({baseSha,headSha,sourceRunId,requiresVisualReview:true,completeRegressionInventory:report.missing.length===0&&missingPilotBaselines.length===0,missingRegressionCaptures:report.missing.length,pairedPilotStates,missingPilotBaselines,results},null,2));
console.log('Specialized review: '+results.length+' actual image panels for '+new Set(results.map(row=>row.source)).size+' states. Candidate-only states explicitly labeled; no baseline invented. No visual acceptance implied.');

assert.equal(missingPilotBaselines.length,0,'Required exact-base pilot comparisons are missing; inspect diagnostic sheets');
assert.equal(report.missing.length,0,'Do not substitute review sheets for missing regression captures');
