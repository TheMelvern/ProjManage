import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const [directory,baseSha,headSha]=process.argv.slice(2);
assert.ok(directory);for(const sha of [baseSha,headSha])assert.match(sha||'',/^[a-f0-9]{40}$/);
const [baseline,candidate]=await Promise.all(['baseline','pilot'].map(mode=>readFile(directory+'/'+mode+'-chromium.json','utf8').then(JSON.parse)));
for(const [report,mode,sha] of [[baseline,'baseline',baseSha],[candidate,'pilot',headSha]]){
  assert.equal(report.schemaVersion,1);assert.equal(report.browser,'chromium');assert.equal(report.mode,mode);assert.equal(report.appCommit,sha);
  assert.equal(report.samples.length,18,'Three samples of six scenarios are required');assert.deepEqual(report.errors,[]);
}
assert.deepEqual(candidate.environment,baseline.environment,'Runtime environments differ');
assert.equal(candidate.browserVersion,baseline.browserVersion);
assert.equal(candidate.workflowRunId,baseline.workflowRunId,'Compare builds in the same CI run');
assert.equal(candidate.fixtureFingerprint,baseline.fixtureFingerprint,'Different approved data fixture');
const scenarios=['cold-workplace','cold-projects','calendar-before-projects','calendar-after-projects','calendar-before-projects-reopen','calendar-after-projects-reopen'];
const metrics=['readyMs','inputPaintMs','firstContentfulPaintMs','largestContentfulPaintMs','clsMaxSession','longTaskCount','longTaskTotalMs','longestTaskMs','firstInputDelayMs','assetRequests','assetTransferBytes','assetEncodedBytes','assetDecodedBytes'];
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
const rows=[],failures=[];
for(const scenario of scenarios){
  const groups=[baseline,candidate].map(report=>report.samples.filter(row=>row.scenario===scenario));
  for(const group of groups){
    assert.deepEqual(group.map(row=>row.sample).sort(),[1,2,3],scenario+' sample identity');
    if(scenario==='calendar-after-projects')assert.ok(group.every(row=>row.sameDocument===true),'Calendar after Projects must reuse the same loaded document');
  }
  const row={scenario,metrics:{}};
  for(const key of metrics){
    const values=groups.map(group=>group.map(sample=>sample[key]));
    if(values.every(group=>group.every(value=>value==null)))continue;
    for(const group of values)assert.ok(group.every(value=>typeof value==='number'&&Number.isFinite(value)&&value>=0),scenario+' '+key+' metric is incomplete');
    const [before,after]=values.map(median);
    row.metrics[key]={baselineMedian:before,candidateMedian:after,delta:after-before,ratio:before?after/before:null};
  }
  // Deliberately broad engineering smoke ceilings catch pathological blocking,
  // not an asserted user-experience SLA. Full measurements remain reviewable.
  for(const [key,ceiling] of [['readyMs',5000],['inputPaintMs',1500],['firstInputDelayMs',200],['longestTaskMs',1000]]){
    if(row.metrics[key]?.candidateMedian>ceiling)failures.push({scenario,metric:key,rule:'engineering-smoke-ceiling',actual:row.metrics[key].candidateMedian,ceiling});
  }
  // Allow expected small additional lazy-load cost; fail large regressions.
  for(const [key,minDelta] of [['readyMs',500],['inputPaintMs',250],['firstInputDelayMs',100]]){
    const value=row.metrics[key];
    if(value&&value.delta>minDelta&&value.candidateMedian>value.baselineMedian*3)failures.push({scenario,metric:key,rule:'large-relative-regression',...value});
  }
  const cls=row.metrics.clsMaxSession;
  if(scenario.startsWith('cold-')&&cls&&cls.candidateMedian>0.1&&cls.delta>0.02)failures.push({scenario,metric:'clsMaxSession',rule:'visible-layout-instability',...cls});
  rows.push(row);
}
const result={schemaVersion:1,baseSha,headSha,workflowRunId:candidate.workflowRunId,browser:'chromium',browserVersion:candidate.browserVersion,environment:candidate.environment,
  engineeringSmokeCeilings:{routeReadyMs:5000,inputPaintMs:1500,firstInputDelayMs:200,longestTaskMs:1000},
  interpretation:'Three-sample medians on unthrottled loopback CI. Ceilings detect pathological blocking and are not device or production service guarantees. Relative flags require more than 3x baseline plus a material absolute increase. Bundle bytes and runtime are distinct evidence.',
  rows,failures};
await mkdir(directory,{recursive:true});
await writeFile(directory+'/comparison.json',JSON.stringify(result,null,2));
console.log('PMO_RUNTIME_COMPARISON '+JSON.stringify(result));
assert.equal(failures.length,0,'Runtime regressions require remediation: '+JSON.stringify(failures));
