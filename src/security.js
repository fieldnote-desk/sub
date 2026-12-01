import ipaddr from 'ipaddr.js';
export class SafeError extends Error {
  constructor(code, status = 422) { super(code); this.code = code; this.status = status; }
}
export function requireSafe(value, code = 'INVALID_CONFIG', status = 422) { if (!value) throw new SafeError(code, status); }
export function publicIP(value) {
  try { const a = ipaddr.process(value); return a.range() === 'unicast'; } catch { return false; }
}
export function upstreamURL(value, allowedHosts) {
  let u;
  try { u = new URL(value); } catch { throw new SafeError('UPSTREAM_URL_INVALID'); }
  requireSafe(u.protocol === 'https:' && !u.username && !u.password && !u.hash && (!u.port || u.port === '443'), 'UPSTREAM_URL_INVALID');
  const host = u.hostname.toLowerCase();
  requireSafe(!ipaddr.isValid(host) && !host.includes(':') && !host.endsWith('.') && host.includes('.') && /^[a-z0-9.-]+$/.test(host), 'UPSTREAM_HOST_DENIED');
  requireSafe(allowedHosts.includes(host), 'UPSTREAM_HOST_DENIED');
  return u;
}
export async function boundedText(response, max = 3 * 1024 * 1024) {
  requireSafe(response.ok && response.body, 'UPSTREAM_UNAVAILABLE');
  requireSafe(Number(response.headers.get('content-length') || 0) <= max, 'BODY_TOO_LARGE');
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > max) throw new SafeError('BODY_TOO_LARGE');
      chunks.push(value);
    }
  } catch (e) { await reader.cancel().catch(() => {}); throw e; }
  const bytes = new Uint8Array(size); let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  try { return new TextDecoder('utf-8', { fatal:true }).decode(bytes); } catch { throw new SafeError('INVALID_UTF8'); }
}
export async function assertPublicDNS(host, fetcher = fetch) {
  for (const type of ['A','AAAA']) {
    const u = new URL('https://cloudflare-dns.com/dns-query'); u.searchParams.set('name', host); u.searchParams.set('type', type);
    const r = await fetcher(u.toString(), { headers:{accept:'application/dns-json'}, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(6000), cf:{cacheTtl:0,cacheEverything:false} });
    let d; try { d = JSON.parse(await boundedText(r, 65536)); } catch { throw new SafeError('DNS_CHECK_FAILED',502); }
    requireSafe(d.Status === 0 && !d.TC, 'DNS_CHECK_FAILED');
    const addresses = (d.Answer || []).filter(a => a.type === 1 || a.type === 28);
    requireSafe(addresses.every(a => publicIP(a.data)), 'UPSTREAM_PRIVATE_ADDRESS');
    if (type === 'A') requireSafe(addresses.length > 0, 'UPSTREAM_NO_IPV4');
  }
}
export async function constantEqual(a, b) {
  const enc = new TextEncoder();
  const [x,y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  let diff = 0; const xx = new Uint8Array(x), yy = new Uint8Array(y);
  for (let i=0;i<xx.length;i++) diff |= xx[i] ^ yy[i];
  return diff === 0;
}
export function validToken(s) { return typeof s === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(s); }
