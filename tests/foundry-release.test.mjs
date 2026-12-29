import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../module/module.json' with {type:'json'};
import {releasePayload, publishFoundry, verifyAssets} from '../tools/foundry-release.mjs';
import {buildZip} from '../tools/package.mjs';
const tag = `v${manifest.version}`;
const token = 'fvttp_test';
const response = (body, status=200, headers={})=>new Response(JSON.stringify(body),{status,headers});

test('Foundry payload pins the released version and preserves compatibility', () => {
  const dry = releasePayload(manifest, tag, true);
  assert.equal(dry['dry-run'], true);
  assert.equal(dry.release.manifest, `${manifest.url}/releases/download/${tag}/module.json`);
  assert.equal(dry.release.notes, `${manifest.url}/releases/tag/${tag}`);
  assert.equal(dry.release.version, manifest.version);
  assert.deepEqual(dry.release.compatibility, manifest.compatibility);
  assert.equal('dry-run' in releasePayload(manifest, tag), false);
  assert.throws(()=>releasePayload(manifest, tag+'-beta.1'));
  assert.throws(()=>releasePayload(manifest, 'v9.9.9'));
});
test('publish submits dry run before live request and honors rate limit', async () => {
  const calls=[], waits=[];
  const fetcher=async (url, options)=>{
    assert.equal(url,'https://foundryvtt.com/_api/packages/release_version/');
    assert.equal(options.headers.Authorization,token);
    calls.push(JSON.parse(options.body));
    return calls.length===2?response({},429,{'Retry-After':'1'}):response({status:'success'});
  };
  await publishFoundry(manifest,tag,token,fetcher,async ms=>waits.push(ms));
  assert.deepEqual(calls.map(c=>c['dry-run']===true),[true,false,false]);
  assert.deepEqual(waits,[1000]);
});
test('dry-run failure never submits a live request', async () => {
  let calls=0;
  await assert.rejects(publishFoundry(manifest,tag,token,async()=>{
    calls++; return response({status:'error',errors:{manifest:['bad']}},400);
  }),/dry run failed/);
  assert.equal(calls,1);
});
test('verifyAssets confirms byte identity and ZIP manifest', async () => {
  const bytes=Buffer.from(JSON.stringify(manifest));
  const zip=buildZip([{name:'module.json',data:bytes}]);
  const fetcher=async url=>new Response(url.endsWith('.json')?bytes:zip);
  await verifyAssets(manifest,tag,bytes,fetcher);
  await assert.rejects(verifyAssets(manifest,tag,bytes,async()=>new Response('bad')),/manifest differs/);
});
