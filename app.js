// Absensi wajah Gilplas: berjalan di HP kepala gudang. Pengenalan wajah di HP (face-api), data ke Google Sheet lewat Apps Script.
import * as faceapi from './lib/face-api.esm.js';

const $ = (s) => document.querySelector(s);
const simpan = (k, v) => localStorage.setItem(`gilplas.${k}`, JSON.stringify(v));
const ambil = (k, awal) => { try { return JSON.parse(localStorage.getItem(`gilplas.${k}`)) ?? awal; } catch { return awal; } };
const dua = (x) => String(x).padStart(2, '0');
const tanggalIni = () => { const d = new Date(); return `${d.getFullYear()}-${dua(d.getMonth() + 1)}-${dua(d.getDate())}`; };
const jamIni = () => { const d = new Date(); return `${dua(d.getHours())}:${dua(d.getMinutes())}`; };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const tglPanjang = (t) => { const d = new Date(`${t}T00:00:00`); return `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`; };

const atur = ambil('atur', { url: '', pin: '', ambang: 0.5, kedip: true });

// Link pengaturan dari admin (dibuat di SI laptop): ...#k=<ID deployment Apps Script>.
// Alamat disimpan di HP ini untuk semua halaman (absensi, gudang, jemput); pengguna cukup mengisi PIN.
const POLA_URL = /^https:\/\/script\.google\.com\/.+\/exec$/;
(() => {
  // Bentuk pendek: #k=<ID deployment Apps Script>; bentuk lama: #atur=<alamat lengkap dalam base64>
  const pendek = location.hash.match(/[#&]k=([A-Za-z0-9_-]{20,})/);
  const m = location.hash.match(/[#&]atur=([^&]+)/);
  if (!pendek && !m) return;
  try {
    const u = pendek ? `https://script.google.com/macros/s/${pendek[1]}/exec` : atob(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/')).trim();
    if (POLA_URL.test(u)) { atur.url = u; atur.dariAdmin = true; simpan('atur', { ...ambil('atur', {}), url: u, dariAdmin: true }); }
  } catch { /* link rusak: biarkan pengaturan lama */ }
  history.replaceState(null, '', location.pathname + location.search);
})();
function cekAlamat() {
  if (!POLA_URL.test(String(atur.url || ''))) throw new Error('Alamat penghubung belum diatur. Buka link pengaturan dari admin dulu.');
}
function tampilAlamat() {
  const i = $('#atur-url');
  i.value = atur.url || '';
  const kunci = POLA_URL.test(String(atur.url || ''));
  i.readOnly = kunci;
  const k = $('#ket-url');
  if (k) k.textContent = kunci ? 'Sudah diatur admin. Untuk mengganti, buka link pengaturan baru dari admin.' : 'Belum diatur. Buka link pengaturan dari admin (dibagikan dari SI Gilplas di laptop).';
}
let data = ambil('data', { karyawan: [], peran: [], wajah: [], absensi: [] });
let antrian = ambil('antrian', []);
let modelSiap = false;
let jenisAbsen = ''; // wajib dipilih dulu: masuk, pulang, atau lembur
const JAM_LEMBUR = '19:00';
let posisiAkhir = null;
// Titik koordinat saat absen (seperti foto jemput). Diambil ulang bila lebih dari 2 menit.
function ambilLokasi() {
  if (!navigator.geolocation) return Promise.resolve(null);
  if (posisiAkhir && Date.now() - posisiAkhir.waktu < 120000) return Promise.resolve(posisiAkhir);
  return new Promise((selesai) => {
    navigator.geolocation.getCurrentPosition(
      (p) => { posisiAkhir = { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, akurasi: Math.round(p.coords.accuracy), waktu: Date.now() }; tampilLokasi(); selesai(posisiAkhir); },
      () => { tampilLokasi('Lokasi belum terbaca. Izinkan akses lokasi untuk halaman ini dan nyalakan GPS HP.'); selesai(null); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}
function tampilLokasi(galat) {
  const el = document.querySelector('#info-lokasi'); if (!el) return;
  el.textContent = galat || (posisiAkhir ? `📍 Lokasi terbaca (±${posisiAkhir.akurasi} m)` : 'Membaca lokasi…');
  el.className = `sub lokasi-absen ${galat ? 'merah' : ''}`;
}
const teksLokasi = (l) => (l ? `${l.lat},${l.lng},${l.akurasi}` : '');
// Absen hanya dicatat bila jenis sudah dipilih; lembur mulai jam 19.00 dan alasannya wajib diisi
function siapAbsen() {
  if (!jenisAbsen) return 'Pilih dulu Masuk, Pulang, atau Lembur.';
  if (jenisAbsen === 'lembur' && jamIni() < JAM_LEMBUR) return `Absen lembur baru bisa mulai jam ${JAM_LEMBUR.replace(':', '.')}.`;
  if (jenisAbsen === 'lembur' && !document.querySelector('#alasan-lembur').value.trim()) return 'Isi alasan lembur dulu.';
  return '';
}
let kameraDepan = true;
let halaman = 'absen';

// ---------- Koneksi ke Apps Script ----------
async function minta(params) {
  cekAlamat();
  const u = new URL(atur.url);
  Object.entries({ ...params, pin: atur.pin }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}
async function kirim(isi) {
  // text/plain supaya tidak perlu preflight CORS ke Apps Script
  cekAlamat();
  const r = await fetch(atur.url, { method: 'POST', body: JSON.stringify({ ...isi, pin: atur.pin }), redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}
async function kirimAntrian() {
  if (!atur.url || !antrian.length || !navigator.onLine) return tampilSinyal();
  const sisa = [];
  for (const x of antrian) {
    try { await kirim(x); } catch (e) { if (/PIN|Aksi/.test(e.message)) continue; sisa.push(x); }
  }
  antrian = sisa; simpan('antrian', antrian); tampilSinyal();
}
function tampilSinyal() {
  const s = $('#sinyal');
  $('#antrian').textContent = antrian.length;
  if (!atur.url) { s.textContent = 'belum diatur'; s.className = 'lencana kuning'; return; }
  if (!navigator.onLine) { s.textContent = `offline · ${antrian.length} antri`; s.className = 'lencana kuning'; return; }
  s.textContent = antrian.length ? `${antrian.length} belum terkirim` : 'terhubung';
  s.className = `lencana ${antrian.length ? 'kuning' : 'hijau'}`;
}
async function muatData() {
  const j = await minta({ aksi: 'data', tanggal: tanggalIni() });
  data = { karyawan: j.karyawan, peran: j.peran, wajah: j.wajah, absensi: j.absensi, dimuat: new Date().toISOString() };
  simpan('data', data);
  siapkanPencocok();
  isiPilihan();
  $('#ringkas-data').textContent = `${data.karyawan.length} karyawan, ${data.wajah.length} wajah terdaftar, ${data.peran.length} pekerjaan. Dimuat ${new Date(data.dimuat).toLocaleString('id-ID')}.`;
}

// ---------- Pengenalan wajah ----------
let pencocok = null;
function siapkanPencocok() {
  const label = data.wajah.filter((w) => w.d && w.d.length === 128).map((w) => new faceapi.LabeledFaceDescriptors(String(w.kode), [new Float32Array(w.d)]));
  pencocok = label.length ? new faceapi.FaceMatcher(label, Number(atur.ambang) || 0.5) : null;
}
// Ambang deteksi rendah supaya wajah di cahaya redup tetap terbaca; salah orang tetap dicegah oleh pencocokan ciri wajah
const opsiDeteksi = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.35 });
async function muatModel() {
  // GPU (webgl) di HP; ?backend=cpu untuk HP yang bermasalah dengan GPU
  const minta = new URLSearchParams(location.search).get('backend') || 'webgl';
  const ok = await faceapi.tf.setBackend(minta).catch(() => false);
  if (!ok) await faceapi.tf.setBackend('cpu');
  await faceapi.tf.ready();
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri('./model'),
    faceapi.nets.faceLandmark68Net.loadFromUri('./model'),
    faceapi.nets.faceRecognitionNet.loadFromUri('./model'),
  ]);
  modelSiap = true;
}
// Rasio bukaan mata (EAR) dari 6 titik mata; turun saat mata tertutup
const jarak = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ear = (p) => (jarak(p[1], p[5]) + jarak(p[2], p[4])) / (2 * jarak(p[0], p[3]));
function bukaMata(landmarks) {
  const t = landmarks.positions;
  return (ear(t.slice(36, 42)) + ear(t.slice(42, 48))) / 2;
}
// Arah hadap kepala: posisi ujung hidung terhadap titik tengah kedua mata, dibagi jarak mata
function arahKepala(landmarks) {
  const t = landmarks.positions;
  const ki = t[39]; const ka = t[42]; const hidung = t[30];
  return (hidung.x - (ki.x + ka.x) / 2) / jarak(ki, ka);
}

let aliran = null;
async function nyalakanKamera(video) {
  if (aliran) aliran.getTracks().forEach((t) => t.stop());
  aliran = await navigator.mediaDevices.getUserMedia({ video: { facingMode: kameraDepan ? 'user' : 'environment', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = aliran;
  await video.play().catch(() => {});
}

// Status scan: wajah dikenali, lalu bukti orang hidup (berkedip ATAU menoleh sedikit) sebelum dicatat.
// Ambang kedip dihitung relatif terhadap bukaan mata orang itu sendiri, karena tiap wajah dan kamera HP berbeda.
let calon = null;
const terakhir = {};
const BATAS_MANUAL_MS = 8000;
// Menoleh: hidung bergeser 15% jarak mata dari posisi awal. Foto yang dimiringkan tidak bisa meniru ini.
const BATAS_TOLEH = 0.15;
function tampilLangkah(c) {
  const el = $('#langkah-scan');
  if (!c) { el.hidden = true; $('#catat-manual').hidden = true; return; }
  el.hidden = false;
  const lolos = c.kedip || c.toleh;
  const gerak = Math.min(100, (Math.abs(c.arah - c.arahAwal) / BATAS_TOLEH) * 100);
  el.innerHTML = `<span class="ok">✓ ${c.k.nama}</span>`
    + `<span class="${lolos ? 'ok' : ''}">${lolos ? `✓ ${c.kedip ? 'Kedipan' : 'Gerak kepala'} terdeteksi` : '○ Tolehkan kepala pelan ke kiri atau ke kanan'}</span>`
    + `<span class="meter" title="Gerak kepala"><i style="width:${Math.max(4, gerak).toFixed(0)}%"></i></span>`
    + '<small>gerak kepala</small>';
  const manual = $('#catat-manual');
  manual.hidden = lolos || Date.now() - c.mulai < BATAS_MANUAL_MS;
  manual.textContent = `Catat ${c.k.nama} (saya lihat orangnya langsung)`;
}
const tengah = (xs) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
async function putaran() {
  const video = $('#video');
  if (halaman !== 'absen' || !modelSiap || video.readyState < 2) return setTimeout(putaran, 400);
  try {
    const h = await faceapi.detectSingleFace(video, opsiDeteksi()).withFaceLandmarks().withFaceDescriptor();
    if (!h) {
      setStatus(pencocok ? (jenisAbsen ? 'Arahkan wajah ke dalam lingkaran' : 'Pilih dulu Masuk, Pulang, atau Lembur, lalu arahkan wajah.') : 'Belum ada wajah terdaftar. Daftarkan di menu Wajah.');
      if (calon && Date.now() - calon.terlihat > 4000) calon = null;
      tampilLangkah(calon);
      $('#bingkai').className = 'bingkai';
    } else if (!pencocok) setStatus('Belum ada wajah terdaftar. Daftarkan di menu Wajah.');
    else {
      const m = pencocok.findBestMatch(h.descriptor);
      if (m.label === 'unknown') {
        setStatus('Wajah terdeteksi tetapi tidak dikenal. Coba lebih dekat dan terang.', 'kuning');
        calon = null; tampilLangkah(null); $('#bingkai').className = 'bingkai kuning';
      } else {
        const k = data.karyawan.find((x) => String(x.kode) === m.label) || { kode: m.label, nama: m.label };
        const mata = bukaMata(h.landmarks);
        const arah = arahKepala(h.landmarks);
        if (!calon || calon.kode !== k.kode) calon = { kode: k.kode, k, mulai: Date.now(), kali: 0, mataList: [], arahAwal: arah, tutup: false, kedip: false, toleh: false, skor: 0 };
        const c = calon;
        c.kali += 1; c.terlihat = Date.now(); c.arah = arah; c.skor = Math.max(c.skor, 1 - m.distance);
        // Kedip (tambahan): model titik wajah hanya menurunkan bukaan mata sekitar 10% saat terpejam,
        // jadi dibandingkan dengan nilai tengah bukaan mata orang itu sendiri
        c.mataList.push(mata); if (c.mataList.length > 15) c.mataList.shift();
        const biasa = tengah(c.mataList);
        if (c.mataList.length >= 4 && mata < biasa * 0.92) c.tutup = true;
        if (c.tutup && mata > biasa * 0.97) c.kedip = true;
        if (Math.abs(arah - c.arahAwal) > BATAS_TOLEH) c.toleh = true;
        const hidup = !atur.kedip || c.kedip || c.toleh;
        $('#bingkai').className = 'bingkai hijau';
        if (Date.now() - (terakhir[k.kode] || 0) < 60_000) { setStatus(`${k.nama} sudah tercatat. Silakan orang berikutnya.`, 'hijau'); tampilLangkah(null); }
        else if (c.kali >= 2 && hidup && siapAbsen()) { setStatus(`${k.nama}: ${siapAbsen()}`, 'kuning'); tampilLangkah(null); }
        else if (c.kali >= 2 && hidup) { terakhir[k.kode] = Date.now(); calon = null; tampilLangkah(null); await catatAbsen(k, c.skor); }
        else { setStatus(atur.kedip ? `Wajah dikenali: ${k.nama}` : `${k.nama}, tahan sebentar…`, 'hijau'); if (atur.kedip) tampilLangkah(c); }
      }
    }
  } catch (e) { setStatus(`Galat kamera: ${e.message}`, 'merah'); }
  setTimeout(putaran, 60);
}
// Cadangan bila kedip dan toleh tetap tidak terbaca: kepala gudang memastikan orangnya ada di depan HP
async function catatManual() {
  const c = calon;
  if (!c) return;
  if (siapAbsen()) { setStatus(siapAbsen(), 'kuning'); return; }
  terakhir[c.kode] = Date.now(); calon = null; tampilLangkah(null);
  await catatAbsen(c.k, c.skor, 'dikonfirmasi kepala gudang');
}
function setStatus(t, w = '') { const s = $('#status'); s.textContent = t; s.className = `status ${w}`; }

async function catatAbsen(k, skor, cara = '') {
  const tgl = tanggalIni();
  const ada = data.absensi.find((a) => a.tanggal === tgl && String(a.kode) === String(k.kode));
  const jenis = jenisAbsen;
  const jam = jamIni();
  const lokasi = await ambilLokasi();
  const alasan = jenis === 'lembur' ? $('#alasan-lembur').value.trim() : '';
  const peran = data.peran.find((p) => String(p.id) === String(k.peran_id));
  const isi = { aksi: 'absen', tanggal: tgl, kode: k.kode, nama: k.nama, jenis, jam, peran_id: k.peran_id || '', peran: peran?.jabatan || '', skor: cara ? `${skor.toFixed(2)} (${cara})` : skor.toFixed(2),
    lokasi: teksLokasi(lokasi), alasan_lembur: alasan };
  // Catat di HP dulu supaya daftar pekerjaan langsung terisi walau sinyal hilang
  const r = ada || { tanggal: tgl, kode: String(k.kode), nama: k.nama, peran_id: isi.peran_id, peran: isi.peran };
  if (jenis === 'pulang') { r.pulang = jam; r.lokasi_pulang = isi.lokasi; }
  else if (jenis === 'lembur') { r.lembur = jam; r.alasan_lembur = alasan; r.lokasi_lembur = isi.lokasi; }
  else if (!r.masuk) { r.masuk = jam; r.lokasi_masuk = isi.lokasi; }
  if (!ada) data.absensi.push(r);
  simpan('data', data);
  const hasil = $('#hasil');
  hasil.hidden = false;
  const NAMA_J = { masuk: 'Masuk', pulang: 'Pulang', lembur: 'Lembur' };
  hasil.innerHTML = `<strong>${esc(k.nama)}</strong><span>${NAMA_J[jenis]} ${jam}${lokasi ? ' · 📍' : ' · tanpa lokasi'}</span>`;
  hasil.className = `hasil ${jenis}`;
  if (navigator.vibrate) navigator.vibrate(120);
  setStatus(`Tercatat: ${k.nama} ${jenis} ${jam}${lokasi ? '' : ' (lokasi tidak terbaca)'}`, lokasi ? 'hijau' : 'kuning');
  setTimeout(() => { hasil.hidden = true; }, 3500);
  try { await kirim(isi); } catch { antrian.push(isi); simpan('antrian', antrian); }
  tampilSinyal();
  if (halaman === 'peran') tampilPeran();
}

// ---------- Pekerjaan hari ini ----------
let ubahPeran = {};
function tampilPeran() {
  const tgl = $('#tgl-peran').value || tanggalIni();
  const baris = data.absensi.filter((a) => a.tanggal === tgl).sort((a, b) => String(a.kode).localeCompare(String(b.kode)));
  const opsi = (pilih) => ['<option value="">— pilih —</option>', ...data.peran.map((p) => `<option value="${p.id}" ${String(p.id) === String(pilih) ? 'selected' : ''}>${esc(p.jabatan)}</option>`)].join('');
  $('#daftar-peran').innerHTML = baris.length ? baris.map((a) => {
    const u = ubahPeran[`${tgl}|${a.kode}`] || {};
    const k = data.karyawan.find((x) => String(x.kode) === String(a.kode));
    const peranId = u.peran_id ?? a.peran_id ?? k?.peran_id ?? '';
    return `<div class="kartu-orang" data-kode="${esc(a.kode)}">
      <div class="nama"><strong>${esc(a.kode)} · ${esc(a.nama || k?.nama || '')}</strong><span class="sub">${esc(k?.jabatan || '')}</span></div>
      <div class="dua">
        <div class="isian"><label>Masuk</label><input type="time" data-k="masuk" value="${esc(u.masuk ?? a.masuk ?? '')}"></div>
        <div class="isian"><label>Pulang</label><input type="time" data-k="pulang" value="${esc(u.pulang ?? a.pulang ?? '')}"></div>
      </div>
      <div class="dua">
        <div class="isian"><label>Lembur</label><input type="time" data-k="lembur" value="${esc(u.lembur ?? a.lembur ?? '')}"></div>
        <div class="isian"><label>Alasan lembur</label><input data-k="alasan_lembur" value="${esc(u.alasan_lembur ?? a.alasan_lembur ?? '')}" placeholder="wajib bila lembur"></div>
      </div>
      <div class="isian"><label>Pekerjaan hari ini</label><select data-k="peran_id" class="${k && String(peranId) !== String(k.peran_id) ? 'beda' : ''}">${opsi(peranId)}</select></div>
      <div class="isian"><label>Catatan</label><input data-k="catatan" value="${esc(u.catatan ?? a.catatan ?? '')}" placeholder="mis. pindah ke jemur siang"></div>
    </div>`;
  }).join('') : `<p class="kosong">Belum ada yang absen pada ${tglPanjang(tgl)}.</p>`;
  $('#daftar-peran').querySelectorAll('input, select').forEach((el) => el.addEventListener('change', () => {
    const kode = el.closest('.kartu-orang').dataset.kode;
    const kunci = `${tgl}|${kode}`;
    ubahPeran[kunci] = { ...(ubahPeran[kunci] || {}), [el.dataset.k]: el.value };
    if (el.dataset.k === 'peran_id') {
      const k = data.karyawan.find((x) => String(x.kode) === kode);
      el.className = k && el.value !== String(k.peran_id) ? 'beda' : '';
    }
  }));
}
async function simpanPeran() {
  const tgl = $('#tgl-peran').value || tanggalIni();
  const daftar = data.absensi.filter((a) => a.tanggal === tgl).map((a) => {
    const u = ubahPeran[`${tgl}|${a.kode}`] || {};
    const k = data.karyawan.find((x) => String(x.kode) === String(a.kode));
    const peranId = u.peran_id ?? a.peran_id ?? k?.peran_id ?? '';
    const p = data.peran.find((x) => String(x.id) === String(peranId));
    return { tanggal: tgl, kode: a.kode, nama: a.nama, peran_id: peranId, peran: p?.jabatan || '', catatan: u.catatan ?? a.catatan ?? '', masuk: u.masuk ?? a.masuk ?? '', pulang: u.pulang ?? a.pulang ?? '',
      lembur: u.lembur ?? a.lembur ?? '', alasan_lembur: u.alasan_lembur ?? a.alasan_lembur ?? '' };
  });
  const kurang = daftar.filter((x) => !x.peran_id);
  const pesan = $('#pesan-peran');
  pesan.hidden = false;
  const tanpaAlasan = daftar.filter((x) => x.lembur && !String(x.alasan_lembur || '').trim());
  if (tanpaAlasan.length) { pesan.className = 'pesan kuning'; pesan.textContent = `Isi alasan lembur untuk: ${tanpaAlasan.map((x) => x.nama).join(', ')}`; return; }
  if (kurang.length) { pesan.className = 'pesan kuning'; pesan.textContent = `Pilih pekerjaan untuk: ${kurang.map((x) => x.nama).join(', ')}`; return; }
  for (const x of daftar) Object.assign(data.absensi.find((a) => a.tanggal === tgl && a.kode === x.kode), x);
  simpan('data', data);
  const isi = { aksi: 'peran', tanggal: tgl, daftar };
  try {
    await kirim(isi);
    ubahPeran = {};
    pesan.className = 'pesan hijau'; pesan.textContent = `Tersimpan di Google Sheet: ${daftar.length} orang, ${tglPanjang(tgl)}.`;
  } catch (e) {
    antrian.push(isi); simpan('antrian', antrian);
    pesan.className = 'pesan kuning'; pesan.textContent = `Belum terkirim (${e.message}). Disimpan di HP dan dikirim ulang otomatis.`;
  }
  tampilSinyal();
}
function tambahManual() {
  const kode = $('#tambah-kode').value;
  const k = data.karyawan.find((x) => String(x.kode) === kode);
  if (!k) return;
  const tgl = $('#tgl-peran').value || tanggalIni();
  if (data.absensi.some((a) => a.tanggal === tgl && String(a.kode) === kode)) return alert(`${k.nama} sudah ada di daftar.`);
  const p = data.peran.find((x) => String(x.id) === String(k.peran_id));
  data.absensi.push({ tanggal: tgl, kode: String(k.kode), nama: k.nama, masuk: $('#tambah-masuk').value, pulang: $('#tambah-pulang').value, peran_id: k.peran_id || '', peran: p?.jabatan || '', catatan: 'dicatat manual (tidak scan wajah)' });
  simpan('data', data);
  tampilPeran();
}

// ---------- Daftar wajah ----------
async function ambilWajah() {
  const kode = $('#wajah-kode').value;
  const k = data.karyawan.find((x) => String(x.kode) === kode);
  const st = $('#status-wajah');
  if (!k) { st.textContent = 'Pilih karyawan dulu'; return; }
  if (!$('#wajah-setuju').checked) { st.textContent = 'Centang persetujuan karyawan dulu'; return; }
  if (!modelSiap) { st.textContent = 'Model wajah masih dimuat, tunggu sebentar'; return; }
  const video = $('#video-wajah');
  const contoh = [];
  $('#ambil-wajah').disabled = true;
  for (let i = 0; i < 25 && contoh.length < 5; i += 1) {
    st.textContent = `Mengambil wajah ${contoh.length + 1}/5… gerakkan kepala sedikit`;
    const h = await faceapi.detectSingleFace(video, opsiDeteksi()).withFaceLandmarks().withFaceDescriptor();
    if (h && h.detection.score > 0.6) contoh.push(h.descriptor);
    await new Promise((r) => setTimeout(r, 400));
  }
  $('#ambil-wajah').disabled = false;
  if (contoh.length < 5) { st.textContent = 'Wajah kurang jelas. Cari tempat lebih terang lalu ulangi.'; return; }
  // Rata-rata 5 contoh menjadi satu ciri wajah
  const d = Array.from({ length: 128 }, (_, i) => Number((contoh.reduce((s, c) => s + c[i], 0) / contoh.length).toFixed(5)));
  // Cegah satu wajah terdaftar untuk dua orang
  const mirip = pencocok && pencocok.findBestMatch(new Float32Array(d));
  if (mirip && mirip.label !== 'unknown' && mirip.label !== kode) {
    const lain = data.karyawan.find((x) => String(x.kode) === mirip.label);
    if (!confirm(`Wajah ini mirip dengan ${lain?.nama || mirip.label} yang sudah terdaftar. Tetap simpan untuk ${k.nama}?`)) { st.textContent = 'Dibatalkan'; return; }
  }
  try {
    await kirim({ aksi: 'wajah', kode: k.kode, nama: k.nama, d, setuju: true });
    data.wajah = data.wajah.filter((w) => String(w.kode) !== kode).concat({ kode: k.kode, nama: k.nama, d });
    simpan('data', data); siapkanPencocok(); tampilWajah();
    st.textContent = `Wajah ${k.nama} tersimpan.`;
  } catch (e) { st.textContent = `Gagal menyimpan: ${e.message}. Pastikan ada sinyal.`; }
}
async function hapusWajah() {
  const kode = $('#wajah-kode').value;
  const k = data.karyawan.find((x) => String(x.kode) === kode);
  if (!k || !confirm(`Hapus data wajah ${k.nama}?`)) return;
  try {
    await kirim({ aksi: 'hapus_wajah', kode });
    data.wajah = data.wajah.filter((w) => String(w.kode) !== kode);
    simpan('data', data); siapkanPencocok(); tampilWajah();
    $('#status-wajah').textContent = `Data wajah ${k.nama} dihapus.`;
  } catch (e) { $('#status-wajah').textContent = `Gagal: ${e.message}`; }
}
function tampilWajah() {
  const ada = new Set(data.wajah.map((w) => String(w.kode)));
  $('#daftar-wajah').innerHTML = data.karyawan.map((k) => `<span class="chip ${ada.has(String(k.kode)) ? 'ok' : ''}">${esc(k.kode)} ${esc(k.nama)}${ada.has(String(k.kode)) ? ' ✓' : ''}</span>`).join(' ') || 'Muat data dulu di Pengaturan.';
}

// ---------- Umum ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function isiPilihan() {
  const opsi = data.karyawan.map((k) => `<option value="${esc(k.kode)}">${esc(k.kode)} · ${esc(k.nama)}</option>`).join('');
  $('#tambah-kode').innerHTML = opsi;
  $('#wajah-kode').innerHTML = `<option value="">— pilih —</option>${opsi}`;
  tampilWajah();
  if (halaman === 'peran') tampilPeran();
}
async function pindah(h) {
  halaman = h;
  document.querySelectorAll('.hal').forEach((s) => { s.hidden = s.id !== `hal-${h}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('aktif', b.dataset.hal === h));
  if (h === 'peran') tampilPeran();
  try {
    if (h === 'absen') await nyalakanKamera($('#video'));
    if (h === 'wajah') await nyalakanKamera($('#video-wajah'));
    if (h !== 'absen' && h !== 'wajah' && aliran) { aliran.getTracks().forEach((t) => t.stop()); aliran = null; }
  } catch (e) { setStatus(`Kamera tidak bisa dibuka: ${e.message}. Izinkan akses kamera di browser.`, 'merah'); }
}

async function mulai() {
  $('#tanggal').textContent = tglPanjang(tanggalIni());
  $('#tgl-peran').value = tanggalIni();
  tampilAlamat(); $('#atur-pin').value = atur.pin; $('#atur-ambang').value = String(atur.ambang); $('#atur-kedip').checked = !!atur.kedip;
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => pindah(b.dataset.hal)));
  document.querySelectorAll('.pilih-jenis button').forEach((b) => b.addEventListener('click', () => {
    jenisAbsen = b.dataset.jenis;
    document.querySelectorAll('.pilih-jenis button').forEach((x) => x.classList.toggle('aktif', x === b));
    $('#isi-lembur').hidden = jenisAbsen !== 'lembur';
    const t = siapAbsen();
    setStatus(t || `Absen ${b.textContent.toLowerCase()}: arahkan wajah ke kamera.`, t ? 'kuning' : '');
    ambilLokasi();
  }));
  // Lokasi diperbarui tiap menit selama halaman absen terbuka, supaya saat wajah dikenali koordinatnya sudah siap
  setInterval(() => { if (halaman === 'absen' && jenisAbsen) ambilLokasi(); }, 60000);
  $('#ganti-kamera').addEventListener('click', () => { kameraDepan = !kameraDepan; pindah(halaman); });
  $('#tgl-peran').addEventListener('change', tampilPeran);
  $('#simpan-peran').addEventListener('click', simpanPeran);
  $('#tambah-ok').addEventListener('click', tambahManual);
  $('#ambil-wajah').addEventListener('click', ambilWajah);
  $('#catat-manual').addEventListener('click', catatManual);
  $('#hapus-wajah').addEventListener('click', hapusWajah);
  $('#atur-simpan').addEventListener('click', async () => {
    Object.assign(atur, { url: $('#atur-url').value.trim(), pin: $('#atur-pin').value.trim(), ambang: Number($('#atur-ambang').value), kedip: $('#atur-kedip').checked });
    simpan('atur', atur);
    const p = $('#pesan-atur'); p.hidden = false; p.className = 'pesan'; p.textContent = 'Memuat data…';
    try { await muatData(); p.className = 'pesan hijau'; p.textContent = 'Tersambung. Data karyawan dan wajah sudah dimuat.'; await kirimAntrian(); }
    catch (e) { p.className = 'pesan merah'; p.textContent = `Gagal: ${e.message}`; }
  });
  window.addEventListener('online', kirimAntrian);
  window.addEventListener('offline', tampilSinyal);
  setInterval(kirimAntrian, 60_000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  isiPilihan(); siapkanPencocok(); tampilSinyal();
  if (!atur.url) { pindah('atur'); } else { pindah('absen'); muatData().catch(() => {}); kirimAntrian(); }
  setStatus('Memuat model pengenal wajah…');
  try { await muatModel(); setStatus(pencocok ? 'Arahkan wajah ke kamera' : 'Belum ada wajah terdaftar. Daftarkan di menu Wajah.'); } catch (e) { setStatus(`Model wajah gagal dimuat: ${e.message}`, 'merah'); }
  putaran();
}
mulai();
