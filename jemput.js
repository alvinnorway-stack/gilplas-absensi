// Jemput Gilplas: HP kru armada. Foto barang dan nota timbang lapak dikirim ke Google Drive lewat Apps Script,
// lalu laptop SI menariknya untuk dibaca (OCR) dan dicocokkan dengan timbang ulang gudang.
const $ = (s) => document.querySelector(s);
const simpan = (k, v) => { try { localStorage.setItem(`gilplas.${k}`, JSON.stringify(v)); } catch { /* penyimpanan HP penuh */ } };
const ambil = (k, awal) => { try { return JSON.parse(localStorage.getItem(`gilplas.${k}`)) ?? awal; } catch { return awal; } };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const tglPanjang = (t) => { const d = new Date(`${t}T00:00:00`); return Number.isNaN(d.getTime()) ? t : `${HARI[d.getDay()]}, ${d.getDate()} ${BULAN[d.getMonth()]} ${d.getFullYear()}`; };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Pengaturan dipakai bersama halaman absensi (alamat situs sama)
const atur = ambil('atur', { url: '', pin: '' });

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
let tugas = ambil('jemput_tugas', []);
let lapak = ambil('jemput_lapak', []); // daftar lapak dari laptop
let foto = ambil('jemput_foto', []); // { jemput_id, jenis, file_id }
let antri = []; // foto yang belum terkirim di sesi ini: { kunci, jemput_id, jenis, data, mime, status }
let aktif = null;

async function minta(params) {
  cekAlamat();
  const u = new URL(atur.url);
  Object.entries({ ...params, pin: atur.pin }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await (await fetch(u, { redirect: 'follow' })).json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}
async function kirim(isi) {
  cekAlamat();
  const j = await (await fetch(atur.url, { method: 'POST', body: JSON.stringify({ ...isi, pin: atur.pin }), redirect: 'follow' })).json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}

function tampilSinyal() {
  const s = $('#sinyal');
  const belum = antri.filter((x) => x.status !== 'ok').length;
  if (!atur.url) { s.textContent = 'belum diatur'; s.className = 'lencana kuning'; return; }
  if (!navigator.onLine) { s.textContent = 'offline'; s.className = 'lencana kuning'; return; }
  s.textContent = belum ? `${belum} foto belum terkirim` : 'terhubung';
  s.className = `lencana ${belum ? 'kuning' : 'hijau'}`;
}

async function muatTugas() {
  const el = $('#daftar-tugas');
  if (!atur.url) { el.innerHTML = '<div class="kosong">Isi alamat dan PIN di Pengaturan dulu.</div>'; return; }
  el.innerHTML = '<div class="kosong">Memuat tugas…</div>';
  try {
    const j = await minta({ aksi: 'jemput' });
    tugas = j.tugas.filter((t) => t.status !== 'dihapus'); foto = j.foto.map((f) => ({ jemput_id: f.jemput_id, jenis: f.jenis, file_id: f.file_id }));
    if (Array.isArray(j.lapak)) { lapak = j.lapak; simpan('jemput_lapak', lapak); }
    simpan('jemput_tugas', tugas); simpan('jemput_foto', foto);
    tampilTugas();
    el.insertAdjacentHTML('afterbegin', `<div class="ket-muat">Dimuat ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · ${tugas.length} tugas</div>`);
  } catch (e) {
    // Galat selalu ditampilkan, juga bila masih ada daftar lama di HP, supaya kru tahu daftarnya belum terbaru
    tampilTugas();
    el.insertAdjacentHTML('afterbegin', `<div class="pesan merah">Gagal memuat tugas terbaru: ${esc(e.message)}${tugas.length ? '. Daftar di bawah adalah data lama di HP ini.' : ''}</div>`);
  }
}

function hitungFoto(id, jenis) {
  return foto.filter((f) => String(f.jemput_id) === String(id) && f.jenis === jenis).length
    + antri.filter((f) => String(f.jemput_id) === String(id) && f.jenis === jenis && f.status !== 'ok').length;
}
function tampilTugas() {
  const el = $('#daftar-tugas');
  if (!tugas.length) { el.innerHTML = '<div class="kosong">Belum ada tugas jemput. Buat tugas sendiri dengan tombol di atas, atau minta admin mengirim tugas dari laptop.</div>'; return; }
  el.innerHTML = tugas.map((t) => `
    <button type="button" class="kartu-orang tugas" data-id="${esc(t.id)}">
      <div class="nama"><strong>${esc(t.lapak)}</strong><span class="chip ${t.status === 'dijemput' ? 'ok' : ''}">${t.status === 'dijemput' ? 'sudah dijemput' : 'belum'}</span></div>
      <div class="ket">${esc(nomorTugas(t))} · ${esc(tglPanjang(t.tanggal))}${t.kota ? ` · ${esc(t.kota)}` : ''}</div>
      ${t.armada || t.kru ? `<div class="ket">${esc([t.armada, t.kru].filter(Boolean).join(' · '))}</div>` : ''}
      <div class="jumlah"><span class="chip">${hitungFoto(t.id, 'barang')} foto barang</span><span class="chip">${hitungFoto(t.id, 'nota')} foto nota</span></div>
    </button>`).join('');
  el.querySelectorAll('.tugas').forEach((b) => b.addEventListener('click', () => buka(b.dataset.id)));
}

// Tugas buatan kru belum punya nomor sampai admin menarik data HP ke laptop
const nomorTugas = (t) => t.nomor || 'tugas baru, menunggu nomor dari admin';

function cariLapak(nama) {
  const n = String(nama || '').trim().toLowerCase();
  return n ? lapak.find((l) => String(l.nama).trim().toLowerCase() === n) : null;
}
function bukaBaru() {
  pindah('baru');
  $('#daftar-lapak').innerHTML = lapak.map((l) => `<option value="${esc(l.nama)}">${esc(l.kota || '')}</option>`).join('');
  const hari = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  $('#baru-tanggal').value = hari;
  const akhir = ambil('jemput_akhir', {});
  ['lapak', 'kota', 'hp', 'catatan'].forEach((k) => { $(`#baru-${k}`).value = ''; });
  $('#baru-armada').value = akhir.armada || ''; $('#baru-kru').value = akhir.kru || '';
  $('#pesan-baru').hidden = true;
  cekLapak();
}
function cekLapak() {
  const nama = $('#baru-lapak').value.trim();
  const l = cariLapak(nama);
  $('#isian-lapak-baru').hidden = !nama || !!l;
  $('#ket-lapak').textContent = !nama ? (lapak.length ? `${lapak.length} lapak terdaftar` : 'Daftar lapak belum dimuat, ketik nama lapak') : l ? `Terdaftar${l.kota ? `, ${l.kota}` : ''}` : 'Lapak baru: admin akan memeriksa datanya';
}
async function simpanBaru() {
  const nama = $('#baru-lapak').value.trim();
  const p = $('#pesan-baru');
  const tulis = (t, w) => { p.hidden = false; p.textContent = t; p.className = `status ${w}`; };
  if (!nama) { tulis('Isi nama lapak dulu.', 'kuning'); return; }
  const l = cariLapak(nama);
  const t = {
    id: `K${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase(),
    lapak: l ? l.nama : nama, supplier_id: l ? l.id : '', kota: l ? l.kota || '' : $('#baru-kota').value.trim(), hp: l ? l.hp || '' : $('#baru-hp').value.trim(),
    alamat: l ? l.alamat || '' : '', tanggal: $('#baru-tanggal').value, armada: $('#baru-armada').value.trim(), kru: $('#baru-kru').value.trim(), catatan: $('#baru-catatan').value.trim(),
  };
  const tombol = $('#simpan-baru'); tombol.disabled = true;
  tulis('Mengirim…', '');
  try {
    await kirim({ aksi: 'jemput_buat', ...t });
    simpan('jemput_akhir', { armada: t.armada, kru: t.kru });
    const baru = { ...t, nomor: '', status: 'rencana', asal: 'kru', catatan_kru: '' };
    tugas.push(baru); simpan('jemput_tugas', tugas);
    buka(baru.id);
  } catch (e) { tulis(`Gagal membuat tugas: ${e.message}. Pastikan ada sinyal lalu ulangi.`, 'merah'); } finally { tombol.disabled = false; }
}

function buka(id) {
  aktif = tugas.find((t) => String(t.id) === String(id));
  if (!aktif) return;
  pindah('satu');
  $('#info-tugas').innerHTML = `
    <div class="nama"><strong>${esc(aktif.lapak)}</strong><span class="sub">${esc(nomorTugas(aktif))}</span></div>
    <div class="sub">${esc(tglPanjang(aktif.tanggal))}${aktif.alamat ? ` · ${esc(aktif.alamat)}` : aktif.kota ? ` · ${esc(aktif.kota)}` : ''}</div>
    ${aktif.hp ? `<div class="sub">HP lapak: <a href="tel:${esc(aktif.hp)}">${esc(aktif.hp)}</a></div>` : ''}
    ${aktif.catatan ? `<div class="sub">Catatan admin: ${esc(aktif.catatan)}</div>` : ''}`;
  $('#catatan-kru').value = aktif.catatan_kru || '';
  $('#pesan-satu').hidden = true;
  tampilGaleri();
}

function tampilGaleri() {
  for (const jenis of ['barang', 'nota']) {
    const el = $(`#foto-${jenis}`);
    const terkirim = foto.filter((f) => String(f.jemput_id) === String(aktif.id) && f.jenis === jenis && !antri.some((a) => a.file_id === f.file_id));
    const hapus = (fid) => (fid ? `<button type="button" class="hapus-foto" data-file="${esc(fid)}" aria-label="Hapus foto">×</button>` : '');
    el.innerHTML = antri.filter((f) => String(f.jemput_id) === String(aktif.id) && f.jenis === jenis).map((f) => `
      <figure data-kunci="${esc(f.kunci)}"><img src="data:${f.mime};base64,${f.data}" alt="Foto ${jenis}">${f.status === 'ok' ? hapus(f.file_id) : ''}
        <figcaption class="${f.status === 'ok' ? 'ok' : f.status === 'gagal' ? 'gagal' : ''}">${f.status === 'ok' ? 'terkirim' : f.status === 'gagal' ? 'gagal, ketuk untuk ulang' : 'mengirim…'}${f.lokasi ? ' · 📍' : ''}</figcaption></figure>`).join('')
      + terkirim.map((f) => `<figure>${hapus(f.file_id)}<figcaption class="ok">terkirim sebelumnya</figcaption></figure>`).join('');
    el.querySelectorAll('figure[data-kunci]').forEach((fig) => fig.addEventListener('click', () => {
      const f = antri.find((x) => x.kunci === fig.dataset.kunci);
      if (f && f.status === 'gagal') unggah(f);
    }));
    el.querySelectorAll('.hapus-foto').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); hapusFoto(b.dataset.file); }));
    const n = el.querySelectorAll('figure').length;
    $(`#n-${jenis}`).textContent = n ? `(${n} foto)` : '';
    el.closest('.hal').querySelectorAll(`label.tombol input[data-jenis=${jenis}][capture]`).forEach((i) => { i.parentElement.firstChild.textContent = n ? 'Tambah foto (kamera)' : 'Foto dengan kamera'; });
  }
  tampilSinyal();
}

async function hapusFoto(fileId) {
  if (!confirm('Hapus foto ini?')) return;
  try {
    await kirim({ aksi: 'jemput_hapus_foto', file_id: fileId });
    foto = foto.filter((f) => f.file_id !== fileId); simpan('jemput_foto', foto);
    antri = antri.filter((f) => f.file_id !== fileId);
    pesan('Foto dihapus.', 'hijau');
  } catch (e) { pesan(`Gagal menghapus: ${e.message}. Pastikan ada sinyal lalu ulangi.`, 'merah'); }
  tampilGaleri();
}

async function hapusTugas() {
  if (!aktif) return;
  if (antri.some((f) => String(f.jemput_id) === String(aktif.id) && f.status !== 'ok')) { pesan('Tunggu foto selesai terkirim dulu.', 'kuning'); return; }
  if (!confirm(`Hapus tugas jemput ${nomorTugas(aktif)} (${aktif.lapak}) beserta semua fotonya? Admin di laptop akan melihat tugas ini dibatalkan.`)) return;
  const tombol = $('#hapus-tugas'); tombol.disabled = true;
  try {
    await kirim({ aksi: 'jemput_hapus', jemput_id: aktif.id });
    const id = String(aktif.id);
    tugas = tugas.filter((t) => String(t.id) !== id); foto = foto.filter((f) => String(f.jemput_id) !== id);
    antri = antri.filter((f) => String(f.jemput_id) !== id);
    simpan('jemput_tugas', tugas); simpan('jemput_foto', foto);
    pindah('tugas');
  } catch (e) { pesan(`Gagal menghapus: ${e.message}. Pastikan ada sinyal lalu ulangi.`, 'merah'); } finally { tombol.disabled = false; }
}

// Perkecil foto (sisi terpanjang 1600 px, JPEG) supaya cepat terkirim lewat sinyal lapak
function perkecil(file, maks = 1600) {
  return new Promise((selesai, gagal) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maks / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      selesai(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.onerror = () => gagal(new Error('Foto tidak bisa dibaca'));
    img.src = URL.createObjectURL(file);
  });
}

// Lokasi saat foto diambil (izin lokasi browser). Posisi terakhir dipakai ulang bila belum lewat 2 menit.
let posisiAkhir = null;
function ambilLokasi() {
  if (!navigator.geolocation) return Promise.resolve(null);
  if (posisiAkhir && Date.now() - posisiAkhir.waktu < 120000) return Promise.resolve(posisiAkhir);
  return new Promise((selesai) => {
    navigator.geolocation.getCurrentPosition(
      (p) => { posisiAkhir = { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, akurasi: Math.round(p.coords.accuracy), waktu: Date.now() }; selesai(posisiAkhir); },
      () => selesai(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

async function unggah(f) {
  f.status = 'kirim'; tampilGaleri();
  try {
    const r = await kirim({ aksi: 'jemput_foto', jemput_id: f.jemput_id, jenis: f.jenis, mime: f.mime, data: f.data,
      lat: f.lokasi?.lat ?? null, lng: f.lokasi?.lng ?? null, akurasi: f.lokasi?.akurasi ?? null });
    f.status = 'ok'; f.file_id = r.file_id;
    foto.push({ jemput_id: f.jemput_id, jenis: f.jenis, file_id: r.file_id }); simpan('jemput_foto', foto);
  } catch (e) {
    f.status = 'gagal'; f.galat = e.message;
  }
  if (aktif) tampilGaleri();
}

async function pilihFoto(e) {
  const jenis = e.target.dataset.jenis;
  const files = [...(e.target.files || [])];
  e.target.value = '';
  if (!files.length) return;
  // Lokasi dicatat saat foto dipilih/diambil; bila izin lokasi ditolak, foto tetap terkirim tanpa lokasi
  const lokasi = await ambilLokasi();
  if (!lokasi) pesan('Lokasi tidak tercatat. Izinkan akses lokasi untuk halaman ini dan nyalakan GPS HP, lalu foto lagi bila perlu.', 'kuning');
  for (const file of files) {
    try {
      const f = { kunci: `${Date.now()}-${Math.random()}`, jemput_id: aktif.id, jenis, mime: 'image/jpeg', data: await perkecil(file), status: 'kirim', lokasi };
      antri.push(f);
      unggah(f);
    } catch (err) { pesan(err.message, 'merah'); }
  }
  tampilGaleri();
}

function pesan(t, w = '') { const p = $('#pesan-satu'); p.hidden = false; p.textContent = t; p.className = `status ${w}`; }

async function selesai() {
  const id = aktif.id;
  const menunggu = antri.filter((f) => String(f.jemput_id) === String(id) && f.status !== 'ok');
  if (menunggu.length) { pesan(`${menunggu.length} foto belum terkirim. Tunggu atau ketuk foto yang gagal untuk mengirim ulang.`, 'kuning'); return; }
  if (!hitungFoto(id, 'nota') && !confirm('Belum ada foto nota timbang. Tetap tandai selesai?')) return;
  if (!hitungFoto(id, 'barang') && !confirm('Belum ada foto barang. Tetap tandai selesai?')) return;
  const tombol = $('#selesai'); tombol.disabled = true;
  try {
    await kirim({ aksi: 'jemput_status', jemput_id: id, status: 'dijemput', catatan_kru: $('#catatan-kru').value.trim() });
    aktif.status = 'dijemput'; aktif.catatan_kru = $('#catatan-kru').value.trim(); simpan('jemput_tugas', tugas);
    pesan('Terkirim ke gudang. Admin akan menarik foto ini di laptop.', 'hijau');
  } catch (e) { pesan(`Gagal mengirim: ${e.message}. Pastikan ada sinyal lalu ulangi.`, 'merah'); } finally { tombol.disabled = false; }
}

// Pilihan: tetap bisa dibagikan ke grup WA operasional
async function bagiWa() {
  const daftar = antri.filter((f) => String(f.jemput_id) === String(aktif.id));
  const teks = `Jemput ${aktif.nomor || ''} ${aktif.lapak}${$('#catatan-kru').value.trim() ? `: ${$('#catatan-kru').value.trim()}` : ''}`;
  try {
    const files = await Promise.all(daftar.map(async (f, i) => new File([await (await fetch(`data:${f.mime};base64,${f.data}`)).blob()], `${aktif.nomor || 'jemput'}-${f.jenis}-${i + 1}.jpg`, { type: f.mime })));
    if (files.length && navigator.canShare && navigator.canShare({ files })) await navigator.share({ files, text: teks });
    else window.open(`https://wa.me/?text=${encodeURIComponent(teks)}`, '_blank');
  } catch (e) { if (e.name !== 'AbortError') pesan(`Tidak bisa membagikan: ${e.message}`, 'kuning'); }
}

function pindah(hal) {
  document.querySelectorAll('.hal').forEach((s) => { s.hidden = s.id !== `hal-${hal}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('aktif', b.dataset.hal === hal || (['satu', 'baru'].includes(hal) && b.dataset.hal === 'tugas')));
  if (hal === 'tugas') { aktif = null; tampilTugas(); }
  window.scrollTo(0, 0);
}

function mulai() {
  tampilAlamat(); $('#atur-pin').value = atur.pin || '';
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => (b.dataset.hal === 'tugas' ? (pindah('tugas'), muatTugas()) : pindah(b.dataset.hal))));
  $('#kembali').addEventListener('click', () => { pindah('tugas'); muatTugas(); });
  $('#muat-tugas').addEventListener('click', muatTugas);
  $('#buka-baru').addEventListener('click', bukaBaru);
  $('#kembali-baru').addEventListener('click', () => pindah('tugas'));
  $('#baru-lapak').addEventListener('input', cekLapak);
  $('#simpan-baru').addEventListener('click', simpanBaru);
  document.querySelectorAll('input[type=file][data-jenis]').forEach((i) => i.addEventListener('change', pilihFoto));
  $('#selesai').addEventListener('click', selesai);
  $('#bagi-wa').addEventListener('click', bagiWa);
  $('#hapus-tugas').addEventListener('click', hapusTugas);
  $('#atur-simpan').addEventListener('click', async () => {
    atur.url = $('#atur-url').value.trim(); atur.pin = $('#atur-pin').value.trim();
    simpan('atur', { ...ambil('atur', {}), ...atur });
    $('#pesan-atur').textContent = 'Memuat…';
    try { await minta({ aksi: 'jemput' }); $('#pesan-atur').textContent = 'Tersambung.'; pindah('tugas'); muatTugas(); } catch (e) { $('#pesan-atur').textContent = `Gagal: ${e.message}`; }
    tampilSinyal();
  });
  window.addEventListener('online', () => { antri.filter((f) => f.status === 'gagal').forEach(unggah); tampilSinyal(); });
  window.addEventListener('offline', tampilSinyal);
  window.addEventListener('beforeunload', (e) => { if (antri.some((f) => f.status !== 'ok')) e.preventDefault(); });
  tampilSinyal();
  if (atur.url) muatTugas(); else pindah('atur');
}
mulai();
