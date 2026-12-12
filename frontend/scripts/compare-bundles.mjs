import assert from 'node:assert/strict';
import {appendFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';

const [baselineArg,candidateArg,reportArg,expectedBase,expectedCandidate]=process.argv.slice(2);
assert.ok(baselineArg&&candidateArg&&reportArg&&expectedBase&&expectedCandidate,'Usage: node scripts/compare-bundles.mjs <baseline.json> <candidate.json> <report.json> <base-sha> <candidate-sha>');
assert.match(expectedBase,/^[0-9a-f]{40}$/);
assert.match(expectedCandidate,/^[0-9a-f]{40}$/);
const baseline=JSON.parse(await readFile(baselineArg,'utf8'));
const candidate=JSON.parse(await readFile(candidateArg,'utf8'));
for(const report of [baseline,candidate]){
  assert.equal(report.schemaVersion,1,'Unsupported bundle evidence schema');
  assert.equal(report.projectWorkspaceEvidence?.route,'/projects','Missing ProjectWorkspace route evidence');
  assert.equal(report.projectWorkspaceEvidence?.source,'src/views/modules/projects/ProjectWorkspace.tsx','Wrong ProjectWorkspace source');
  assert.ok(['dynamic-entry','static-in-initial'].includes(report.projectWorkspaceEvidence.resolution),'Unknown ProjectWorkspace resolution');
  assert.equal(report.projectWorkspaceEvidence.followsDynamicImports,false,'Route cost must exclude further dynamic imports');
}
assert.equal(baseline.sourceCommit,expectedBase,'Wrong bundle baseline commit');
assert.equal(candidate.sourceCommit,expectedCandidate,'Wrong bundle candidate commit');
assert.deepEqual(candidate.environment,baseline.environment,'Bundle builds must use the same environment and toolchain');
const sortedUnique=paths=>[...new Set(paths)].sort();
function validateCalendarEvidence(report){
  const evidence=report.calendarPopupEvidence;
  assert.equal(evidence?.source,'src/components/astryx/PmoCalendarPopover.tsx','Missing Calendar popup source evidence');
  assert.equal(evidence.facadeSource,'src/components/SmartDatePicker.tsx','Wrong Calendar facade source');
  assert.ok(['dynamic-entry','legacy-in-facade'].includes(evidence.resolution),'Unknown Calendar popup resolution');
  assert.equal(evidence.followsDynamicImports,false,'Calendar popup cost must exclude further dynamic imports');
  assert.ok(Array.isArray(evidence.sources),'Missing Calendar source hashes');
  for(const source of evidence.sources)assert.match(source.sha256,/^[0-9a-f]{64}$/,'Invalid Calendar source hash');
  assert.deepEqual(evidence.sources.map(source=>source.path).sort(),
    (evidence.resolution==='dynamic-entry'?[evidence.facadeSource,evidence.source]:[evidence.facadeSource]).sort(),
    'Calendar source hashes must cover the measured implementation');
  const checks=evidence.sourceChecks;
  assert.equal(checks?.staticImport,false,'Calendar popup has an unreviewed static facade import');
  if(evidence.resolution==='dynamic-entry'){
    if(checks.lazyBinding){
      assert.equal(checks.reactLazyImport,true,'Historical Calendar loader must use React lazy');
      assert.notEqual(checks.cachedImportBinding,true,'Calendar must not mix deferred loader owners');
    }else{
      for(const name of ['cachedImportBinding','openLoadEffect','cachedRenderBinding']){
        assert.equal(checks[name],true,'Missing cached Calendar source proof: '+name);
      }
      assert.equal(checks.reactLazyImport,false,'Cached Calendar must not also import React lazy');
      assert.equal(checks.loaderInvocationCount,2,'Calendar loader has one declaration and one open-effect invocation');
    }
    for(const name of ['componentRender','hasDynamicImport','publicCalendarImport','publicCalendarRender']){
      assert.equal(checks[name],true,'Missing Calendar source proof: '+name);
    }
    assert.equal(checks.lazyImportCount,1,'Calendar popup must have one verified lazy import');
    assert.equal(checks.legacyInlineGrid,false,'Calendar facade mixes inline and lazy implementations');
    assert.ok(typeof evidence.manifestKey==='string'&&evidence.manifestKey.length>0,'Missing Calendar dynamic manifest key');
  }else{
    assert.equal(checks.legacyInlineGrid,true,'Missing legacy inline Calendar evidence');
    assert.equal(checks.hasDynamicImport,false,'Legacy Calendar has an unreviewed dynamic boundary');
    assert.equal(checks.lazyBinding,false,'Legacy Calendar unexpectedly has a lazy binding');
    assert.notEqual(checks.cachedImportBinding,true,'Legacy Calendar unexpectedly has a cached import binding');
    assert.equal(checks.lazyImportCount,0,'Legacy Calendar unexpectedly imports a popup');
    assert.equal(checks.componentRender,false,'Legacy Calendar unexpectedly renders a popup');
    assert.equal(evidence.manifestKey,null,'Legacy Calendar must have no popup manifest entry');
    assert.deepEqual(evidence.additionalFiles,[],'Legacy Calendar must add no separate popup closure');
    assert.deepEqual(evidence.additionalAfterProjectWorkspaceFiles,[],'Legacy Calendar must add no popup after Projects');
  }
  for(const name of ['includedFiles','additionalFiles','withProjectWorkspaceFiles','additionalAfterProjectWorkspaceFiles']){
    assert.ok(Array.isArray(evidence[name]),'Missing Calendar file set: '+name);
    assert.deepEqual(evidence[name],sortedUnique(evidence[name]),'Calendar file set must be sorted and deduplicated: '+name);
  }
  const initial=new Set(report.initialFiles),projects=new Set(report.projectWorkspaceEvidence.includedFiles);
  assert.deepEqual(evidence.includedFiles,sortedUnique([...initial,...evidence.additionalFiles]),'Calendar closure must include initial files exactly once');
  assert.deepEqual(evidence.additionalFiles,evidence.includedFiles.filter(path=>!initial.has(path)),'Incorrect additional Calendar file set');
  assert.deepEqual(evidence.withProjectWorkspaceFiles,sortedUnique([...projects,...evidence.includedFiles]),'Combined Projects and Calendar closure must be a deduplicated union');
  assert.deepEqual(evidence.additionalAfterProjectWorkspaceFiles,evidence.withProjectWorkspaceFiles.filter(path=>!projects.has(path)),'Incorrect additional Calendar file set after Projects');
  const outputByPath=new Map(report.files.map(file=>[file.path,file]));
  for(const [scope,paths] of [
    ['calendarPopup',evidence.includedFiles],
    ['calendarPopupAdditional',evidence.additionalFiles],
    ['projectWorkspaceWithCalendarPopup',evidence.withProjectWorkspaceFiles],
    ['calendarPopupAfterProjectWorkspaceAdditional',evidence.additionalAfterProjectWorkspaceFiles]
  ]){
    const files=paths.map(path=>{
      assert.ok(outputByPath.has(path),'Calendar closure references missing output: '+path);
      return outputByPath.get(path);
    });
    for(const kind of ['javascript','css','combined']){
      const selected=kind==='combined'?files:files.filter(file=>file.kind===kind);
      const totals={files:selected.length,bytes:0,gzipBytes:0,brotliBytes:0};
      for(const file of selected)for(const metric of ['bytes','gzipBytes','brotliBytes']){
        assert.ok(Number.isSafeInteger(file[metric])&&file[metric]>=0,'Invalid output size '+file.path+'/'+metric);
        totals[metric]+=file[metric];
      }
      assert.deepEqual(report[scope]?.[kind],totals,'Calendar totals do not match their exact output files: '+scope+'/'+kind);
    }
  }
}
for(const report of [baseline,candidate])validateCalendarEvidence(report);
assert.equal(candidate.calendarPopupEvidence.resolution,'dynamic-entry','The calendar candidate must retain its verified lazy popup boundary');
const dimensions=[
  ['All JavaScript','all','javascript'],
  ['All CSS','all','css'],
  ['Initial JavaScript','initial','javascript'],
  ['Initial CSS','initial','css'],
  ['Initial combined','initial','combined'],
  ['Initial + ProjectWorkspace JavaScript','projectWorkspace','javascript'],
  ['Initial + ProjectWorkspace CSS','projectWorkspace','css'],
  ['Initial + ProjectWorkspace combined','projectWorkspace','combined'],
  ['Additional ProjectWorkspace JavaScript','projectWorkspaceAdditional','javascript'],
  ['Additional ProjectWorkspace CSS','projectWorkspaceAdditional','css'],
  ['Additional ProjectWorkspace combined','projectWorkspaceAdditional','combined'],
  ['Initial + Calendar popup JavaScript','calendarPopup','javascript'],
  ['Initial + Calendar popup CSS','calendarPopup','css'],
  ['Initial + Calendar popup combined','calendarPopup','combined'],
  ['Additional Calendar popup JavaScript','calendarPopupAdditional','javascript'],
  ['Additional Calendar popup CSS','calendarPopupAdditional','css'],
  ['Additional Calendar popup combined','calendarPopupAdditional','combined'],
  ['Initial + ProjectWorkspace + Calendar popup JavaScript','projectWorkspaceWithCalendarPopup','javascript'],
  ['Initial + ProjectWorkspace + Calendar popup CSS','projectWorkspaceWithCalendarPopup','css'],
  ['Initial + ProjectWorkspace + Calendar popup combined','projectWorkspaceWithCalendarPopup','combined'],
  ['Additional Calendar popup after ProjectWorkspace JavaScript','calendarPopupAfterProjectWorkspaceAdditional','javascript'],
  ['Additional Calendar popup after ProjectWorkspace CSS','calendarPopupAfterProjectWorkspaceAdditional','css'],
  ['Additional Calendar popup after ProjectWorkspace combined','calendarPopupAfterProjectWorkspaceAdditional','combined']
];
const comparison=dimensions.map(([label,scope,kind])=>{
  const before=baseline[scope][kind],after=candidate[scope][kind];
  for(const value of [before,after])for(const metric of ['bytes','gzipBytes','brotliBytes']){
    assert.ok(Number.isSafeInteger(value[metric])&&value[metric]>=0,'Invalid bundle size '+label+'/'+metric);
  }
  return {label,baseline:before,candidate:after,delta:Object.fromEntries(['bytes','gzipBytes','brotliBytes'].map(metric=>[metric,{
    bytes:after[metric]-before[metric],
    percent:before[metric]===0?null:Math.round((after[metric]-before[metric])/before[metric]*10000)/100
  }]))};
});
const report={
  schemaVersion:1,
  baselineCommit:expectedBase,
  candidateCommit:expectedCandidate,
  environment:candidate.environment,
  comparison,
  baseline,
  candidate,
  requiresReview:true,
  budget:null,
  note:'No passing size budget is invented for this pilot. Review all output, initial, initial + ProjectWorkspace, initial + Calendar popup, and their deduplicated combined cost together. Additional popup bytes are reported relative to both initial and initial + ProjectWorkspace, so shared dependencies are not counted twice. Source-verified legacy inline calendars have no additional popup closure. Other dynamic imports remain outside these static closures and in all-output totals. These JS/CSS estimates exclude other asset types and are not measured network transfer or runtime performance. Review the sizes with functional and visual results before deciding whether to adopt Astryx.'
};
const reportPath=resolve(reportArg);
assert.ok(reportPath.endsWith('.json'),'Bundle comparison output must be JSON');
await mkdir(dirname(reportPath),{recursive:true});
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
const kib=bytes=>(bytes/1024).toFixed(2);
const sizes=value=>[value.bytes,value.gzipBytes,value.brotliBytes].map(kib).join(' / ');
const delta=value=>(value.bytes>=0?'+':'')+kib(value.bytes)+' KiB'+(value.percent===null?'':' ('+(value.percent>=0?'+':'')+value.percent+'%)');
const markdown=[
  '## Astryx pilot bundle comparison',
  '',
  '- Baseline: '+expectedBase,
  '- Candidate: '+expectedCandidate,
  '- Environment: Node '+candidate.environment.node+', npm '+candidate.environment.npm+', Vite '+candidate.environment.vite+', '+candidate.environment.platform+'/'+candidate.environment.arch,
  '- Values are raw / gzip / Brotli KiB. Initial totals include static entry dependencies and CSS.',
  '- Initial + ProjectWorkspace is the deduplicated union of initial files and the route entry, its static imports and associated CSS. Additional ProjectWorkspace is the difference from initial.',
  '- Route resolution: baseline '+baseline.projectWorkspaceEvidence.resolution+'; candidate '+candidate.projectWorkspaceEvidence.resolution+'.',
  '- Initial + Calendar popup adds the exact PmoCalendarPopover entry, static imports and CSS. Additional Calendar popup is the difference from initial.',
  '- Initial + ProjectWorkspace + Calendar popup is their deduplicated union. Additional Calendar popup after ProjectWorkspace is the difference from initial + ProjectWorkspace.',
  '- Calendar resolution: baseline '+baseline.calendarPopupEvidence.resolution+'; candidate '+candidate.calendarPopupEvidence.resolution+'. The verified legacy inline facade adds no separate popup closure.',
  '- Exact source hashes, manifest keys and included/additional file lists are in the JSON evidence. Further dynamic imports are not traversed and remain in all-output totals. Only JS/CSS is measured; images, fonts and other assets are excluded.',
  '- Compression is summed per emitted file (gzip level 9, Brotli quality 11); these estimates are not measured network transfer or runtime performance.',
  '- Measured evidence requires review; no pass/fail size budget has been assumed.',
  '',
  '| Scope | Baseline KiB | Candidate KiB | Raw change | Gzip change | Brotli change |',
  '|---|---:|---:|---:|---:|---:|',
  ...comparison.map(row=>'| '+row.label+' | '+sizes(row.baseline)+' | '+sizes(row.candidate)+' | '+delta(row.delta.bytes)+' | '+delta(row.delta.gzipBytes)+' | '+delta(row.delta.brotliBytes)+' |'),
  ''
].join('\n');
await writeFile(reportPath.replace(/\.json$/,'.md'),markdown);
if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,markdown+'\n');
console.log(markdown);
