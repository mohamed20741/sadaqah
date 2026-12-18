/* صدقة — تنبيهات الموقع (web push). مفيش حساب ومفيش تتبّع. */
(function () {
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
  function city() {
    var c = null;
    try { c = JSON.parse(ls(CITY) || 'null'); } catch (e) {}
    if (!c || typeof c.la !== 'number') c = { name: 'القاهرة', la: 30.0444, lo: 31.2357 };
    var tz = 'Africa/Cairo';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
    return { name: c.name || 'القاهرة', lat: c.la, lon: c.lo, tz: tz };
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
  function build() {
    if (card || !document.getElementById('tab-p')) return;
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
    document.getElementById('tab-p').appendChild(card);
    box = card;
    btn = document.getElementById('pushOn');
    off = document.getElementById('pushOff');
    note = document.getElementById('pushNote');
    prefsBox = document.getElementById('pushPrefs');

    btn.addEventListener('click', function () { enable(); });
    off.addEventListener('click', function () { disable(); });
    ['pfPrayer', 'pfAdhkar', 'pfFast'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', function () { if (btn.style.display === 'none') save(); });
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
      } else {
        btn.style.display = ''; off.style.display = 'none'; prefsBox.style.display = 'none';
        if (!note.textContent) note.textContent = 'مش بنبعت أكتر من كام تنبيه في اليوم، ومفيش إعلانات.';
      }
    }).catch(function () {});
  }

  function save() {
    return sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return;
      return fetch('/api/push/sub', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sub', sub: sub.toJSON(), city: city(), prefs: prefs() })
      });
    });
  }

  function enable() {
    if (Notification.permission === 'denied') {
      note.textContent = 'المتصفح رافض التنبيهات للموقع ده. تقدر تسمح بيها من إعدادات الموقع في المتصفح.';
      return;
    }
    btn.disabled = true;
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') {
        btn.disabled = false;
        note.textContent = 'من غير إذن التنبيهات مش هتوصل. تقدر تجرب تاني في أي وقت.';
        return;
      }
      return sw().then(function (r) {
        return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) });
      }).then(function (sub) {
        return fetch('/api/push/sub', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sub', sub: sub.toJSON(), city: city(), prefs: prefs() })
        }).then(function (x) { return x.json(); });
      }).then(function (j) {
        btn.disabled = false;
        if (j && j.ok) {
          btn.style.display = 'none'; off.style.display = ''; prefsBox.style.display = '';
          note.textContent = 'تم. هنبعتلك أذكار ومواقيت الصلاة في ' + city().name + '.';
        } else {
          note.textContent = 'حصلت مشكلة في التسجيل. جرّب تاني بعد شوية.';
        }
      });
    }).catch(function () {
      btn.disabled = false;
      note.textContent = 'المتصفح مش سامح بالتنبيهات دلوقتي. جرّب من إعدادات الموقع.';
    });
  }

  function disable() {
    off.disabled = true;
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
      off.disabled = false;
      off.style.display = 'none'; btn.style.display = ''; prefsBox.style.display = 'none';
      note.textContent = 'وقفت التنبيهات. تقدر ترجع تفعّلها في أي وقت.';
    }).catch(function () { off.disabled = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeReveal);
  else maybeReveal();
})();
