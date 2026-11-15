import { createHash } from 'node:crypto';
import { LAUNCH_POLICY } from './launchPolicy.js';
export function billingConfiguration(env=process.env,{requirePrices=true}={}) {
  const live=env.BILLING_ENABLED==='live',key=env.STRIPE_SECRET_KEY||'';
  const test=env.BILLING_ENABLED==='test'&&env.NODE_ENV!=='production'&&key.startsWith('sk_test_');
  const origin=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash;}catch{return false;}};
  const configuredLive=live&&env.NODE_ENV==='production'&&key.startsWith('sk_live_')
    && /^acct_[A-Za-z0-9]+$/.test(env.STRIPE_PLATFORM_ACCOUNT_ID||'')
    && /^ep-[a-z0-9-]+$/.test(env.BILLING_NEON_ENDPOINT||'')&&env.BILLING_NEON_ENDPOINT!=='ep-fancy-cherry-at7zftnq'
    && /^[A-Za-z0-9_-]+$/.test(env.BILLING_NEON_DATABASE||'')
    && /^br-[a-z0-9-]+$/.test(env.BILLING_NEON_BRANCH||'')&&env.BILLING_NEON_BRANCH!=='br-holy-poetry-atkl4gsc'
    && env.BILLING_APPROVED_POLICY_VERSION===LAUNCH_POLICY.version
    && ['BILLING_LEGAL_APPROVAL_REFERENCE','BILLING_TAX_APPROVAL_REFERENCE','BILLING_RELEASE_APPROVAL_REFERENCE','BILLING_RETRY_DISPOSITION_REFERENCE'].every(k=>typeof env[k]==='string'&&env[k].trim().length>=10)
    && env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')&&env.STRIPE_CONNECT_WEBHOOK_SECRET?.startsWith('whsec_')
    && env.STRIPE_WEBHOOK_SECRET!==env.STRIPE_CONNECT_WEBHOOK_SECRET
    && origin(env.CLIENT_URL)&&origin(env.BILLING_CALLBACK_ORIGIN)&&typeof env.JWT_SECRET==='string'&&env.JWT_SECRET.length>=32
    && (!requirePrices||(/^price_[A-Za-z0-9]+$/.test(env.STRIPE_PLUS_MONTHLY_PRICE_ID||'')&&/^price_[A-Za-z0-9]+$/.test(env.STRIPE_PLUS_ANNUAL_PRICE_ID||'')
    && env.STRIPE_PLUS_MONTHLY_PRICE_ID!==env.STRIPE_PLUS_ANNUAL_PRICE_ID));
  return { live, enabled:Boolean(test||configuredLive), purchasesEnabled:Boolean(test||(configuredLive&&env.BILLING_PURCHASES_ENABLED==='1')), platform:env.STRIPE_PLATFORM_ACCOUNT_ID, endpoint:env.BILLING_NEON_ENDPOINT, branch:env.BILLING_NEON_BRANCH, database:env.BILLING_NEON_DATABASE };
}
export const expectedLiveMode=()=>process.env.BILLING_ENABLED==='live';
export function stripeModeMatches(object) {
  return object?.livemode===expectedLiveMode() || (!expectedLiveMode()&&process.env.P71B_ISOLATED==='1'&&object?.livemode===undefined);
}
export function configurationFingerprint(env=process.env) {
  return createHash('sha256').update(JSON.stringify([env.BILLING_ENABLED,env.NODE_ENV,env.DATABASE_URL,env.STRIPE_SECRET_KEY,env.STRIPE_PLATFORM_ACCOUNT_ID,env.BILLING_NEON_ENDPOINT,env.BILLING_NEON_BRANCH,env.BILLING_NEON_DATABASE,env.BILLING_APPROVED_POLICY_VERSION,env.BILLING_LEGAL_APPROVAL_REFERENCE,env.BILLING_TAX_APPROVAL_REFERENCE,env.BILLING_RELEASE_APPROVAL_REFERENCE,env.BILLING_RETRY_DISPOSITION_REFERENCE,env.STRIPE_WEBHOOK_SECRET,env.STRIPE_CONNECT_WEBHOOK_SECRET,env.CLIENT_URL,env.BILLING_CALLBACK_ORIGIN,env.STRIPE_PLUS_MONTHLY_PRICE_ID,env.STRIPE_PLUS_ANNUAL_PRICE_ID])).digest('hex');
}
let verified=null,namespace=null;
export function forgetVerifiedRuntime(){verified=null;}
export function rememberVerifiedRuntime(countryReady,now=Date.now()){verified={fingerprint:configurationFingerprint(),until:now+60000,countryReady};}
export function runtimeVerified(now=Date.now()){return Boolean(verified&&verified.fingerprint===configurationFingerprint()&&verified.until>now);}
export function runtimeCountryReady(){return runtimeVerified()&&verified.countryReady;}

export function namespaceVerified(now=Date.now()){return Boolean(namespace&&namespace.fingerprint===configurationFingerprint()&&namespace.until>now);}
export function rememberVerifiedNamespace(){namespace={fingerprint:configurationFingerprint(),until:Date.now()+60000};}
export function forgetVerifiedNamespace(){namespace=null;}
