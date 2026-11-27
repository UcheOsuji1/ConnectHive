// Real PostgreSQL tests ONLY on the user's positively identified Neon dev host.
// No production configuration is imported; emails and background jobs are disabled.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import pg from 'pg';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';

if(process.env.MOBILE_AUTH_DEV_TESTS!=='1') throw new Error('Explicit MOBILE_AUTH_DEV_TESTS=1 required');
const config=dotenv.parse(fs.readFileSync('C:/Users/osuji/ConnectHive1/server/.env'));
const url=new URL(config.DATABASE_URL);
if(url.hostname.includes('ep-wild-frog-at0sgrd0') || url.hostname!=='ep-fancy-cherry-at7zftnq-pooler.c-9.us-east-1.aws.neon.tech') throw new Error('STOP: not the approved dev database');
url.searchParams.delete('sslmode');url.searchParams.delete('channel_binding');
const pool=new pg.Pool({connectionString:url.href,ssl:{rejectUnauthorized:true},max:8,application_name:'truehive-mobile-stage-a-tests'});
process.env.NODE_ENV='test';process.env.MOBILE_AUTH_ENABLED='true';process.env.JWT_SECRET=crypto.randomBytes(48).toString('hex');
const query=(sql,params)=>pool.query(sql,params);
let failConsume=false;
await mock.module(new URL('../db/index.js',import.meta.url).href,{namedExports:{query,getClient:async()=>{
 const client=await pool.connect();return {query:(sql,params)=>{
  if(failConsume&&sql.startsWith('UPDATE mobile_auth_sessions SET consumed_at')){failConsume=false;throw new Error('Synthetic transaction failure');}
  return client.query(sql,params);
 },release:()=>client.release()};
}}});
const noop=async()=>{};
await mock.module(new URL('../lib/email.js',import.meta.url).href,{namedExports:{sendVerificationEmail:noop,sendPasswordResetEmail:noop,sendPasswordChangedEmail:noop,sendAccountDeletionEmail:noop}});
await mock.module(new URL('../realtime/socket.js',import.meta.url).href,{namedExports:{disconnectUserSockets:()=>{}}});
await mock.module(new URL('../lib/billingStore.js',import.meta.url).href,{namedExports:{financialBlockers:async()=>[],assertNoFinancialBlockers:noop,expireEntitlements:noop}});
await mock.module(new URL('../lib/activity.js',import.meta.url).href,{namedExports:{touchLastActive:()=>{}}});
const {default:routes}=await import('../routes/auth.js');
const {requireAuth,requireVerifiedEmail}=await import('../middleware/auth.js');
const {requireConsent}=await import('../middleware/consent.js');
const {createSession,rotateSession,revokeSession,mobileIdentity}=await import('../lib/mobileSessions.js');
const {hashToken}=await import('../lib/authTokens.js');
const {POLICY_VERSION}=await import('../lib/policy.js');
const {getProfile,setupProfile}=await import('../controllers/usersController.js');
const app=express();app.use(express.json(),cookieParser());app.use('/api/auth',routes);app.use('/api',requireConsent);
app.get('/api/users/profile',requireAuth,getProfile);
app.post('/api/users/profile/setup',requireAuth,setupProfile);
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base=`http://127.0.0.1:${server.address().port}`;
const runId=crypto.randomUUID(),emails=[`stage-a-${runId}@mobile-stage-a.invalid`,`stage-a-second-${runId}@mobile-stage-a.invalid`];
const password=crypto.randomBytes(18).toString('hex');
async function http(path,body,headers={}){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')};}
const req=token=>({method:'GET',originalUrl:'/api/auth/me',headers:{authorization:`Bearer ${token}`},cookies:{}});
test('approved Neon dev PostgreSQL integration',async t=>{
 let user,browserCookie;
 try {
  await t.test('standalone additive migration applies on approved dev only',async()=>{
   await pool.query(fs.readFileSync(new URL('../db/mobile/001_mobile_auth_sessions.sql',import.meta.url),'utf8'));
   assert.equal((await pool.query("SELECT to_regclass('public.mobile_auth_sessions') IS NOT NULL AS ready")).rows[0].ready,true);
  });
  await t.test('existing registration rules and website cookie work on real users table',async()=>{
   const bad=await http('/api/auth/register',{email:emails[0],password,acceptedTerms:true,dateOfBirth:'2020-01-01'});assert.equal(bad.status,400);
   const r=await http('/api/auth/register',{email:emails[0],password,acceptedTerms:true,dateOfBirth:'1990-01-01'});assert.equal(r.status,201);browserCookie=r.cookie.split(';')[0];
   user=(await pool.query('SELECT * FROM users WHERE email=$1',[emails[0]])).rows[0];assert.equal(user.email_verified,false);assert.equal(user.terms_policy_version,POLICY_VERSION);
   assert.equal((await http('/api/auth/me',undefined,{Cookie:browserCookie})).status,200);
   assert.equal((await http('/api/auth/mobile/login',{email:emails[0],password:'incorrect'})).status,401);
   const good=await http('/api/auth/mobile/login',{email:emails[0],password});assert.equal(good.status,200);assert.equal(good.cookie,null);
  });
  await t.test('atomic concurrent rotation, duplicate retry, conflict and hash-only storage',async()=>{
   const original=await createSession(user);
   const [a,b]=await Promise.all([rotateSession(original.refreshToken,original.rotationId),rotateSession(original.refreshToken,original.rotationId)]);assert.equal(a.refreshToken,b.refreshToken);assert.equal(a.rotationId,b.rotationId);
   const rows=(await pool.query('SELECT * FROM mobile_auth_sessions WHERE user_id=$1',[user.user_id])).rows;assert.ok(rows.every(row=>!Object.values(row).includes(original.refreshToken)&&!Object.values(row).includes(a.refreshToken)));
   await assert.rejects(rotateSession(original.refreshToken,crypto.randomUUID()),e=>e.status===409);assert.ok(await mobileIdentity(req(a.accessToken)));
   const [c,d]=await Promise.allSettled([rotateSession(a.refreshToken,a.rotationId),rotateSession(a.refreshToken,crypto.randomUUID())]);assert.equal(c.status,'fulfilled');assert.equal(d.status,'rejected');assert.ok(await mobileIdentity(req(c.value.accessToken)));
  });
  await t.test('logout during rotation revokes family and all outstanding access immediately',async()=>{
   const original=await createSession(user);
   const results=await Promise.allSettled([rotateSession(original.refreshToken,original.rotationId),revokeSession(original.refreshToken)]);
   await assert.rejects(mobileIdentity(req(original.accessToken)));
   if(results[0].status==='fulfilled')await assert.rejects(mobileIdentity(req(results[0].value.accessToken)));
   assert.equal((await http('/api/auth/me',undefined,{Cookie:browserCookie})).status,200);
  });
  await t.test('failed rotation rolls back before old credential is consumed',async()=>{
   const original=await createSession(user);const payload=jwt.decode(original.accessToken);
   failConsume=true;await assert.rejects(rotateSession(original.refreshToken,original.rotationId));
   assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM mobile_auth_sessions WHERE session_id=$1',[payload.sid])).rows[0].count,1);
   assert.equal((await pool.query('SELECT consumed_at FROM mobile_auth_sessions WHERE id=$1',[payload.sid])).rows[0].consumed_at,null);
   assert.ok(await rotateSession(original.refreshToken,original.rotationId));
  });
  await t.test('suspension, deletion, absolute expiry and token-version revocation enforced',async()=>{
   const token=await createSession(user);
   for(const status of ['suspended','pending_deletion','deleted']){
    await pool.query('UPDATE users SET account_status=$2 WHERE user_id=$1',[user.user_id,status]);await assert.rejects(mobileIdentity(req(token.accessToken)));await assert.rejects(rotateSession(token.refreshToken,token.rotationId));
   }
   await pool.query("UPDATE users SET account_status='active',token_version=token_version+1 WHERE user_id=$1",[user.user_id]);await assert.rejects(mobileIdentity(req(token.accessToken)));
   user=(await pool.query('SELECT * FROM users WHERE user_id=$1',[user.user_id])).rows[0];
   const fresh=await createSession(user);await pool.query("UPDATE mobile_auth_sessions SET created_at=NOW()-INTERVAL '32 days',expires_at=NOW()-INTERVAL '1 day' WHERE id=$1",[jwt.decode(fresh.accessToken).sid]);await assert.rejects(mobileIdentity(req(fresh.accessToken)));await assert.rejects(rotateSession(fresh.refreshToken,fresh.rotationId));
  });
  await t.test('unverified email gate and consent stay effective',async()=>{
   const token=await createSession(user);const request=req(token.accessToken);const identity=await mobileIdentity(request);assert.equal(identity.userId,user.user_id);
   let denied;await new Promise(resolve=>requireVerifiedEmail({userId:user.user_id},{status(code){denied=code;return this;},json(){resolve();}},()=>resolve()));assert.equal(denied,403);
   await pool.query("UPDATE users SET terms_policy_version='old' WHERE user_id=$1",[user.user_id]);assert.equal((await http('/api/users/profile',undefined,{Authorization:`Bearer ${token.accessToken}`})).status,428);
   assert.equal((await http('/api/auth/consent',{dateOfBirth:'1990-01-01',acceptedTerms:true},{Authorization:`Bearer ${token.accessToken}`})).status,200);
   assert.equal((await http('/api/users/profile/setup',{full_name:'Stage A Test'},{Authorization:`Bearer ${token.accessToken}`})).status,200);
   assert.equal((await http('/api/auth/me',undefined,{Authorization:`Bearer ${token.accessToken}`})).body.user.fullName,'Stage A Test');
  });
  await t.test('website login/logout and password recovery endpoints remain compatible',async()=>{
   const r=await http('/api/auth/login',{email:emails[0],password});assert.equal(r.status,200);assert.equal(r.body.accessToken,undefined);assert.ok(r.cookie.includes('HttpOnly'));
   const mobile=await createSession(user);const out=await http('/api/auth/logout',{}, {Cookie:r.cookie.split(';')[0]});assert.equal(out.status,200);
   // Existing global logout version update is deliberately asynchronous.
   for(let i=0;i<20;i++){const row=(await pool.query('SELECT token_version FROM users WHERE user_id=$1',[user.user_id])).rows[0];if(row.token_version!==user.token_version)break;await new Promise(r=>setTimeout(r,20));}
   await assert.rejects(mobileIdentity(req(mobile.accessToken)));
   assert.equal((await http('/api/auth/forgot-password',{email:emails[0]})).status,200);
   assert.equal((await http('/api/auth/reset-password',{token:'invalid',password})).status,400);
  });
  await t.test('website email verification and password reset consume real hashed tokens',async()=>{
   const verification=crypto.randomBytes(32).toString('hex');
   await pool.query("INSERT INTO auth_tokens(user_id,type,token_hash,expires_at) VALUES ($1,'email_verification',$2,NOW()+INTERVAL '1 hour')",[user.user_id,hashToken(verification)]);
   assert.equal((await http('/api/auth/verify-email',{token:verification})).status,200);
   assert.equal((await http('/api/auth/verify-email',{token:verification})).status,400);
   const reset=crypto.randomBytes(32).toString('hex'),newPassword=crypto.randomBytes(18).toString('hex');
   await pool.query("INSERT INTO auth_tokens(user_id,type,token_hash,expires_at) VALUES ($1,'password_reset',$2,NOW()+INTERVAL '1 hour')",[user.user_id,hashToken(reset)]);
   assert.equal((await http('/api/auth/reset-password',{token:reset,password:newPassword})).status,200);
   assert.equal((await http('/api/auth/reset-password',{token:reset,password:newPassword})).status,400);
   assert.equal((await http('/api/auth/login',{email:emails[0],password:newPassword})).status,200);
  });
 } finally {
  await new Promise(resolve=>server.close(resolve));
  // Wait for non-blocking verification/recovery token writes, then remove only
  // this run's unique synthetic accounts and their own dependent credentials.
  await new Promise(resolve=>setTimeout(resolve,300));
  await pool.query('DELETE FROM mobile_auth_sessions WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[emails]);
  await pool.query('DELETE FROM auth_tokens WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[emails]);
  await pool.query('DELETE FROM profiles WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[emails]);
  await pool.query('DELETE FROM users WHERE email=ANY($1)',[emails]);await pool.end();
 }
});
