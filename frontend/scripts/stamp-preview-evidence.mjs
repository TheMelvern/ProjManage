import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';

const [distArg,appCommit]=process.argv.slice(2);
assert.ok(distArg&&appCommit,'Usage: node scripts/stamp-preview-evidence.mjs <dist> <source-commit>');
assert.match(appCommit,/^[0-9a-f]{40}$/);
assert.equal(process.env.GITHUB_ACTIONS,'true','Preview provenance is restricted to disposable CI builds');
const dist=resolve(distArg),hash=value=>createHash('sha256').update(value).digest('hex');
const index=await readFile(join(dist,'index.html'));
const lock=await readFile(join(dirname(dist),'package-lock.json'));
await writeFile(join(dist,'pmo-evidence-commit.json'),JSON.stringify({
  schemaVersion:1,appCommit,workflowRunId:process.env.GITHUB_RUN_ID,
  indexSha256:hash(index),packageLockSha256:hash(lock),
  purpose:'Synthetic CI preview identity; not part of the committed application.'
},null,2)+'\n');
