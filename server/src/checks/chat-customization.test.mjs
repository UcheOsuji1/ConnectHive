import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { encodeChatImage } from '../controllers/hiveChatWallpaperController.js';
import { validRoomAppearance } from '../controllers/hiveRoomAppearanceController.js';

test('room appearance accepts bounded visual options and rejects arbitrary styles', () => {
  assert.equal(validRoomAppearance({}), true);
  assert.equal(validRoomAppearance({ preset: 'noir', accent: '#a99210', blur: 20, scale: 100, opacity: 0, position: 'center' }), true);
  for (const value of [null, [], { accent: 'url(example.invalid)' }, { opacity: '20' },
    { blur: 21 }, { scale: 99 }, { position: '5vw' }, { customCSS: 'color: red' }]) {
    assert.equal(validRoomAppearance(value), false);
  }
});

test('shared image encoder emits a small static WebP and rejects invalid or excessively large input', async () => {
  const fixture = await sharp({ create: { width: 128, height: 64, channels: 4, background: '#997733' } }).png().toBuffer();
  const webp = await encodeChatImage(fixture, 'png', 96, 96);
  const metadata = await sharp(webp).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.width, 96);
  await assert.rejects(encodeChatImage(fixture, 'jpeg', 96, 96));
  await assert.rejects(encodeChatImage(Buffer.from('invalid'), 'png', 96, 96));
  const oversized = await sharp({ create: { width: 4001, height: 4000, channels: 3, background: '#123456' } }).png().toBuffer();
  await assert.rejects(encodeChatImage(oversized, 'png', 96, 96));
});
