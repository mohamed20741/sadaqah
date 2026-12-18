'use strict';
/* صدقة — service worker: تنبيهات + ضمان إن الـHTML دايمًا أحدث نسخة. مفيش تتبّع. */
self.addEventListener('install', function(){ self.skipWaiting(); });
self.addEventListener('activate', function(e){ e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function(e){
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: (e.data && e.data.text()) || '' }; }
  var title = d.title || 'صدقة';
  var opts = {
    body: d.body || '',
    lang: 'ar',
    dir: 'rtl',
    tag: d.tag || 'sadaqah',
    renotify: true,
    requireInteraction: false,
    vibrate: [300, 120, 300, 120, 300],
    silent: false,
    timestamp: Date.now(),
    icon: '/og.png',
    badge: '/og.png',
    data: { url: d.url || '/#tab-p' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', function(e){
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(function(list){
    for (var i = 0; i < list.length; i++) {
      if ('focus' in list[i]) { try { list[i].navigate(url); } catch (x) {} return list[i].focus(); }
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
  }));
});

/* نسخة الكاش: بتتغيّر مع كل نشر، والـHTML دايمًا من الشبكة الأول
   عشان أي تعديل يوصل للزائر من غير ما يمسح أي حاجة. */
const CACHE = 'sadaqah-v7';
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;
  if (!isHTML) return; // الملفات الثابتة بتتكفّل بيها الشبكة والكاش العادي بتاع المتصفح
  e.respondWith(
    fetch(req, { cache: 'no-store' }).then(function (r) {
      try {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      } catch (x) {}
      return r;
    }).catch(function () {
      return caches.match(req).then(function (m) { return m || Response.error(); });
    })
  );
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
