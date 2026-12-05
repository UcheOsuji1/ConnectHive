// Isolated contract tests. SQL is mocked: these are NOT PostgreSQL lock/DDL tests.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createDevEmail } from './mobile-dev-email.mjs';

process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
process.env.MOBILE_AUTH_ENABLED = 'true';
process.env.NODE_ENV = 'test';
process.env.GOOGLE_CLIENT_ID = 'synthetic-stage-a.apps.googleusercontent.com';
const users = new Map(), sessions = new Map();
const verificationTokens = new Map();
let queries = 0, tail = Promise.resolve();
const policy = 'v2-2026-10';
const copy = value => value ? structuredClone(value) : undefined;
async function query(sql, params = []) {
  queries++;
  const s = sql.replace(/\s+/g, ' ').trim();
  const [a,b,c,d,e,f] = params;
  let rows = [];
  if (s.startsWith('INSERT INTO mobile_auth_sessions') && s.includes('SELECT $1')) {
    const u = users.get(c);
    if (u?.account_status === 'active' && u.token_version === d) {
      const row = { id:a, session_id:a, user_id:c, token_version:d, refresh_hash:b, expires_at:new Date(Date.now()+30*864e5), consumed_at:null, revoked_at:null };
      sessions.set(a,row); rows=[copy(row)];
    }
  } else if (s.startsWith('INSERT INTO mobile_auth_sessions')) {
    sessions.set(a,{ id:a, session_id:b, user_id:c, token_version:d, refresh_hash:e, expires_at:f, consumed_at:null, revoked_at:null });
  } else if (s.startsWith('SELECT * FROM mobile_auth_sessions WHERE refresh_hash')) {
    rows=[...sessions.values()].filter(row=>row.refresh_hash===a).map(copy);
  } else if (s.startsWith('SELECT * FROM mobile_auth_sessions WHERE id')) {
    rows=sessions.has(a)?[copy(sessions.get(a))]:[];
  } else if (s.startsWith('UPDATE mobile_auth_sessions SET consumed_at')) {
    Object.assign(sessions.get(a),{ consumed_at:new Date(), rotation_hash:b, successor_id:c });
  } else if (s.startsWith('UPDATE mobile_auth_sessions SET revoked_at')) {
    const token=[...sessions.values()].find(row=>row.refresh_hash===a);
    if(token) sessions.get(token.session_id).revoked_at=new Date();
  } else if (s.startsWith('SELECT u.user_id,u.token_version')) {
    const root=sessions.get(a), u=users.get(b);
    if(root && root.id===root.session_id && root.user_id===b && !root.revoked_at && new Date(root.expires_at)>new Date() && root.token_version===c && u) rows=[copy(u)];
  } else if (s.startsWith('SELECT') && s.includes('FROM users')) {
    const u=s.includes('WHERE email =')?[...users.values()].find(u=>u.email===a):users.get(a);
    if(u) rows=[copy(u)];
  } else if (s.startsWith('INSERT INTO users')) {
    const id=crypto.randomUUID(),u={ user_id:id,email:a,password_hash:b,date_of_birth:c,terms_policy_version:d,account_status:'active',token_version:0,email_verified:false,created_at:new Date(),member_id:'TEST' };
    users.set(id,u); rows=[copy(u)];
  } else if (s.startsWith('UPDATE users SET token_version')) {
    users.get(a).token_version++;
  } else if (s.startsWith('UPDATE users SET date_of_birth')) {
    Object.assign(users.get(a),{date_of_birth:b,terms_policy_version:c});
  } else if (s.startsWith('DELETE FROM auth_tokens') && b === 'email_verification') {
    for (const [hash, token] of verificationTokens) {
      if (token.user_id === a) verificationTokens.delete(hash);
    }
  } else if (s.startsWith('INSERT INTO auth_tokens') && s.includes("'email_verification'")) {
    verificationTokens.set(b, { id: b, user_id: a, expires_at: c, used_at: null });
  } else if (s.startsWith('SELECT id, user_id, used_at, expires_at FROM auth_tokens')) {
    if (verificationTokens.has(a)) rows = [copy(verificationTokens.get(a))];
  } else if (s.startsWith('UPDATE auth_tokens SET used_at')) {
    verificationTokens.get(a).used_at = new Date();
  } else if (s.startsWith('UPDATE users SET email_verified')) {
    users.get(a).email_verified = true;
  } else if (s.startsWith('UPDATE users SET last_login') || s.includes('auth_tokens') || s.includes('FROM profiles') || s.includes('FROM hive_members') || s.includes('FROM auth_identities')) {
    // Deliberately no network email, profile or membership fixtures in this suite.
  } else { throw new Error('Unexpected fixture query'); }
  return { rows };
}
await mock.module(new URL('../db/index.js',import.meta.url).href,{ namedExports:{ query, getClient:async()=> {
  let unlock;
  return { query:async(sql,params)=> {
    if(sql==='BEGIN') return {rows:[]};
    if(sql==='COMMIT'||sql==='ROLLBACK') { unlock?.(); unlock=null; return {rows:[]}; }
    if(sql.includes('FOR UPDATE')) { const previous=tail; tail=new Promise(resolve=>{unlock=resolve;}); await previous; }
    return query(sql,params);
  }, release:()=>unlock?.() };
} }});
const noop=async()=>{};
await mock.module(new URL('../realtime/socket.js',import.meta.url).href,{ namedExports:{ disconnectUserSockets:()=>{} }});
await mock.module(new URL('../lib/billingStore.js',import.meta.url).href,{ namedExports:{ financialBlockers:async()=>[],assertNoFinancialBlockers:noop,expireEntitlements:noop }});
await mock.module(new URL('../lib/activity.js',import.meta.url).href,{ namedExports:{ touchLastActive:()=>{} }});
const sentMail = [];
const devEmail = createDevEmail({
  MOBILE_DEV_EMAIL_RECIPIENT: 'new@example.invalid',
  MOBILE_DEV_EMAIL_CLIENT_URL: 'https://stage-a.ngrok-free.dev',
  EMAIL_FROM: 'dev@example.invalid',
  RESEND_API_KEY: 'mock-key',
}, () => ({ emails: { send: async (message) => { sentMail.push(message); return { data: { id: 'mock' } }; } } }));
process.env.CLIENT_URL = devEmail.origin;
const { setEmailTransport } = await import('../lib/email.js');
setEmailTransport(devEmail.transport);
const { default:routes }=await import('../routes/auth.js');
const { requireAuth }=await import('../middleware/auth.js');
const { requireConsent }=await import('../middleware/consent.js');
const { createSession,rotateSession,revokeSession,mobileIdentity,SessionError,MOBILE_AUDIENCE,MOBILE_ISSUER }=await import('../lib/mobileSessions.js');
const { hashToken }=await import('../lib/authTokens.js');
const app=express();app.use(express.json(),cookieParser());app.use('/api/auth',routes);app.use('/api',requireConsent);
app.get('/api/users/profile',requireAuth,(req,res)=>res.json({userId:req.userId}));
app.get('/api/hives',requireAuth,(req,res)=>res.json({ok:true}));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
async function http(path,body,headers={}) {
  const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')};
}
function request(token,path='/api/auth/me') {return {headers:{authorization:`Bearer ${token}`},cookies:{},method:'GET',originalUrl:path};}
const password=crypto.randomBytes(18).toString('hex');
const fixture={user_id:crypto.randomUUID(),email:'stage-a@example.invalid',password_hash:await bcrypt.hash(password,10),account_status:'active',token_version:0,email_verified:true,date_of_birth:'1990-01-01',terms_policy_version:policy};
users.set(fixture.user_id,fixture);
test('Stage A isolated contracts',async t=>{
 try {
  let browserCookie;
  await t.test('website login retains cookie-only seven-day contract',async()=>{
    const r=await http('/api/auth/login',{email:fixture.email,password});assert.equal(r.status,200);assert.ok(r.cookie.includes('HttpOnly'));assert.ok(r.cookie.includes('SameSite=Lax'));assert.equal(r.body.accessToken,undefined);
    browserCookie=r.cookie.split(';')[0];const payload=jwt.verify(browserCookie.slice(6),process.env.JWT_SECRET);assert.equal(payload.exp-payload.iat,604800);
    assert.equal((await http('/api/auth/me',undefined,{Cookie:browserCookie})).status,200);
  });
  await t.test('existing website Google redirect still creates its state cookie',async()=>{
    const r=await fetch(base+'/api/auth/google',{redirect:'manual'});assert.equal(r.status,302);
    assert.ok(r.headers.get('set-cookie').includes('oauth_state='));assert.equal(new URL(r.headers.get('location')).hostname,'accounts.google.com');
  });
  await t.test('default-off mobile endpoints do not query session store',async()=>{
    process.env.MOBILE_AUTH_ENABLED='false';const before=queries;assert.equal((await http('/api/auth/mobile/login',{email:fixture.email,password})).status,404);assert.equal(queries,before);process.env.MOBILE_AUTH_ENABLED='true';
  });
  await t.test('incorrect and Google-only credentials rejected without sessions',async()=>{
    const count=sessions.size;assert.equal((await http('/api/auth/mobile/login',{email:fixture.email,password:'incorrect'})).status,401);
    const saved=fixture.password_hash;fixture.password_hash=null;assert.equal((await http('/api/auth/mobile/login',{email:fixture.email,password})).status,401);fixture.password_hash=saved;assert.equal(sessions.size,count);
  });
  await t.test('shared signup enforces age, password and terms; no mobile cookie',async()=>{
    for(const body of [{email:'new@example.invalid',password:'short',acceptedTerms:true,dateOfBirth:'1990-01-01'},{email:'new@example.invalid',password,acceptedTerms:false,dateOfBirth:'1990-01-01'},{email:'new@example.invalid',password,acceptedTerms:true,dateOfBirth:'2020-01-01'}]) assert.equal((await http('/api/auth/mobile/register',body)).status,400);
    const r=await http('/api/auth/mobile/register',{email:'new@example.invalid',password,acceptedTerms:true,dateOfBirth:'1990-01-01'});assert.equal(r.status,201);assert.equal(r.cookie,null);assert.ok(r.body.accessToken);assert.equal([...users.values()].find(u=>u.email==='new@example.invalid').email_verified,false);
    assert.equal(sentMail.length, 1);
    const headers = { Authorization: `Bearer ${r.body.accessToken}` };
    assert.equal((await http('/api/auth/resend-verification', {}, headers)).status, 200);
    assert.equal(sentMail.length, 2);
    const links = sentMail.map(({ text }) => new URL(text.match(/https:\/\/\S+\/verify-email\?token=[a-f0-9]+/)[0]));
    assert.ok(links.every((link) => link.origin === devEmail.origin));
    assert.equal((await http('/api/auth/verify-email', { token: links[0].searchParams.get('token') })).status, 400);
    assert.equal((await http('/api/auth/verify-email', { token: links[1].searchParams.get('token') })).status, 200);
    assert.equal((await http('/api/auth/me', undefined, headers)).body.user.emailVerified, true);
  });
  await t.test('mobile tokens are five minutes, hash-only storage, and domain separated',async()=>{
    const r=await http('/api/auth/mobile/login',{email:fixture.email,password});assert.equal(r.status,200);assert.equal(r.cookie,null);assert.equal(r.body.expiresIn,300);
    assert.equal(jwt.decode(r.body.accessToken).exp-jwt.decode(r.body.accessToken).iat,300);
    assert.throws(()=>jwt.verify(r.body.accessToken,process.env.JWT_SECRET));
    assert.equal(JSON.stringify([...sessions.values()]).includes(r.body.refreshToken),false);assert.ok([...sessions.values()].some(row=>row.refresh_hash===hashToken(r.body.refreshToken)));
    assert.ok(await mobileIdentity(request(r.body.accessToken)));
    assert.equal((await http('/api/auth/me',undefined,{Authorization:`Bearer ${r.body.accessToken}`})).status,200);
  });
  await t.test('parallel same-operation rotation is idempotent; competing operation never revokes',async()=>{
    const token=await createSession(fixture);const [a,b]=await Promise.all([rotateSession(token.refreshToken,token.rotationId),rotateSession(token.refreshToken,token.rotationId)]);assert.equal(a.refreshToken,b.refreshToken);assert.equal(a.rotationId,b.rotationId);assert.equal(a.sessionExpiresAt,token.sessionExpiresAt);
    await assert.rejects(rotateSession(token.refreshToken,crypto.randomUUID()),error=>error instanceof SessionError&&error.status===409);
    assert.ok(await mobileIdentity(request(a.accessToken)));await rotateSession(a.refreshToken,a.rotationId);
    await assert.rejects(rotateSession(token.refreshToken,token.rotationId),error=>error.status===409);
  });
  await t.test('mobile logout immediately revokes access but preserves website cookie',async()=>{
    const token=await createSession(fixture);await revokeSession(token.refreshToken);await revokeSession(token.refreshToken);
    await assert.rejects(mobileIdentity(request(token.accessToken)));await assert.rejects(rotateSession(token.refreshToken,token.rotationId));
    assert.equal((await http('/api/auth/me',undefined,{Cookie:browserCookie})).status,200);
  });
  await t.test('retry window expires without revoking the active successor',async()=>{
    const original=await createSession(fixture),next=await rotateSession(original.refreshToken,original.rotationId);
    sessions.get(jwt.decode(original.accessToken).sid).consumed_at=new Date(Date.now()-61000);
    await assert.rejects(rotateSession(original.refreshToken,original.rotationId),error=>error.status===409);
    assert.ok(await mobileIdentity(request(next.accessToken)));
  });
  await t.test('wrong issuer, audience, expiry, signature and scope rejected',async()=>{
    const token=await createSession(fixture),p=jwt.decode(token.accessToken);delete p.iat;delete p.exp;delete p.iss;delete p.aud;
    const signingKey=crypto.createHmac('sha256',process.env.JWT_SECRET).update('truehive.mobile.access.v1').digest();
    for(const options of [{issuer:'wrong',audience:MOBILE_AUDIENCE,expiresIn:300},{issuer:MOBILE_ISSUER,audience:'wrong',expiresIn:300},{issuer:MOBILE_ISSUER,audience:MOBILE_AUDIENCE,expiresIn:-1}]) await assert.rejects(mobileIdentity(request(jwt.sign(p,signingKey,{algorithm:'HS256',...options}))));
    await assert.rejects(mobileIdentity(request(token.accessToken,'/api/hives')));
    await assert.rejects(mobileIdentity({...request(token.accessToken),cookies:{token:browserCookie.slice(6)}}));
  });
  await t.test('suspension, deletion, absolute expiry and global version change reject mobile',async()=>{
    for(const status of ['suspended','pending_deletion','deleted']) {
      const token=await createSession(fixture);fixture.account_status=status;await assert.rejects(mobileIdentity(request(token.accessToken)));await assert.rejects(rotateSession(token.refreshToken,token.rotationId));fixture.account_status='active';
    }
    const expired=await createSession(fixture);sessions.get(jwt.decode(expired.accessToken).sid).expires_at=new Date(0);await assert.rejects(mobileIdentity(request(expired.accessToken)));await assert.rejects(rotateSession(expired.refreshToken,expired.rotationId));
    const version=await createSession(fixture);fixture.token_version++;await assert.rejects(mobileIdentity(request(version.accessToken)));await assert.rejects(rotateSession(version.refreshToken,version.rotationId));
  });
  await t.test('consent cannot be bypassed with mobile bearer',async()=>{
    const token=await createSession(fixture);fixture.terms_policy_version='old';const h={Authorization:`Bearer ${token.accessToken}`};assert.equal((await http('/api/users/profile',undefined,h)).status,428);
    assert.equal((await http('/api/auth/me',undefined,h)).body.user.needsConsent,true);fixture.terms_policy_version=policy;assert.equal((await http('/api/users/profile',undefined,h)).status,200);
  });
  await t.test('website logout retains global invalidation behavior',async()=>{
    const login=await http('/api/auth/login',{email:fixture.email,password});const token=await createSession(fixture);const before=fixture.token_version;
    const r=await http('/api/auth/logout',{}, {Cookie:login.cookie.split(';')[0]});assert.equal(r.status,200);assert.ok(r.cookie);assert.equal(fixture.token_version,before+1);await assert.rejects(mobileIdentity(request(token.accessToken)));
  });
 } finally { await new Promise(resolve=>server.close(resolve)); }
});
