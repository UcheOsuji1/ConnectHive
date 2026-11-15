import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {LAUNCH_POLICY} from '../src/lib/launchPolicy.js';
if(process.env.BILLING_DEPLOY_APPROVED!=='1')throw Error('Explicit deployment approval is required.');
for(const action of ['--migrate','--bind']){
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('./prepare-live.mjs',import.meta.url)),'--execute',action,'--approved-release='+LAUNCH_POLICY.version],{env:process.env,stdio:'inherit',windowsHide:true});
 if(result.status!==0){process.exitCode=1;break;}
}
