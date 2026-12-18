'use strict';
/* صدقة — service worker للتنبيهات فقط: مفيش كاش ولا تتبّع. */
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
    renotify: false,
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
