import '../env.js';
import {stripe} from '../lib/stripe.js';
import {pool} from '../db/index.js';
import {startBillingJob} from './billingJob.js';
const {ensureBillingRuntime}=await import('../lib/billingRuntime.js');
await ensureBillingRuntime(stripe(),undefined,{force:true}); // Bind DB and Stripe identities before any worker write.
if(!process.env.DATABASE_URL)throw new Error('A billing database is required.');
const worker=startBillingJob({standalone:true});
if(!worker)throw Error('Billing worker configuration is disabled.');
const keepAlive=setInterval(()=>{},60_000);
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{clearInterval(keepAlive);await worker.stop();await pool.end();process.exit(0);});
