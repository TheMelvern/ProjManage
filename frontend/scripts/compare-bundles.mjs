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
  ['Additional ProjectWorkspace combined','projectWorkspaceAdditional','combined']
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
  note:'No passing size budget is invented for this pilot. Review total, initial and initial + ProjectWorkspace costs together. Deferred route bytes remain part of the adoption cost; further interaction-loaded dynamic imports are excluded from the route closure and remain in total output. Review the measured increases with the functional and visual results before deciding whether to adopt Astryx.'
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
  '- Route resolution: baseline '+baseline.projectWorkspaceEvidence.resolution+'; candidate '+candidate.projectWorkspaceEvidence.resolution+'. Further dynamic imports, including interaction-loaded chunks, are excluded from both closures and retained in all-output totals.',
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
