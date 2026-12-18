'use strict';
/* إرسال تنبيه تجريبي لمشترك واحد أو للكل. محمي بمفتاح الإحصاءات. */
const crypto = require('crypto');
const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PUB = process.env.VAPID_PUBLIC || '';
const PRIV = process.env.VAPID_PRIVATE || '';
const SUBJ = process.env.VAPID_SUBJECT || 'https://sadaqah-eosin.vercel.app';
const KEY = process.env.STATS_KEY || '';
const PUB_BUF = PUB ? b64uToBuf(PUB) : null;

function b64uToBuf(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function bufToB64u(b) { return Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function cmd(args) {
  const r = await fetch(REST_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}
function hkdfExpand(prk, info, len) {
  let t = Buffer.alloc(0), out = Buffer.alloc(0), i = 1;
  while (out.length < len) { t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([i])])).digest(); out = Buffer.concat([out, t]); i++; }
  return out.slice(0, len);
}
function vapidAuth(endpoint) {
  const aud = new URL(endpoint).origin;
  const header = bufToB64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = bufToB64u(Buffer.from(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJ })));
  const data = header + '.' + payload;
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: PRIV, x: bufToB64u(PUB_BUF.slice(1, 33)), y: bufToB64u(PUB_BUF.slice(33, 65)) }, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(data), { key: key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + data + '.' + bufToB64u(sig) + ', k=' + PUB;
}
function encrypt(sub, text) {
  const uaPub = b64uToBuf(sub.keys.p256dh);
  const auth = b64uToBuf(sub.keys.auth);
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ephPub = eph.publicKey.export({ type: 'spki', format: 'der' }).slice(-65);
  const uaKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: bufToB64u(uaPub.slice(1, 33)), y: bufToB64u(uaPub.slice(33, 65)) }, format: 'jwk' });
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: uaKey });
  const salt = crypto.randomBytes(16);
  const prkKey = crypto.createHmac('sha256', auth).update(shared).digest();
  const ikm = hkdfExpand(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, ephPub]), 32);
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const cek = hkdfExpand(prk, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdfExpand(prk, Buffer.from('Content-Encoding: nonce\0'), 12);
  const pt = Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])]);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]);
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0]), Buffer.from([65]), ephPub, ct]);
}
async function push(sub, msg) {
  const body = encrypt(sub, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: vapidAuth(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' },
    body: body,
  });
  let txt = '';
  try { txt = (await r.text()).slice(0, 160); } catch (e) {}
  return { status: r.status, body: txt };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const q = req.query || {};
  if (!KEY || q.k !== KEY) return res.status(404).json({ ok: false });
  if (!REST_URL || !REST_TOKEN || !PUB || !PRIV) return res.status(503).json({ ok: false, error: 'config' });

  const title = (q.title || 'صدقة').toString().slice(0, 80);
  const bodyText = (q.body || 'تنبيه تجريبي — لو وصلتك الرسالة دي يبقى التنبيهات شغالة عندك.').toString().slice(0, 200);
  const only = q.id ? String(q.id) : null;
  const url = (q.url || '/#tab-p').toString().slice(0, 120);

  try {
    const flat = await cmd(['HGETALL', 'push:subs']);
    const out = [];
    for (let i = 0; i < (flat || []).length; i += 2) {
      const id = flat[i];
      if (only && id !== only) continue;
      let rec;
      try { rec = JSON.parse(flat[i + 1]); } catch (e) { continue; }
      const r = await push(rec, { title: title, body: bodyText, url: url, tag: 'sadaqah-test' });
      out.push({ id: id.slice(0, 10), city: rec.city && rec.city.name, status: r.status, resp: r.body });
      if (r.status === 404 || r.status === 410) { try { await cmd(['HDEL', 'push:subs', id]); out[out.length - 1].removed = true; } catch (e) {} }
    }
    return res.status(200).json({ ok: true, sent: out.length, title: title, body: bodyText, results: out });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message || e).slice(0, 200) });
  }
};
