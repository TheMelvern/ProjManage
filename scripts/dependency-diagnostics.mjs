import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const root=process.cwd();
function run(args,cwd){
  const r=spawnSync('npm',args,{cwd,encoding:'utf8',maxBuffer:20*1024*1024});
  if(r.error)throw r.error;
  let parsed;
  try{parsed=JSON.parse(r.stdout);}catch{throw Error('npm '+args.join(' ')+' did not return valid audit JSON: '+r.stderr.slice(-500));}
  if(parsed.error)throw Error(JSON.stringify(parsed.error));
  return {status:r.status,parsed};
}
function summarize(audit){
  assert.ok(audit.metadata?.vulnerabilities,'Missing advisory inventory');
  return {counts:audit.metadata.vulnerabilities,advisories:Object.entries(audit.vulnerabilities||{}).map(([name,v])=>({name,severity:v.severity,isDirect:v.isDirect,range:v.range,fixAvailable:v.fixAvailable,via:v.via.map(x=>typeof x==='string'?x:{source:x.source,title:x.title,url:x.url,severity:x.severity,range:x.range})}))};
}
for(const area of ['frontend','backend']){
  const dir=resolve(root,area),scratch=await mkdtemp(join(tmpdir(),'pmo-dependency-'));
  try{
    const before=run(['audit','--json'],dir).parsed;
    console.log('PMO_AUDIT_BEFORE '+JSON.stringify({area,...summarize(before)}));
    for(const file of ['package.json','package-lock.json'])await copyFile(join(dir,file),join(scratch,file));
    // Explicit, reviewed major changes: Vite 8 is the registry audit's patched
    // recommendation; the backend has no checked-in Jest suites and can compile
    // its existing decorator-enabled TypeScript directly without the Nest CLI.
    const manifest=JSON.parse(await readFile(join(scratch,'package.json'),'utf8'));
    if(area==='frontend'){
      manifest.devDependencies.vite='8.4.1';
      manifest.devDependencies['axe-core']='4.10.3';
    }else{
      for(const name of ['@nestjs/cli','jest','@types/jest','ts-node'])delete manifest.devDependencies[name];
      manifest.scripts.build='node scripts/build.mjs';
      manifest.scripts.dev='node scripts/dev.mjs';
      manifest.scripts.test='node --test test/unit/*.test.mjs';
      manifest.scripts['test:integration']='node test/integration.mjs && node test/integrity.mjs';
    }
    await writeFile(join(scratch,'package.json'),JSON.stringify(manifest,null,2)+'\n');
    const install=run(['install','--package-lock-only','--ignore-scripts','--no-audit','--no-fund','--json'],scratch);
    assert.equal(install.status,0,'Explicit dependency proposal failed');
    // Generate a proposal only. Never execute dependency lifecycle scripts or force
    // semver-breaking upgrades. CI does not mutate the checked-out source.
    const fix=run(['audit','fix','--package-lock-only','--ignore-scripts','--no-fund','--json'],scratch);
    const after=run(['audit','--json'],scratch).parsed;
    console.log('PMO_AUDIT_AFTER '+JSON.stringify({area,...summarize(after)}));
    const old=JSON.parse(await readFile(join(dir,'package-lock.json'),'utf8'));
    const updated=JSON.parse(await readFile(join(scratch,'package-lock.json'),'utf8'));
    const pkg=JSON.parse(await readFile(join(scratch,'package.json'),'utf8'));
    assert.equal(updated.lockfileVersion,old.lockfileVersion,'Unexpected lockfile format change');
    const entries={};
    for(const key of new Set([...Object.keys(old.packages),...Object.keys(updated.packages)])){
      if(JSON.stringify(old.packages[key])!==JSON.stringify(updated.packages[key]))entries[key]=updated.packages[key]??null;
    }
    // One bounded record per package permits precise review and reconstruction.
    console.log('PMO_LOCK_META '+JSON.stringify({area,count:Object.keys(entries).length,pkg,exit:fix.status}));
    for(const [key,value] of Object.entries(entries))console.log('PMO_LOCK_ENTRY '+JSON.stringify({area,key,value}));
  }finally{await rm(scratch,{recursive:true,force:true});}
}
