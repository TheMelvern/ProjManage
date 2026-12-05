import assert from 'node:assert/strict';
import { readdir,readFile,writeFile } from 'node:fs/promises';
import { join,relative,resolve } from 'node:path';
import { chromium } from 'playwright';
const [baselineArg,candidateArg,reportArg]=process.argv.slice(2);
assert.ok(baselineArg&&candidateArg&&reportArg,'Usage: node scripts/compare-captures.mjs <baseline-dir> <candidate-dir> <report.json>');
const baseline=resolve(baselineArg),candidate=resolve(candidateArg);
async function files(root,dir=root){
  const result=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())result.push(...await files(root,path));
    else if(entry.name.endsWith('.png'))result.push(relative(root,path).replaceAll('\\','/'));
  }
  return result.sort();
}
// The PR49 matrix included random seeded UUIDs in project screenshot filenames.
 // Normalize only those proven by the captured route report, using the actual project heading.
const slug=path=>path.replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
async function inventory(root){
  const names=await files(root),mapping=new Map();
  const manifestPath=join(root,'ui-route-audit.json');
  let audit;
  try{audit=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  for(const evidence of audit?.evidence??[]){
    if(evidence.accent!=='blue'||![1440,390].includes(evidence.width))continue;
    const project=evidence.route.match(/^\/projects\/([^/]+)\/workspace(?:\?|$)/);
    if(!project)continue;
    assert.ok(evidence.heading&&evidence.heading!=='Project workspace','Unresolved project heading in route capture '+evidence.route);
    const name='ui-route-'+slug(evidence.route)+'-'+evidence.theme+'-'+evidence.width+'.png';
    const key='ui-route-'+slug(evidence.route.replace('/projects/'+project[1]+'/', '/projects/fixture-'+slug(evidence.heading)+'/'))+'-'+evidence.theme+'-'+evidence.width+'.png';
    mapping.set(name,key);
  }
  const result=new Map();
  for(const name of names){
    const key=mapping.get(name)??name;
    assert.ok(!result.has(key),'Ambiguous screenshot identity '+key);
    result.set(key,name);
  }
  return result;
}
const before=await inventory(baseline),after=await inventory(candidate);
assert.ok(before.size>0,'Passing base artifact has no PNGs');
assert.ok(after.size>0,'Candidate has no PNGs');
const missing=[...before.keys()].filter(n=>!after.has(n)),added=[...after.keys()].filter(n=>!before.has(n));
const pairs=[];
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();
  for(const name of [...before.keys()].filter(n=>after.has(n))){
    const baselineFile=before.get(name),candidateFile=after.get(name);
    const [a,b]=await Promise.all([readFile(join(baseline,baselineFile)),readFile(join(candidate,candidateFile))]);
    const result=await page.evaluate(async({a,b})=>{
      const load=src=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='data:image/png;base64,'+src;});
      const [x,y]=await Promise.all([load(a),load(b)]);
      const width=Math.min(x.width,y.width),height=Math.min(x.height,y.height);
      const pixels=image=>{const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);return ctx.getImageData(0,0,width,height).data;};
      const p=pixels(x),q=pixels(y);let changed=0,total=0;
      for(let i=0;i<p.length;i+=4){
        const dr=Math.abs(p[i]-q[i]),dg=Math.abs(p[i+1]-q[i+1]),db=Math.abs(p[i+2]-q[i+2]);
        if(Math.max(dr,dg,db)>12)changed++;
        total+=dr+dg+db;
      }
      return {before:[x.width,x.height],after:[y.width,y.height],changedPixelPercent:Math.round(changed/(width*height)*10000)/100,meanAbsoluteRgbDelta:Math.round(total/(width*height*3)*100)/100};
    },{a:a.toString('base64'),b:b.toString('base64')});
    pairs.push({name,baselineFile,candidateFile,...result});
  }
}finally{await browser.close();}
const report={baselineCount:before.size,candidateCount:after.size,matching:pairs.length,missing,added,pairs,requiresVisualReview:true,method:'Overlapping top-left pixels; RGB delta >12; size changes separately recorded. Dynamic project UUIDs are normalized by audited project heading; dynamic content and intentional layout changes require inspection.'};
await writeFile(reportArg,JSON.stringify(report,null,2));
console.log('Visual inventory: '+pairs.length+' paired, '+missing.length+' missing, '+added.length+' added.');
for(const p of pairs.filter(x=>x.changedPixelPercent>0||x.before.join()!==x.after.join()))console.log(p.name+' '+p.changedPixelPercent+'% '+p.before.join('x')+' -> '+p.after.join('x'));
assert.equal(missing.length,0,'Visual baseline captures are missing. Do not merge.');
assert.ok(pairs.length>0,'No matching screenshot pairs. Do not merge.');
