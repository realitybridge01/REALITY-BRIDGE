import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {createSpatialEventListenerController} from "../dist/engines/spatial/listener-lifecycle.js";

const flush=async()=>{for(let i=0;i<8;i++) await new Promise(resolve=>setImmediate(resolve));};

class FakeClient extends EventEmitter {
  queries=[];
  releases=[];
  async query(sql){this.queries.push(sql);return {rows:[]};}
  release(destroy=false){this.releases.push(destroy);}
}

function harness(connectQueue=[]) {
  const timers=[];
  const metrics={connected:0,disconnected:0,retries:0};
  const delivered=[];
  const controller=createSpatialEventListenerController({
    connect:async()=>{
      const next=connectQueue.shift();
      if(next instanceof Error) throw next;
      if(typeof next==="function") return next();
      if(!next) throw new Error("no_fake_connection");
      return next;
    },
    dispatch:payload=>delivered.push(payload),
    onConnected:()=>metrics.connected++,
    onDisconnected:()=>metrics.disconnected++,
    onReconnectScheduled:()=>metrics.retries++,
    schedule:(callback,delayMs)=>{
      const timer={callback,delayMs,cancelled:false,unref(){}};
      timers.push(timer);
      return timer;
    },
    cancel:timer=>{timer.cancelled=true;},
    retryDelayMs:3000,
  });
  return {controller,timers,metrics,delivered};
}

test("listener connects, subscribes, dispatches notifications and stops cleanly",async()=>{
  const client=new FakeClient();
  const h=harness([client]);
  let ready=0;
  const stop=h.controller.start(()=>ready++);
  await flush();
  assert.deepEqual(client.queries,["LISTEN rb_spatial_events"]);
  assert.equal(ready,1);
  client.emit("notification",{channel:"rb_spatial_events",payload:"event-payload"});
  client.emit("notification",{channel:"other",payload:"ignored"});
  assert.deepEqual(h.delivered,["event-payload"]);
  stop();
  assert.deepEqual(client.releases,[true]);
  assert.equal(client.listenerCount("notification"),0);
});

test("connection loss schedules one retry and reconnects",async()=>{
  const first=new FakeClient(),second=new FakeClient();
  const h=harness([first,second]);
  let ready=0;
  h.controller.start(()=>ready++);
  await flush();
  first.emit("error",new Error("socket_lost"));
  first.emit("end");
  assert.equal(h.metrics.disconnected,1);
  assert.equal(h.metrics.retries,1);
  assert.equal(h.timers.length,1);
  h.timers[0].callback();
  await flush();
  assert.deepEqual(second.queries,["LISTEN rb_spatial_events"]);
  assert.equal(ready,2);
  assert.equal(h.metrics.connected,2);
  h.controller.close();
});

test("stop cancels a pending reconnect and prevents another connection",async()=>{
  const first=new FakeClient(),unused=new FakeClient();
  const h=harness([first,unused]);
  const stop=h.controller.start();
  await flush();
  first.emit("end");
  assert.equal(h.timers.length,1);
  stop();
  assert.equal(h.timers[0].cancelled,true);
  h.timers[0].callback();
  await flush();
  assert.deepEqual(unused.queries,[]);
  assert.equal(h.metrics.connected,1);
});

test("shutdown during an in-flight connect releases the late connection",async()=>{
  let resolveConnect;
  const pending=()=>new Promise(resolve=>{resolveConnect=resolve;});
  const client=new FakeClient();
  const h=harness([pending]);
  let ready=0;
  h.controller.start(()=>ready++);
  await flush();
  h.controller.close();
  resolveConnect(client);
  await flush();
  assert.deepEqual(client.queries,[]);
  assert.deepEqual(client.releases,[false]);
  assert.equal(ready,0);
});

test("starting a replacement listener stops the previous connection",async()=>{
  const first=new FakeClient(),second=new FakeClient();
  const h=harness([first,second]);
  let firstReady=0,secondReady=0;
  h.controller.start(()=>firstReady++);
  await flush();
  h.controller.start(()=>secondReady++);
  await flush();
  assert.deepEqual(first.releases,[true]);
  assert.equal(first.listenerCount("notification"),0);
  assert.equal(firstReady,1);
  assert.equal(secondReady,1);
  h.controller.close();
});


test("initial connection failure schedules a retry and recovers",async()=>{
  const recovered=new FakeClient();
  const h=harness([new Error("database_unavailable"),recovered]);
  let ready=0;
  h.controller.start(()=>ready++);
  await flush();
  assert.equal(h.metrics.connected,0);
  assert.equal(h.metrics.retries,1);
  assert.equal(h.timers.length,1);
  assert.equal(h.timers[0].delayMs,3000);
  h.timers[0].callback();
  await flush();
  assert.deepEqual(recovered.queries,["LISTEN rb_spatial_events"]);
  assert.equal(ready,1);
  assert.equal(h.metrics.connected,1);
  h.controller.close();
});

test("LISTEN query failure releases the failed client and retries",async()=>{
  const failed=new FakeClient();
  failed.query=async(sql)=>{failed.queries.push(sql);throw new Error("listen_failed");};
  const recovered=new FakeClient();
  const h=harness([failed,recovered]);
  let ready=0;
  h.controller.start(()=>ready++);
  await flush();
  assert.deepEqual(failed.releases,[true]);
  assert.equal(h.metrics.disconnected,1);
  assert.equal(h.timers.length,1);
  h.timers[0].callback();
  await flush();
  assert.deepEqual(recovered.queries,["LISTEN rb_spatial_events"]);
  assert.equal(ready,1);
  h.controller.close();
});

test("stale connection completion after listener replacement cannot activate old generation",async()=>{
  let resolveFirst;
  const late=()=>new Promise(resolve=>{resolveFirst=resolve;});
  const current=new FakeClient();
  const h=harness([late,current]);
  let oldReady=0,newReady=0;
  h.controller.start(()=>oldReady++);
  await flush();
  h.controller.start(()=>newReady++);
  await flush();
  resolveFirst(new FakeClient());
  await flush();
  assert.equal(oldReady,0);
  assert.equal(newReady,1);
  h.controller.close();
});
