import {query} from '../db/index.js';
import {billingConfiguration,configurationFingerprint,runtimeVerified,runtimeCountryReady,rememberVerifiedRuntime,forgetVerifiedRuntime,namespaceVerified,rememberVerifiedNamespace,forgetVerifiedNamespace} from './billingMode.js';
const fail=message=>{throw Object.assign(new Error(message),{status:503,code:'billing_runtime_not_ready'});};
export const COUNTRY_CONTROL_VERSION='us-billing-country-block-v1';
export async function countryControlReady(account,db={query}) {
  const {rows:[row]}=await db.query(`SELECT 1 FROM billing_country_controls WHERE account_id=$1 AND platform_id=$2 AND control_version=$3 AND verified_until>NOW()`,[account,process.env.STRIPE_PLATFORM_ACCOUNT_ID,COUNTRY_CONTROL_VERSION]);return Boolean(row);
}
export async function verifyProductionIdentity(sdk,db={query},env=process.env,configurationOptions={}) {
 const c=billingConfiguration(env,configurationOptions);if(!c.live||!c.enabled)fail('Approved live billing configuration is incomplete.');
 await verifyDatabaseIdentity(db,env);
 const account=await sdk.accounts.retrieve(),balance=await sdk.balance.retrieve();
 if(account.id!==c.platform||account.country!=='US'||balance.livemode!==true)fail('Live Stripe platform identity mismatch.');
 return {...c,platformReady:account.charges_enabled===true&&account.payouts_enabled===true&&account.details_submitted===true};
}
async function verifyDatabaseIdentity(db,env=process.env){
 const c=billingConfiguration(env);
 if(!c.live||!c.platform||!c.endpoint||!c.branch||!c.database)fail('Production database identity configuration is incomplete.');
 let target;try{target=new URL(env.DATABASE_URL);}catch{fail('Production database target is missing.');}
 if(!target.hostname.endsWith('.neon.tech')||target.hostname.split('.')[0].replace(/-pooler$/,'')!==c.endpoint||target.pathname!=='/'+c.database)fail('Production database endpoint mismatch.');
 const {rows:[branch]}=await db.query("SELECT current_setting('neon.branch_id',true) AS id");if(branch?.id!==c.branch)fail('Production database branch mismatch.');
 const {rows:[database]}=await db.query('SELECT current_database() AS database,current_schema() AS schema');if(database?.database!==c.database||database?.schema!=='public')fail('Production database/schema mismatch.');
 return c;
}
export async function ensureDatabaseNamespace(db={query}){
 if(process.env.BILLING_ENABLED!=='live')return;
 if(namespaceVerified())return;
 try{const c=await verifyDatabaseIdentity(db);const {rows:[binding]}=await db.query('SELECT platform_id,livemode FROM billing_environment WHERE singleton=TRUE');if(binding?.platform_id!==c.platform||binding?.livemode!==true)fail('Production billing namespace is not bound to this live platform.');rememberVerifiedNamespace();}
 catch(error){forgetVerifiedNamespace();throw error;}
}
export async function ensureBillingRuntime(sdk,db={query},{force=false}={}) {
 if(process.env.BILLING_ENABLED!=='live')return;
 const fingerprint=configurationFingerprint();
 if(!force&&runtimeVerified())return;
 try {
 await ensureDatabaseNamespace(db);
 const c=await verifyProductionIdentity(sdk,db);
 const {rows:[binding]}=await db.query('SELECT platform_id,livemode FROM billing_environment WHERE singleton=TRUE');
 if(binding?.platform_id!==c.platform||binding.livemode!==true)fail('Production billing namespace is not bound to this live platform.');
 const countryReady=c.platformReady&&await countryControlReady(c.platform,db);
 if(fingerprint!==configurationFingerprint())fail('Billing configuration changed during verification.');
 rememberVerifiedRuntime(countryReady);
 } catch(error){forgetVerifiedRuntime();throw error;}
}
export async function requireLivePurchases(sdk,account='platform',db={query}) {
 if(process.env.BILLING_ENABLED!=='live')return;
 await ensureBillingRuntime(sdk,db);
 const c=billingConfiguration();if(!c.purchasesEnabled)fail('New paid purchases are paused.');
 if(!runtimeCountryReady())fail('U.S. pre-payment country controls or platform eligibility require verification.');
 if(!await countryControlReady(account==='platform'?c.platform:account,db))fail('U.S. pre-payment country controls require verification before purchasing.');
}
export function assertUsPaidInvoice(invoice) {
 if(process.env.BILLING_ENABLED!=='live')return;
 const charge=invoice.charge;
 if(invoice.currency!=='usd'||!charge||typeof charge==='string'||charge.livemode!==true||charge.currency!=='usd'||charge.billing_details?.address?.country!=='US'||invoice.customer_address?.country!=='US')
   throw Object.assign(new Error('Verified U.S. payment evidence is required; review country controls.'),{status:400,code:'billing_country_evidence_invalid'});
}

export function assertLiveCheckoutConsent(session,policyVersion) {
 if(process.env.BILLING_ENABLED!=='live')return;
 if(session.livemode!==true||session.status!=='complete'||session.consent?.terms_of_service!=='accepted'||session.customer_details?.address?.country!=='US'||!policyVersion||session.metadata?.truehive_policy_version!==policyVersion)
  throw Object.assign(new Error('Verified U.S. Checkout and billing consent are required.'),{status:400,code:'billing_consent_invalid'});
}
