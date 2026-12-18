'use strict';
/* تسجيل/إلغاء اشتراك التنبيهات. التخزين في نفس مخزن العدّادات (Upstash Redis). */
const crypto = require('crypto');
const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function cmd(args) {
  const r = await fetch(REST_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).result;
}

function idFor(endpoint) {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!REST_URL || !REST_TOKEN) return res.status(503).json({ ok: false, error: 'no store' });
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || !b.action) return res.status(400).json({ ok: false, error: 'bad body' });

  try {
    if (b.action === 'unsub') {
      const ep = b.endpoint || (b.sub && b.sub.endpoint);
      if (!ep) return res.status(400).json({ ok: false });
      await cmd(['HDEL', 'push:subs', idFor(ep)]);
      return res.status(200).json({ ok: true, removed: true });
    }

    if (b.action === 'sub') {
      const s = b.sub;
      if (!s || !s.endpoint || !s.keys || !s.keys.p256dh || !s.keys.auth) return res.status(400).json({ ok: false, error: 'bad sub' });
      const city = b.city || {};
      const lat = Number(city.lat), lon = Number(city.lon);
      if (!isFinite(lat) || !isFinite(lon)) return res.status(400).json({ ok: false, error: 'bad city' });
      const rec = {
        endpoint: String(s.endpoint).slice(0, 900),
        keys: { p256dh: String(s.keys.p256dh).slice(0, 200), auth: String(s.keys.auth).slice(0, 100) },
        city: { name: String(city.name || '').slice(0, 40), lat: lat, lon: lon, tz: String(city.tz || 'Africa/Cairo').slice(0, 60) },
        prefs: {
          prayer: b.prefs && b.prefs.prayer === 0 ? 0 : 1,
          adhkar: b.prefs && b.prefs.adhkar === 0 ? 0 : 1,
          fast: b.prefs && b.prefs.fast === 0 ? 0 : 1,
          iqama: b.prefs && b.prefs.iqama ? 1 : 0,
          iqamaMin: Math.max(0, Math.min(60, Number(b.prefs && b.prefs.iqamaMin) || 20)),
        },
        t: Date.now(),
      };
      const id = idFor(rec.endpoint);
      await cmd(['HSET', 'push:subs', id, JSON.stringify(rec)]);
      const n = await cmd(['HLEN', 'push:subs']);
      return res.status(200).json({ ok: true, id: id, total: Number(n) || 0 });
    }
    return res.status(400).json({ ok: false, error: 'unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'store' });
  }
};
