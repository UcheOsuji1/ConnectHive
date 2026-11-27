// Real website UI -> development-only API -> approved Neon dev DB.
// Only uniquely named disposable accounts; no production website requests.
import { chromium, webkit, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from '../../../server/node_modules/pg/lib/index.js';
import dotenv from '../../../server/node_modules/dotenv/lib/main.js';

const url=new URL(dotenv.parse(fs.readFileSync('C:/Users/osuji/ConnectHive1/server/.env')).DATABASE_URL);
if(url.hostname.includes('ep-wild-frog-at0sgrd0')||url.hostname!=='ep-fancy-cherry-at7zftnq-pooler.c-9.us-east-1.aws.neon.tech')throw new Error('Not approved dev DB');
url.searchParams.delete('sslmode');url.searchParams.delete('channel_binding');
const pool=new pg.Pool({connectionString:url.href,ssl:{rejectUnauthorized:true},application_name:'truehive-mobile-browser-regression'});
const names=[];
const origin='http://localhost:5197',api='http://localhost:5001';
try {
 for(const [name,type] of [['Chromium',chromium],['WebKit',webkit]]) {
  const browser=await type.launch({headless:true});
  const context=await browser.newContext();
  const page=await context.newPage();
  const email=`stage-a-browser-${crypto.randomUUID()}@mobile-stage-a.invalid`,password=crypto.randomBytes(18).toString('hex');names.push(email);
  try {
   // Real signup form and same backend registration rules.
   await page.goto(origin+'/signup?next=/profile-setup');
   await page.getByLabel('Date of Birth',{exact:true}).fill('1990-01-01');
   await page.getByLabel('Email Address',{exact:true}).fill(email);
   await page.locator('#su-pw').fill(password);
   await page.locator('#su-agree').check();
   await page.getByRole('button',{name:/Create Account & Continue/}).click();
   await page.waitForURL(url=>url.pathname==='/profile-setup');
   let me=await context.request.get(api+'/api/auth/me');expect(me.status()).toBe(200);
   expect((await me.json()).user.emailVerified).toBe(false);
   // Native transport is separate from the browser's ambient cookies.
   const native=await fetch(api+'/api/auth/mobile/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});expect(native.status).toBe(200);const tokens=await native.json();
   const out=await fetch(api+'/api/auth/mobile/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken:tokens.refreshToken})});expect(out.status).toBe(200);
   me=await context.request.get(api+'/api/auth/me');expect(me.status()).toBe(200);
   // Website global logout remains unchanged.
   await context.request.post(api+'/api/auth/logout',{data:{}});
   await page.goto(origin+'/login?next=/profile-setup');
   await page.getByLabel('Email Address',{exact:true}).fill(email);
   await page.locator('#signin-pw').fill('incorrect');
   await page.getByRole('button',{name:'Sign In to TrueHive',exact:true}).click();
   await expect(page.getByText('Invalid credentials.',{exact:true})).toBeVisible();
   await page.locator('#signin-pw').fill(password);
   await page.getByRole('button',{name:'Sign In to TrueHive',exact:true}).click();
   await page.waitForURL(url=>url.pathname==='/profile-setup');
   expect((await context.request.get(api+'/api/auth/me')).status()).toBe(200);
   console.log(`PASS ${name}: website signup, invalid/valid Sign In, cookie restore, independent mobile logout, website logout`);
  } finally {await context.close();await browser.close();}
 }
} finally {
 await new Promise(resolve=>setTimeout(resolve,300));
 await pool.query('DELETE FROM mobile_auth_sessions WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[names]);
 await pool.query('DELETE FROM auth_tokens WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[names]);
 await pool.query('DELETE FROM profiles WHERE user_id IN (SELECT user_id FROM users WHERE email=ANY($1))',[names]);
 await pool.query('DELETE FROM users WHERE email=ANY($1)',[names]);await pool.end();
}
