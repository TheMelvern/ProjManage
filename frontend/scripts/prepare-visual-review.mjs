import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,relative,join,sep} from 'node:path';
import {chromium} from 'playwright';

// Only CI fixture captures are consumed. Full-resolution artifacts and the
// complete pixel comparison remain authoritative; sheets are review aids.
const [baselineArg,candidateArg,reportArg,outputArg,baseSha,headSha]=process.argv.slice(2);
assert.ok([baselineArg,candidateArg,reportArg,outputArg].every(Boolean),'Missing visual review paths');
for(const sha of [baseSha,headSha])assert.match(sha,/^[a-f0-9]{40}$/,'Exact source identity required');
const baseline=resolve(baselineArg),candidate=resolve(candidateArg),output=resolve(outputArg);
const report=JSON.parse(await readFile(reportArg,'utf8'));
assert.ok(report.requiresVisualReview,'Expected unmodified comparison report');
assert.ok(report.pairs.length>0,'No comparison evidence');
await mkdir(output,{recursive:true});
const routes=['workplace','my-work','portfolio','projects','projects-new','raid','timesheets','reports','leave','leave-team','claims','admin-users','admin-parameters','admin-audit','notifications','login'];
const pairs=new Map(report.pairs.map(pair=>[pair.name,pair]));
function checkedPath(root,file){
  const path=resolve(root,file),rel=relative(root,path);
  assert.ok(rel&&!rel.startsWith('..'+sep)&&rel!=='..'&&!resolve(rel).startsWith(root+sep),'Invalid relative screenshot path');
  return path;
}
const browser=await chromium.launch({headless:true});
const results=[];
try{
  const page=await browser.newPage();
  for(const route of routes)for(const theme of ['light','dark'])for(const width of [1440,390]){
    const name='ui-route-'+route+'-'+theme+'-'+width+'.png';
    const pair=pairs.get(name);
    // Historical baselines may lack a route. Do not invent a comparison; the
    // complete report still records all missing and added captures.
    if(!pair){results.push({name,available:false});continue;}
    const [a,b]=await Promise.all([readFile(checkedPath(baseline,pair.baselineFile)),readFile(checkedPath(candidate,pair.candidateFile))]);
    // Bind the original PNG bytes, independently of the SHA labels drawn on the review JPEG.
    const baselinePngSha256=createHash('sha256').update(a).digest('hex');
    const candidatePngSha256=createHash('sha256').update(b).digest('hex');
    const encoded=await page.evaluate(async({a,b,name,baseSha,headSha,changed})=>{
      const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='data:image/png;base64,'+src;});
      const [before,after]=await Promise.all([load(a),load(b)]);
      const maxWidth=720,maxHeight=740;
      const fit=image=>Math.min(1,maxWidth/image.width,maxHeight/image.height);
      const aw=Math.round(before.width*fit(before)),ah=Math.round(before.height*fit(before));
      const bw=Math.round(after.width*fit(after)),bh=Math.round(after.height*fit(after));
      const column=Math.max(aw,bw),canvas=document.createElement('canvas');
      canvas.width=column*2+36;canvas.height=Math.max(ah,bh)+88;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#e9ebef';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#26272b';ctx.font='bold 16px sans-serif';ctx.fillText(name.replace('.png',''),12,21);
      ctx.font='13px sans-serif';ctx.fillText('Base '+baseSha.slice(0,8),12,43);ctx.fillText('Candidate '+headSha.slice(0,8)+' · '+changed+'% changed',column+24,43);
      ctx.drawImage(before,12,56,aw,ah);ctx.drawImage(after,column+24,56,bw,bh);
      ctx.font='12px sans-serif';ctx.fillText(before.width+' × '+before.height,12,canvas.height-10);ctx.fillText(after.width+' × '+after.height,column+24,canvas.height-10);
      return canvas.toDataURL('image/jpeg',.76).split(',')[1];
    },{a:a.toString('base64'),b:b.toString('base64'),name,baseSha,headSha,changed:pair.changedPixelPercent});
    const filename=name.replace('.png','.jpg');
    await writeFile(join(output,filename),Buffer.from(encoded,'base64'));
    results.push({name,available:true,filename,changedPixelPercent:pair.changedPixelPercent,baselinePngSha256,candidatePngSha256});
    // Bounded previews for a GitHub-only review session; the other sheets and
    // original PNGs remain downloadable. CI contains synthetic fixtures only.
    // Every representative route has both themes and both responsive widths.
    // These are bounded synthetic-fixture review sheets, never production data.
    const preview=true;
    if(preview){
      const parts=encoded.match(/.{1,6000}/g)||[];
      console.log('PMO_REVIEW_META '+JSON.stringify({filename,parts:parts.length,baseSha,headSha,baselinePngSha256,candidatePngSha256}));
      for(let i=0;i<parts.length;i++)console.log('PMO_REVIEW_PART '+filename+' '+i+' '+parts[i]);
    }
  }
}finally{await browser.close();}
assert.ok(results.some(row=>row.available),'No representative pairs available');
await writeFile(join(output,'manifest.json'),JSON.stringify({baseSha,headSha,requiresVisualReview:true,results},null,2));
console.log('Prepared '+results.filter(row=>row.available).length+' representative comparison sheets; '+results.filter(row=>!row.available).length+' unavailable pairs recorded. No visual acceptance is implied.');
