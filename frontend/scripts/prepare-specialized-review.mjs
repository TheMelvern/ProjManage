import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,relative,join,sep} from 'node:path';
import {chromium} from 'playwright';
import {inventory} from './capture-inventory.mjs';

const [baselineArg,candidateArg,reportArg,outputArg,baseSha,headSha]=process.argv.slice(2);
for(const sha of [baseSha,headSha])assert.match(sha,/^[a-f0-9]{40}$/);
assert.ok([baselineArg,candidateArg,reportArg,outputArg].every(Boolean));
const baseline=resolve(baselineArg),candidate=resolve(candidateArg),output=resolve(outputArg);
const report=JSON.parse(await readFile(reportArg,'utf8'));
// Emit available diagnostic views before failing the unchanged completeness gate.
const files=await inventory(candidate),pairs=new Map(report.pairs.map(row=>[row.name,row]));
const core=['workplace','my-work','portfolio','projects','projects-new','raid','timesheets','reports','leave','leave-team','claims','admin-users','admin-parameters','admin-audit','notifications','login'];
function selected(name){
  if(!name.endsWith('.png'))return false;
  if(name.startsWith('astryx-pilot/baseline/'))return false;
  if(name.startsWith('astryx-pilot/pilot/'))return /\/chromium-/.test(name);
  if(name.startsWith('route-compliance/')){
    if(!name.startsWith('route-compliance/chromium-')&&!/^route-compliance\/(?:firefox|webkit)-(?:member-popup-|mfa-)/.test(name))return false;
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
  const pair=pairs.get(name);
  const before=pair?await readFile(checkedPath(baseline,pair.baselineFile)):null;
  const after=await readFile(checkedPath(candidate,candidateFile));
  const sheets=await page.evaluate(async({before,after,name,baseSha,headSha})=>{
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
    ctx.font='13px sans-serif';ctx.fillText(a?'Base '+baseSha.slice(0,8):'New state: no historical capture',12,42);
    if(a)ctx.fillText('Candidate '+headSha.slice(0,8),column+24,42);
    else ctx.fillText('Candidate '+headSha.slice(0,8),12,canvas.height-10);
    const draw=(im,x)=>{const ratio=scale(im),sy=part*band/ratio,sh=Math.min(band/ratio,im.height-sy);if(sh>0)ctx.drawImage(im,0,sy,im.width,sh,x,56,im.width*ratio,sh*ratio);};
    if(a)draw(a,12);draw(b,a?column+24:12);
    output.push({part,panels:count,encoded:canvas.toDataURL('image/jpeg',.82).split(',')[1],before:a?[a.width,a.height]:null,after:[b.width,b.height]});
   }
   return output;
  },{before:before?.toString('base64')||null,after:after.toString('base64'),name,baseSha,headSha});
  for(const sheet of sheets){
   const filename=name.replace(/[^a-z0-9.-]/gi,'-').replace('.png','')+'-panel-'+(sheet.part+1)+'.jpg';
   await writeFile(join(output,filename),Buffer.from(sheet.encoded,'base64'));
   const meta={filename,source:name,baseSha,headSha,diagnostic:/failure/.test(name),baselineAvailable:!!before,panel:sheet.part+1,panels:sheet.panels,before:sheet.before,after:sheet.after};
   results.push(meta);
   const parts=sheet.encoded.match(/.{1,6000}/g)||[];
   console.log('PMO_SPECIAL_META '+JSON.stringify({...meta,parts:parts.length}));
   for(let i=0;i<parts.length;i++)console.log('PMO_SPECIAL_PART '+filename+' '+i+' '+parts[i]);
  }
 }
}finally{await browser.close();}
assert.ok(results.length>50,'Specialized state coverage unexpectedly empty');
await writeFile(join(output,'manifest.json'),JSON.stringify({baseSha,headSha,requiresVisualReview:true,completeRegressionInventory:report.missing.length===0,missingRegressionCaptures:report.missing.length,results},null,2));
console.log('Specialized review: '+results.length+' actual image panels for '+new Set(results.map(row=>row.source)).size+' states. Candidate-only states explicitly labeled; no baseline invented. No visual acceptance implied.');

assert.equal(report.missing.length,0,'Do not substitute review sheets for missing regression captures');
