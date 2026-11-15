// Default is a credential-free plan. Execution requires explicit release approval
// in the command and secure production configuration. Never prints keys/secrets.
import {pathToFileURL,fileURLToPath} from 'node:url';
import {billingConfiguration,runtimeCountryReady} from '../src/lib/billingMode.js';
import {LAUNCH_POLICY} from '../src/lib/launchPolicy.js';
export async function provisionPlusCatalog(sdk,{createMissing=false}={}) {
 const products=await sdk.products.list({active:true,limit:100});if(products.has_more)throw Error('Catalog pagination requires review');
 if(products.data.some(p=>p.livemode!==true))throw Error('Live catalog mode mismatch');
 const candidates=products.data.filter(p=>p.name==='TrueHive Plus'&&p.livemode===true);if(candidates.length>1)throw Error('Ambiguous live Plus products');
 let product=candidates[0];
 if(!product){if(!createMissing)throw Error('Live Plus product missing');product=await sdk.products.create({id:'truehive_plus_live_v1',name:'TrueHive Plus',metadata:{truehive_catalog:'live-plus-v1'}},{idempotencyKey:'truehive-plus-live-product-v1'});}
 if(product.livemode!==true||!product.active)throw Error('Product mode/state mismatch');
 const prices=await sdk.prices.list({product:product.id,active:true,type:'recurring',limit:100});if(prices.has_more)throw Error('Price pagination requires review');
 if(prices.data.some(p=>p.livemode!==true))throw Error('Live price mode mismatch');
 const result={productId:product.id};
 for(const [interval,amount,key] of [['month',799,'monthlyPriceId'],['year',6999,'annualPriceId']]) {
  const matches=prices.data.filter(p=>p.active&&p.livemode===true&&p.unit_amount===amount&&p.currency==='usd'&&p.recurring?.interval===interval&&p.recurring.interval_count===1);
  if(matches.length>1)throw Error('Ambiguous live Plus price');let price=matches[0];
  if(!price){if(!createMissing)throw Error('Live Plus price missing');const lookup=`truehive-plus-live-${interval}-usd-${amount}-v1`;price=await sdk.prices.create({product:product.id,currency:'usd',unit_amount:amount,recurring:{interval},lookup_key:lookup},{idempotencyKey:lookup});}
  if(price.active!==true||(typeof price.product==='string'?price.product:price.product?.id)!==product.id||price.livemode!==true||price.currency!=='usd'||price.unit_amount!==amount||price.recurring?.interval!==interval||price.recurring.interval_count!==1)throw Error('Invalid created live price');result[key]=price.id;
 }
 return result;
}
async function main(){
 const args=process.argv.slice(2),actions=args.filter(x=>['--catalog','--migrate','--bind','--check'].includes(x));
 if(!args.includes('--execute')){console.log(JSON.stringify({mode:'PLAN_ONLY',policy:LAUNCH_POLICY.version,actions:['catalog: reuse/create live Plus catalog only','migrate: verified target + recorded backup approval required','bind: empty billing namespace only; no adoption of sandbox data','check: live identity/catalog/worker/country-control readiness'],financialOperations:0},null,2));return;}
 if(actions.length!==1||!args.includes('--approved-release='+LAUNCH_POLICY.version))throw Error('Explicit approved release and exactly one action required');
 const action=actions[0],config=billingConfiguration(process.env,{requirePrices:action!=='--catalog'});
 if(!config.enabled||!config.live)throw Error('Approved production configuration required');
 const expires=Date.parse(process.env.BILLING_RELEASE_EXPIRES_AT||'');
 if(action!=='--check'&&(!Number.isFinite(expires)||expires<=Date.now()||expires>Date.now()+86400000))throw Error('An unexpired release approval of at most 24 hours is required');
 if(action!=='--check'&&process.env.BILLING_PURCHASES_ENABLED==='1')throw Error('Pause purchases before release configuration or migration');
 const {default:Stripe}=await import('stripe');const {pool}=await import('../src/db/index.js');
 try{
 const sdk=new Stripe(process.env.STRIPE_SECRET_KEY,{apiVersion:'2025-02-24.acacia',maxNetworkRetries:2,timeout:15000});
 const {verifyProductionIdentity,ensureBillingRuntime,countryControlReady}=await import('../src/lib/billingRuntime.js');
 await verifyProductionIdentity(sdk,pool,process.env,{requirePrices:action!=='--catalog'});
 if(action==='--catalog'){console.log(JSON.stringify(await provisionPlusCatalog(sdk,{createMissing:true})));return;}
 if(['--migrate','--bind'].includes(action)&&(!process.env.BILLING_BACKUP_REFERENCE||process.env.BILLING_BACKUP_REFERENCE.length<10||!process.env.BILLING_MIGRATION_APPROVAL_REFERENCE||process.env.BILLING_MIGRATION_APPROVAL_REFERENCE.length<10))throw Error('Verified backup and migration approval references required');
 if(action==='--migrate'){
  const {spawnSync}=await import('node:child_process');const result=spawnSync(process.execPath,['src/db/migrate.js'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:process.env,stdio:'inherit',windowsHide:true});if(result.status!==0)throw Error('Migration failed');return;
 }
 if(action==='--bind'){
  const db=await pool.connect();try{await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('truehive-live-environment'))");
   const {rows:[existing]}=await db.query('SELECT platform_id,livemode FROM billing_environment WHERE singleton=TRUE');
   if(existing){if(existing.platform_id!==config.platform||existing.livemode!==true)throw Error('Foreign namespace binding');}
   else{const {rows:[counts]}=await db.query('SELECT (SELECT COUNT(*) FROM billing_accounts)+(SELECT COUNT(*) FROM billing_subscriptions)+(SELECT COUNT(*) FROM billing_events)+(SELECT COUNT(*) FROM billing_event_inbox) AS n');if(Number(counts.n)!==0)throw Error('Cannot adopt preexisting billing records; review required');await db.query('INSERT INTO billing_environment(singleton,platform_id,livemode) VALUES(TRUE,$1,TRUE)',[config.platform]);}
   await db.query('COMMIT');console.log('Live namespace bound; purchases remain controlled independently.');
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}return;
 }
 await ensureBillingRuntime(sdk,pool,{force:true});const catalog=await provisionPlusCatalog(sdk);if(catalog.monthlyPriceId!==process.env.STRIPE_PLUS_MONTHLY_PRICE_ID||catalog.annualPriceId!==process.env.STRIPE_PLUS_ANNUAL_PRICE_ID)throw Error('Pinned live catalog mismatch');
 if(!runtimeCountryReady()||!await countryControlReady(config.platform,pool))throw Error('Platform country control review required');
 const {rows:[ops]}=await pool.query(`SELECT EXISTS(SELECT 1 FROM billing_worker_heartbeats WHERE last_succeeded_at>NOW()-INTERVAL '120 seconds') AS worker_ok,(SELECT COUNT(*) FROM billing_event_inbox WHERE failed_at IS NOT NULL) AS quarantined,(SELECT COUNT(*) FROM billing_disputes WHERE balance_checked_at IS NULL) AS unknown_balances,(SELECT COUNT(*) FROM billing_tasks WHERE done_at IS NULL AND next_attempt_at<NOW()-INTERVAL '5 minutes') AS overdue_tasks`);
 if(!ops.worker_ok||Number(ops.quarantined)||Number(ops.unknown_balances)||Number(ops.overdue_tasks))throw Error('Worker/reconciliation readiness failed');console.log('Live preflight PASS; no payment or purchase flag was changed.');
 }finally{await pool.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(error=>{console.error('Release operation stopped:',error.code||error.type||'release_validation_failed');process.exitCode=1;});
