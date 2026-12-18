'use strict';
/* Sadaqah public counters: three aggregate numbers only.
   No cookies, no IPs, no per-visitor data. */

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
  if (req.method !== 'GET') return res.status(405).end();
  const zero = { plays: 0, visits: 0, mushaf: 0 };
  if (!REST_URL || !REST_TOKEN) return res.status(200).json(zero);
  try {
    const r = await fetch(REST_URL + '/pipeline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify([['HGETALL', 'tot'], ['HGET', 'tabs', 'q']]),
    });
    if (!r.ok) return res.status(200).json(zero);
    const j = await r.json();
    const flat = (j[0] && j[0].result) || [];
    const tot = {};
    for (let i = 0; i < flat.length; i += 2) tot[flat[i]] = Number(flat[i + 1] || 0);
    return res.status(200).json({
      plays: tot.play || 0,
      visits: tot.pv || 0,
      mushaf: Number((j[1] && j[1].result) || 0),
    });
  } catch (e) {
    return res.status(200).json(zero);
  }
};
