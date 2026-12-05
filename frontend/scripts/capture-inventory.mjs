import assert from 'node:assert/strict';
import { readdir,readFile } from 'node:fs/promises';
import { join,relative } from 'node:path';

async function files(root,dir=root){
  const result=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())result.push(...await files(root,path));
    else if(entry.name.endsWith('.png'))result.push(relative(root,path).replaceAll('\\','/'));
  }
  return result.sort();
}
// Normalize seeded project UUIDs only through each engine's captured route report.
const slug=path=>path.replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
export async function inventory(root){
  const names=await files(root),mapping=new Map();
  for(const browser of ['chromium','firefox','webkit']){
    const prefix=browser==='chromium'?'':browser+'-';
    const manifestPath=join(root,prefix+'ui-route-audit.json');
    let audit;
    try{audit=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
    for(const evidence of audit?.evidence??[]){
      if(evidence.accent!=='blue'||![1440,390].includes(evidence.width))continue;
      const project=evidence.route.match(/^\/projects\/([^/]+)\/workspace(?:\?|$)/);
      if(!project)continue;
      assert.ok(evidence.heading&&evidence.heading!=='Project workspace','Unresolved project heading in route capture '+evidence.route);
      const name=prefix+'ui-route-'+slug(evidence.route)+'-'+evidence.theme+'-'+evidence.width+'.png';
      const key=prefix+'ui-route-'+slug(evidence.route.replace('/projects/'+project[1]+'/', '/projects/fixture-'+slug(evidence.heading)+'/'))+'-'+evidence.theme+'-'+evidence.width+'.png';
      mapping.set(name,key);
    }
  }
  const result=new Map();
  for(const name of names){
    const key=mapping.get(name)??name;
    assert.ok(!result.has(key),'Ambiguous screenshot identity '+key);
    result.set(key,name);
  }
  return result;
}
