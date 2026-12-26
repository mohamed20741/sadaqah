'use strict';
/* Sadaqah stats page. Private: needs ?k=<STATS_KEY>. Aggregate numbers only. */

const crypto = require('crypto');

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const KEY = process.env.STATS_KEY || '';

const FB_JS = "(function(){\n  var K = decodeURIComponent(((location.search.match(/[?&](?:k|key)=([^&]+)/) || [])[1]) || \"\");\n  var L = document.getElementById(\"fblist\");\n  var N = document.getElementById(\"fbn\");\n  var S = document.getElementById(\"fbst\");\n  function e(v){\n    return String(v == null ? \"\" : v).replace(/[&<>\"']/g, function(c){\n      return {\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c];\n    });\n  }\n  function f(t){\n    try {\n      return new Intl.DateTimeFormat(\"ar-EG\", {timeZone:\"Africa/Cairo\", dateStyle:\"short\", timeStyle:\"short\", numberingSystem:\"latn\"}).format(new Date(t));\n    } catch (x) { return \"\"; }\n  }\n  function draw(items, removed){\n    N.textContent = items.length + \" منشور · \" + (removed || 0) + \" محذوف\";\n    if (!items.length) { L.innerHTML = '<p class=\"fb-empty\">مفيش آراء منشورة لحد الآن.</p>'; return; }\n    L.innerHTML = items.map(function(it){\n      return '<div class=\"fb\" data-id=\"' + e(it.id) + '\">' +\n        '<div class=\"fb-h\"><b>' + e(it.n || \"زائر\") + '</b>' +\n        '<span class=\"fb-t\">' + e(f(it.t)) + '</span>' +\n        '<button class=\"del\" data-id=\"' + e(it.id) + '\">حذف</button></div>' +\n        '<div class=\"fb-m\">' + e(it.m) + '</div></div>';\n    }).join(\"\");\n  }\n  function load(){\n    fetch(\"/api/fb?k=\" + encodeURIComponent(K) + \"&_=\" + Date.now(), {cache:\"no-store\"})\n      .then(function(r){ return r.json(); })\n      .then(function(j){ draw(j.items || [], j.removed || 0); S.textContent = \"آخر تحديث: \" + new Date().toLocaleTimeString(\"ar-EG\"); })\n      .catch(function(){ S.textContent = \"تعذّر التحديث — جرّب تحديث الصفحة.\"; });\n  }\n  L.addEventListener(\"click\", function(ev){\n    var b = ev.target && ev.target.closest ? ev.target.closest(\"button.del\") : null;\n    if (!b) return;\n    if (b.getAttribute(\"data-armed\") !== \"1\") {\n      b.setAttribute(\"data-armed\", \"1\");\n      b.textContent = \"تأكيد الحذف\";\n      setTimeout(function(){ if (b.isConnected) { b.removeAttribute(\"data-armed\"); b.textContent = \"حذف\"; } }, 4000);\n      return;\n    }\n    b.disabled = true;\n    b.textContent = \"…\";\n    fetch(\"/api/fb?k=\" + encodeURIComponent(K) + \"&del=\" + encodeURIComponent(b.getAttribute(\"data-id\")))\n      .then(function(r){ return r.json(); })\n      .then(function(){ load(); })\n      .catch(function(){ b.disabled = false; b.textContent = \"حذف\"; });\n  });\n  load();\n  setInterval(function(){ if (document.visibilityState !== \"hidden\") load(); }, 20000);\n})();";

const TZ = 'Africa/Cairo';
const WINDOW = 30;
const TABLE_DAYS = 14;

const SURAH = ["الفاتحة", "البقرة", "ال عمران", "النساء", "المائدة", "الانعام", "الاعراف", "الانفال", "التوبة", "يونس", "هود", "يوسف", "الرعد", "ابراهيم", "الحجر", "النحل", "الاسراء", "الكهف", "مريم", "طه", "الانبياء", "الحج", "المؤمنون", "النور", "الفرقان", "الشعراء", "النمل", "القصص", "العنكبوت", "الروم", "لقمان", "السجدة", "الاحزاب", "سبا", "فاطر", "يس", "الصافات", "ص", "الزمر", "غافر", "فصلت", "الشورى", "الزخرف", "الدخان", "الجاثية", "الاحقاف", "محمد", "الفتح", "الحجرات", "ق", "الذاريات", "الطور", "النجم", "القمر", "الرحمن", "الواقعة", "الحديد", "المجادلة", "الحشر", "الممتحنة", "الصف", "الجمعة", "المنافقون", "التغابن", "الطلاق", "التحريم", "الملك", "القلم", "الحاقة", "المعارج", "نوح", "الجن", "المزمل", "المدثر", "القيامة", "الانسان", "المرسلات", "النبا", "النازعات", "عبس", "التكوير", "الانفطار", "المطففين", "الانشقاق", "البروج", "الطارق", "الاعلى", "الغاشية", "الفجر", "البلد", "الشمس", "الليل", "الضحى", "الشرح", "التين", "العلق", "القدر", "البينة", "الزلزلة", "العاديات", "القارعة", "التكاثر", "العصر", "الهمزة", "الفيل", "قريش", "الماعون", "الكوثر", "الكافرون", "النصر", "المسد", "الاخلاص", "الفلق", "الناس"];
const RECITERS = {"i97": "ياسر الدوسري — مرتل", "i6": "محمود خليل الحصري — مرتل", "i161": "خليفة الطنيجي — مرتل", "i2": "عبد الباسط عبد الصمد — مرتل", "i10": "سعود الشريم — مرتل", "i7": "مشاري راشد العفاسي — مرتل", "i9": "محمد صديق المنشاوي — مرتل", "i4": "أبو بكر الشاطري — مرتل", "i1": "عبد الباسط عبد الصمد — مجوّد", "i5": "هاني الرفاعي — مرتل", "i3": "عبد الرحمن السديس — مرتل", "i12": "محمود خليل الحصري — المعلّم", "i168": "محمد صديق المنشاوي — ترديد الأطفال", "i0": "ماهر المعيقلي — مرتل", "i173": "مشاري العفاسي — مرتل", "ar.yasseraldossari": "ياسر الدوسري", "ar.alafasy": "مشاري العفاسي", "ar.abdulbasitmurattal": "عبد الباسط عبد الصمد (مرتل)", "ar.husary": "محمود خليل الحصري", "ar.minshawi": "محمد صديق المنشاوي"};

const TABS = [['b', 'البث'], ['q', 'المصحف'], ['r', 'القرّاء'], ['a', 'أذكار'], ['p', 'الصلاة'], ['m', 'رمضان'], ['d', 'تبرع']];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function ymd(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}

function lastDays(n) {
  const out = [];
  const now = Date.now();
  for (let i = 0; i < n; i++) out.push(ymd(new Date(now - i * 86400000)));
  return out;
}

function num(v) {
  const n = Number(v || 0);
  return (isFinite(n) ? n : 0).toLocaleString('en-US');
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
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

function toHash(flat) {
  const o = {};
  if (!Array.isArray(flat)) return o;
  for (let i = 0; i + 1 < flat.length; i += 2) o[String(flat[i])] = Number(flat[i + 1]) || 0;
  return o;
}

function pairs(flat) {
  const o = [];
  if (!Array.isArray(flat)) return o;
  for (let i = 0; i + 1 < flat.length; i += 2) o.push([String(flat[i]), Number(flat[i + 1]) || 0]);
  return o;
}

async function load() {
  const days = lastDays(WINDOW);
  const cmds = [];
  for (const d of days) cmds.push(['HGETALL', 'd:' + d]);
  for (const d of days) cmds.push(['PFCOUNT', 'uv:' + d]);
  cmds.push(['HGETALL', 'tot'], ['HGETALL', 'tabs']);
  cmds.push(['ZREVRANGE', 'z:surah', '0', '9', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'z:reciter', '0', '9', 'WITHSCORES']);
  /* Source and client counters (all-time, then today and yesterday). */
  cmds.push(['ZREVRANGE', 'z:src', '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'z:ref', '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'z:dev', '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'z:br', '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'z:ua', '0', '9', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:src:' + days[0], '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:ref:' + days[0], '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:dev:' + days[0], '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:src:' + days[1], '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:ref:' + days[1], '0', '19', 'WITHSCORES']);
  cmds.push(['ZREVRANGE', 'zs:dev:' + days[1], '0', '19', 'WITHSCORES']);

  const out = await pipeline(cmds);
  const pick = (i) => (out[i] && out[i].result);

  const daily = days.map((d, i) => {
    const row = toHash(pick(i));
    const uv = Number(pick(WINDOW + i)) || 0;
    return {
      day: d, pv: row.pv || 0, pv_bot: row.pv_bot || 0, uv: uv, play: row.play || 0, radio: row.radio || 0,
      madinah: row.madinah || 0, donate: row.donate || 0, donate_click: row.donate_click || 0,
      tab_b: row.tab_b || 0, tab_q: row.tab_q || 0, tab_r: row.tab_r || 0, tab_a: row.tab_a || 0,
      tab_p: row.tab_p || 0, tab_m: row.tab_m || 0, tab_d: row.tab_d || 0,
    };
  });

  const zs = (n) => pairs(pick(WINDOW * 2 + n));

  return {
    days,
    daily,
    totals: toHash(pick(WINDOW * 2)),
    tabs: toHash(pick(WINDOW * 2 + 1)),
    surahs: pairs(pick(WINDOW * 2 + 2)),
    reciters: pairs(pick(WINDOW * 2 + 3)),
    sources: zs(4),
    referrers: zs(5),
    devices: zs(6),
    browsers: zs(7),
    user_agents: zs(8),
    today: { sources: zs(9), referrers: zs(10), devices: zs(11) },
    yesterday: { sources: zs(12), referrers: zs(13), devices: zs(14) },
  };
}

function dayLabel(d) {
  const [y, m, dd] = d.split('-');
  return Number(dd) + ' ' + MONTHS[Number(m) - 1];
}

function page(data, fb) {
  const t = data.totals || {};
  const today = data.daily[0] || {};
  const uv30 = data.daily.reduce((s, r) => s + r.uv, 0);
  const rows = data.daily.slice(0, TABLE_DAYS);

  const kpi = (label, value, note) =>
    '<div class="kpi"><div class="kpi-l">' + esc(label) + '</div><div class="kpi-v">' + num(value) +
    '</div>' + (note ? '<div class="kpi-n">' + esc(note) + '</div>' : '') + '</div>';

  const tabMax = Math.max(1, ...TABS.map(([k]) => data.tabs[k] || 0));
  const bars = TABS.map(([k, label]) => {
    const v = data.tabs[k] || 0;
    const w = Math.round((v / tabMax) * 100);
    return '<div class="bar-row"><span class="bar-l">' + esc(label) + '</span>' +
      '<span class="bar-t"><i style="width:' + w + '%"></i></span>' +
      '<span class="bar-v">' + num(v) + '</span></div>';
  }).join('');

  const topS = data.surahs.length
    ? data.surahs.map(([n, c]) => '<li><span>' + esc(SURAH[Number(n) - 1] || ('سورة ' + n)) + '</span><b>' + num(c) + '</b></li>').join('')
    : '<li class="empty">لسه مفيش تشغيل</li>';

  const topR = data.reciters.length
    ? data.reciters.map(([n, c]) => '<li><span>' + esc(RECITERS[n] || n) + '</span><b>' + num(c) + '</b></li>').join('')
    : '<li class="empty">لسه مفيش تشغيل</li>';

  const tableRows = rows.map((r) =>
    '<tr><td>' + esc(dayLabel(r.day)) + '</td><td>' + num(r.pv) + '</td><td>' + num(r.uv) + '</td>' +
    '<td>' + num(r.play) + '</td><td class="m-hide">' + num(r.radio) + '</td><td class="m-hide">' + num(r.madinah) + '</td><td>' + num(r.donate) + '</td></tr>'
  ).join('');

  const fbItems = (fb && fb.items) || [];
  const fbRemoved = (fb && fb.removed) || 0;
  const fbRows = fbItems.map((it) => {
    const when = new Intl.DateTimeFormat('ar-EG', {
      timeZone: TZ, dateStyle: 'short', timeStyle: 'short', numberingSystem: 'latn',
    }).format(new Date(Number(it.t) || Date.now()));
    return '<div class="fb" data-id="' + esc(it.id || '') + '">' +
      '<div class="fb-h"><b>' + esc(it.n || 'زائر') + '</b><span class="fb-t">' + esc(when) + '</span>' +
      '<button class="del" data-id="' + esc(it.id || '') + '">حذف</button></div>' +
      '<div class="fb-m">' + esc(it.m || '') + '</div></div>';
  }).join('');

  const stamp = new Intl.DateTimeFormat('ar-EG', {
    timeZone: TZ, dateStyle: 'medium', timeStyle: 'short', numberingSystem: 'latn',
  }).format(new Date());

  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow"><title>إحصائيات صدقة</title><style>' +
    ':root{--bg:#f6f5f0;--card:#fff;--ink:#152019;--mut:#6b7a70;--line:#e3e2d9;--green:#0f5132;--gold:#b8860b}' +
    '@media (prefers-color-scheme:dark){:root{--bg:#12160f;--card:#1a2018;--ink:#eef2ea;--mut:#9aa89c;--line:#2c352b;--green:#7fd3a2;--gold:#e0b64a}}' +
    '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,"Noto Naskh Arabic",Arial,sans-serif;line-height:1.6}' +
    '.wrap{max-width:900px;margin:0 auto;padding:20px 14px 48px}' +
    'header h1{margin:0 0 4px;font-size:26px}header p{margin:0;color:var(--mut);font-size:13px}' +
    '.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}@media (max-width:560px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '.kpi{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px}' +
    '.kpi-l{font-size:12px;color:var(--mut)}.kpi-v{font-size:26px;font-weight:700;color:var(--green);letter-spacing:.5px}.kpi-n{font-size:11px;color:var(--mut)}' +
    '.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin:12px 0}' +
    'h2{font-size:16px;margin:0 0 10px}' +
    '.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:13px}' +
    '@media (max-width:560px){th.m-hide,td.m-hide{display:none}}th,td{padding:7px 6px;text-align:right;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:600;font-size:12px}' +
    'td:first-child,th:first-child{white-space:nowrap}tbody tr:last-child td{border-bottom:0}' +
    '.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media (max-width:640px){.two{grid-template-columns:1fr}}' +
    'ol{list-style:none;margin:0;padding:0}ol li{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--line);font-size:13px}' +
    'ol li:last-child{border-bottom:0}ol b{color:var(--green)}li.empty{color:var(--mut)}' +
    '.bar-row{display:flex;align-items:center;gap:8px;margin:6px 0;font-size:13px}' +
    '.bar-l{width:60px;color:var(--mut)}.bar-t{flex:1;height:9px;background:var(--line);border-radius:6px;overflow:hidden}' +
    '.bar-t i{display:block;height:100%;background:var(--green);border-radius:6px}.bar-v{width:56px;text-align:left;font-variant-numeric:tabular-nums}' +
    '.fb{border-top:1px solid var(--line);padding:9px 0}.fb:first-of-type{border-top:0}' +
    '.fb-h{display:flex;align-items:center;gap:8px;font-size:13px}.fb-h b{color:var(--green)}' +
    '.fb-t{color:var(--mut);font-size:11.5px;font-variant-numeric:tabular-nums}' +
    '.fb-h .del{margin-inline-start:auto;font:inherit;font-size:12px;padding:3px 10px;border-radius:9px;border:1px solid var(--line);background:transparent;color:#b3261e;cursor:pointer}' +
    '.fb-h .del:hover{background:#b3261e;color:#fff;border-color:#b3261e}.fb-h .del[disabled]{opacity:.5;cursor:default}' +
    '.fb-m{font-size:14px;margin-top:3px;white-space:pre-wrap;word-break:break-word}' +
    '.pill{font-size:11.5px;font-weight:400;color:var(--mut);background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:1px 9px;margin-inline-start:6px}' +
    '.fb-empty{color:var(--mut);font-size:13px}' +
    'footer{color:var(--mut);font-size:12px;margin-top:18px}' +
    '</style></head><body><div class="wrap">' +
    '<header><h1>إحصائيات صدقة</h1><p>أرقام مجمّعة فقط: بدون كوكيز، وبدون تخزين أي بيانات شخصية، وبدون تتبع فرد.</p>' +
    '<p>آخر تحديث: ' + esc(stamp) + '</p></header>' +
    '<section class="kpis">' +
    kpi('مرات فتح الصفحة', t.pv, 'من البداية') +
    kpi('زوار النهارده', today.uv, 'تقريبي') +
    kpi('زوار آخر ٣٠ يوم', uv30, 'مجموع الأيام') +
    kpi('تشغيل سورة', t.play, 'من البداية') +
    kpi('إذاعة القرآن', t.radio, '') +
    kpi('بث المدينة', t.madinah, '') +
    kpi('فتح قسم التبرع', (data.tabs && data.tabs.d) || 0, '') +
    kpi('ضغطات زر التبرع', t.donate_click || 0, '') +
    '</section>' +
    '<section class="card"><h2>آخر ١٤ يوم</h2><div class="tw"><table><thead><tr><th>اليوم</th><th>فتح</th><th>زوار</th><th>تشغيل</th><th class="m-hide">إذاعة</th><th class="m-hide">مدينة</th><th>فتح تبرع</th><th>ضغط زر</th></tr></thead>' +
    '<tbody>' + tableRows + '</tbody></table></div></section>' +
    '<section class="two">' +
    '<div class="card"><h2>أكتر السور تشغيلًا</h2><ol>' + topS + '</ol></div>' +
    '<div class="card"><h2>أكتر القرّاء</h2><ol>' + topR + '</ol></div>' +
    '</section>' +
    '<section class="card"><h2>الأقسام اللي بتتفتح</h2>' + bars + '</section>' +
    '<section class="card" id="fbcard"><h2>آراء الزوار<span class="pill" id="fbn">' +
      num(fbItems.length) + ' منشور · ' + num(fbRemoved) + ' محذوف</span></h2>' +
    '<p class="fb-empty" id="fbst" style="margin:0 0 6px">بيتحدّث تلقائيًا كل ٢٠ ثانية.</p>' +
    '<div id="fblist">' + (fbRows || '<p class="fb-empty">مفيش آراء منشورة لحد الآن.</p>') + '</div>' +
    '<script>' + FB_JS + '</script></section>' +
    '<footer>الزائر التقريبي بيتحسب ببصمة مشفّرة بتتغير كل يوم وبتتخزّن كعدد تقريبي بس — مفيش IP ولا جهاز ولا كوكيز بتتخزن. الأرقام بتتأثر بمانع الإعلانات ومتصفحات الحماية.</footer>' +
    '</div></body></html>';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!REST_URL || !REST_TOKEN || !KEY) return res.status(500).send('not configured');
  const k = String((req.query && (req.query.k || req.query.key)) || req.headers['x-stats-key'] || '');
  if (!same(k, KEY)) {
    res.status(404).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(404).send('Not found');
  }
  let data;
  try {
    data = await load();
  } catch (e) {
    return res.status(500).send('stats unavailable');
  }
  const fb = { items: [], removed: 0 };
  try {
    const r = await pipeline([['LRANGE', 'fb:a', 0, 39], ['GET', 'fb:del']]);
    fb.removed = Number((r[1] && r[1].result) || 0) || 0;
    for (const raw of ((r[0] && r[0].result) || [])) {
      try { const it = JSON.parse(raw); if (it && it.m) fb.items.push(it); } catch (e) {}
    }
  } catch (e) {}
  if (req.query && (req.query.json === '1' || req.query.format === 'json')) {
    return res.status(200).json({
      totals: data.totals, tabs: data.tabs, days: data.daily, surahs: data.surahs, reciters: data.reciters,
      sources: data.sources, referrers: data.referrers, devices: data.devices, browsers: data.browsers,
      user_agents: data.user_agents, today: data.today, yesterday: data.yesterday,
    });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(page(data, fb));
};
