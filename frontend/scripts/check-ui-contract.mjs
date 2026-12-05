import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import postcss from 'postcss';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
assert.ok(existsSync(new URL('../../docs/design/ui-design-ecosystem.md',import.meta.url)),'Missing design specification');
assert.ok(read('AGENTS.md').includes('docs/design/ui-design-ecosystem.md'),'Repository instructions must reference the design contract');
const requested=process.env.PMO_UI_BASE;
const base=requested&&!/^0+$/.test(requested)?requested:git('rev-parse','HEAD^').trim();
assert.match(base,/^[a-f0-9]{40}$/i,'Design check requires an exact base commit SHA');
git('cat-file','-e',base+'^{commit}');
const files=git('diff','--name-only','--diff-filter=ACMR',base,'HEAD','--','frontend/src').trim().split('\n').filter(path=>path.endsWith('.css'));
const allFiles=git('ls-files','frontend/src').trim().split('\n').filter(path=>path.endsWith('.css'));
const foundation=new Set(['frontend/src/styles/shared/tokens.css','frontend/src/styles/shared/themes.css']);
const focusOwner='frontend/src/styles/shared/field-controls.css';
const raw=/(?:#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black)\b)/i;
function violations(path,source){
  const found=new Map();
  postcss.parse(source,{from:path}).walkDecls(decl=>{
    const prop=decl.prop.toLowerCase(),value=decl.value;
    const selector=decl.parent?.selector??'';
    const visual=/^(?:color|background(?:-.+)?|border(?:-.+)?|outline(?:-.+)?|box-shadow|text-shadow|fill|stroke|accent-color|caret-color)$/.test(prop);
    const literal=!foundation.has(path)&&visual&&raw.test(value);
    const conflictingFocus=path!==focusOwner&&/:focus(?:-visible|-within)?\b/.test(selector)&&decl.important&&/^(?:outline(?:-.+)?|box-shadow|border-color)$/.test(prop);
    if(!literal&&!conflictingFocus)return;
    const key=selector.trim().replace(/\s+/g,' ')+' | '+prop+': '+value.trim();
    found.set(key,(found.get(key)??0)+1);
  });
  return found;
}
let failed=false;
for(const path of files){
  let prior='';try{prior=git('show',base+':'+path);}catch{}
  const old=violations(path,prior),next=violations(path,read(path));
  for(const [key,count] of next){
    if(count>(old.get(key)??0)){console.error(path+': new visual literal or competing focus override: '+key);failed=true;}
  }
}
// Inventory every existing violation, including unchanged modules. It is not a passing conformance score.
let debt=0; const inventory=[];
for(const path of allFiles){
  const found=violations(path,read(path)); const count=[...found.values()].reduce((a,b)=>a+b,0);
  if(count){debt+=count; inventory.push({path,count});}
}
console.log('Existing CSS design debt: '+debt+' declarations across '+inventory.length+' files');
for(const item of inventory.sort((a,b)=>b.count-a.count))console.log(item.count+' '+item.path);
assert.ok(!failed,'Use shared visual tokens and the canonical focus rules.');
assert.equal(debt,0,'Repository-wide CSS design debt remains. Use shared tokens and canonical focus.');
console.log('UI contract passed for '+allFiles.length+' stylesheets; zero raw visual declarations or competing focus overrides. Browser verification remains required.');
