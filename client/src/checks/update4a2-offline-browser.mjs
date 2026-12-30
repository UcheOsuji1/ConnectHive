import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
const dist = process.argv[2];
const origin = 'https://truehive-fixture.invalid';
const base = origin + '/hive/sample/chat/general-id';
const browser = await chromium.launch();
const captures = process.env.UPDATE4A2_SCREENSHOTS;
const items = Array.from({length: 35}, (_, i) => ({
  message_id: 'fixture-' + i, sender_user_id: 'other', sender: { user_id: 'other', full_name: 'Jordan Chen' },
  message_text: 'Synthetic chat message ' + i, sent_at: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
}));
const clients = new Set();
let manual = false;
const post = [];
const event = (name, payload, user) => {
  for (const socket of clients) if (!user || socket.user === user) socket.pending.push('42' + JSON.stringify([name, payload]));
};
async function session({ width = 1440, mode = 'light', workbench = false, user = 'viewer' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: mode, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const socket = { id: context, user, pending: [], closed: false };
  clients.add(socket);
  context.on('close', () => { socket.closed = true; clients.delete(socket); });
  await context.addInitScript(({mode, user}) => {
    localStorage.setItem('truehive-theme', mode);
    localStorage.setItem('truehive-chat-draft:v1:' + user + ':sample:general-id', JSON.stringify({ text: 'A saved synthetic draft', savedAt: Date.now() }));
    Object.defineProperty(document, 'visibilityState', { get: () => window.fixtureVisibility ?? 'visible' });
  }, {mode, user});
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (path === '/socket.io/' && ['http://localhost:5000',origin].includes(url.origin)) {
      const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };
      let text;
      if (!url.searchParams.has('sid')) text = '0' + JSON.stringify({sid:'mock',upgrades:[],pingInterval:20000,pingTimeout:20000,maxPayload:100000});
      else if (req.method() === 'POST') {
        if (req.postData() === '40') socket.pending.push('40{"sid":"mock"}');
        text = 'ok';
      } else {
        for (let i=0; !socket.pending.length && !socket.closed && i<80; i++) await new Promise(r => setTimeout(r, 25));
        text = socket.pending.splice(0).join('\x1e') || '6';
      }
      return route.fulfill({contentType:'text/plain',body:text,headers}).catch(() => {});
    }
    if (url.origin !== origin) return route.abort();
    if (path.startsWith('/api/')) {
      let data;
      if (path === '/api/categories/config') data={config:{'Project Collaboration':{designDirection:'workbench'}}};
      if (path === '/api/notifications') data={notifications:[{
        notification_id:'mention-fixture',type:'mention',title:'Fixture mention',read:true,
        created_at:'2026-12-01T00:00:00Z',link:'/hive/sample/chat/general-id?message=fixture-21',
      }]};
      if (path === '/api/auth/me') data = {user:{userId:user,fullName:'Sam Rivera',emailVerified:true,hasProfile:true,hasActiveHive:true}};
      if (path === '/api/hives/sample') data = {hive:{hive_id:'sample',hive_name:'Fixture Workshop', category_name:workbench?'Project Collaboration':'Social Groups',category_slug:workbench?'project':'social',my_role:'member',role:'member',member_count:3,onboarding_status:'completed',welcome_seen_at:'2026-12-01'}};
      if (path.endsWith('/channels')) data={channels:[{channel_id:'general-id',name:'general',channel_type:'text',kind:'room',is_default:true}]};
      if (path.endsWith('/tools')) data={tools:[]};
      if (path.endsWith('/members')) data={members:[]};
      if (path.endsWith('/chats')) data={chats:[]};
      if (path.endsWith('/messages')) { if (url.searchParams.has('around')) post.push({user, session:context, around:url.searchParams.get('around')}); data={messages:items,has_more:false}; }
      if (path.endsWith('/pins')) data={pins:[{...items[20],text:items[20].message_text}]};
      if (path.endsWith('/rail')) data={pin:{...items[20],text:items[20].message_text}};
      if (path.endsWith('/unread-counts')) data={counts:{'general-id': user === 'viewer' ? (manual ? 7 : 0) : 0}};
      if (path.endsWith('/unread-count')) data={count:0};
      if (path.endsWith('/read-state')) data={manually_marked_unread:user==='viewer'&&manual};
      if (path.endsWith('/first-unread')) data={message:null};
      if (path.endsWith('/mark-unread') || path.endsWith('/mark-read') || path.endsWith('/read')) {
        const payload=req.postDataJSON(); post.push({user,session:context,path,payload});
        if (user==='viewer') {
          if(path.endsWith('/mark-unread')) manual=true;
          if(path.endsWith('/mark-read') || payload.resume) manual=false;
        }
        data={manually_marked_unread:user==='viewer'&&manual,
          unread_anchor_message_id:manual?items.at(-1).message_id:null};
        event('room_read_state_changed',{hive_id:'sample',channel_id:'general-id',user_id:user},user);
      }
      return route.fulfill(data === undefined ? {status:404,json:{error:'Unavailable in synthetic fixture'}} : {json:data});
    }
    const asset = path.startsWith('/assets/') ? path.slice(1) : 'index.html';
    try {
      const body=await readFile(join(dist, asset));
      const contentType=asset.endsWith('.js')?'application/javascript':asset.endsWith('.css')?'text/css':'text/html';
      return route.fulfill({status:200,body,contentType});
    } catch { return route.abort(); }
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(base);
  await expect(page.getByRole('textbox',{name:'Message input'})).toBeVisible();
  await expect(page.getByRole('log',{name:'Chat messages'}).getByText('Synthetic chat message 20',{exact:true})).toBeAttached();
  return {context,page};
}
try {
  manual=true;
  for(const mode of ['light','dark']) for(const workbench of [false,true]) for(const width of [1440,360,390]){
    const {context,page}=await session({mode,workbench,width});
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode);
    if(width<800) await page.getByRole('button',{name:'Show rooms',exact:true}).click();
    await expect(page.getByLabel('Draft message saved').first()).toBeVisible();
    await expect(page.getByLabel('7 unread messages').first()).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const variant=mode+(workbench?'-project':'-social');
    if (captures) await page.screenshot({path:captures+'/'+variant+'-'+width+'.png',animations:'disabled'});
    console.log('PASS '+variant+' '+width+' badge + draft + viewport');
    await context.close();
  }
  const a=await session(), b=await session(), other=await session({user:'other'});
  await a.page.waitForTimeout(500);
  post.length=0;
  await a.page.evaluate(()=>{window.fixtureVisibility='hidden'; document.dispatchEvent(new Event('visibilitychange'));});
  event('receive_message', {...items.at(-1),message_id:'hidden-message',message_text:'Hidden arrival'});
  await expect(a.page.getByText('Hidden arrival',{exact:true})).toBeAttached();
  if(post.some(p=>p.payload?.messageId==='hidden-message'&&p.session===a.context)) throw Error('hidden advance');
  console.log('PASS simulated hidden-tab arrival does not advance before foreground');
  await a.page.evaluate(()=>{window.fixtureVisibility='visible'; document.dispatchEvent(new Event('visibilitychange'));});
  await expect.poll(()=>post.some(p=>p.payload?.resume===false)).toBe(true);
  if(!manual) throw Error('manual marker cleared by passive post');
  await a.page.locator('.hc-messages').evaluate(node=>node.scrollTop=0);
  await a.page.waitForTimeout(200);
  post.length=0;
  event('receive_message', {...items.at(-1),message_id:'above-message',message_text:'Arrival while reading above'});
  await expect(a.page.getByText('Arrival while reading above',{exact:true})).toBeAttached();
  if(post.some(p=>p.payload?.messageId==='above-message'&&p.session===a.context)) throw Error('scrolled advance');
  console.log('PASS incoming while scrolled upward preserves boundary');
  await a.page.getByRole('button',{name:/new message/i}).last().click();
  await expect.poll(()=>manual).toBe(false);
  await expect(b.page.getByLabel('7 unread messages')).toHaveCount(0);
  await expect(other.page.getByLabel('7 unread messages')).toHaveCount(0);
  console.log('PASS intentional jump clears manual marker and updates second mocked session');
  const openContext = a.page.getByRole('button',{name:'Show the context rail'});
  if (await openContext.isVisible()) await openContext.click();
  await a.page.getByRole('button',{name:'See all pinned messages in this room'}).click();
  await a.page.getByRole('dialog',{name:/pinned messages/i}).locator('.hc-pin-row').filter({hasText:'Synthetic chat message 20'}).click();
  await expect.poll(()=>post.some(p=>p.around==='fixture-20')).toBe(true);
  console.log('PASS pin picker opens anchored message history');
  await a.page.getByRole('button',{name:'Notifications',exact:true}).click();
  await a.page.getByRole('button',{name:/Fixture mention/}).click();
  await expect.poll(()=>post.some(p=>p.around==='fixture-20')).toBe(true);
  await expect.poll(()=>post.some(p=>p.around==='fixture-21')).toBe(true);
  console.log('PASS mention notification opens anchored message history');
} finally { await browser.close(); }
