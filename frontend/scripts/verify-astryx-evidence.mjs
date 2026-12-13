import assert from 'node:assert/strict';
import {access,readFile,writeFile} from 'node:fs/promises';
import {basename,join,resolve} from 'node:path';

const [rootArg,baselineCommit,candidateCommit]=process.argv.slice(2);
assert.ok(rootArg&&baselineCommit&&candidateCommit,'Usage: node scripts/verify-astryx-evidence.mjs <evidence-dir> <base-sha> <candidate-sha>');
for(const sha of [baselineCommit,candidateCommit])assert.match(sha,/^[0-9a-f]{40}$/);
const root=resolve(rootArg),browsers=['chromium','firefox','webkit'];
const themes=['light','dark'],accents=['blue','graphite','purple','teal','green','rose'];
const expectedCases=themes.flatMap(theme=>accents.map(accent=>theme+'/'+accent+'/1440'))
  .concat([768,390,320].flatMap(width=>themes.map(theme=>theme+'/blue/'+width))).sort();
const sharedChecks=['live-fixture','appearance-matrix','runtime-errors'];
const pilotChecks=['directory-controls','dialog-keyboard','permission-boundaries','loading-error-empty','submit-error-recovery','duplicate-submit','maker-checker','approved-persistence','system-theme','forced-colors'];
const verified=[];
for(const mode of ['baseline','pilot'])for(const browser of browsers){
  const dir=join(root,mode);
  const report=JSON.parse(await readFile(join(dir,'report-'+browser+'.json'),'utf8'));
  const label=mode+'/'+browser;
  assert.equal(report.schemaVersion,1,label+' report schema');
  assert.equal(report.browser,browser,label+' browser attribution');
  assert.equal(report.mode,mode,label+' mode attribution');
  assert.equal(report.appCommit,mode==='baseline'?baselineCommit:candidateCommit,label+' source commit');
  assert.equal(report.route,'/projects',label+' route');
  assert.equal(report.fixture?.projectCount,12,label+' fixture project count');
  assert.equal(report.editPresentation,mode==='baseline'?'inline':'dialog',label+' edit presentation');
  assert.deepEqual(report.findings,[],label+' findings');
  assert.ok(Array.isArray(report.checks),label+' missing checks');
  const checkIds=report.checks.map(check=>{
    assert.equal(check.passed,true,label+' failed check '+check.id);
    assert.equal(typeof check.id,'string',label+' check ID');
    return check.id;
  });
  assert.equal(new Set(checkIds).size,checkIds.length,label+' duplicated check ID');
  for(const required of [...sharedChecks,...(mode==='pilot'?pilotChecks:[])])assert.ok(checkIds.includes(required),label+' missing required check '+required);
  assert.ok(Array.isArray(report.captures),label+' missing captures');
  assert.equal(new Set(report.captures).size,report.captures.length,label+' duplicated capture');
  assert.ok(report.captures.length>=36,label+' incomplete screenshot matrix');
  for(const file of report.captures){
    assert.equal(typeof file,'string',label+' capture filename');
    assert.equal(basename(file),file,label+' capture must be a relative basename');
    assert.ok(!file.includes('\\')&&file.startsWith(browser+'-')&&file.endsWith('.png'),label+' wrong-engine or invalid capture '+file);
    await access(join(dir,file));
  }
  assert.ok(Array.isArray(report.appearance),label+' missing appearance matrix');
  assert.equal(report.appearance.length,18,label+' appearance case count');
  const views=new Set();
  const cases=report.appearance.map(row=>{
    assert.deepEqual(Object.keys(row.views??{}).sort(),['directory','edit'],label+' incomplete views');
    for(const file of Object.values(row.views)){
      assert.ok(report.captures.includes(file),label+' unreported view capture '+file);
      assert.ok(!views.has(file),label+' appearance cases share a capture '+file);
      views.add(file);
    }
    return row.theme+'/'+row.accent+'/'+row.width;
  });
  assert.deepEqual(cases.sort(),expectedCases,label+' missing or duplicated appearance combination');
  assert.equal(views.size,36,label+' missing distinct directory/edit captures');
  verified.push({mode,browser,appCommit:report.appCommit,appearanceCases:report.appearance.length,captures:report.captures.length,checkIds});
  console.log(label+': '+report.appearance.length+' cases, '+report.captures.length+' captures, '+checkIds.length+' checks verified.');
}
await writeFile(join(root,'evidence-verification.json'),JSON.stringify({
  schemaVersion:1,baselineCommit,candidateCommit,reports:verified,requiresVisualReview:true,
  note:'Source, engine, fixture, required checks and capture completeness verified. Intentional layout changes still require before/after visual inspection.'
},null,2)+'\n');
