import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const base = process.env.HIVE_ACCEPTANCE_URL ?? 'http://localhost:5199';
const out = process.env.HIVE_SMOKE_SCREENSHOTS ?? process.env.TEMP + '/truehive-phase10b1';
fs.mkdirSync(out,{recursive:true});
const lines=fs.readFileSync(process.env.LOCALAPPDATA+'/TrueHive-3fc880b-local-accounts.txt','utf8').split(/\r?\n/);
const id=n=>lines.find(l=>l.startsWith(n+' ')).split(' ')[1];
const chat='/hive/'+id('Hive')+'/chat/'+id('General'),dm='/messages/'+id('DM');
const browser=await chromium.launch();
async function login(role){
const context=await browser.newContext();const page=await context.newPage();
const [,email,pw]=lines.find(l=>l.startsWith(role+'  ')).split(/\s+/);
await page.goto(base+'/login');await page.getByLabel('Email Address').fill(email);await page.getByLabel('Password',{exact:true}).fill(pw);
await page.getByRole('button',{name:'Sign In to TrueHive'}).click();await page.waitForURL(u=>u.pathname!='/login');return {page,context};
}
try{
const {page,context}=await login('owner');
for(const mode of ['light','dark']){
 await page.evaluate(mode=>localStorage.setItem('truehive-theme',mode),mode);
 for(const [width,height] of [[360,800],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]]){
  await page.setViewportSize({width,height});
  await page.goto(base+dm);const bubble=page.locator('.dm-bubble').first();await bubble.waitFor();
  const trigger=page.getByRole('button',{name:'Message actions'}).first();
  if(width<=390) await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-dm-after.png'});
  const b=await bubble.boundingBox();assert.ok(b.width>110,JSON.stringify({mode,width,b}));
  assert.equal(await page.getByRole('group',{name:'Message actions'}).count(),0);
  await trigger.focus();await page.keyboard.press('Enter');await page.getByRole('group',{name:'Message actions'}).waitFor();
  assert.equal(Math.round((await bubble.boundingBox()).width),Math.round(b.width));
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('group',{name:'Message actions'}).count(),0);
  assert.equal(await trigger.evaluate(n=>document.activeElement===n),true);
  await page.goto(base+chat);await page.getByRole('textbox',{name:'Message input'}).waitFor();
  await page.getByRole('button',{name:'Preview plan',exact:true}).first().waitFor();
  if(width<=390){
   const composer=await page.locator('.hc-composer').boundingBox();
   assert.ok(composer && composer.y+composer.height<=height,JSON.stringify({mode,width,composer}));
   const nav=page.getByRole('button',{name:'Show Hive navigation'});
   await nav.click();
   await page.getByRole('link',{name:'Hive Home',exact:true}).waitFor();
   await page.getByRole('button',{name:'Hide Hive navigation'}).click();
  }
  const geometry=()=>page.locator('.hc-messages').evaluate(e=>[e.clientWidth,e.scrollWidth]);
  let [c,w]=await geometry();assert.ok(w<=c+1,JSON.stringify({mode,width,c,w}));
  await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-chat-after.png'});
  if(width===1440 || width===390){
   const preview=page.getByRole('button',{name:'Preview plan',exact:true}).last();
   await preview.focus();
   await page.keyboard.press('Enter');
   const resource=page.getByRole('complementary',{name:'Link preview'});
   await resource.getByRole('link').waitFor();
   await resource.getByRole('button',{name:'Copy link'}).waitFor();
   await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-plan.png'});
   const hide=resource.getByRole('button',{name:'Hide preview'});
   assert.equal(await hide.evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('Enter');
   assert.equal(await preview.evaluate(el=>document.activeElement===el),true);
  }
  const appearance=page.getByRole('button',{name:'Chat appearance',exact:true});
  await appearance.click();
  const dialog=page.getByRole('dialog',{name:'Chat appearance'});
  await dialog.getByLabel('Message text').selectOption('large');
  assert.equal(await page.locator('.hc-root').getAttribute('data-chat-size'),'large');
  await dialog.getByLabel('Reduce chat motion').check();
  assert.equal(await page.locator('.hc-root').getAttribute('data-chat-motion'),'reduce');
  if(width===1440 || width===390) await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-appearance.png'});
  await dialog.getByLabel('Message text').selectOption('standard');
  await dialog.getByLabel('Reduce chat motion').uncheck();
  await page.keyboard.press('Escape');
  assert.equal(await appearance.evaluate(el=>document.activeElement===el),true);
  const overflow=page.getByLabel('More message actions').last();
  await overflow.focus();
  await page.keyboard.press('Enter');
  assert.equal(await overflow.evaluate(el=>el.parentElement.open),true);
  await page.keyboard.press('Escape');
  assert.equal(await overflow.evaluate(el=>el.parentElement.open),false);
  const plus=page.getByRole('button',{name:'Add to this message'});
  await plus.focus();await page.keyboard.press('Enter');await page.getByRole('menu',{name:'Add to this message'}).waitFor();
  if(width===1440 || width===390) await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-composer.png'});
  await page.keyboard.press('Tab');await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('menu',{name:'Add to this message'}).count(),0);
  assert.equal(await plus.evaluate(n=>document.activeElement===n),true);
  await plus.click();await page.mouse.click(12,12);
  assert.equal(await page.getByRole('menu',{name:'Add to this message'}).count(),0);
  if(width<=390){
   const picker=page.locator('.hc-composer-tools').getByRole('button',{name:'Emoji picker'});
   await picker.click();
   const emoji=page.getByRole('button',{name:'workshop_bee emoji',exact:true});
   const tile=await emoji.boundingBox();const box=await emoji.locator('img').boundingBox();
   assert.equal(Math.round(tile.width),32);assert.ok(box.width<=24&&box.height<=24);
   await page.getByRole('button',{name:'Stickers',exact:true}).click();
   await page.getByRole('button',{name:'workshop_card sticker',exact:true}).click();
   const sticker=await page.getByRole('img',{name:'workshop_card',exact:true}).boundingBox();
   assert.ok(sticker.width<=112&&sticker.height<=88);
   await page.screenshot({path:out+'/'+mode+'-'+width+'x'+height+'-picker-after.png'});
  }
  console.log('PASS '+mode+' '+width+'x'+height);
 }
}
await context.close();
for(const role of ['member','outsider']){
 const {page,context}=await login(role);
 const response=await page.request.get(base+'/api/hives/'+id('Hive')+'/messages?channel_id='+id('Restricted'));
 assert.ok(role==='member'?response.ok():[403,404].includes(response.status()));
 await context.close();
}
console.log('PASS real member/outsider room authorization');
}finally{await browser.close();}
