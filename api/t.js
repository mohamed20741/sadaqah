'use strict';
/* Sadaqah analytics collector.
   Aggregate counters only: no cookies, no stored IPs, no user ids.
   One POST carries a small batch of events from the page. */

const crypto = require('crypto');

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SECRET = process.env.STATS_KEY || 'sadaqah-dev';

const TZ = 'Africa/Cairo';
const KEEP_DAYS = 400;

function dayKey(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

function clientIp(req) {
  const h = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '';
  return String(h).split(',')[0].trim();
}

/* Daily-rotating pseudonym: the same person on the same day hashes the same,
   the hash changes every day, and only a sketch count is kept (no per-visitor rows). */
function visitorHash(day, ip, ua) {
  return crypto.createHmac('sha256', SECRET).update(day + '|' + ip + '|' + ua).digest('hex').slice(0, 24);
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

const RE_PLAY = /^([A-Za-z0-9._-]{1,24}):(\d{1,3})$/;
const RE_TAB = /^[bqrapmd]$/;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!REST_URL || !REST_TOKEN) return res.status(500).json({ error: 'not_configured' });

  const origin = String(req.headers.origin || req.headers.referer || '');
  if (origin && !/^https?:\/\/([a-z0-9-]+\.)*vercel\.app(\/|$)/i.test(origin) && !/^https?:\/\/localhost(:\d+)?/i.test(origin)) {
    return res.status(403).end();
  }

  let data = req.body;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (e) { return res.status(400).end(); }
  }
  if (!data || !Array.isArray(data.e)) return res.status(400).end();

  const day = dayKey(new Date());
  const dh = 'd:' + day;
  const vh = visitorHash(day, clientIp(req), String(req.headers['user-agent'] || '').slice(0, 200));

  const cmds = [];
  let hasPv = false;

  for (const ev of data.e.slice(0, 25)) {
    if (!Array.isArray(ev)) continue;
    const name = String(ev[0] || '');
    const payload = ev[1] === undefined ? '' : String(ev[1]);
    if (name === 'pv') {
      hasPv = true;
    } else if (name === 'play') {
      const m = RE_PLAY.exec(payload);
      if (!m) continue;
      cmds.push(['HINCRBY', dh, 'play', 1], ['HINCRBY', 'tot', 'play', 1]);
      cmds.push(['ZINCRBY', 'z:surah', 1, m[2]], ['ZINCRBY', 'z:reciter', 1, m[1]]);
    } else if (name === 'radio' || name === 'madinah' || name === 'donate' || name === 'donate_click') {
      cmds.push(['HINCRBY', dh, name, 1], ['HINCRBY', 'tot', name, 1]);
    } else if (name === 'tab') {
      if (!RE_TAB.test(payload)) continue;
      cmds.push(['HINCRBY', dh, 'tab_' + payload, 1], ['HINCRBY', 'tabs', payload, 1]);
    }
  }

  if (hasPv) {
    /* 2-second lockout per visitor: a double fire or an instant reload
       is not a second visit. */
    const gate = await pipeline([['SET', 'rl:' + vh, 1, 'NX', 'EX', '2']]).catch(() => null);
    const fresh = gate && gate[0] && String(gate[0].result) === 'OK';
    if (fresh) {
      cmds.push(['HINCRBY', dh, 'pv', 1], ['HINCRBY', 'tot', 'pv', 1]);
      cmds.push(['PFADD', 'uv:' + day, vh], ['EXPIRE', 'uv:' + day, String(86400 * KEEP_DAYS)]);
    }
  }

  if (!cmds.length) return res.status(204).end();

  cmds.push(['EXPIRE', dh, String(86400 * KEEP_DAYS)]);
  try {
    await pipeline(cmds);
  } catch (e) {
    return res.status(500).json({ error: 'write_failed' });
  }
  return res.status(204).end();
};
