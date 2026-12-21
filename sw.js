// Simpan berkas aplikasi dan model wajah di HP supaya cepat dibuka dan tetap jalan saat sinyal lemah
const VERSI = 'absensi-v22';
const BERKAS = ['./', 'index.html', 'app.js?v=22', 'jemput.html', 'jemput.js?v=22', 'manifest-jemput.json', 'gudang.html', 'gudang.js?v=22', 'manifest-gudang.json', 'style.css?v=22', 'manifest.json', 'ikon.svg', 'lib/face-api.esm.js',
  'model/tiny_face_detector_model-weights_manifest.json', 'model/tiny_face_detector_model.bin',
  'model/face_landmark_68_model-weights_manifest.json', 'model/face_landmark_68_model.bin',
  'model/face_recognition_model-weights_manifest.json', 'model/face_recognition_model.bin'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSI).then((c) => c.addAll(BERKAS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSI).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Apps Script selalu lewat jaringan
  // Berkas aplikasi: coba jaringan dulu supaya pembaruan cepat sampai; model wajah: dari simpanan
  if (u.pathname.includes('/model/') || u.pathname.includes('/lib/')) e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
  else e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(VERSI).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
