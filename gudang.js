// Gudang Gilplas: HP kepala gudang. Lapor selesai giling (berat tiap karung basah) dan selesai jemur
// (berat basah yang dijemur, boleh sebagian, dan berat tiap karung kering). Laporan dikirim ke Google Sheet lewat Apps Script; laptop SI
// menariknya sebagai draf yang disetujui admin. Laporan yang belum terkirim disimpan di HP dan dikirim ulang.
const $ = (s) => document.querySelector(s);
const simpan = (k, v) => { try { localStorage.setItem(`gilplas.${k}`, JSON.stringify(v)); } catch { /* penyimpanan HP penuh */ } };
const ambil = (k, awal) => { try { return JSON.parse(localStorage.getItem(`gilplas.${k}`)) ?? awal; } catch { return awal; } };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (t) => { const d = new Date(`${t}T00:00:00`); return Number.isNaN(d.getTime()) ? t : `${d.getDate()} ${BULAN[d.getMonth()]}`; };
const hariIni = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const kg = (n) => `${Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`;
const jumlah = (xs) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;
const angka = (t) => Number(String(t ?? '').trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const idBaru = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const atur = ambil('atur', { url: '', pin: '' });
let master = ambil('gudang_master', null);
let lapor = ambil('gudang_lapor', []); // dari Google Sheet
let antri = ambil('gudang_antri', []); // belum terkirim: { id, jenis, tanggal, isi }
const karung = { g: [''], k: [''] };
let jenisAktif = 'giling';

async function minta(params) {
  const u = new URL(atur.url);
  Object.entries({ ...params, pin: atur.pin }).forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await (await fetch(u, { redirect: 'follow' })).json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}
async function kirim(isi) {
  const j = await (await fetch(atur.url, { method: 'POST', body: JSON.stringify({ ...isi, pin: atur.pin }), redirect: 'follow' })).json();
  if (!j.ok) throw new Error(j.galat || 'Gagal');
  return j;
}

function tampilSinyal() {
  const s = $('#sinyal');
  if (!atur.url) { s.textContent = 'belum diatur'; s.className = 'lencana kuning'; return; }
  if (!navigator.onLine) { s.textContent = antri.length ? `offline · ${antri.length} belum terkirim` : 'offline'; s.className = 'lencana kuning'; return; }
  s.textContent = antri.length ? `${antri.length} belum terkirim` : 'terhubung';
  s.className = `lencana ${antri.length ? 'kuning' : 'hijau'}`;
}

async function muat() {
  if (!atur.url) return;
  try {
    const sejak = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
    const j = await minta({ aksi: 'gudang', sejak });
    if (j.master && j.master.jenis) { master = j.master; simpan('gudang_master', master); }
    lapor = j.lapor || []; simpan('gudang_lapor', lapor);
  } catch (e) { pesan(`Belum bisa memuat data terbaru: ${e.message}`, 'kuning'); }
  await kirimAntri();
  isiPilihan(); tampilRiwayat(); tampilSinyal();
}

async function kirimAntri() {
  for (const l of [...antri]) {
    try {
      await kirim({ aksi: 'gudang_lapor', ...l });
      antri = antri.filter((x) => x.id !== l.id);
      if (!lapor.some((x) => x.id === l.id)) lapor.push({ ...l, waktu: new Date().toISOString() });
    } catch { break; }
  }
  simpan('gudang_antri', antri); simpan('gudang_lapor', lapor);
  tampilSinyal();
}

// Semua laporan yang diketahui HP: dari sheet + yang belum terkirim
const semuaLapor = () => [...lapor, ...antri.filter((a) => !lapor.some((l) => l.id === a.id))];
const dikenal = (id) => (master?.dikenal || []).includes(id);
const namaJenis = (id, daftar) => (daftar || []).find((x) => String(x.id) === String(id))?.nama || '?';
const cocok = (b, ref) => ref === b.ref || (b.hp_id && ref === `hp:${b.hp_id}`);

// Hasil giling yang masih punya basah: dari SI + laporan giling HP yang belum masuk SI,
// dikurangi laporan selesai jemur yang belum masuk SI
function bisaDijemur() {
  if (!master) return [];
  const L = semuaLapor();
  const batch = [
    ...master.giling.map((g) => ({ ref: `si:${g.id}`, hp_id: g.hp_id, label: `${g.nomor} · giling ${tgl(g.tanggal)}`, tanggal: g.tanggal, jenis: g.jenis, sisa: g.sisa_basah })),
    ...L.filter((l) => l.jenis === 'giling' && !dikenal(l.id)).map((l) => ({ ref: `hp:${l.id}`, label: `baru, giling ${tgl(l.tanggal)}`, tanggal: l.tanggal, jenis: namaJenis(l.isi.jenis_hasil_id, master.jenis.hasil), sisa: jumlah(l.isi.karung) })),
  ];
  for (const l of L.filter((x) => ['jemur', 'kering'].includes(x.jenis) && x.isi.giling && !dikenal(x.id))) {
    const b = batch.find((x) => cocok(x, l.isi.giling));
    if (b) b.sisa = Math.round((b.sisa - Number(l.isi.kg_basah)) * 100) / 100;
  }
  return batch.filter((b) => b.sisa > 0.001);
}

function isiPilihan() {
  if (!master) {
    ['#g-masuk', '#g-hasil', '#k-giling'].forEach((s) => { $(s).innerHTML = '<option value="">Belum ada data. Minta admin menekan "Kirim ke HP gudang" di laptop.</option>'; });
    return;
  }
  const opsi = (xs) => `<option value="">— pilih —</option>${xs.map((x) => `<option value="${esc(x.id)}">${esc(x.nama)}</option>`).join('')}`;
  const pilihG = [$('#g-masuk').value, $('#g-hasil').value];
  $('#g-masuk').innerHTML = opsi(master.jenis.masuk); $('#g-hasil').innerHTML = opsi(master.jenis.hasil);
  [$('#g-masuk').value, $('#g-hasil').value] = pilihG;
  const b = bisaDijemur(); const pk = $('#k-giling').value;
  $('#k-giling').innerHTML = b.length ? `<option value="">— pilih —</option>${b.map((x) => `<option value="${esc(x.ref)}">${esc(x.jenis)} · ${esc(x.label)} · sisa basah ${kg(x.sisa)}</option>`).join('')}` : '<option value="">Tidak ada hasil giling yang belum dijemur</option>';
  $('#k-giling').value = pk;
}

// Isian karung: satu kolom per karung; "+ Tambah karung" memunculkan kolom baru
function tampilKarung(k, fokus = false) {
  const el = $(`#${k}-daftar`);
  const xs = karung[k];
  const sah = xs.map(angka).filter((x) => x > 0);
  const kgMasuk = angka($('#g-kg').value);
  el.innerHTML = xs.map((x, i) => `
    <div class="baris-karung">
      <span class="no">${i + 1}</span>
      <input type="text" inputmode="decimal" autocomplete="off" value="${esc(x)}" data-i="${i}" placeholder="kg" aria-label="Berat karung ${i + 1}">
      <button type="button" class="tombol-teks" data-hapus-karung="${i}" aria-label="Hapus karung ${i + 1}">✕</button>
    </div>`).join('')
    + `<div class="total" id="${k}-total"></div>`;
  const tulisTotal = () => {
    const v = karung[k].map(angka).filter((x) => x > 0);
    $(`#${k}-total`).textContent = v.length ? `${v.length} karung · total ${kg(jumlah(v))}${k === 'g' && kgMasuk > 0 ? ` · susut ${(((kgMasuk - jumlah(v)) / kgMasuk) * 100).toFixed(1).replace('.', ',')}%` : ''}` : '';
  };
  el.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('input', () => { karung[k][Number(inp.dataset.i)] = inp.value; tulisTotal(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambahKarung(k); } });
  });
  el.querySelectorAll('[data-hapus-karung]').forEach((b) => b.addEventListener('click', () => {
    karung[k].splice(Number(b.dataset.hapusKarung), 1);
    if (!karung[k].length) karung[k].push('');
    tampilKarung(k);
  }));
  tulisTotal();
  if (fokus) el.querySelectorAll('input')[xs.length - 1]?.focus();
  return sah;
}
function tambahKarung(k) {
  const xs = karung[k];
  if (xs.length && !(angka(xs[xs.length - 1]) > 0)) { $(`#${k}-daftar`).querySelectorAll('input')[xs.length - 1]?.focus(); return; }
  xs.push('');
  tampilKarung(k, true);
}
function ambilKarung(k) {
  const xs = karung[k].filter((x) => String(x).trim() !== '').map(angka);
  if (xs.some((x) => !(x > 0 && x <= 200))) throw new Error('Berat karung harus angka antara 0 dan 200 kg');
  if (!xs.length) throw new Error('Isi berat tiap karung dulu');
  return xs.map((x) => Math.round(x * 100) / 100);
}

function pesan(t, w = '') { const p = $('#pesan-lapor'); p.hidden = false; p.textContent = t; p.className = `status ${w}`; }

async function laporkan(jenis, tanggal, isi) {
  const l = { id: idBaru(), jenis, tanggal, isi };
  antri.push(l); simpan('gudang_antri', antri);
  await kirimAntri();
  pesan(antri.some((x) => x.id === l.id) ? 'Tersimpan di HP, akan terkirim otomatis saat ada sinyal.' : 'Terkirim. Admin akan menyetujui di laptop.', antri.length ? 'kuning' : 'hijau');
  isiPilihan(); tampilRiwayat();
}

async function kirimGiling(e) {
  e.preventDefault();
  let xs;
  try { xs = ambilKarung('g'); } catch (err) { pesan(err.message, 'kuning'); return; }
  const kgMasuk = angka($('#g-kg').value);
  if (!(kgMasuk > 0)) { pesan('Isi berat bahan masuk', 'kuning'); return; }
  if (jumlah(xs) > kgMasuk * 1.5) { pesan('Berat basah jauh di atas bahan masuk. Periksa lagi.', 'kuning'); return; }
  await laporkan('giling', $('#g-tanggal').value, { jenis_masuk_id: Number($('#g-masuk').value), jenis_hasil_id: Number($('#g-hasil').value), kg_masuk: kgMasuk, karung: xs, catatan: $('#g-catatan').value.trim() });
  karung.g = ['']; tampilKarung('g'); $('#g-kg').value = ''; $('#g-catatan').value = '';
}
async function kirimKering(e) {
  e.preventDefault();
  const b = bisaDijemur().find((x) => x.ref === $('#k-giling').value);
  if (!b) return;
  const kgB = angka($('#k-basah').value);
  if (!(kgB > 0)) { pesan('Isi berat basah yang dijemur', 'kuning'); return; }
  if (kgB > b.sisa + 0.001) { pesan(`Sisa basah hasil giling ini hanya ${kg(b.sisa)}`, 'kuning'); return; }
  let xs;
  try { xs = ambilKarung('k'); } catch (err) { pesan(err.message, 'kuning'); return; }
  if (jumlah(xs) > kgB + 0.001) { pesan(`Berat kering ${kg(jumlah(xs))} tidak mungkin lebih dari berat basah ${kg(kgB)}`, 'kuning'); return; }
  if ($('#k-mulai').value > $('#k-tanggal').value) { pesan('Tanggal mulai dijemur tidak boleh sesudah tanggal selesai', 'kuning'); return; }
  await laporkan('kering', $('#k-tanggal').value, { giling: b.ref, kg_basah: kgB, tanggal_mulai: $('#k-mulai').value, karung: xs });
  karung.k = ['']; tampilKarung('k'); $('#k-giling').value = ''; $('#k-basah').value = '';
}

function uraian(l) {
  const x = l.isi || {};
  if (l.jenis === 'giling') return `Selesai giling ${esc(namaJenis(x.jenis_masuk_id, master?.jenis.masuk))} ${kg(x.kg_masuk)} → ${esc(namaJenis(x.jenis_hasil_id, master?.jenis.hasil))} basah ${kg(jumlah(x.karung || []))} (${(x.karung || []).length} karung)`;
  if (l.jenis === 'jemur') return `Mulai jemur ${kg(x.kg_basah)}`;
  return `Selesai jemur${x.kg_basah ? `: basah ${kg(x.kg_basah)} →` : ','} kering ${kg(jumlah(x.karung || []))} (${(x.karung || []).length} karung)`;
}
function kartuLapor(l) {
  const belum = antri.some((a) => a.id === l.id);
  const masuk = dikenal(l.id);
  return `<div class="kartu-orang lapor">
    <div class="nama"><strong>${esc(tgl(l.tanggal))}</strong><span class="chip ${masuk ? 'ok' : ''}">${belum ? 'belum terkirim' : masuk ? 'sudah masuk SI' : 'menunggu admin'}</span></div>
    <div class="ket">${uraian(l)}</div>
    ${masuk ? '' : `<button type="button" class="tombol-teks" data-hapus="${esc(l.id)}">Hapus laporan ini</button>`}
  </div>`;
}
function tampilRiwayat() {
  const urut = semuaLapor().slice().sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) || String(b.waktu || '9').localeCompare(String(a.waktu || '9')));
  $('#daftar-lapor').innerHTML = urut.length ? urut.map(kartuLapor).join('') : '<div class="kosong">Belum ada laporan.</div>';
  // Di halaman lapor: laporan yang sudah diinput hari ini
  const hari = urut.filter((l) => l.tanggal === hariIni() || String(l.waktu || '').slice(0, 10) === hariIni() || antri.some((a) => a.id === l.id));
  $('#lapor-hari').innerHTML = hari.length ? hari.map(kartuLapor).join('') : '<div class="kosong">Belum ada laporan hari ini.</div>';
  document.querySelectorAll('[data-hapus]').forEach((b) => b.addEventListener('click', () => hapus(b.dataset.hapus)));
}
async function hapus(id) {
  if (!confirm('Hapus laporan ini?')) return;
  if (antri.some((a) => a.id === id)) { antri = antri.filter((a) => a.id !== id); simpan('gudang_antri', antri); }
  else {
    try { await kirim({ aksi: 'gudang_hapus', id }); } catch (e) { alert(`Gagal menghapus: ${e.message}`); return; }
    lapor = lapor.filter((l) => l.id !== id); simpan('gudang_lapor', lapor);
  }
  isiPilihan(); tampilRiwayat(); tampilSinyal();
}

function pilihLapor(jenis) {
  jenisAktif = jenis;
  document.querySelectorAll('#pilih-lapor button').forEach((b) => b.classList.toggle('aktif', b.dataset.jenis === jenis));
  ['giling', 'kering'].forEach((j) => { $(`#f-${j}`).hidden = j !== jenis; });
  $('#pesan-lapor').hidden = true;
}
function pindah(hal) {
  document.querySelectorAll('.hal').forEach((s) => { s.hidden = s.id !== `hal-${hal}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('aktif', b.dataset.hal === hal));
  window.scrollTo(0, 0);
}

function mulai() {
  ['#g-tanggal', '#k-mulai', '#k-tanggal'].forEach((s) => { $(s).value = hariIni(); $(s).max = hariIni(); });
  $('#atur-url').value = atur.url || ''; $('#atur-pin').value = atur.pin || '';
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { pindah(b.dataset.hal); if (b.dataset.hal !== 'atur') muat(); }));
  document.querySelectorAll('#pilih-lapor button').forEach((b) => b.addEventListener('click', () => pilihLapor(b.dataset.jenis)));
  document.querySelectorAll('[data-tambah]').forEach((b) => b.addEventListener('click', () => tambahKarung(b.dataset.tambah)));
  $('#g-kg').addEventListener('input', () => tampilKarung('g'));
  $('#g-masuk').addEventListener('change', () => { const p = master?.jenis.pasangan?.[$('#g-masuk').value]; if (p && !$('#g-hasil').value) $('#g-hasil').value = String(p); });
  $('#k-giling').addEventListener('change', () => {
    const b = bisaDijemur().find((x) => x.ref === $('#k-giling').value);
    $('#k-basah').value = b ? String(b.sisa).replace('.', ',') : '';
    if (b) $('#k-mulai').value = b.tanggal;
  });
  $('#f-giling').addEventListener('submit', kirimGiling);
  $('#f-kering').addEventListener('submit', kirimKering);
  $('#muat').addEventListener('click', muat);
  $('#atur-simpan').addEventListener('click', async () => {
    atur.url = $('#atur-url').value.trim(); atur.pin = $('#atur-pin').value.trim();
    simpan('atur', { ...ambil('atur', {}), ...atur });
    $('#pesan-atur').textContent = 'Memuat…';
    try { await minta({ aksi: 'gudang' }); $('#pesan-atur').textContent = 'Tersambung.'; pindah('lapor'); muat(); } catch (e) { $('#pesan-atur').textContent = `Gagal: ${e.message}`; }
    tampilSinyal();
  });
  window.addEventListener('online', () => { kirimAntri().then(() => { isiPilihan(); tampilRiwayat(); }); });
  window.addEventListener('offline', tampilSinyal);
  tampilKarung('g'); tampilKarung('k');
  isiPilihan(); tampilRiwayat(); tampilSinyal();
  if (atur.url) muat(); else pindah('atur');
}
mulai();
