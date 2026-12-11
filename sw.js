// เปลี่ยนเลขเวอร์ชันทุกครั้งที่อัปไฟล์ใหม่ เพื่อให้มือถือโหลดของใหม่
const VERSION = 'v2';
const CACHE = 'kharaeng-' + VERSION;
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // ลบเฉพาะแคชเก่าของแอปนี้ (ขึ้นต้นด้วย kharaeng-) — แอปอื่นบนโดเมนเดียวกันใช้แคชร่วมที่นี่ ห้ามลบของเขา
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('kharaeng-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // หน้าแอป: ลองโหลดของใหม่ก่อน ถ้าไม่มีเน็ตใช้ของที่เก็บไว้
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); } return r; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  // ฟอนต์และไฟล์อื่น: ใช้ของที่เก็บไว้ก่อน แล้วอัปเดตเบื้องหลัง
  if (url.origin === location.origin || url.host.includes('fonts.googleapis.com') || url.host.includes('fonts.gstatic.com')) {
    e.respondWith(caches.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
