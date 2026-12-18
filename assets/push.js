/* صدقة — تنبيهات الموقع (web push). مفيش حساب ومفيش تتبّع. */
(function () {
  if (window.__sqPushLoaded) return;
  window.__sqPushLoaded = true;
  var VAPID = 'BPTKfgcQq3Q9YuSqVNYTvAoK7c-2F2I1uuloujHVNKiuObWTFKbHRq_9dMxs4EutV_HKqVOTi0tPy1f7gld6nkY';
  var VIS = 'sadaqah_visits', PLAYED = 'sadaqah_played', CITY = 'sadaqah_city';
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lss(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function supported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
  }
  function isIOS() { return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function b64ToU8(s) {
    var pad = '='.repeat((4 - s.length % 4) % 4);
    var b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function tzName() {
    var tz = 'Africa/Cairo';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
    return tz;
  }
  function savedCity() {
    var c = null;
    try { c = JSON.parse(ls(CITY) || 'null'); } catch (e) {}
    if (!c || typeof c.la !== 'number' || typeof c.lo !== 'number') return null;
    return { name: c.name || 'مدينتي', lat: c.la, lon: c.lo, tz: tzName() };
  }
  /* مفيش مدينة محفوظة = منبعتش تنبيهات بمواقيت غلط. بنسأل الموقع مرة واحدة، وإلا بنطلب منه يختار مدينته. */
  function resolveCity() {
    return new Promise(function (res) {
      var c = savedCity();
      if (c) return res(c);
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) {
        var cc = { name: 'موقعي', la: p.coords.latitude, lo: p.coords.longitude };
        lss(CITY, JSON.stringify(cc));
        res({ name: 'موقعي', lat: cc.la, lon: cc.lo, tz: tzName() });
      }, function () { res(null); }, { timeout: 8000, maximumAge: 600000 });
    });
  }

  // عدّ الزيارات + تسجيل أول تشغيل
  var visits = (+ls(VIS) || 0) + 1; lss(VIS, String(visits));
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    while (t && t !== document.body) {
      if (t.id === 'listen' || t.id === 'pp' || t.id === 'play' || t.hasAttribute && t.hasAttribute('data-station')) { lss(PLAYED, '1'); maybeReveal(); return; }
      t = t.parentNode;
    }
  }, true);

  var card = null, box = null, btn = null, off = null, note = null, prefsBox = null;
  var banner = document.getElementById('pushBanner');
  var hero = document.getElementById('pushHero');

  function heroLabel(on) {
    if (!hero) return;
    hero.textContent = on ? '🔔 التنبيهات شغالة' : '🔔 فعّل التنبيهات';
    hero.className = on ? 'btn ghost' : 'btn primary';
  }
  function openCard() {
    build();
    if (box) box.style.display = '';
    var tabBtn = document.querySelector('[data-tab="p"]');
    if (tabBtn) tabBtn.click();
    if (box) setTimeout(function () { try { box.scrollIntoView({ block: 'center' }); } catch (e) {} }, 420);
  }
  if (hero) {
    if (!supported()) { if (banner && banner.parentNode) banner.parentNode.removeChild(banner); }
    else hero.addEventListener('click', function () {
      if (isIOS() && !isStandalone()) { openCard(); return; }
      sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
        if (sub) disable(); else enable();
      }).catch(function () { enable(); });
    });
  }
  function build() {
    var host = document.getElementById('tab-p');
    if (!host) return;
    // لو الكارت موجود في الصفحة (إعادة تحميل/رجوع من الكاش) بنستخدمه هو، ومبنعملش واحد تاني
    var all = document.querySelectorAll('#pushCard');
    for (var i = 1; i < all.length; i++) { if (all[i].parentNode) all[i].parentNode.removeChild(all[i]); }
    card = document.getElementById('pushCard');
    if (!card) {
      card = document.createElement('section');
      card.className = 'card';
      card.id = 'pushCard';
      card.style.display = 'none';
      card.innerHTML = '<h2 style="margin:0 0 8px">تنبيهات الموقع</h2>' +
        '<p class="small" style="margin:0 0 10px">أذكار الصباح والمساء، ومواقيت الصلاة في مدينتك، وتذكير السحور والإفطار في رمضان. مجانًا وبدون حساب، وتقدر توقفها في أي وقت.</p>' +
        '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<button class="btn primary" id="pushOn" type="button">فعّل التنبيهات</button>' +
        '<button class="btn ghost" id="pushOff" type="button" style="display:none">إيقاف التنبيهات</button>' +
        '</div>' +
        '<div id="pushPrefs" style="display:none;margin-top:10px;font-size:14px;line-height:2">' +
        '<label><input type="checkbox" id="pfPrayer" checked> مواقيت الصلاة</label> · ' +
        '<label><input type="checkbox" id="pfAdhkar" checked> الأذكار</label> · ' +
        '<label><input type="checkbox" id="pfFast" checked> الصيام</label>' +
        '<div style="margin-top:6px">' +
        '<label><input type="checkbox" id="pfIqama"> تذكير الإقامة بعد الأذان بـ</label> ' +
        '<select id="pfIqamaMin" aria-label="دقايق الإقامة">' +
        '<option value="5">٥ دقايق</option><option value="10">١٠ دقايق</option>' +
        '<option value="15">١٥ دقيقة</option><option value="20" selected>٢٠ دقيقة</option>' +
        '<option value="25">٢٥ دقيقة</option><option value="30">٣٠ دقيقة</option></select>' +
        '</div>' +
        '</div>' +
        '<p class="small" id="pushNote" style="margin-top:8px"></p>';
      host.insertBefore(card, host.firstChild);
    }
    box = card;
    btn = document.getElementById('pushOn');
    off = document.getElementById('pushOff');
    note = document.getElementById('pushNote');
    prefsBox = document.getElementById('pushPrefs');
    if (card.getAttribute('data-wired') === '1') { state(); return; }
    card.setAttribute('data-wired', '1');

    btn.addEventListener('click', function () { enable(); });
    off.addEventListener('click', function () { disable(); });
    ['pfPrayer', 'pfAdhkar', 'pfFast', 'pfIqama', 'pfIqamaMin'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('change', function () { if (btn.style.display === 'none') save(); });
    });
    state();
  }

  function maybeReveal() {
    if (!supported()) return;
    if (visits < 2 && ls(PLAYED) !== '1') return;
    build();
    if (box) box.style.display = '';
  }

  var reg = null;
  function sw() {
    if (reg) return Promise.resolve(reg);
    return navigator.serviceWorker.register('/sw.js').then(function (r) { reg = r; return r; });
  }

  function prefs() {
    return {
      prayer: document.getElementById('pfPrayer').checked ? 1 : 0,
      adhkar: document.getElementById('pfAdhkar').checked ? 1 : 0,
      fast: document.getElementById('pfFast').checked ? 1 : 0,
      iqama: document.getElementById('pfIqama') && document.getElementById('pfIqama').checked ? 1 : 0,
      iqamaMin: +(document.getElementById('pfIqamaMin') ? document.getElementById('pfIqamaMin').value : 20) || 20
    };
  }

  function paint(on) {
    if (btn) btn.style.display = on ? 'none' : '';
    if (off) off.style.display = on ? '' : 'none';
    if (prefsBox) prefsBox.style.display = on ? '' : 'none';
    heroLabel(on);
  }
  function state() {
    if (!supported()) return;
    if (isIOS() && !isStandalone()) {
      btn.style.display = 'none';
      note.textContent = 'على الآيفون: افتح الموقع في سفاري، اضغط زر المشاركة، واختار «إضافة إلى الشاشة الرئيسية»، وبعدها افتحه من الأيقونة وفعّل التنبيهات.';
      return;
    }
    sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      paint(!!sub);
      if (sub) { if (note) note.textContent = 'التنبيهات شغالة على الجهاز ده.'; }
      else if (note && !note.textContent) note.textContent = 'مش بنبعت أكتر من كام تنبيه في اليوم، ومفيش إعلانات.';
    }).catch(function () {});
  }

  function save() {
    return sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return;
      return fetch('/api/push/sub', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sub', sub: sub.toJSON(), city: CITYOK, prefs: prefs() })
      });
    });
  }

  function enable() {
    var noteEl = note || { textContent: '' };
    function say(t) { if (note) note.textContent = t; }
    if (Notification.permission === 'denied') {
      say('المتصفح رافض التنبيهات للموقع ده. تقدر تسمح بيها من إعدادات الموقع في المتصفح.');
      return;
    }
    if (btn) btn.disabled = true;
    resolveCity().then(function (c) {
      if (!c) {
        if (btn) btn.disabled = false;
        say('اختار مدينتك من قائمة مواقيت الصلاة الأول، عشان التنبيهات تيجي في وقتها الصح مش في وقت مدينة تانية.');
        return;
      }
      CITYOK = c;
      return go();
    });
  }

  var CITYOK = null;
  function go() {
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') {
        if (btn) btn.disabled = false;
        say('من غير إذن التنبيهات مش هتوصل. تقدر تجرب تاني في أي وقت.');
        return;
      }
      return sw().then(function (r) {
        return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) });
      }).then(function (sub) {
        return fetch('/api/push/sub', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sub', sub: sub.toJSON(), city: CITYOK, prefs: prefs() })
        }).then(function (x) { return x.json(); });
      }).then(function (j) {
        if (btn) btn.disabled = false;
        if (j && j.ok) {
          paint(true);
          say('تم. هنبعتلك أذكار ومواقيت الصلاة في ' + CITYOK.name + '.');
        } else {
          say('حصلت مشكلة في التسجيل. جرّب تاني بعد شوية.');
        }
      });
    }).catch(function () {
      if (btn) btn.disabled = false;
      say('المتصفح مش سامح بالتنبيهات دلوقتي. جرّب من إعدادات الموقع.');
    });
  }

  function disable() {
    if (off) off.disabled = true;
    paint(false);
    if (note) note.textContent = 'بنجرّب نوقف التنبيهات…';
    sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return null;
      var ep = sub.endpoint;
      return sub.unsubscribe().then(function () {
        return fetch('/api/push/sub', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'unsub', endpoint: ep })
        });
      });
    }).then(function () {
      if (off) off.disabled = false;
      paint(false);
      if (note) note.textContent = 'وقفت التنبيهات. تقدر ترجع تفعّلها في أي وقت.';
    }).catch(function () {
      if (off) off.disabled = false;
      paint(true);
      if (note) note.textContent = 'مقدرناش نوقفها. جرّب تاني.';
    });
  }


  /* ===== الأذان والإقامة والذكر المنطوق ===== */
  var ADHAN = 'https://www.islamcan.com/audio/adhan/azan1.mp3';
  function hasArabic() {
    try { var vs = speechSynthesis.getVoices() || []; for (var i = 0; i < vs.length; i++) { if (/^ar/i.test(vs[i].lang)) return true; } } catch (e) {}
    return false;
  }
  function speak(text) {
    try {
      if (!('speechSynthesis' in window)) return false;
      if (!hasArabic()) return false;
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'ar-SA'; u.rate = 0.95; u.pitch = 1;
      var vs = speechSynthesis.getVoices() || [];
      for (var i = 0; i < vs.length; i++) { if (/^ar/i.test(vs[i].lang)) { u.voice = vs[i]; break; } }
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  function voiceBar(text, label, run) {
    var b = document.createElement('div');
    b.style.cssText = 'position:fixed;inset-inline:0;bottom:0;background:#0f6b4f;color:#fff;padding:12px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;z-index:9999;font:inherit;font-size:15px';
    b.innerHTML = '<span style="flex:1">' + text + '</span>' +
      '<button type="button" style="background:#fff;color:#0f6b4f;border:0;border-radius:10px;padding:10px 14px;font:inherit;font-weight:700">' + label + '</button>' +
      '<button type="button" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6);border-radius:10px;padding:10px 12px;font:inherit">إغلاق</button>';
    document.body.appendChild(b);
    var bs = b.querySelectorAll('button');
    bs[0].addEventListener('click', function () { run(); });
    bs[1].addEventListener('click', function () { b.remove(); });
    return b;
  }
  function playAdhan() {
    var a = document.createElement('audio');
    a.src = ADHAN; a.preload = 'auto'; a.style.display = 'none';
    document.body.appendChild(a);
    var bar = voiceBar('الأذان — اضغط لو مش شغال', '▶ شغّل الأذان', function () { a.play(); });
    a.addEventListener('ended', function () { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); });
    a.play().catch(function () {});
  }
  function bootQuery() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    var adhan = q.get('adhan');
    var iqama = q.get('iqama');
    if (adhan) playAdhan();
    if (iqama) {
      var ok = speak('قد قامت الصلاة');
      if (!ok) voiceBar('قد قامت الصلاة — جهازك مفيهوش صوت عربي مركّب', '🔊 جرّب تاني', function () { speak('قد قامت الصلاة'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeReveal);
  else maybeReveal();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootQuery); else bootQuery();
})();
