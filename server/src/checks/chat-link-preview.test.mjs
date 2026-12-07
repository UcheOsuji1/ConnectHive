import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPreview, fetchPreview, firstMessageLink, previewUrl, publicAddress } from '../lib/chatLinkPreview.js';

test('preview fetch policy excludes nonpublic and transition addresses', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.0.1', '169.254.1.1',
    '100.64.1.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2002::1', '2001:db8::1']) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.equal(publicAddress('8.8.8.8'), true);
  assert.equal(publicAddress('2606:4700:4700::1111'), true);
  for (const url of ['file:///fixture', 'ftp://example.org', 'http://localhost/', 'https://host.local/',
    'https://example.org:8080/', 'https://user@example.org/']) assert.throws(() => previewUrl(url));
});

test('redirects are revalidated and the resolved address reaches the transport', async () => {
  const pinned = { address: '8.8.8.8', family: 4 };
  let count = 0;
  const resolve = async url => {
    assert.equal(url.hostname, 'example.org');
    return pinned;
  };
  const read = async (url, address, remaining) => {
    assert.strictEqual(address, pinned);
    assert.ok(remaining > 0);
    count++;
    if (url.pathname === '/') return { location: '/preview' };
    return { html: '<title>Fixture &amp; title</title><meta name="description" content="Text only">' };
  };
  const result = await fetchPreview(previewUrl('https://example.org/'), resolve, read);
  assert.deepEqual(result, { title: 'Fixture & title', description: 'Text only', domain: 'example.org', url: 'https://example.org/preview' });
  assert.equal(count, 2);
  await assert.rejects(fetchPreview(previewUrl('https://example.org/'), resolve, async () => ({ location: 'file:///fixture' })));
  assert.equal(await fetchPreview(previewUrl('https://example.org/'), resolve, async () => ({ location: '/again' })), null);
});

test('metadata falls back to the domain and carries only text', () => {
  const url = previewUrl('https://example.org/');
  assert.equal(extractPreview('', url).title, 'example.org');
  assert.equal(extractPreview('<meta property="og:image" content="/image.png"><title>Example</title>', url).image, undefined);
  assert.equal(firstMessageLink('See https://example.org/.'), 'https://example.org/');
});
