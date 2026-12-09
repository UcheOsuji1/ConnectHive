import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import ipaddr from 'ipaddr.js';
import sharp from 'sharp';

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

const imageFormats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const thumbnailBytes = 256 * 1024;

function readPage(url, pinned, milliseconds, image = false) {
  const byteLimit = image ? thumbnailBytes : maxBytes;
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
      headers: { Accept: image ? 'image/jpeg,image/png,image/webp' : 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'TrueHive Link Preview' },
      maxHeaderSize: 8192,
    }, response => {
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && location) {
        response.destroy();
        resolve({ location });
        return;
      }
      const type = response.headers['content-type'] ?? '';
      const contentType = type.split(';')[0].trim().toLowerCase();
      const supported = image ? Object.hasOwn(imageFormats, contentType) : contentType === 'text/html';
      if (response.statusCode !== 200 || !supported ||
          !['identity', undefined].includes(response.headers['content-encoding']) ||
          Number(response.headers['content-length']) > byteLimit) {
        response.destroy();
        reject(new Error('Preview response is unavailable.'));
        return;
      }
      const chunks = [];
      let count = 0;
      response.on('data', bytes => {
        count += bytes.length;
        if (count > byteLimit) req.destroy(new Error('Preview response too large.'));
        else chunks.push(bytes);
      });
      response.on('error', reject);
      response.on('end', () => {
        const bytes = Buffer.concat(chunks);
        resolve(image ? { bytes, contentType } : { html: bytes.toString('utf8') });
      });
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

function metadata(html) {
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
  return { candidate, read };
}

export function extractPreview(html, url) {
  const { candidate, read } = metadata(html);
  return {
    title: clean(read.get('og:title') ?? candidate.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1], 150) || url.hostname,
    description: clean(read.get('og:description') ?? read.get('description'), 240) || null,
    domain: url.hostname,
    url: url.href,
  };
}

export async function renderThumbnail(bytes, contentType) {
  const format = imageFormats[contentType];
  if (!Object.hasOwn(imageFormats, contentType) || !Buffer.isBuffer(bytes) || bytes.length > thumbnailBytes) return null;
  try {
    // Check the signature before passing bytes to the decoder.
    const signature = format === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : format === 'png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
        : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (!signature) return null;
    const image = sharp(bytes, { limitInputPixels: 2_000_000, failOn: 'warning' });
    const info = await image.metadata();
    if (info.format !== format || (info.pages ?? 1) > 1 || info.width > 2048 || info.height > 2048) return null;
    const output = await image.rotate().resize(256, 144, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 65 }).toBuffer();
    return output.length <= 24 * 1024 ? 'data:image/webp;base64,' + output.toString('base64') : null;
  } catch { return null; }
}

async function fetchThumbnail(value, pageUrl, resolve, read, limit) {
  let url = previewUrl(new URL(value, pageUrl).href);
  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    if (url.origin !== pageUrl.origin) return null;
    const pinned = await resolve(url, limit());
    const result = await read(url, pinned, limit(), true);
    if (!result.location) return renderThumbnail(result.bytes, result.contentType);
    url = previewUrl(new URL(result.location, url).href);
  }
  return null;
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
    if (!result.location) {
      const preview = extractPreview(result.html, url);
      const image = metadata(result.html).read.get('og:image');
      if (!image || image.length > 1000) return preview;
      const thumbnail = await fetchThumbnail(image, url, resolve, read, limit).catch(() => null);
      return thumbnail ? { ...preview, thumbnail } : preview;
    }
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
