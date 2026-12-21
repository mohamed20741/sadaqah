'use strict';
/* Health check endpoint for the site owner's monitoring.
   Verifies the analytics store answers a write and a read, and touches NO visitor counters:
   it only uses the hc:* keys. Requires the stats key so it is not a public endpoint. */

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = process.env.STATS_KEY || '';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  const given = String(req.headers['x-health-key'] || (req.query && req.query.k) || '');
  if (!KEY || given !== KEY) return res.status(403).json({ ok: false, error: 'forbidden' });
  if (!REST_URL || !REST_TOKEN) return res.status(500).json({ ok: false, redis: 'not_configured' });

  const at = new Date().toISOString();
  try {
    const r = await fetch(REST_URL + '/pipeline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', 'hc:count'], ['SET', 'hc:last', at], ['GET', 'hc:last']]),
    });
    if (!r.ok) throw new Error('redis ' + r.status);
    const out = await r.json();
    const first = out && out[0] && out[0].result;
    const last = out && out[2] && out[2].result;
    if (last !== at) throw new Error('read_back_mismatch');
    return res.status(200).json({ ok: true, redis: 'ok', checks: Number(first || 0), last: last, at: at });
  } catch (e) {
    return res.status(500).json({ ok: false, redis: 'fail', error: String((e && e.message) || e) });
  }
};
