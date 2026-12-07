import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import ipaddr from 'ipaddr.js';

const maxBytes = 64 * 1024;
const maxTime = 4500;
const maxRedirects = 3;
const cache = new Map();
const inFlight = new Map();
const maxCache = 400;
const ttl = 30 * 60_000;

export function publicAddress(address) {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.process(address);
  return parsed.range() === 'unicast' &&
    (parsed.kind() === 'ipv4' || (parsed.match(ipaddr.parse('2000::'), 3) &&
      !['2001::/23', '2002::/16', '3fff::/20'].some(network => parsed.match(ipaddr.parseCIDR(network)))));
}

export function previewUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      !url.hostname.includes('.') && !url.hostname.startsWith('[') ||
      /(^|\.)(localhost|local|internal|home\.arpa)\.?$/i.test(url.hostname)) {
    throw new Error('Unsupported preview destination.');
  }
  url.hash = '';
  return url;
}

async function resolvePublic(url, milliseconds) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(hostname)) {
    if (!publicAddress(hostname)) throw new Error('Nonpublic preview destination.');
    return { address: hostname, family: hostname.includes(':') ? 6 : 4 };
  }
  let timer;
  let records;
  try {
    records = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('DNS timeout.')), milliseconds); }),
    ]);
  } finally { clearTimeout(timer); }
  if (!records.length || records.some(record => !publicAddress(record.address))) {
    throw new Error('Nonpublic preview destination.');
  }
  return records[0];
}

function readPage(url, pinned, milliseconds) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
      headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'TrueHive Link Preview' },
      maxHeaderSize: 8192,
    }, response => {
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && location) {
        response.destroy();
        resolve({ location });
        return;
      }
      const type = response.headers['content-type'] ?? '';
      if (response.statusCode !== 200 || !/^text\/html(?:;|$)/i.test(type) ||
          !['identity', undefined].includes(response.headers['content-encoding']) ||
          Number(response.headers['content-length']) > maxBytes) {
        response.destroy();
        reject(new Error('Preview response is unavailable.'));
        return;
      }
      const chunks = [];
      let count = 0;
      response.on('data', bytes => {
        count += bytes.length;
        if (count > maxBytes) req.destroy(new Error('Preview response too large.'));
        else chunks.push(bytes);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
    });
    const timer = setTimeout(() => req.destroy(new Error('Preview response timed out.')), milliseconds);
    req.on('error', reject);
    req.on('close', () => clearTimeout(timer));
    req.end();
  });
}

function clean(value, size) {
  return value?.replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/&(amp|quot|apos|lt|gt|nbsp);/gi, (_, name) =>
      ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' })[name.toLowerCase()])
    .replace(/\s+/g, ' ').trim().slice(0, size);
}

export function extractPreview(html, url) {
  const candidate = html.split(/<\/head\s*>/i, 1)[0].replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  const read = new Map();
  for (const [tag] of candidate.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const values = new Map();
    for (const match of tag.matchAll(/\b(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      values.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4]);
    }
    const key = values.get('property') ?? values.get('name');
    if (key) read.set(key.toLowerCase(), values.get('content'));
  }
  return {
    title: clean(read.get('og:title') ?? candidate.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1], 150) || url.hostname,
    description: clean(read.get('og:description') ?? read.get('description'), 240) || null,
    domain: url.hostname,
    url: url.href,
  };
}

export async function fetchPreview(initial, resolve = resolvePublic, read = readPage) {
  const deadline = Date.now() + maxTime;
  let url = initial;
  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    const limit = () => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Preview deadline exceeded.');
      return remaining;
    };
    const pinned = await resolve(url, limit());
    const result = await read(url, pinned, limit());
    if (!result.location) return extractPreview(result.html, url);
    url = previewUrl(new URL(result.location, url).href);
  }
  return null;
}

export async function lookupLinkPreview(link) {
  let url;
  try { url = previewUrl(link); } catch { return null; }
  const key = url.href;
  const existing = cache.get(key);
  if (existing?.until > Date.now()) return existing.value;
  if (inFlight.has(key)) return inFlight.get(key);
  if (inFlight.size >= 8) return null;
  const pending = fetchPreview(url).catch(() => null).then(value => {
    if (cache.size >= maxCache) cache.delete(cache.keys().next().value);
    cache.set(key, { value, until: Date.now() + (value ? ttl : 60_000) });
    return value;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}

export function firstMessageLink(text) {
  return text?.match(/https?:\/\/[^\s<>"']{1,1000}/i)?.[0]?.replace(/[.,;!?)]*$/, '');
}
