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
    ['pfPrayer', 'pfAdhkar', 'pfFast'].forEach(function (id) {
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
      fast: document.getElementById('pfFast').checked ? 1 : 0
    };
  }

  function state() {
    if (!supported()) return;
    if (isIOS() && !isStandalone()) {
      btn.style.display = 'none';
      note.textContent = 'على الآيفون: افتح الموقع في سفاري، اضغط زر المشاركة، واختار «إضافة إلى الشاشة الرئيسية»، وبعدها افتحه من الأيقونة وفعّل التنبيهات.';
      return;
    }
    sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      if (sub) {
        btn.style.display = 'none'; off.style.display = ''; prefsBox.style.display = '';
        note.textContent = 'التنبيهات شغالة على الجهاز ده.';
        heroLabel(true);
      } else {
        btn.style.display = ''; off.style.display = 'none'; prefsBox.style.display = 'none';
        if (!note.textContent) note.textContent = 'مش بنبعت أكتر من كام تنبيه في اليوم، ومفيش إعلانات.';
        heroLabel(false);
      }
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
          if (btn) btn.style.display = 'none';
          if (off) off.style.display = '';
          if (prefsBox) prefsBox.style.display = '';
          say('تم. هنبعتلك أذكار ومواقيت الصلاة في ' + CITYOK.name + '.');
          heroLabel(true);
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
      if (off) { off.disabled = false; off.style.display = 'none'; }
      if (btn) btn.style.display = '';
      if (prefsBox) prefsBox.style.display = 'none';
      note.textContent = 'وقفت التنبيهات. تقدر ترجع تفعّلها في أي وقت.';
      heroLabel(false);
    }).catch(function () { if (off) off.disabled = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeReveal);
  else maybeReveal();
})();
