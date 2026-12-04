import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const sdkRoot = process.env.HIVE_RTC_SMOKE_SDK_DIR;
if (!sdkRoot) throw new Error('Set HIVE_RTC_SMOKE_SDK_DIR to the disposable directory with LiveKit SDKs.');
const requireSdk = createRequire(join(sdkRoot, 'package.json'));
const { AccessToken } = requireSdk('livekit-server-sdk');
const { chromium } = createRequire(new URL('../../../client/package.json', import.meta.url))('playwright');
const script = await readFile(join(sdkRoot, 'node_modules/livekit-client/dist/livekit-client.umd.js'));
const server = createServer((request, response) => {
  if (request.url === '/sdk.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(script);
  } else {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><script src="/sdk.js"></script>');
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const pageUrl = 'http://127.0.0.1:' + server.address().port;
const roomName = 'truehive-smoke-' + randomUUID();
let browser;
try {
  browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const pages = await Promise.all(['publisher', 'viewer'].map(async identity => {
    // LiveKit's documented dev-mode pair. This smoke test targets loopback only.
    const token = new AccessToken('devkey', 'secret', { identity, ttl: '1m' });
    token.addGrant({ roomJoin: true, room: roomName, canPublish: identity === 'publisher', canSubscribe: true });
    const page = await browser.newPage();
    await page.goto(pageUrl);
    await page.evaluate(async jwt => {
      window.receivedTracks = [];
      window.rtcRoom = new LivekitClient.Room();
      rtcRoom.on(LivekitClient.RoomEvent.TrackSubscribed, track => {
        receivedTracks.push(track);
      });
      await rtcRoom.connect('ws://127.0.0.1:7880', jwt);
    }, await token.toJwt());
    return page;
  }));
  const [publisher, viewer] = pages;
  await publisher.evaluate(() => rtcRoom.localParticipant.enableCameraAndMicrophone());
  await viewer.waitForFunction(async () => {
    for (const kind of ['audio', 'video']) {
      const track = receivedTracks.find(item => item.kind === kind);
      if (!track) return false;
      const stats = await track.receiver.getStats();
      if (![...stats.values()].some(row => row.type === 'inbound-rtp' && row.packetsReceived > 0)) return false;
    }
    return true;
  });
  assert.equal(await viewer.evaluate(() => rtcRoom.remoteParticipants.size), 1);
  await publisher.evaluate(() => rtcRoom.disconnect());
  await viewer.waitForFunction(() => rtcRoom.remoteParticipants.size === 0);
  await viewer.evaluate(() => rtcRoom.disconnect());
  console.log('PASS two browser clients exchanged audio and video packets through loopback LiveKit and disconnected');
} finally {
  await browser?.close();
  server.close();
}
