import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";

const enabled=Boolean(process.env.DATABASE_URL);
const channel="rb_test_"+randomUUID().replaceAll("-","");
const worldId="123e4567-e89b-42d3-a456-426614174000";

function nextNotification(client,timeoutMs=2000){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{cleanup();reject(new Error("notification_timeout"));},timeoutMs);
  const onNotification=(message)=>{if(message.channel===channel){cleanup();resolve(message.payload);}};
  const onError=(error)=>{cleanup();reject(error);};
  function cleanup(){clearTimeout(timer);client.off("notification",onNotification);client.off("error",onError);}
  client.on("notification",onNotification);
  client.on("error",onError);
 });
}

test("committed PostgreSQL notifications fan out to listeners on separate connections",{skip:!enabled},async()=>{
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
 const a=await pool.connect(),b=await pool.connect();
 try{
  await a.query("LISTEN "+channel);
  await b.query("LISTEN "+channel);
  const receivedA=nextNotification(a),receivedB=nextNotification(b);
  await pool.query("SELECT pg_notify($1,$2)",[channel,JSON.stringify({worldId,cursor:"42"})]);
  assert.equal(await receivedA,JSON.stringify({worldId,cursor:"42"}));
  assert.equal(await receivedB,JSON.stringify({worldId,cursor:"42"}));
 }finally{
  try{await a.query("UNLISTEN *");}catch{}
  try{await b.query("UNLISTEN *");}catch{}
  a.release();b.release();await pool.end();
 }
});

test("rolled-back PostgreSQL notifications are never delivered",{skip:!enabled},async()=>{
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:2});
 const listener=await pool.connect(),writer=await pool.connect();
 let delivered=false;
 const onNotification=(message)=>{if(message.channel===channel)delivered=true;};
 listener.on("notification",onNotification);
 try{
  await listener.query("LISTEN "+channel);
  await writer.query("BEGIN");
  await writer.query("SELECT pg_notify($1,$2)",[channel,JSON.stringify({worldId,cursor:"43"})]);
  await writer.query("ROLLBACK");
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(delivered,false);
 }finally{
  listener.off("notification",onNotification);
  try{await listener.query("UNLISTEN *");}catch{}
  listener.release();writer.release();await pool.end();
 }
});
