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
// The popup is an explicit interaction boundary, not part of the route closure.
const calendarFacadeSource='src/components/SmartDatePicker.tsx';
const calendarPopupSource='src/components/astryx/PmoCalendarPopover.tsx';
const calendarFacadeText=await readFile(join(dirname(dist),calendarFacadeSource),'utf8');
// Erased TypeScript imports prove types, not eager runtime dependencies.
const calendarFacadeRuntimeText=calendarFacadeText.replace(/\bimport\s+type\b[\s\S]*?\bfrom\s*['"][^'"]+['"];?/g,'');
const calendarSourceChecks={
  reactLazyImport:/^\s*import\s*\{[^}]*\blazy\b[^}]*\}\s*from\s*['"]react['"]\s*;?\s*$/m.test(calendarFacadeRuntimeText),
  lazyBinding:/^\s*const\s+PmoCalendarPopover\s*=\s*lazy\s*\(\s*\(\s*\)\s*=>\s*import\s*\(\s*['"]\.\/astryx\/PmoCalendarPopover['"]\s*\)\s*\)\s*;?\s*$/m.test(calendarFacadeRuntimeText),
  cachedImportBinding:/\bfunction\s+loadCalendar\s*\(\s*\)\s*\{\s*return\s+calendarImport\s*\?\?=\s*import\s*\(\s*['"]\.\/astryx\/PmoCalendarPopover['"]\s*\)\.then\s*\(/.test(calendarFacadeRuntimeText),
  openLoadEffect:/\buseEffect\s*\(\s*\(\s*\)\s*=>\s*\{\s*if\s*\(!open\s*\|\|\s*disabled\s*\|\|\s*calendar\.status\s*!==\s*'loading'\)\s*return;\s*let\s+cancelled\s*=\s*false;\s*loadCalendar\s*\(\s*\)\.then\s*\(/.test(calendarFacadeRuntimeText),
  cachedRenderBinding:/\bconst\s+PmoCalendarPopover\s*=\s*calendar\.status\s*===\s*'loaded'\s*\?\s*calendar\.Component\s*:\s*null/.test(calendarFacadeRuntimeText),
  loaderInvocationCount:[...calendarFacadeRuntimeText.matchAll(/\bloadCalendar\s*\(/g)].length,
  lazyImportCount:[...calendarFacadeRuntimeText.matchAll(/\bimport\s*\(\s*['"]\.\/astryx\/PmoCalendarPopover['"]\s*\)/g)].length,
  staticImport:/^\s*import(?:\s+[\w$*,{}\s]+\s+from)?\s*['"]\.\/astryx\/PmoCalendarPopover['"]/m.test(calendarFacadeRuntimeText),
  componentRender:/<PmoCalendarPopover\b/.test(calendarFacadeRuntimeText),
  legacyInlineGrid:/\bfunction\s+calendarCells\s*\(/.test(calendarFacadeRuntimeText)&&/\bclassName\s*=\s*['"]calendar-grid['"]/.test(calendarFacadeRuntimeText),
  hasDynamicImport:/\bimport\s*\(/.test(calendarFacadeRuntimeText)
};
const calendarPopupIsLazy=calendarSourceChecks.lazyBinding||calendarSourceChecks.cachedImportBinding;
const calendarEntries=Object.entries(manifest).filter(([key,record])=>key===calendarPopupSource||record.src===calendarPopupSource);
assert.ok(calendarEntries.length<=1,'Ambiguous PmoCalendarPopover manifest entries');
const calendarSources=[{path:calendarFacadeSource,sha256:hash(calendarFacadeText)}];
if(calendarPopupIsLazy){
  assert.notEqual(calendarSourceChecks.lazyBinding,calendarSourceChecks.cachedImportBinding,'Calendar must use one recognized deferred loader');
  if(calendarSourceChecks.lazyBinding){
    // Retain exact historical-source recognition for base/main comparisons.
    assert.equal(calendarSourceChecks.reactLazyImport,true,'The historical Calendar binding must use React lazy');
  }else{
    assert.equal(calendarSourceChecks.reactLazyImport,false,'Explicit Calendar loading must not also import React lazy');
    assert.equal(calendarSourceChecks.openLoadEffect,true,'Cached Calendar import must start only in its open enabled effect');
    assert.equal(calendarSourceChecks.cachedRenderBinding,true,'Cached Calendar loader must render only its resolved component');
    assert.equal(calendarSourceChecks.loaderInvocationCount,2,'Calendar loader has one declaration and one open-effect invocation');
  }
  assert.equal(calendarSourceChecks.lazyImportCount,1,'The Calendar popup must have one exact lazy import');
  assert.equal(calendarSourceChecks.staticImport,false,'The Calendar popup also has a static facade import; review its deferred boundary');
  assert.equal(calendarSourceChecks.componentRender,true,'The Calendar popup lazy import must have source evidence of rendering');
  assert.equal(calendarSourceChecks.legacyInlineGrid,false,'Both inline and lazy Calendar implementations are present');
  assert.equal(calendarEntries.length,1,'Lazy PmoCalendarPopover source has no corresponding Vite manifest entry');
  assert.equal(calendarEntries[0][1].isDynamicEntry,true,'PmoCalendarPopover must be a dynamic manifest entry');
  assert.ok(typeof calendarEntries[0][1].file==='string'&&calendarEntries[0][1].file.endsWith('.js'),'The Calendar popup manifest entry has no JavaScript output');
  assert.ok(!initialPaths.has(calendarEntries[0][1].file),'The Calendar popup dynamic entry is already in the initial closure');
  const popupText=await readFile(join(dirname(dist),calendarPopupSource),'utf8');
  calendarSourceChecks.publicCalendarImport=/^\s*import\s*\{[^}]*\bCalendar\b[^}]*\}\s*from\s*['"]@astryxdesign\/core\/Calendar['"]\s*;?\s*$/m.test(popupText);
  calendarSourceChecks.publicCalendarRender=/<Calendar\b/.test(popupText);
  assert.equal(calendarSourceChecks.publicCalendarImport,true,'The popup must import the public Astryx Calendar');
  assert.equal(calendarSourceChecks.publicCalendarRender,true,'The popup must render the public Astryx Calendar');
  calendarSources.push({path:calendarPopupSource,sha256:hash(popupText)});
}else{
  // The exact base renders its calendar inside the facade. Missing or changed
  // source must fail rather than silently treating an unknown boundary as zero.
  assert.equal(calendarSourceChecks.legacyInlineGrid,true,'Calendar loading boundary is not recognized in the measured facade');
  assert.equal(calendarSourceChecks.hasDynamicImport,false,'An unrecognized interaction import is present in the legacy Calendar facade');
  assert.equal(calendarSourceChecks.staticImport,false,'An unrecognized static Calendar popup import is present');
  assert.equal(calendarSourceChecks.componentRender,false,'Calendar popup rendering has no verified lazy binding');
  assert.equal(calendarEntries.length,0,'Legacy Calendar facade unexpectedly has a separate popup manifest entry');
}
const calendarPopupKey=calendarEntries[0]?.[0]??null;
const calendarPopupClosure=calendarPopupKey===null?new Set():staticClosure([calendarPopupKey]);
const calendarPopupPaths=new Set([...initialPaths,...calendarPopupClosure]);
const calendarPopupAdditionalPaths=new Set([...calendarPopupPaths].filter(path=>!initialPaths.has(path)));
const projectWorkspaceWithCalendarPopupPaths=new Set([...projectWorkspacePaths,...calendarPopupPaths]);
const calendarPopupAfterProjectWorkspaceAdditionalPaths=new Set([...projectWorkspaceWithCalendarPopupPaths].filter(path=>!projectWorkspacePaths.has(path)));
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
  calendarPopup:group(files.filter(file=>calendarPopupPaths.has(file.path))),
  calendarPopupAdditional:group(files.filter(file=>calendarPopupAdditionalPaths.has(file.path))),
  projectWorkspaceWithCalendarPopup:group(files.filter(file=>projectWorkspaceWithCalendarPopupPaths.has(file.path))),
  calendarPopupAfterProjectWorkspaceAdditional:group(files.filter(file=>calendarPopupAfterProjectWorkspaceAdditionalPaths.has(file.path))),
  calendarPopupEvidence:{
    source:calendarPopupSource,
    facadeSource:calendarFacadeSource,
    resolution:calendarPopupIsLazy?'dynamic-entry':'legacy-in-facade',
    manifestKey:calendarPopupKey,
    sourceChecks:calendarSourceChecks,
    sources:calendarSources,
    includedFiles:[...calendarPopupPaths].sort(),
    additionalFiles:[...calendarPopupAdditionalPaths].sort(),
    withProjectWorkspaceFiles:[...projectWorkspaceWithCalendarPopupPaths].sort(),
    additionalAfterProjectWorkspaceFiles:[...calendarPopupAfterProjectWorkspaceAdditionalPaths].sort(),
    followsDynamicImports:false
  },
  files,
  method:'JS/CSS only. All output includes every emitted JS/CSS file. Initial is the union of entry files, static imports and associated CSS. Initial + ProjectWorkspace adds its exact manifest entry and static imports/CSS; additional ProjectWorkspace is the difference from initial. Initial + Calendar popup independently adds the exact PmoCalendarPopover dynamic entry and its static imports/CSS; additional Calendar popup is the difference from initial. Initial + ProjectWorkspace + Calendar popup is their deduplicated union, and additional Calendar popup after ProjectWorkspace is the difference from initial + ProjectWorkspace. Source checks and hashes prove each measured boundary. The legacy inline Calendar facade has no separate popup closure. Further dynamic imports are not traversed. Files shared by any measured closure are counted once; images, fonts and other non-JS/CSS assets are excluded. Compression is summed per file: gzip level 9, Brotli quality 11. These are reproducible size estimates, not measured network transfer or performance.',
  requiresReview:true
};
await mkdir(dirname(reportPath),{recursive:true});
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
console.log('Bundle '+sourceCommit+': '+report.all.combined.bytes+' total JS/CSS bytes; '+report.initial.combined.gzipBytes+' initial gzip bytes; '+report.projectWorkspace.combined.gzipBytes+' initial + ProjectWorkspace gzip bytes; '+report.projectWorkspaceAdditional.combined.gzipBytes+' additional route gzip bytes; '+report.calendarPopup.combined.gzipBytes+' initial + Calendar popup gzip bytes; '+report.calendarPopupAdditional.combined.gzipBytes+' additional popup gzip bytes; '+report.projectWorkspaceWithCalendarPopup.combined.gzipBytes+' initial + ProjectWorkspace + Calendar popup gzip bytes; '+report.calendarPopupAfterProjectWorkspaceAdditional.combined.gzipBytes+' additional popup after ProjectWorkspace gzip bytes.');
