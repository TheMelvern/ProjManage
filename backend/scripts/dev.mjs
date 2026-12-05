import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const initial=spawnSync(process.execPath,[join(root,'scripts/build.mjs')],{cwd:root,stdio:'inherit'});
if(initial.error)throw initial.error;
if(initial.status!==0)process.exit(initial.status??1);
const children=[
  spawn(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(root,'tsconfig.json'),'--watch','--noEmitOnError','--preserveWatchOutput'],{cwd:root,stdio:'inherit'}),
  spawn(process.execPath,['--watch',join(root,'dist/main.js')],{cwd:root,stdio:'inherit'})
];
let stopping=false;
function stop(code){if(stopping)return;stopping=true;for(const child of children)if(child.exitCode===null)child.kill();process.exitCode=code;}
for(const child of children){child.on('error',error=>{console.error(error.message);stop(1)});child.on('exit',code=>stop(code??1));}
process.on('SIGINT',()=>stop(0));process.on('SIGTERM',()=>stop(0));
