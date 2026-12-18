'use strict';
/* مُرسل التنبيهات: بيتنادى من cron كل ٥ دقايق، ويبعت اللي وقته جاي بس.
   Web Push خالص بـcrypto بتاعة Node: مفيش مكتبات مدفوعة ولا خدمات مدفوعة. */
const crypto = require('crypto');

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const PUB = process.env.VAPID_PUBLIC || '';
const PRIV = process.env.VAPID_PRIVATE || '';
const SUBJ = process.env.VAPID_SUBJECT || 'https://sadaqah-eosin.vercel.app';
const WINDOW_MIN = 9;

const PUB_BUF = PUB ? b64uToBuf(PUB) : null;

function b64uToBuf(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function bufToB64u(b) { return Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

async function cmd(args) {
  const r = await fetch(REST_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}

/* ---------- وقت المدينة ---------- */
function tzOffsetMin(tz, date) {
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = {};
  dtf.formatToParts(date).forEach(function (x) { p[x.type] = x.value; });
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
  return (asUTC - date.getTime()) / 60000;
}
function toUTC(tz, y, m, d, hh, mm) {
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  let off = tzOffsetMin(tz, new Date(guess));
  off = tzOffsetMin(tz, new Date(guess - off * 60000));
  return guess - off * 60000;
}
function cityDate(tz, when) {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = {};
  dtf.formatToParts(when).forEach(function (x) { p[x.type] = x.value; });
  return { y: +p.year, m: +p.month, d: +p.day, key: p.year + '-' + p.month + '-' + p.day };
}

/* ---------- مواقيت الصلاة ---------- */
async function timings(sub, dateKey) {
  const cacheKey = 'push:pt:' + sub.city.lat.toFixed(3) + ',' + sub.city.lon.toFixed(3) + ':' + dateKey;
  try {
    const c = await cmd(['GET', cacheKey]);
    if (c) return JSON.parse(c);
  } catch (e) {}
  const dd = dateKey.slice(8, 10) + '-' + dateKey.slice(5, 7) + '-' + dateKey.slice(0, 4);
  const url = 'https://api.aladhan.com/v1/timings/' + dd + '?latitude=' + sub.city.lat + '&longitude=' + sub.city.lon + '&method=5&timezonestring=' + encodeURIComponent(sub.city.tz);
  const r = await fetch(url);
  if (!r.ok) throw new Error('aladhan ' + r.status);
  const j = await r.json();
  const t = j.data.timings;
  const out = {
    Fajr: t.Fajr, Sunrise: t.Sunrise, Dhuhr: t.Dhuhr, Asr: t.Asr, Maghrib: t.Maghrib, Isha: t.Isha, Imsak: t.Imsak,
    ramadan: !!(j.data.date && j.data.date.hijri && j.data.date.hijri.month && j.data.date.hijri.month.number === 9),
  };
  try { await cmd(['SET', cacheKey, JSON.stringify(out), 'EX', '86400']); } catch (e) {}
  return out;
}

/* ---------- المحتوى ---------- */
const ADHKAR_AM = [
  'أصبحنا وأصبح الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له. (رواه مسلم)',
  'اللهم بك أصبحنا، وبك أمسينا، وبك نحيا، وبك نموت، وإليك النشور. (رواه الترمذي)',
  'أعوذ بكلمات الله التامات من شر ما خلق. (رواه مسلم)',
  'سبحان الله وبحمده. (رواه مسلم)',
];
const ADHKAR_PM = [
  'أمسينا وأمسى الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له. (رواه مسلم)',
  'اللهم بك أمسينا، وبك أصبحنا، وبك نحيا، وبك نموت، وإليك المصير. (رواه الترمذي)',
  'أعوذ بكلمات الله التامات من شر ما خلق. (رواه مسلم)',
  'سبحان الله وبحمده. (رواه مسلم)',
];
function pick(list, seed) { return list[seed % list.length]; }
function addMin(hhmm, m) {
  var h = +String(hhmm).slice(0, 2), mi = +String(hhmm).slice(3, 5) + m;
  h = (h + Math.floor(mi / 60)) % 24; mi = mi % 60;
  return ('0' + h).slice(-2) + ':' + ('0' + mi).slice(-2);
}

const PRAYER_AR = { Fajr: 'الفجر', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };

function buildEvents(sub, tt, daySeed) {
  const ev = [];
  const city = sub.city.name || 'مدينتك';
  const p = sub.prefs || { prayer: 1, adhkar: 1, fast: 1 };

  var iqMin = Math.max(0, Math.min(60, Number(p.iqamaMin) || 20));
  if (p.fast && tt.Imsak) {
    ev.push({ id: 'imsak', at: tt.Imsak, title: 'الإمساك ' + tt.Imsak + ' — ' + city, body: 'آخر وقت للسحور قبل أذان الفجر. تقبّل الله صيامك.', url: '/#tab-m' });
  }
  ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].forEach(function (k) {
    if (!p.prayer && !(p.adhkar && (k === 'Fajr' || k === 'Asr'))) return;
    let body = 'حان وقت صلاة ' + PRAYER_AR[k] + ' في ' + city + '. اضغط لتشغيل الأذان.';
    let title = 'الأذان — ' + PRAYER_AR[k] + ' ' + tt[k] + ' — ' + city;
    let url = '/?adhan=' + k;
    if (k === 'Fajr' && p.adhkar) { const dh = pick(ADHKAR_AM, daySeed); body = 'أذكار الصباح: ' + dh; title = 'الفجر ' + tt[k] + ' — أذكار الصباح'; url = '/adhkar.html?say=' + encodeURIComponent(dh); }
    if (k === 'Asr' && p.adhkar) { const dh2 = pick(ADHKAR_PM, daySeed); body = 'أذكار المساء: ' + dh2; title = 'العصر ' + tt[k] + ' — أذكار المساء'; url = '/adhkar.html?say=' + encodeURIComponent(dh2); }
    if (k === 'Maghrib' && tt.ramadan && p.fast) { body = 'الإفطار ' + tt.Maghrib + ' — تقبّل الله صيامك.'; }
    ev.push({ id: k.toLowerCase(), at: tt[k], title: title, body: body, url: url });
    if (p.iqama) {
      ev.push({ id: k.toLowerCase() + '-iqama', at: addMin(tt[k], iqMin), title: 'الإقامة — ' + PRAYER_AR[k] + ' — ' + city, body: 'قد قامت الصلاة. اضغط لسماعها.', url: '/?iqama=' + k });
    }
  });
  return ev;
}

/* ---------- تشفير Web Push (RFC 8291) ---------- */
function hkdfExpand(prk, info, len) {
  let t = Buffer.alloc(0), out = Buffer.alloc(0), i = 1;
  while (out.length < len) {
    t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([i])])).digest();
    out = Buffer.concat([out, t]); i++;
  }
  return out.slice(0, len);
}

function vapidAuth(endpoint) {
  const aud = new URL(endpoint).origin;
  const header = bufToB64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = bufToB64u(Buffer.from(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJ })));
  const data = header + '.' + payload;
  const key = crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: PRIV, x: bufToB64u(PUB_BUF.slice(1, 33)), y: bufToB64u(PUB_BUF.slice(33, 65)) },
    format: 'jwk',
  });
  const sig = crypto.sign('sha256', Buffer.from(data), { key: key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + data + '.' + bufToB64u(sig) + ', k=' + PUB;
}

function encrypt(sub, text) {
  const uaPub = b64uToBuf(sub.keys.p256dh);
  const auth = b64uToBuf(sub.keys.auth);
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ephPub = eph.publicKey.export({ type: 'spki', format: 'der' }).slice(-65);
  const uaKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: bufToB64u(uaPub.slice(1, 33)), y: bufToB64u(uaPub.slice(33, 65)) },
    format: 'jwk',
  });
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
  const body = Buffer.concat([salt, Buffer.from([0, 0, 16, 0]), Buffer.from([65]), ephPub, ct]);
  return body;
}

async function push(sub, msg) {
  const body = encrypt(sub, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidAuth(sub.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body: body,
  });
  return r.status;
}

/* ---------- المُشغّل ---------- */
module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!REST_URL || !REST_TOKEN) return res.status(503).json({ ok: false, error: 'no store' });
  if (!PUB || !PRIV) return res.status(503).json({ ok: false, error: 'no vapid' });

  const now = Date.now();
  const out = { ok: true, checked: 0, sent: 0, skipped: 0, failed: 0, removed: 0, details: [] };
  try {
    const gate = await cmd(['SET', 'push:lock', '1', 'EX', '25', 'NX']);
    if (gate !== 'OK') return res.status(200).json({ ok: true, busy: true });

    const flat = await cmd(['HGETALL', 'push:subs']);
    const subs = [];
    for (let i = 0; i < (flat || []).length; i += 2) {
      try { subs.push({ id: flat[i], rec: JSON.parse(flat[i + 1]) }); } catch (e) {}
    }
    out.checked = subs.length;

    for (const s of subs) {
      const rec = s.rec;
      if (!rec || !rec.endpoint || !rec.keys || !rec.city) continue;
      const tz = rec.city.tz || 'Africa/Cairo';
      const cd = cityDate(tz, new Date(now));
      let tt;
      try { tt = await timings(rec, cd.key); } catch (e) { out.failed++; continue; }
      const daySeed = cd.y * 372 + cd.m * 31 + cd.d;
      const events = buildEvents(rec, tt, daySeed);

      for (const ev of events) {
        if (!ev.at) continue;
        const hh = +ev.at.slice(0, 2), mm = +ev.at.slice(3, 5);
        const at = toUTC(tz, cd.y, cd.m, cd.d, hh, mm);
        const diffMin = (now - at) / 60000;
        if (diffMin < -1 || diffMin > WINDOW_MIN) continue;

        const mark = 'push:sent:' + s.id + ':' + cd.key + ':' + ev.id;
        let first;
        try { first = await cmd(['SET', mark, '1', 'EX', '129600', 'NX']); } catch (e) { first = null; }
        if (first !== 'OK') { out.skipped++; continue; }

        const msg = { title: ev.title, body: ev.body, url: ev.url, tag: 'sadaqah-' + ev.id };
        let st;
        try { st = await push(rec, msg); } catch (e) { st = 0; }
        if (st === 201 || st === 200 || st === 202) { out.sent++; }
        else if (st === 404 || st === 410) {
          out.removed++;
          try { await cmd(['HDEL', 'push:subs', s.id]); } catch (e) {}
        } else { out.failed++; out.details.push({ id: s.id.slice(0, 8), event: ev.id, status: st }); }
      }
    }
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e && e.message || e).slice(0, 200) });
  }
};
