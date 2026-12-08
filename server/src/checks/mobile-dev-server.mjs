// Explicit development-only mobile auth server. No jobs, billing, or production.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createDevEmail } from './mobile-dev-email.mjs';

if (process.env.NODE_ENV === 'production') throw new Error('Development server refuses production mode');
const config=dotenv.parse(fs.readFileSync(process.env.MOBILE_AUTH_DEV_ENV_FILE ?? 'C:/Users/osuji/ConnectHive1/server/.env'));
const url=new URL(config.DATABASE_URL);
if(url.hostname.includes('ep-wild-frog-at0sgrd0') || url.hostname!=='ep-fancy-cherry-at7zftnq-pooler.c-9.us-east-1.aws.neon.tech') throw new Error('Not the approved dev database');
if(!config.JWT_SECRET) throw new Error('Existing development signing configuration missing');
url.searchParams.delete('sslmode');url.searchParams.delete('channel_binding');
process.env.DATABASE_URL=url.href;
process.env.JWT_SECRET=config.JWT_SECRET;
for (const name of ['MOBILE_GOOGLE_IOS_CLIENT_ID', 'MOBILE_GOOGLE_SERVER_CLIENT_ID', 'MOBILE_APPLE_CLIENT_ID']) {
  if (config[name] && !process.env[name]) process.env[name] = config[name];
}

process.env.NODE_ENV='development';process.env.MOBILE_AUTH_ENABLED='true';process.env.MOBILE_AUTH_DEV_ONLY='1';
process.env.CLIENT_URL='http://localhost:5173';
process.env.RESEND_API_KEY='';
if(process.env.MOBILE_DEV_SEND_EMAIL==='1') {
  const { origin, transport } = createDevEmail(config);
  process.env.CLIENT_URL = origin;
  const { setEmailTransport } = await import('../lib/email.js');
  setEmailTransport(transport);
}
const {pool}=await import('../db/index.js');
const {default:authRoutes}=await import('../routes/auth.js');
const {default:userRoutes}=await import('../routes/users.js');
const {requireConsent}=await import('../middleware/consent.js');
const { allowsMobileCommunityRoute } = await import('../lib/mobileCommunityScope.js');
const { default: hiveRoutes } = await import('../routes/hives.js');
const { default: postRoutes } = await import('../routes/posts.js');
const { default: eventRoutes } = await import('../routes/events.js');
const { default: notificationRoutes } = await import('../routes/notifications.js');

const {rows:[schema]}=await pool.query("SELECT to_regclass('public.mobile_auth_sessions') IS NOT NULL AS ready");
if (process.env.MOBILE_APPLE_CLIENT_ID) {
  const { rows: [apple] } = await pool.query("SELECT to_regclass('public.mobile_apple_used_nonces') IS NOT NULL AS ready");
  if (!apple.ready) { await pool.end(); throw new Error('Apply the standalone Stage B mobile migration first'); }
}
if(!schema.ready) { await pool.end();throw new Error('Standalone dev mobile migration must be applied first'); }
const app=express();
app.set('trust proxy',1);
app.use(cors({origin:['http://localhost:5173','http://localhost:5197'],credentials:true}));
app.use(express.json({limit:'16kb'}),cookieParser());
app.get('/api/health',(_req,res)=>res.json({status:'ok',environment:'mobile-dev-only'}));
app.get('/api/config',(_req,res)=>res.json({googleSignIn:false}));
// Keep the website's redirect-based OAuth outside this mobile development harness.
app.use('/api/auth/google',(_req,res)=>res.status(404).json({error:'Not available in this mobile development harness'}));
app.use('/api/auth',authRoutes);
app.use('/api',requireConsent);
app.use('/api/users',userRoutes);
// Mirror the mobile allowlist before entering the existing product routers.
const communityOnly = (req, res, next) => allowsMobileCommunityRoute(req.method, req.originalUrl)
  ? next() : res.status(404).json({ error: 'Not found' });
app.use('/api/hives', communityOnly, hiveRoutes);
app.use('/api/posts', communityOnly, postRoutes);
app.use('/api/events', communityOnly, eventRoutes);
app.use('/api/notifications', communityOnly, notificationRoutes);
// Optional unchanged website build serves its existing recovery/verification UI
// through the SAME dev tunnel. No separate recovery service or database.
const webDir=fileURLToPath(new URL('../../../client/dist/',import.meta.url));
app.use(express.static(webDir));
app.get('*',(req,res,next)=>{
  if(req.path.startsWith('/api/')) return next();
  const index=`${webDir}/index.html`;
  if(!fs.existsSync(index))return res.status(503).send('Build the worktree client to preview website recovery screens.');
  return res.sendFile(index);
});
app.use((_req,res)=>res.status(404).json({error:'Not found'}));
app.use((_error,_req,res,_next)=>res.status(503).json({error:'Service temporarily unavailable'}));
const port=Number(process.env.MOBILE_AUTH_DEV_PORT ?? 5001);
const server=app.listen(port,'127.0.0.1',()=>console.log(`Mobile dev auth server: http://127.0.0.1:${port}. Approved dev DB only; no background jobs. Email: ${process.env.MOBILE_DEV_SEND_EMAIL==='1'?'enabled':'disabled'}.`));
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>{void pool.end().then(()=>process.exit(0));}));
