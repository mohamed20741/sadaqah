'use strict';
/* Sadaqah visitor feedback.
   POST { n: name (optional), m: text } -> stored and published.
   GET  -> latest published items.
   GET ?k=<STATS_KEY>&del=<id> -> remove an item (moderation).
   No cookies, no stored IPs: only a 60-second rate-limit key derived from a
   daily-rotating HMAC of the IP, which expires by itself. */

const crypto = require('crypto');

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SECRET = process.env.STATS_KEY || 'sadaqah-dev';
const KEY = process.env.STATS_KEY || '';
const LIST = 'fb:a';
const MAX_KEEP = 40;

function dayKey(date) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const g = (t) => p.find((x) => x.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}

async function pipeline(cmds) {
  const r = await fetch(REST_URL + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return r.json();
}

function clean(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (!REST_URL || !REST_TOKEN) return res.status(503).json({ error: 'not_configured' });

  const q = req.query || {};

  /* moderation (private): ?k=<STATS_KEY>&del=<id> */
  if (q.del) {
    if (!KEY || String(q.k || '') !== KEY) return res.status(403).json({ error: 'forbidden' });
    try {
      const r = await pipeline([['LRANGE', LIST, 0, MAX_KEEP]]);
      const rows = (r[0] && r[0].result) || [];
      let removed = 0;
      for (const raw of rows) {
        let it;
        try { it = JSON.parse(raw); } catch (e) { continue; }
        if (it && it.id === String(q.del)) {
          await pipeline([['LREM', LIST, 0, raw]]);
          removed++;
        }
      }
      if (removed) { try { await pipeline([['INCR', 'fb:del']]); } catch (e) {} }
      return res.status(200).json({ deleted: removed });
    } catch (e) {
      return res.status(500).json({ error: 'failed' });
    }
  }

  if (req.method === 'GET') {
    const mod = KEY && String(q.k || '') === KEY;
    try {
      const r = await pipeline([['LRANGE', LIST, 0, mod ? MAX_KEEP : 7]]);
      const rows = (r[0] && r[0].result) || [];
      const items = [];
      for (const raw of rows) {
        let it;
        try { it = JSON.parse(raw); } catch (e) { continue; }
        if (!it || !it.m) continue;
        items.push(mod ? { id: it.id, n: it.n || '', m: it.m, t: it.t } : { n: it.n || '', m: it.m });
      }
      let removed = 0;
      if (mod) {
        try {
          const rr = await pipeline([['GET', 'fb:del']]);
          removed = Number((rr[0] && rr[0].result) || 0) || 0;
        } catch (e) {}
      }
      return res.status(200).json(mod ? { items, removed } : { items });
    } catch (e) {
      return res.status(200).json({ items: [] });
    }
  }

  if (req.method !== 'POST') return res.status(405).end();

  const origin = String(req.headers.origin || req.headers.referer || '');
  if (origin && !/^https?:\/\/([a-z0-9-]+\.)*vercel\.app(\/|$)/i.test(origin) && !/^https?:\/\/localhost(:\d+)?/i.test(origin)) {
    return res.status(403).end();
  }

  let data = req.body;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (e) { return res.status(400).json({ error: 'bad' }); }
  }
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'bad' });

  const name = clean(data.n, 24);
  const msg = clean(data.m, 240)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/www\.\S+/gi, '')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '')
    .trim();
  if (msg.length < 4) return res.status(400).json({ error: 'short' });

  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim();
  const vh = crypto.createHmac('sha256', SECRET).update(dayKey(new Date()) + '|' + ip).digest('hex').slice(0, 20);

  try {
    const gate = await pipeline([['SET', 'fb:rl:' + vh, 1, 'NX', 'EX', '60']]);
    const fresh = gate && gate[0] && String(gate[0].result) === 'OK';
    if (!fresh) return res.status(429).json({ error: 'slow' });
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const rec = JSON.stringify({ id: id, n: name, m: msg, t: Date.now() });
    await pipeline([['LPUSH', LIST, rec], ['LTRIM', LIST, 0, MAX_KEEP - 1]]);
    return res.status(201).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: 'failed' });
  }
};
