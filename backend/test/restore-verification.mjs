// Compare only digests/counts in CI; never print restored row contents or credentials.
import assert from 'node:assert/strict';
import {PrismaClient} from '@prisma/client';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.CI,'true');
const original=new URL(process.env.DATABASE_URL);
assert.equal(original.pathname,'/pmo_test');
assert.ok(['localhost','127.0.0.1'].includes(original.hostname));
const target=new URL(original);target.pathname='/pmo_restore';
const source=new PrismaClient(),restored=new PrismaClient({datasources:{db:{url:target.toString()}}});
async function inventory(client){
  const tables=await client.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
  const result={};
  for(const {tablename} of tables){
    // Identifiers come from the database catalog, not request input.
    assert.match(tablename,/^[a-zA-Z0-9_]+$/);
    const [row]=await client.$queryRawUnsafe('SELECT count(*)::text AS count, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),\'\')) AS digest FROM public."'+tablename+'" t');
    result[tablename]={count:row.count,digest:row.digest};
  }
  const constraints=await client.$queryRaw`SELECT conrelid::regclass::text AS relation, conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY relation, conname`;
  const indexes=await client.$queryRaw`SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname`;
  return {result,constraints,indexes};
}
try{
  const a=await inventory(source),b=await inventory(restored);
  assert.ok(Object.keys(a.result).length>=15);
  for(const name of Object.keys(a.result))assert.deepEqual(b.result[name],a.result[name],name+' restore mismatch');
  assert.deepEqual(Object.keys(b.result),Object.keys(a.result));
  assert.deepEqual(b.constraints,a.constraints);
  assert.deepEqual(b.indexes,a.indexes);
  assert.ok(Number(b.result.User.count)>0);
  assert.ok(Number(b.result.ReviewRequest.count)>0);
  console.log('PASS disposable database backup/restore: '+Object.keys(a.result).length+' table content digests, '+a.constraints.length+' constraints, '+a.indexes.length+' indexes');
}finally{await Promise.all([source.$disconnect(),restored.$disconnect()]);}
