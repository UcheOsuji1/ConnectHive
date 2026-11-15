import {billingConfiguration,runtimeVerified,runtimeCountryReady} from './billingMode.js';
export function billingAvailability(env=process.env) {
 const c=billingConfiguration(env),ready=!c.live||runtimeVerified();
 return {purchasesEnabled:c.enabled&&c.purchasesEnabled&&ready&&(!c.live||runtimeCountryReady()),livePaymentsEnabled:c.live&&c.enabled&&ready,testMode:!c.live&&c.enabled};
}
