import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { inventory } from './capture-inventory.mjs';

const engines=['chromium','firefox','webkit'];
const unchanged=[
  'ui-route-projects-light-1440.png',
  'firefox-design-system-light-blue.png',
  'route-compliance/webkit-public-login-light.png',
  'webkit-ui-route-projects-unmapped-workspace-view-info-light-1440.png'
];
async function fixture(t,{browsers=engines,ambiguous=false,unresolved=false}={}){
  const root=await mkdtemp(join(tmpdir(),'pmo-capture-inventory-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  for(const browser of browsers){
    const prefix=browser==='chromium'?'':browser+'-',evidence=[];
    for(let i=0;i<(ambiguous?2:1);i++){
      const id=randomUUID(),route='/projects/'+id+'/workspace?view=backlog';
      for(const theme of ['light','dark'])for(const width of [1440,390]){
        evidence.push({route,theme,accent:'blue',width,heading:unresolved?'Project workspace':'Planning fixture'});
        await writeFile(join(root,prefix+'ui-route-projects-'+id+'-workspace-view-backlog-'+theme+'-'+width+'.png'),'inventory fixture');
      }
    }
    await writeFile(join(root,prefix+'ui-route-audit.json'),JSON.stringify({browser,evidence,failures:[]}));
  }
  await mkdir(join(root,'route-compliance'));
  for(const name of unchanged)await writeFile(join(root,name),'inventory fixture');
  return root;
}

test('normalizes independent UUID sets in all three engine manifests without merging engine identities',async t=>{
  const first=await inventory(await fixture(t)),second=await inventory(await fixture(t));
  assert.deepEqual([...first.keys()].sort(),[...second.keys()].sort());
  assert.equal(first.size,12+unchanged.length);
  for(const browser of engines){
    const prefix=browser==='chromium'?'':browser+'-';
    for(const theme of ['light','dark'])for(const width of [1440,390]){
      const key=prefix+'ui-route-projects-fixture-Planning-fixture-workspace-view-backlog-'+theme+'-'+width+'.png';
      assert.ok(first.has(key),'Missing canonical capture for '+browser);
      assert.ok(second.has(key),'Missing canonical capture in the independent run for '+browser);
      assert.notEqual(first.get(key),second.get(key),'Independent UUID filenames must resolve to the same identity');
    }
  }
  for(const name of unchanged){
    assert.equal(first.get(name),name,'Unmapped and non-project captures keep their exact names');
    assert.equal(second.get(name),name);
  }
});

test('accepts a legacy Chromium-only manifest without inventing Firefox or WebKit project identities',async t=>{
  const captures=await inventory(await fixture(t,{browsers:['chromium']}));
  assert.equal(captures.size,4+unchanged.length);
  const canonicalProjectKeys=[...captures.keys()].filter(name=>name.includes('fixture-Planning-fixture'));
  assert.equal(canonicalProjectKeys.length,4,'Legacy Chromium manifest must yield exactly four canonical project captures');
  assert.ok(canonicalProjectKeys.every(name=>name.startsWith('ui-route-')));
});

test('rejects two projects with ambiguous canonical identities within one engine',async t=>{
  const root=await fixture(t,{browsers:['firefox'],ambiguous:true});
  await assert.rejects(inventory(root),/Ambiguous screenshot identity firefox-ui-route-/);
});

test('rejects unresolved generic project headings instead of guessing a capture identity',async t=>{
  const root=await fixture(t,{browsers:['webkit'],unresolved:true});
  await assert.rejects(inventory(root),/Unresolved project heading/);
});

test('does not invent a missing snapshot from its manifest entry',async t=>{
  const root=await fixture(t,{browsers:['chromium']});
  const before=await inventory(root);
  const key='ui-route-projects-fixture-Planning-fixture-workspace-view-backlog-light-1440.png';
  await rm(join(root,before.get(key)));
  const after=await inventory(root);
  assert.deepEqual([...before.keys()].filter(name=>!after.has(name)),[key]);
});
