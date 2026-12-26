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
/* Only the production domain counts as a real visit; preview and alias hosts
   are counted separately as automated so nothing is hidden. */
const PROD_HOST = String(process.env.SITE_HOST || 'sadaqah-eosin.vercel.app').toLowerCase();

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


/* ---- Where did the visit come from, and what asked for it? ----------------
   Aggregated counters only: the referrer host, a coarse class, a coarse
   device/browser, and the raw user-agent string are counted, never stored
   per person. No cookies, no ids, no IPs kept. */
function refHost(raw) {
  const v = String(raw || '').trim();
  if (!v) return 'direct';
  try {
    const u = new URL(v);
    return String(u.hostname || '').toLowerCase().replace(/^www\./, '').slice(0, 100) || 'direct';
  } catch (e) {
    return 'direct';
  }
}

function refClass(host, selfHost) {
  if (!host || host === 'direct') return 'direct';
  if (selfHost && (host === selfHost || host.endsWith('.' + selfHost))) return 'internal';
  if (/^(www\.)?(google\.[a-z.]+|googleusercontent\.com|bing\.com|duckduckgo\.com|search\.yahoo\.com|yandex\.[a-z.]+|ecosia\.org|brave\.com|search\.brave\.com|qwant\.com)$/.test(host)) return 'search';
  if (/(^|\.)(whatsapp\.com|wa\.me|whatsapp\.net)$/.test(host)) return 'whatsapp';
  if (/(^|\.)(facebook\.com|fb\.me|messenger\.com|fbcdn\.net)$/.test(host)) return 'facebook';
  if (/(^|\.)(instagram\.com|ig\.me)$/.test(host)) return 'instagram';
  if (/(^|\.)(twitter\.com|x\.com|t\.co)$/.test(host)) return 'twitter';
  if (/(^|\.)(t\.me|telegram\.org|telegram\.me)$/.test(host)) return 'telegram';
  if (/(^|\.)(linkedin\.com|lnkd\.in)$/.test(host)) return 'linkedin';
  if (/(^|\.)(tiktok\.com|snapchat\.com|reddit\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+)$/.test(host)) return 'social';
  if (/com\.google\.android\.gm|mail\.google\.com|outlook\.(live|office)\.com|mail\.yahoo\.com/.test(host)) return 'email';
  return 'other';
}

function deviceClass(ua) {
  const s = String(ua || '');
  if (/bot|crawl|spider|slurp|headless|phantom|python|curl\/|wget|facebookexternalhit|preview|monitor|uptime|scrapy|axios|node-fetch|go-http|java\/|okhttp/i.test(s)) return 'bot';
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(s)) return 'tablet';
  if (/Mobi|iPhone|iPod|Windows Phone|Android.*Mobile|Opera Mini|IEMobile/i.test(s)) return 'mobile';
  if (!s) return 'unknown';
  return 'desktop';
}

function browserClass(ua) {
  const s = String(ua || '');
  if (/bot|crawl|spider|slurp|headless|phantom|python|curl\/|wget|facebookexternalhit|preview|monitor|uptime|scrapy|axios|node-fetch|go-http|java\/|okhttp/i.test(s)) return 'bot';
  if (/Edg\/|EdgiOS|EdgA/i.test(s)) return 'edge';
  if (/SamsungBrowser/i.test(s)) return 'samsung';
  if (/OPR\/|Opera\/|OPT\//i.test(s)) return 'opera';
  if (/Firefox\/|FxiOS/i.test(s)) return 'firefox';
  if (/CriOS|Chrome\/|Chromium/i.test(s)) return 'chrome';
  if (/Safari\//i.test(s)) return 'safari';
  if (!s) return 'unknown';
  return 'other';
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
      /* Source + client, counted once per page view. */
      const ua = String(req.headers['user-agent'] || '').slice(0, 200);
      const selfHost = String(req.headers.host || '').toLowerCase().replace(/^www\./, '');
      const rh = refHost(req.headers.referer || req.headers.referrer || '');
      const rc = refClass(rh, selfHost);
      const dv = deviceClass(ua);
      const br = browserClass(ua);
      const ttl = String(86400 * KEEP_DAYS);

      /* A visit counts as real only from the production domain by something
         that is not a bot. Everything else is counted in pv_bot instead, and
         still gets its source and client recorded so the split is visible. */
      /* Real = production (its vercel.app alias or a custom domain later added),
         by something that is not a bot. Preview hosts, localhost and bots are
         counted as automated. */
      const previewHost = /\.vercel\.app$/.test(selfHost) && selfHost !== PROD_HOST;
      const devHost = selfHost === 'localhost' || /^127\./.test(selfHost);
      const automated = dv === 'bot' || previewHost || devHost;
      if (automated) {
        cmds.push(['HINCRBY', dh, 'pv_bot', 1], ['HINCRBY', 'tot', 'pv_bot', 1]);
      } else {
        cmds.push(['HINCRBY', dh, 'pv', 1], ['HINCRBY', 'tot', 'pv', 1]);
        cmds.push(['PFADD', 'uv:' + day, vh], ['EXPIRE', 'uv:' + day, String(86400 * KEEP_DAYS)]);
      }

      cmds.push(['ZINCRBY', 'z:src', 1, rc], ['ZINCRBY', 'z:ref', 1, rh]);
      cmds.push(['ZINCRBY', 'z:dev', 1, dv], ['ZINCRBY', 'z:br', 1, br]);
      cmds.push(['ZINCRBY', 'z:ua', 1, ua || '(none)']);

      cmds.push(['ZINCRBY', 'zs:src:' + day, 1, rc], ['EXPIRE', 'zs:src:' + day, ttl]);
      cmds.push(['ZINCRBY', 'zs:ref:' + day, 1, rh], ['EXPIRE', 'zs:ref:' + day, ttl]);
      cmds.push(['ZINCRBY', 'zs:dev:' + day, 1, dv], ['EXPIRE', 'zs:dev:' + day, ttl]);
      cmds.push(['ZINCRBY', 'zs:br:' + day, 1, br], ['EXPIRE', 'zs:br:' + day, ttl]);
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
