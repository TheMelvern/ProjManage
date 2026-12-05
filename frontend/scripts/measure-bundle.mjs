import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {brotliCompressSync,constants,gzipSync} from 'node:zlib';

const [distArg,reportArg,sourceCommit]=process.argv.slice(2);
assert.ok(distArg&&reportArg&&sourceCommit,'Usage: node scripts/measure-bundle.mjs <dist> <report.json> <source-commit>');
assert.match(sourceCommit,/^[0-9a-f]{40}$/,'Bundle evidence requires an exact source commit');
const dist=resolve(distArg),reportPath=resolve(reportArg);
const manifestText=await readFile(join(dist,'.vite','manifest.json'),'utf8');
const manifest=JSON.parse(manifestText);
const packageText=await readFile(join(dirname(dist),'package.json'),'utf8');
const lockText=await readFile(join(dirname(dist),'package-lock.json'),'utf8');
const packageJson=JSON.parse(packageText),lock=JSON.parse(lockText);
const hash=value=>createHash('sha256').update(value).digest('hex');
const compress=buffer=>({
  bytes:buffer.length,
  gzipBytes:gzipSync(buffer,{level:9}).length,
  brotliBytes:brotliCompressSync(buffer,{params:{[constants.BROTLI_PARAM_QUALITY]:11}}).length
});
async function collect(dir){
  const paths=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())paths.push(...await collect(path));
    else if(entry.isFile()&&/\.(?:js|css)$/.test(entry.name))paths.push(path);
  }
  return paths;
}
const files=[];
for(const path of (await collect(dist)).sort()){
  const data=await readFile(path);
  files.push({path:relative(dist,path).split(sep).join('/'),kind:path.endsWith('.css')?'css':'javascript',sha256:hash(data),...compress(data)});
}
assert.ok(files.some(file=>file.kind==='javascript'),'The production build has no JavaScript');
assert.ok(files.some(file=>file.kind==='css'),'The production build has no CSS');
const byPath=new Map(files.map(file=>[file.path,file]));
function staticClosure(keys){
  const paths=new Set(),visited=new Set();
  function visit(key){
    if(visited.has(key))return;
    visited.add(key);
    const record=manifest[key];
    assert.ok(record,'Dangling Vite manifest import: '+key);
    for(const file of [record.file,...(record.css??[])].filter(Boolean)){
      if(!/\.(?:js|css)$/.test(file))continue;
      assert.ok(byPath.has(file),'Manifest references a missing output: '+file);
      paths.add(file);
    }
    // Later dynamic imports are not part of this static dependency closure.
    for(const imported of record.imports??[])visit(imported);
  }
  for(const key of keys)visit(key);
  return paths;
}
const entries=Object.entries(manifest).filter(([,record])=>record.isEntry).map(([key])=>key).sort();
assert.ok(entries.length>0,'The Vite manifest has no entry');
const initialPaths=staticClosure(entries);
const projectWorkspaceSource='src/views/modules/projects/ProjectWorkspace.tsx';
const routingPaths=['src/main.tsx','src/views/modules/ModuleWorkspace.tsx'];
const routingSources=await Promise.all(routingPaths.map(path=>readFile(join(dirname(dist),path),'utf8')));
const staticImport=/^\s*import\s*\{\s*ProjectWorkspace\s*\}\s*from\s*['"]\.\/projects\/ProjectWorkspace['"]\s*;?\s*$/m.test(routingSources[1]);
const staticRender=/<ProjectWorkspace\b/.test(routingSources[1]);
const lazyImport=/\bimport\s*\(\s*['"]\.\/views\/modules\/projects\/ProjectWorkspace['"]\s*\)/.test(routingSources[0]);
assert.ok(staticImport||lazyImport,'ProjectWorkspace loading boundary is not recognized in the measured source');
assert.ok(!(staticImport&&lazyImport),'ProjectWorkspace has both eager and lazy imports; its deferred boundary needs review');
if(staticImport)assert.ok(staticRender,'A static ProjectWorkspace import must have source evidence of rendering');
const routeEntries=Object.entries(manifest).filter(([key,record])=>key===projectWorkspaceSource||record.src===projectWorkspaceSource);
assert.ok(routeEntries.length<=1,'Ambiguous ProjectWorkspace manifest entries');
if(lazyImport){
  assert.equal(routeEntries.length,1,'Lazy ProjectWorkspace source has no corresponding Vite manifest entry');
  assert.equal(routeEntries[0][1].isDynamicEntry,true,'ProjectWorkspace lazy boundary must be a dynamic manifest entry');
}
const projectWorkspaceKey=routeEntries[0]?.[0]??null;
const routePaths=projectWorkspaceKey===null?new Set():staticClosure([projectWorkspaceKey]);
if(staticImport)for(const path of routePaths)assert.ok(initialPaths.has(path),'Static ProjectWorkspace output is missing from the initial closure: '+path);
const projectWorkspacePaths=new Set([...initialPaths,...routePaths]);
const projectWorkspaceAdditionalPaths=new Set([...projectWorkspacePaths].filter(path=>!initialPaths.has(path)));
const sum=items=>items.reduce((total,file)=>({
  files:total.files+1,
  bytes:total.bytes+file.bytes,
  gzipBytes:total.gzipBytes+file.gzipBytes,
  brotliBytes:total.brotliBytes+file.brotliBytes
}),{files:0,bytes:0,gzipBytes:0,brotliBytes:0});
const group=items=>({
  javascript:sum(items.filter(file=>file.kind==='javascript')),
  css:sum(items.filter(file=>file.kind==='css')),
  combined:sum(items)
});
const initial=files.filter(file=>initialPaths.has(file.path));
const report={
  schemaVersion:1,
  sourceCommit,
  workflowRunId:process.env.GITHUB_RUN_ID??null,
  workflowRunAttempt:process.env.GITHUB_RUN_ATTEMPT??null,
  environment:{
    node:process.version,
    npm:execFileSync('npm',['--version'],{encoding:'utf8'}).trim(),
    platform:process.platform,
    arch:process.arch,
    runnerOS:process.env.RUNNER_OS??null,
    vite:lock.packages?.['node_modules/vite']?.version??null,
    buildCommand:'npm run build -- --manifest',
    viteApiBaseUrl:process.env.VITE_API_BASE_URL??null,
    viteUseLiveApi:process.env.VITE_USE_LIVE_API??null,
    viteBasePath:process.env.VITE_BASE_PATH??null
  },
  inputs:{packageJsonSha256:hash(packageText),packageLockSha256:hash(lockText),viteManifestSha256:hash(manifestText)},
  pilotDependencies:Object.fromEntries(['@astryxdesign/core','@astryxdesign/theme-neutral','@astryxdesign/cli','@stylexjs/stylex'].map(name=>[name,{
    declared:packageJson.dependencies?.[name]??packageJson.devDependencies?.[name]??null,
    resolved:lock.packages?.['node_modules/'+name]?.version??null
  }])),
  entries,
  all:group(files),
  initial:group(initial),
  initialFiles:[...initialPaths].sort(),
  projectWorkspace:group(files.filter(file=>projectWorkspacePaths.has(file.path))),
  projectWorkspaceAdditional:group(files.filter(file=>projectWorkspaceAdditionalPaths.has(file.path))),
  projectWorkspaceEvidence:{
    route:'/projects',
    source:projectWorkspaceSource,
    resolution:lazyImport?'dynamic-entry':'static-in-initial',
    manifestKey:projectWorkspaceKey,
    sourceChecks:{staticImport,staticRender,lazyImport},
    routingSources:routingPaths.map((path,index)=>({path,sha256:hash(routingSources[index])})),
    includedFiles:[...projectWorkspacePaths].sort(),
    additionalFiles:[...projectWorkspaceAdditionalPaths].sort(),
    followsDynamicImports:false
  },
  files,
  method:'All JS/CSS output and the union of entry files, static imports and associated CSS. Initial + ProjectWorkspace adds its exact manifest entry and static imports/CSS to the initial set without double counting shared files. Additional ProjectWorkspace is the difference from initial. Static source inclusion is checked when that route has no separate entry. Further dynamic imports, including interaction-loaded chunks, are excluded from these closures. Compression is summed per file: gzip level 9, Brotli quality 11. These are reproducible size estimates, not measured network transfer or performance.',
  requiresReview:true
};
await mkdir(dirname(reportPath),{recursive:true});
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
console.log('Bundle '+sourceCommit+': '+report.all.combined.bytes+' total JS/CSS bytes; '+report.initial.combined.gzipBytes+' initial gzip bytes; '+report.projectWorkspace.combined.gzipBytes+' initial + ProjectWorkspace gzip bytes; '+report.projectWorkspaceAdditional.combined.gzipBytes+' additional route gzip bytes.');
