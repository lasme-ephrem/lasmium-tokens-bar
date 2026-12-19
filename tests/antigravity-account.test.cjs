const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseAntigravityQuota,fetchAntigravityQuota,discoverServers,DISCOVERY_COMMAND}=require('../lib/antigravity-account.cjs');
const {addAntigravity}=require('../lib/migrations.cjs');
const {createSeed}=require('../lib/seed.cjs');
function response(){return {response:{groups:[{displayName:'Gemini Models',buckets:[{bucketId:'gemini-weekly',window:'weekly',remainingFraction:.9779,resetTime:'2026-09-10T23:06:43Z'},{bucketId:'gemini-5h',window:'5h',remainingFraction:.9351,resetTime:'2026-09-07T18:32:42Z'}]},{displayName:'Claude and GPT models',buckets:[{bucketId:'3p-weekly',window:'weekly',remainingFraction:1},{bucketId:'3p-5h',window:'5h',remainingFraction:1}]}]}};}
test('Antigravity reads four distinct quotas and matches desktop rounding, without interpreting credits as dollars',()=>{
 const data=response();data.response.email='private@example.test';data.response.credits=500;
 const snapshot=parseAntigravityQuota(data);
 assert.equal(snapshot.quotaRemaining,94);assert.equal(snapshot.quotaWindows.length,4);
 assert.deepEqual(snapshot.quotaWindows.map(w=>w.remaining),[98,94,100,100]);
 assert.equal(snapshot.resetAt,'2026-09-07T18:32:42.000Z');assert.deepEqual(snapshot.balances,[]);
 assert.ok(!JSON.stringify(snapshot).includes('private'));assert.ok(!JSON.stringify(snapshot).includes('500'));
});
test('Antigravity reads the installed Gemini 4 Argon weekly bucket',()=>{
 const data=response();
 data.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:.88,resetTime:'2026-10-24T12:00:00Z'}]});
 const snapshot=parseAntigravityQuota(data);
 const argon=snapshot.quotaWindows.find(w=>w.label==='Gemini 4 Argon · Semaine');
 assert.deepEqual(argon,{label:'Gemini 4 Argon · Semaine',remaining:88,resetAt:'2026-10-24T12:00:00.000Z'});
 assert.equal(snapshot.quotaWindows.length,5);
 assert.equal(snapshot.quotaRemaining,88);
 assert.equal(snapshot.quotaLabel,'Antigravity · Gemini 4 Argon · Semaine');
});
test('Unknown, missing, disabled and conflicting buckets never fabricate 100% remaining',()=>{
 for(const value of [null,undefined,NaN,Infinity,-.1,1.1,'0.5']) {const data=response();data.response.groups[0].buckets[0].remainingFraction=value;assert.throws(()=>parseAntigravityQuota(data));}
 assert.throws(()=>parseAntigravityQuota({response:{groups:[]}}));
 const data=response();data.response.groups[0].buckets[0].disabled=true;assert.equal(parseAntigravityQuota(data).quotaWindows.length,3);
 data.response.groups[1].buckets.push(data.response.groups[1].buckets[0]);assert.throws(()=>parseAntigravityQuota(data),/contradictoires/);
 const zero=response();zero.response.groups[0].buckets[0].remainingFraction=0;assert.equal(parseAntigravityQuota(zero).quotaRemaining,0);
});
test('A known bucket whose window changed is degraded with a warning instead of failing the reading',()=>{
 const data=response();
 data.response.groups.push({displayName:'Unrecognized model group',buckets:[{bucketId:'unknown-weekly',window:'monthly',remainingFraction:1.5}]});
 assert.equal(parseAntigravityQuota(data).quotaWindows.length,4);
 // A provider-side window change on a known bucket must not hide the other quotas.
 const changedWindow=response();changedWindow.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'5h',remainingFraction:.5}]});
 const degraded=parseAntigravityQuota(changedWindow);
 assert.equal(degraded.quotaWindows.length,4);
 assert.equal(degraded.quotaWindows.some(w=>w.label==='Gemini 4 Argon · Semaine'),false);
 assert.equal(degraded.warnings.length,1);
 assert.match(degraded.warnings[0],/Gemini 4 Argon/);
 // A malformed amount or an ambiguous date on a known bucket is still a hard error.
 for(const value of [NaN,Infinity,-.1,1.1,'0.5']) {
  const invalidFraction=response();invalidFraction.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:value}]});
  assert.throws(()=>parseAntigravityQuota(invalidFraction),/Quota Antigravity invalide/);
 }
 const invalidReset=response();invalidReset.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:.5,resetTime:'not-a-date'}]});
 assert.throws(()=>parseAntigravityQuota(invalidReset),/Date de quota Antigravity invalide/);
 // ISO dates without a timezone are ambiguous and must be refused.
 const noTimezone=response();noTimezone.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:.5,resetTime:'2026-10-24T12:00:00'}]});
 assert.throws(()=>parseAntigravityQuota(noTimezone),/fuseau/);
 const duplicate=response();duplicate.response.groups.push({displayName:'Gemini 4 Argon',buckets:[{bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:.5}]});
 duplicate.response.groups[1].buckets.push({bucketId:'gemini-argon-wtu-weekly',window:'weekly',remainingFraction:.5});
 assert.throws(()=>parseAntigravityQuota(duplicate),/Quotas Antigravity contradictoires/);
});
test('Discovery forces UTF-8, resolves listeners by PID and tolerates scalar ports',async()=>{
 assert.match(DISCOVERY_COMMAND,/\$OutputEncoding/);
 assert.match(DISCOVERY_COMMAND,/Encoding\]::UTF8/);
 assert.match(DISCOVERY_COMMAND,/ExecutablePath/);
 // Regression: a global `Get-NetTCPConnection -State Listen` misses listeners
 // whose OwningProcess is reported as 0 on some Windows builds.
 assert.doesNotMatch(DISCOVERY_COMMAND,/Get-NetTCPConnection -State Listen/);
 assert.match(DISCOVERY_COMMAND,/-OwningProcess \$processId/);
 // Listener detection must not depend on the textual state only.
 assert.match(DISCOVERY_COMMAND,/RemotePort -eq 0/);
 // Fallbacks for environments where the NetTCPConnection cmdlet fails.
 assert.match(DISCOVERY_COMMAND,/MSFT_NetTCPConnection/);
 assert.match(DISCOVERY_COMMAND,/netstat -ano/);
 const servers=await discoverServers({run:async()=>JSON.stringify({args:'--csrf_token=abcdefghijklmnop1234',ports:9222})});
 assert.deepEqual(servers,[{port:9222,protocol:'https',csrf:'abcdefghijklmnop1234'}]);
 const many=await discoverServers({run:async()=>JSON.stringify([{args:'--csrf_token abcdefghijklmnop1234',ports:[9222,9223,9223,0,70000]},{args:'no-token',ports:[9224]},null])});
 assert.deepEqual(many,[{port:9222,protocol:'https',csrf:'abcdefghijklmnop1234'},{port:9223,protocol:'https',csrf:'abcdefghijklmnop1234'}]);
 // Ports are resolved per PID: fixture of a real per-PID listener output.
 const byPid=await discoverServers({run:async()=>JSON.stringify({args:'--csrf_token bc938a61-e2fc-49cf-b70d-12d842ba8d9f --https_server_port 0',ports:[53733,49985,61570]})});
 assert.deepEqual(byPid.map(server=>server.port),[53733,49985,61570]);
 await assert.rejects(discoverServers({run:async()=>{throw new Error('private token')}}),error=>!error.message.includes('private token')&&error.code==='ANTIGRAVITY_DISCOVERY_FAILED');
 await assert.rejects(discoverServers({run:async()=>'not json'}),/ne peut pas être détecté/);
});
test('Discovery distinguishes a missing service from a service without readable ports',async()=>{
 const missing=await discoverServers({run:async()=>'[]'}).then(()=>null,error=>error);
 assert.equal(missing&&missing.code,'ANTIGRAVITY_NOT_RUNNING');
 assert.match(missing.message,/introuvable/);
 const noPorts=await discoverServers({run:async()=>JSON.stringify({args:'--csrf_token=abcdefghijklmnop1234',ports:[]})}).then(()=>null,error=>error);
 assert.equal(noPorts&&noPorts.code,'ANTIGRAVITY_NO_PORTS');
 assert.match(noPorts.message,/ports locaux/);
 assert.equal(JSON.stringify(noPorts.message).includes('abcdefghijklmnop1234'),false);
 const noCsrf=await discoverServers({run:async()=>JSON.stringify({args:'no-token',ports:[9222]})}).then(()=>null,error=>error);
 assert.equal(noCsrf&&noCsrf.code,'ANTIGRAVITY_NO_PORTS');
});
test('Antigravity 2.34+ : jeton lu dans daemon/hub_<port>.json du seul service vérifié, port HTTPS en premier',async()=>{
 const token='0f8c2a4e-9b1d-4c3e-8a7f-6d5e4c3b2a10';
 const args='--standalone --https_server_port 0 --host_bridge_url=http://127.0.0.1:1 --read_host_bridge_token_from_stdin';
 const hubs=[
  {pid:999,httpsPort:40001,httpPort:40002,lsVersion:'2.33.0',csrfToken:'ancien-jeton-de-session-morte-1234'},
  {pid:12256,httpsPort:57513,httpPort:57514,lsVersion:'2.34.0',csrfToken:token},
 ];
 assert.match(DISCOVERY_COMMAND,/pid=\$server\.ProcessId/);
 const servers=await discoverServers({run:async()=>JSON.stringify({pid:12256,args,ports:[53321,57514,57513]}),readHubs:async()=>hubs});
 assert.deepEqual(servers.map(s=>s.port),[57513,53321],'HTTPS en premier, port HTTP exclu');
 assert.ok(servers.every(s=>s.csrf===token),'jamais le jeton d’une ancienne session');
 // Port HTTPS du fichier absent des ports du service : il n'est pas utilisé.
 const notOwned=await discoverServers({run:async()=>JSON.stringify({pid:12256,args,ports:[53321]}),readHubs:async()=>hubs});
 assert.deepEqual(notOwned.map(s=>s.port),[53321]);
 // Aucun fichier pour ce pid, ou jeton invalide : ports illisibles, sans fuite.
 for(const list of [[hubs[0]],[{...hubs[1],csrfToken:'x'}],[]]){
  const error=await discoverServers({run:async()=>JSON.stringify({pid:12256,args,ports:[57513]}),readHubs:async()=>list}).then(()=>null,e=>e);
  assert.equal(error&&error.code,'ANTIGRAVITY_NO_PORTS');
  assert.equal(error.message.includes('ancien-jeton'),false);
 }
 // Lecture des fichiers en échec : même diagnostic, jamais d'exception brute.
 const failing=await discoverServers({run:async()=>JSON.stringify({pid:12256,args,ports:[57513]}),readHubs:async()=>{throw new Error('EACCES')}}).then(()=>null,e=>e);
 assert.equal(failing&&failing.code,'ANTIGRAVITY_NO_PORTS');
});
// Cas réel du 19 décembre 2026 : Antigravity 2.42.0 (`--https_server_port 0`)
// n'ouvre plus de HTTPS. Le fichier hub porte `httpsPort: 0` ; seul `httpPort`,
// en HTTP, répond au quota. L'ancien lecteur l'excluait et échouait partout.
test('Antigravity 2.42+ : sans HTTPS, le port HTTP du fichier hub est utilisé en HTTP, en premier',async()=>{
 const token='0f8c2a4e-9b1d-4c3e-8a7f-6d5e4c3b2a10';
 const args='language_server.exe --standalone --override_ide_name antigravity --subclient_type hub --override_ide_version 2.42.0 --https_server_port 0 --http_server_port 0';
 const hubs=[
  {pid:9412,httpsPort:49244,httpPort:49245,lsVersion:'2.34.0',csrfToken:'ancien-jeton-de-session-morte-1234'},
  {pid:69652,httpsPort:0,httpPort:56573,lsVersion:'2.42.0',csrfToken:token,subclientType:'hub'},
 ];
 const servers=await discoverServers({run:async()=>JSON.stringify({pid:69652,args,ports:[56573,58348,64279]}),readHubs:async()=>hubs});
 assert.deepEqual(servers.map(s=>[s.port,s.protocol]),[[56573,'http'],[58348,'https'],[64279,'https']]);
 assert.ok(servers.every(s=>s.csrf===token),'jamais le jeton d’une ancienne session');
 // Port HTTP du fichier non écouté par le processus vérifié : jamais utilisé.
 const notOwned=await discoverServers({run:async()=>JSON.stringify({pid:69652,args,ports:[58348]}),readHubs:async()=>hubs});
 assert.deepEqual(notOwned.map(s=>[s.port,s.protocol]),[[58348,'https']]);
 // Avec un port HTTPS valide, le port HTTP reste exclu (comportement 2.34).
 const both=await discoverServers({run:async()=>JSON.stringify({pid:69652,args,ports:[56573,56572]}),readHubs:async()=>[{...hubs[1],httpsPort:56572}]});
 assert.deepEqual(both.map(s=>[s.port,s.protocol]),[[56572,'https']]);
 // Le lecteur suit le protocole annoncé, port HTTP en tête.
 const seen=[];
 const snapshot=await fetchAntigravityQuota({discover:async()=>servers,request:async server=>{seen.push(server.protocol+':'+server.port);if(server.protocol!=='http')throw new Error('EPROTO');return {response:{groups:[{buckets:[{bucketId:'gemini-weekly',window:'weekly',remainingFraction:0.19,resetTime:'2026-12-22T00:00:00Z'}]}]}};}});
 assert.deepEqual(seen,['http:56573']);
 assert.equal(snapshot.quotaRemaining,19);
});
test('readHubFiles ne lit que les petits fichiers hub_<port>.json du dossier, sans échouer',async t=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const {readHubFiles}=require('../lib/antigravity-account.cjs');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ag-hub-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await fs.writeFile(path.join(dir,'hub_57514.json'),JSON.stringify({pid:1,csrfToken:'abcdefghijklmnop1234'}));
 await fs.writeFile(path.join(dir,'hub_1.json'),'pas du json');
 await fs.writeFile(path.join(dir,'autre.json'),JSON.stringify({pid:2}));
 await fs.writeFile(path.join(dir,'hub_2.json'),'x'.repeat(5000));
 assert.deepEqual(await readHubFiles({directory:dir}),[{pid:1,csrfToken:'abcdefghijklmnop1234'}]);
 assert.deepEqual(await readHubFiles({directory:path.join(dir,'absent')}),[]);
});
test('Local discovery handles a closed app and skips non-HTTP service ports without exposing local tokens',async()=>{
 await assert.rejects(fetchAntigravityQuota({discover:async()=>[]}),/Aucune CLI/);
 let calls=0;
 const snapshot=await fetchAntigravityQuota({discover:async()=>[{port:1},{port:2}],request:async()=>{if(++calls===1)throw new Error('private token');return response();}});
 assert.equal(snapshot.quotaRemaining,94);assert.equal(calls,2);
 await assert.rejects(fetchAntigravityQuota({discover:async()=>[{}],request:async()=>{throw new Error('private token')}}),error=>!error.message.includes('private token'));
});
test('Adding Antigravity preserves Gemini web sessions, existing billing and historical readings',()=>{
 const state=createSeed();state.providers=state.providers.filter(p=>p.id!=='antigravity');
 state.providers.push({id:'gemini',type:'subscription'});const gemini=state.providers.find(p=>p.id==='gemini');Object.assign(gemini,{name:'Gemini',accountSession:{kind:'subscription-browser'},amount:109.99,snapshot:{quotaRemaining:100}});
 state.history.push({providerId:'gemini',quotaRemaining:100});const before=structuredClone(state);
 const result=addAntigravity(state);assert.equal(result.changed,true);assert.equal(result.state.providers.length,11);
 assert.deepEqual(result.state.providers.find(p=>p.id==='gemini'),{...gemini,name:'Gemini web'});
 assert.equal(result.state.providers.find(p=>p.id==='antigravity').snapshot,null);
 assert.deepEqual(result.state.history,before.history);assert.deepEqual(state,before);assert.equal(addAntigravity(result.state).changed,false);
});
