import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";

const enabled=Boolean(process.env.DATABASE_URL);

function withTimeout(promise,timeoutMs=5000){
  let timer;
  return Promise.race([
    promise,
    new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error("spatial_listener_integration_timeout")),timeoutMs);
    }),
  ]).finally(()=>clearTimeout(timer));
}

test("production spatial listener receives a committed PostgreSQL notification and shuts down cleanly",{
  skip:!enabled,
  timeout:12000,
},async()=>{
  const {startSpatialEventListener,closeDatabase}=await import("../dist/system/database.js");
  const publisher=new Pool({connectionString:process.env.DATABASE_URL,max:1});
  const worldId=randomUUID();
  const cursor="90071992547409931";
  let resolveReady;
  let resolveEvent;
  const ready=new Promise(resolve=>{resolveReady=resolve;});
  const received=new Promise(resolve=>{resolveEvent=resolve;});
  let stop=()=>{};
  try{
    stop=startSpatialEventListener(
      event=>resolveEvent(event),
      ()=>resolveReady(),
    );
    await withTimeout(ready);
    await publisher.query("SELECT pg_notify($1,$2)",[
      "rb_spatial_events",
      JSON.stringify({worldId,cursor}),
    ]);
    assert.deepEqual(await withTimeout(received),{worldId,cursor});
  }finally{
    stop();
    await closeDatabase();
    await publisher.end();
  }
});
