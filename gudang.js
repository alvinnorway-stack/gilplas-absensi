// Gudang Gilplas: HP kepala gudang. Laporan: selesai giling, selesai jemur, pengiriman, timbang sortir per pekerja,
// dan timbang bahan baku masuk (timbang ulang jemput armada atau supplier datang ke gudang) untuk nota pembelian.
// Dua laporan harian utama:
//   Selesai giling (basah) dan Selesai jemur (kering).
// Tiap laporan berisi beberapa baris bahan.
//   Giling: nama bahan, asumsi berat per karung, jumlah karung (total = asumsi x jumlah).
//   Jemur: nama bahan dan beberapa baris timbang (berat + jumlah karung per penimbangan, mis. per 4 karung),
//          karena timbangan tidak muat semua karung sekaligus. Total karung dan berat dijumlah otomatis.
// Laporan dikirim ke Google Sheet lewat Apps Script; laptop SI menariknya sebagai draf yang disetujui admin.
// Laporan yang belum terkirim disimpan di HP dan dikirim ulang saat ada sinyal.
const $ = (s) => document.querySelector(s);
const simpan = (k, v) => { try { localStorage.setItem(`gilplas.${k}`, JSON.stringify(v)); } catch { /* penyimpanan HP penuh */ } };
const ambil = (k, awal) => { try { return JSON.parse(localStorage.getItem(`gilplas.${k}`)) ?? awal; } catch { return awal; } };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (t) => { const d = new Date(`${t}T00:00:00`); return Number.isNaN(d.getTime()) ? t : `${d.getDate()} ${BULAN[d.getMonth()]}`; };
const hariIni = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const kg = (n) => `${Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kg`;
const angka = (t) => Number(String(t ?? '').trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const bulat = (x) => Math.round(x * 100) / 100;
const idBaru = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const NAMA = { g: 'selesai giling', k: 'selesai jemur', m: 'pengiriman', s: 'timbang sortir', t: 'timbang bahan baku masuk' };
const JENIS = { g: 'giling', k: 'kering', m: 'muat', s: 'sortir', t: 'timbang' };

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
let master = ambil('gudang_master', null);
let lapor = ambil('gudang_lapor', []); // dari Google Sheet
let antri = ambil('gudang_antri', []); // belum terkirim: { id, jenis, tanggal, isi }
const asumsi = ambil('gudang_asumsi', { g: {}, k: {} }); // asumsi berat per karung terakhir per bahan
const daftar = { g: [], k: [], m: [], s: [], t: [] }; // baris yang sudah ditambah, belum dikirim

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
  isiPilihan(); tampilRiwayat(); tampilRevisi(); tampilSinyal();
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

const semuaLapor = () => [...lapor, ...antri.filter((a) => !lapor.some((l) => l.id === a.id))];
const dikenal = (id) => (master?.dikenal || []).includes(id);
const daftarBahan = () => master?.jenis?.bahan || master?.jenis?.hasil || [];
const namaBahan = (id) => daftarBahan().find((x) => String(x.id) === String(id))?.nama || '?';
// Pengiriman: kering/basah memakai nama barang jadi, sortir memakai nama hasil sortir
const bahanMuat = () => ($('#m-kondisi')?.value === 'sortir' ? master?.jenis?.masuk || [] : daftarBahan());
const namaMuat = (id, kondisi) => (kondisi === 'sortir' ? (master?.jenis?.masuk || []).find((x) => String(x.id) === String(id))?.nama || '?' : namaBahan(id));

function isiPilihan() {
  for (const k of ['g', 'k', 'm']) {
    const el = $(`#${k}-bahan`);
    if (!master) { el.innerHTML = '<option value="">Belum ada data. Minta admin menekan "Kirim ke HP gudang" di laptop.</option>'; continue; }
    const pilih = el.value;
    el.innerHTML = `<option value="">— pilih bahan —</option>${(k === 'm' ? bahanMuat() : daftarBahan()).map((x) => `<option value="${esc(x.id)}">${esc(x.nama)}</option>`).join('')}`;
    el.value = pilih;
  }
  if (master) isiBuyer();
  isiSortir();
  isiTimbang();
}

// ---------- Timbang bahan baku masuk ----------
// Dijemput armada: pilih tugas yang dikirim admin (hanya nama barang, tanpa berat lapak).
// Supplier datang: pilih atau ketik nama supplier. Hasilnya jadi data siap nota pembelian di laptop.
let asalT = 'timbang';
// Tugas yang sudah dilaporkan dari HP ini tetapi belum ditarik laptop tidak ditawarkan lagi
const sudahLaporJemput = () => semuaLapor().filter((l) => l.jenis === 'timbang' && !dikenal(l.id)).map((l) => String(l.isi?.jemput_id));
const tugasTimbang = () => (master?.timbang || []).filter((t) => !sudahLaporJemput().includes(String(t.id)));
const tugasDipilih = () => tugasTimbang().find((t) => String(t.id) === $('#t-jemput').value) || null;
const bahanBaku = () => master?.bahan_baku || [];
const cariLapakT = (nama) => { const n = String(nama || '').trim().toLowerCase(); return n ? (master?.lapak || []).find((l) => String(l.nama).trim().toLowerCase() === n) : null; };
const KOLOM_SB = ['nama', 'kota', 'alamat', 'jenis', 'bank', 'rekening', 'hp'];
const supBaru = () => $('#t-status-sup').value === 'baru';
function isiTimbang() {
  const elJ = $('#t-jemput'); const pilihJ = elJ.value;
  const ts = tugasTimbang();
  elJ.innerHTML = ts.length ? `<option value="">— pilih tugas jemput —</option>${ts.map((t) => `<option value="${esc(t.id)}">${esc(t.nomor)} · ${esc(t.lapak)} · ${esc(tgl(t.tanggal))}${t.armada ? ` · ${esc(t.armada)}` : ''}</option>`).join('')}`
    : '<option value="">Belum ada tugas timbang dari admin</option>';
  elJ.value = pilihJ;
  elJ.disabled = daftar.t.length > 0 && asalT === 'timbang';
  const t = tugasDipilih();
  $('#t-ket-jemput').textContent = t ? `Barang di truk: ${t.barang.map((b) => b.nama).join(', ')}. Timbang semua; barang lain yang ikut terbawa boleh ditambahkan.` : 'Timbang ulang semua barang dari truk jemput. Berat dari lapak sengaja tidak ditampilkan.';
  const elS = $('#t-sup'); const pilihS = elS.value;
  elS.innerHTML = (master?.lapak || []).length ? `<option value="">— pilih supplier —</option>${master.lapak.map((l) => `<option value="${esc(l.id)}">${esc(l.nama)}${l.kota ? ` (${esc(l.kota)})` : ''}</option>`).join('')}`
    : '<option value="">Daftar supplier belum ada. Minta admin membuka ulang SI di laptop.</option>';
  elS.value = pilihS;
  $('#t-sup-lama').hidden = supBaru(); $('#t-sup-baru').hidden = !supBaru();
  const elB = $('#t-bahan'); const pilihB = elB.value;
  const utama = t && asalT === 'timbang' ? t.barang : [];
  const lain = bahanBaku().filter((b) => !utama.some((u) => String(u.jenis_id) === String(b.id)));
  elB.innerHTML = !utama.length && !lain.length ? '<option value="">Daftar barang belum ada. Minta admin membuka ulang SI di laptop.</option>' : `<option value="">— pilih barang —</option>${utama.length ? `<optgroup label="Barang di tugas jemput">${utama.map((b) => `<option value="${esc(b.jenis_id)}">${esc(b.nama)}</option>`).join('')}</optgroup><optgroup label="Barang lain">` : ''}${lain.map((b) => `<option value="${esc(b.id)}">${esc(b.nama)}</option>`).join('')}${utama.length ? '</optgroup>' : ''}`;
  elB.value = pilihB;
}
function pilihAsalT(asal) {
  if (daftar.t.length && asal !== asalT && !confirm('Daftar timbangan akan dikosongkan. Lanjutkan?')) return;
  if (asal !== asalT) { daftar.t = []; tampilTabel('t'); }
  asalT = asal;
  document.querySelectorAll('#t-asal button').forEach((b) => b.classList.toggle('aktif', b.dataset.asal === asal));
  $('#t-kotak-jemput').hidden = asal !== 'timbang'; $('#t-kotak-datang').hidden = asal !== 'datang';
  isiTimbang();
}
function tambahTimbangMasuk() {
  const id = $('#t-bahan').value; const n = angka($('#t-kg').value);
  if (asalT === 'timbang' && !tugasDipilih()) { pesan('Pilih tugas jemput dulu', 'kuning'); return false; }
  if (!id) { pesan('Pilih nama barang', 'kuning'); return false; }
  if (!(n > 0 && n <= 20000)) { pesan('Berat timbang harus antara 0 dan 20.000 kg', 'kuning'); return false; }
  const nama = $('#t-bahan').selectedOptions[0]?.textContent || '?';
  const ada = daftar.t.find((b) => String(b.jenis_id) === id);
  if (ada) { ada.kg = bulat(ada.kg + n); ada.kali += 1; } else daftar.t.push({ jenis_id: Number(id), nama, kg: bulat(n), kali: 1 });
  $('#t-bahan').value = ''; $('#t-kg').value = '';
  isiTimbang(); tampilTabel('t'); $('#pesan-lapor').hidden = true;
  return true;
}

// ---------- Timbang sortir (per pekerja, ditarik ke payroll sortir di laptop) ----------
const pekerjaSortir = () => master?.sortir_pekerja || [];
const pekerjaDipilih = () => pekerjaSortir().find((x) => String(x.kode) === $('#s-pekerja').value) || null;
const jenisSortir = () => { const p = pekerjaDipilih(); return p ? (master?.sortir_jenis?.[p.kelompok] || []) : []; };
function isiSortir() {
  const elP = $('#s-pekerja'); const pilihP = elP.value;
  if (!pekerjaSortir().length) elP.innerHTML = '<option value="">Belum ada data pekerja sortir. Minta admin menekan "Kirim ke HP gudang" di laptop.</option>';
  else elP.innerHTML = `<option value="">— pilih pekerja —</option>${pekerjaSortir().map((x) => `<option value="${esc(x.kode)}">${esc(x.nama)}${x.kelompok === 'sortir_impek' ? ' (impek)' : ''}</option>`).join('')}`;
  elP.value = pilihP;
  elP.disabled = daftar.s.length > 0;
  const elB = $('#s-bahan'); const pilihB = elB.value;
  elB.innerHTML = pekerjaDipilih() ? `<option value="">— pilih jenis —</option>${jenisSortir().map((x) => `<option value="${esc(x.id)}">${esc(x.nama)}</option>`).join('')}` : '<option value="">Pilih pekerja dulu</option>';
  elB.value = pilihB;
}
function tambahSortir() {
  const p = pekerjaDipilih(); const id = $('#s-bahan').value; const n = angka($('#s-kg').value);
  if (!p) { pesan('Pilih nama pekerja', 'kuning'); return false; }
  if (!id) { pesan('Pilih jenis hasil sortir', 'kuning'); return false; }
  if (!(n > 0 && n <= 2000)) { pesan('Berat timbang harus antara 0 dan 2.000 kg', 'kuning'); return false; }
  const nama = jenisSortir().find((x) => String(x.id) === id)?.nama || '?';
  const ada = daftar.s.find((b) => String(b.jenis_id) === id);
  if (ada) ada.kg = bulat(ada.kg + n); else daftar.s.push({ jenis_id: Number(id), nama, kg: bulat(n) });
  $('#s-bahan').value = ''; $('#s-kg').value = '';
  isiSortir(); tampilTabel('s'); $('#pesan-lapor').hidden = true;
  return true;
}

// ---------- Isian per bahan ----------
// ---------- Timbang bertahap (selesai jemur) ----------
function barisTimbang(kgV = '', karungV = '') {
  const d = document.createElement('div');
  d.className = 'baris-timbang';
  d.innerHTML = `<input type="text" inputmode="decimal" autocomplete="off" class="t-kg" aria-label="Berat timbang (kg)" placeholder="mis. 162,5">
    <input type="text" inputmode="numeric" autocomplete="off" class="t-karung" aria-label="Jumlah karung" placeholder="mis. 4">
    <button type="button" class="hapus-timbang" aria-label="Hapus baris timbang">✕</button>`;
  d.querySelector('.t-kg').value = kgV; d.querySelector('.t-karung').value = karungV;
  d.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => hitungTotal('k')));
  d.querySelector('.t-karung').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambahTimbang(); } });
  d.querySelector('.hapus-timbang').addEventListener('click', () => {
    if ($('#k-timbang').children.length > 1) d.remove(); else { d.querySelectorAll('input').forEach((i) => { i.value = ''; }); }
    hitungTotal('k');
  });
  $('#k-timbang').appendChild(d);
  return d;
}
function tambahTimbang() { barisTimbang().querySelector('.t-kg').focus(); }
function bacaTimbang() {
  return [...document.querySelectorAll('#k-timbang .baris-timbang')]
    .map((d) => ({ kgT: d.querySelector('.t-kg').value.trim(), karungT: d.querySelector('.t-karung').value.trim() }))
    .filter((x) => x.kgT || x.karungT)
    .map((x) => ({ kg: angka(x.kgT), karung: angka(x.karungT) }));
}
function kosongkanTimbang() { $('#k-timbang').innerHTML = ''; barisTimbang(); }

// ---------- Pengiriman (recheck karung yang dimuat ke truk) ----------
// Stok per bahan dan kondisi = stok yang sudah disetujui di SI (data dari laptop)
//   + laporan di HP ini yang belum dihitung SI (kering: selesai jemur; basah: selesai giling)
//   - pengiriman di HP ini yang belum sampai ke SI.
// Bahan basah yang dijemur lewat laporan HP yang belum disetujui tidak dikurangi; angka ini perkiraan.
const kondisiM = () => $('#m-kondisi').value || 'kering';
function stokBahan(id, kondisi = kondisiM()) {
  if (kondisi === 'sortir') {
    const s = (master?.sortir || []).find((x) => String(x.jenis_id) === String(id));
    let berat = s?.kg || 0;
    for (const l of semuaLapor()) {
      if (l.jenis !== 'muat' || l.isi?.tipe === 'sisa' || dikenal(l.id) || !Array.isArray(l.isi?.baris)) continue;
      for (const b of l.isi.baris) if (String(b.jenis_id) === String(id) && b.kondisi === 'sortir') berat -= Number(b.kg) || 0;
    }
    return s || berat > 0 ? { karung: null, kg: bulat(berat) } : null;
  }
  const basah = kondisi === 'basah';
  const s = (master?.[basah ? 'basah' : 'kering'] || []).find((x) => String(x.jenis_id) === String(id));
  let karung = s?.karung || 0; let berat = s?.kg || 0;
  const sudah = basah ? (master?.giling_hp || master?.dikenal || []) : (master?.kering_hp || master?.dikenal || []);
  const jenisLapor = basah ? 'giling' : 'kering';
  for (const l of semuaLapor()) {
    if (l.isi?.versi !== 2 || !Array.isArray(l.isi.baris)) continue;
    if (l.jenis === jenisLapor && master?.lapor_selesai) {
      // Per baris: lewati yang sudah disetujui/batal di SI, yang sudah diganti revisi, dan revisi yang sudah tergantikan
      for (const [i, b] of l.isi.baris.entries()) {
        if (String(b.jenis_id) !== String(id) || !barisDihitung(l, i)) continue;
        karung += Number(b.karung) || 0; berat += Number(b.kg) || 0;
      }
    } else if (l.jenis === jenisLapor && !sudah.includes(l.id) && !l.isi.revisi) {
      for (const b of l.isi.baris) if (String(b.jenis_id) === String(id)) { karung += Number(b.karung) || 0; berat += Number(b.kg) || 0; }
    } else if (l.jenis === 'muat' && l.isi?.tipe !== 'sisa' && !dikenal(l.id)) {
      for (const b of l.isi.baris) if (String(b.jenis_id) === String(id) && (b.kondisi || 'kering') === kondisi) { karung -= Number(b.karung) || 0; berat -= Number(b.kg) || 0; }
    }
  }
  return karung > 0 || s ? { karung, kg: bulat(berat), kg_karung: s?.kg_karung } : null;
}
// Baris laporan giling/kering di HP ini yang belum dihitung SI di stok master
function barisDihitung(l, i) {
  const selesai = master?.lapor_selesai || [];
  const r = l.isi?.revisi;
  if (r) {
    // Revisi laporan yang sudah disetujui: stok master sudah memuat angka lama sampai SI menerapkan koreksinya
    if (r.hapus || r.disetujui || selesai.includes(l.id)) return false;
    // Hanya revisi terakhir untuk laporan yang sama
    return !revisiLokal().some((x) => x.isi.revisi.ref === r.ref && x.id !== l.id && String(x.waktu || '9') > String(l.waktu || '9'));
  }
  const hid = `${l.id}:${i}`;
  if (selesai.includes(hid) || (master?.lapor_ganti || []).includes(hid)) return false;
  return !revisiLokal().some((x) => x.isi.revisi.hp_id === hid);
}
const revisiLokal = () => semuaLapor().filter((l) => l.isi?.revisi);
const rataKarung = (id, kondisi = kondisiM()) => {
  const s = stokBahan(id, kondisi);
  if (kondisi === 'basah' && s?.kg_karung > 0) return s.kg_karung;
  return s && s.karung > 0 && s.kg > 0 ? s.kg / s.karung : 0;
};
const sudahDaftar = (id, kondisi, f) => daftar.m.filter((b) => String(b.jenis_id) === String(id) && b.kondisi === kondisi).reduce((t, b) => t + b[f], 0);
function infoStok() {
  const id = $('#m-bahan').value; const kondisi = kondisiM(); const s = stokBahan(id, kondisi);
  if (!id) { $('#m-stok').textContent = ''; return; }
  if (!s) { $('#m-stok').textContent = `Belum ada data ${{ basah: 'selesai giling (basah)', kering: 'selesai jemur (kering)', sortir: 'selesai sortir' }[kondisi]} untuk bahan ini`; return; }
  if (kondisi === 'sortir') {
    const d = sudahDaftar(id, 'sortir', 'kg');
    $('#m-stok').textContent = `Stok selesai sortir tercatat: ${kg(s.kg)}${d ? `, sudah di daftar ${kg(d)}` : ''}`;
    return;
  }
  const dimuat = sudahDaftar(id, kondisi, 'karung');
  const asumsiB = kondisi === 'basah' ? ` · asumsi ${kg(bulat(rataKarung(id, 'basah')))}/karung` : '';
  $('#m-stok').textContent = `Stok ${kondisi} tercatat: ${s.karung.toLocaleString('id-ID')} karung (${kg(s.kg)})${asumsiB}${dimuat ? `, sudah di daftar ${dimuat}` : ''}`;
}
function tambahMuat() {
  const id = $('#m-bahan').value; const n = angka($('#m-jumlah').value); const kondisi = kondisiM(); const sortir = kondisi === 'sortir';
  if (!id) { pesan('Pilih nama bahan', 'kuning'); return false; }
  if (sortir ? !(n > 0) : !(n > 0 && Number.isInteger(n))) { pesan(sortir ? 'Isi total berat dimuat (kg)' : 'Jumlah karung harus bilangan bulat', 'kuning'); return false; }
  const nama = namaMuat(id, kondisi);
  if (daftar.m.some((b) => String(b.jenis_id) === id && b.kondisi === kondisi)) { pesan(`${nama} ${kondisi} sudah ada di daftar. Hapus dulu barisnya bila ingin mengubah.`, 'kuning'); return false; }
  const s = stokBahan(id, kondisi);
  const baris = sortir
    ? { jenis_id: Number(id), nama, kondisi, karung: 0, kg: bulat(n), lebih: s ? n > s.kg + 0.001 : true }
    : { jenis_id: Number(id), nama, kondisi, karung: n, kg: bulat(rataKarung(id, kondisi) * n), lebih: s ? n > s.karung : true };
  daftar.m.push(baris);
  $('#m-bahan').value = ''; $('#m-jumlah').value = ''; infoStok(); hitungTotal('m'); tampilTabel('m');
  $('#pesan-lapor').hidden = true;
  if (baris.lebih) pesan(`${nama} ${kondisi}: ${sortir ? kg(n) : `${n} karung`} melebihi stok tercatat. Tetap masuk daftar; admin akan memeriksa.`, 'kuning');
  return true;
}
// ---------- Data truk dan foto pengiriman ----------
// Foto langsung dikirim ke Google Drive saat diambil; laporan pengiriman membawa id fotonya.
let fotoM = []; // { kunci, jenis, file_id, status: kirim|ok|gagal, data, thumb }
function isiBuyer() {
  const el = $('#m-buyer'); const pilih = el.value;
  if (!master?.buyer?.length) { el.innerHTML = '<option value="">Belum ada data buyer. Minta admin membuka SI atau menekan "Kirim ke HP gudang".</option>'; return; }
  el.innerHTML = `<option value="">— pilih buyer —</option>${master.buyer.map((b) => `<option value="${esc(b.id)}">${esc(b.nama)}${b.kota ? ` (${esc(b.kota)})` : ''}</option>`).join('')}`;
  el.value = pilih;
}
function pilihBuyer() {
  const b = (master?.buyer || []).find((x) => String(x.id) === $('#m-buyer').value);
  $('#m-alamat').value = b ? (b.alamat || b.kota || '') : '';
}
function perkecil(file, maks = 1600) {
  return new Promise((selesai, gagal) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maks / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      selesai(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => gagal(new Error('Foto tidak bisa dibaca'));
    img.src = URL.createObjectURL(file);
  });
}
function tampilFotoM() {
  for (const j of ['ktp', 'surat', 'kendaraan', 'timbangan', 'barang']) {
    const el = $(`#galeri-${j}`);
    el.innerHTML = fotoM.filter((f) => f.jenis === j).map((f) => `<div class="foto-kecil ${f.status}" data-kunci="${f.kunci}">
      <img src="${f.thumb}" alt="Foto ${j}"><span>${{ kirim: 'mengirim…', ok: 'terkirim', gagal: 'gagal, ketuk untuk ulang' }[f.status]}</span>
      <button type="button" class="hapus-foto" data-hapus-foto="${f.kunci}" aria-label="Hapus foto">✕</button></div>`).join('');
  }
  document.querySelectorAll('.foto-kecil.gagal img').forEach((i) => i.addEventListener('click', () => unggahFoto(fotoM.find((f) => f.kunci === i.parentElement.dataset.kunci))));
  document.querySelectorAll('[data-hapus-foto]').forEach((b) => b.addEventListener('click', () => { fotoM = fotoM.filter((f) => f.kunci !== b.dataset.hapusFoto); tampilFotoM(); }));
}
async function unggahFoto(f) {
  if (!f) return;
  f.status = 'kirim'; tampilFotoM();
  try {
    const r = await kirim({ aksi: 'gudang_foto', jenis: f.jenis, mime: 'image/jpeg', data: f.data.split(',')[1] });
    f.file_id = r.file_id; f.status = 'ok';
  } catch { f.status = 'gagal'; }
  tampilFotoM();
}
async function ambilFotoM(e) {
  const jenis = e.target.dataset.foto;
  for (const file of [...e.target.files]) {
    try {
      const data = await perkecil(file);
      const f = { kunci: idBaru(), jenis, data, thumb: data, status: 'kirim', file_id: null, form: e.target.closest('form')?.id === 'f-t' ? 't' : 'm' };
      fotoM.push(f); unggahFoto(f);
    } catch (err) { pesan(err.message, 'kuning'); }
  }
  e.target.value = '';
}
function kosongkanTruk() {
  ['#m-buyer', '#m-alamat', '#m-nopol', '#m-sopir'].forEach((x) => { $(x).value = ''; });
  fotoM = fotoM.filter((f) => f.form === 't'); tampilFotoM();
}
const fotoForm = (k) => fotoM.filter((f) => f.form === k);

// Ganti kondisi: daftar nama bahan dan label isian ikut berubah
function gantiKondisi() {
  const sortir = kondisiM() === 'sortir';
  $('#m-jumlah-label').textContent = sortir ? 'Total berat dimuat (kg)' : 'Jumlah karung dimuat';
  $('#m-jumlah').inputMode = sortir ? 'decimal' : 'numeric';
  $('#m-jumlah').placeholder = sortir ? 'mis. 250,5' : '';
  $('#m-bahan').value = ''; isiPilihan(); infoStok(); hitungTotal('m');
}

function hitungTotal(k) {
  if (k === 'm') {
    const n = angka($('#m-jumlah').value); const id = $('#m-bahan').value; const kondisi = kondisiM();
    const s = id ? stokBahan(id) : null; const w = $('#m-lebih');
    if (kondisi === 'sortir') {
      $('#m-total').textContent = id && n > 0 ? `Total berat: ${kg(bulat(n))}` : 'Total berat: –';
      const sisa = bulat((s?.kg || 0) - sudahDaftar(id, 'sortir', 'kg'));
      w.hidden = !(id && n > 0 && n > sisa + 0.001);
      w.textContent = `Melebihi stok selesai sortir tercatat (${kg(Math.max(0, sisa))}). Tetap bisa ditambahkan; admin akan memeriksa di laptop.`;
      return;
    }
    const rata = id ? rataKarung(id) : 0;
    $('#m-total').textContent = !(id && n > 0) ? 'Perkiraan berat: –' : rata > 0 ? `Perkiraan berat: ${kg(bulat(rata * n))}` : 'Perkiraan berat: belum ada data, admin mengisi beratnya di laptop';
    const sisa = (s?.karung || 0) - sudahDaftar(id, kondisi, 'karung');
    w.hidden = !(id && n > 0 && n > sisa);
    w.textContent = `Melebihi stok ${kondisi} tercatat (${Math.max(0, sisa).toLocaleString('id-ID')} karung). Tetap bisa ditambahkan; admin akan memeriksa di laptop.`;
    return;
  }
  if (k === 'k') {
    const t = bacaTimbang().filter((x) => x.kg > 0 && x.karung > 0);
    const n = t.reduce((s, x) => s + x.karung, 0); const b = bulat(t.reduce((s, x) => s + x.kg, 0));
    $('#k-total').textContent = t.length ? `Total berat: ${kg(b)} · Total karung: ${n.toLocaleString('id-ID')} (${t.length}× timbang)` : 'Total berat: – · Total karung: –';
    return;
  }
  const per = angka($(`#${k}-perkarung`).value);
  const n = angka($(`#${k}-jumlah`).value);
  $(`#${k}-total`).textContent = per > 0 && n > 0 ? `Total: ${n.toLocaleString('id-ID')} karung × ${kg(per)} = ${kg(bulat(per * n))}` : 'Total: –';
}
function tambahKering() {
  const id = $('#k-bahan').value;
  if (!id) { pesan('Pilih nama bahan', 'kuning'); return false; }
  const t = bacaTimbang();
  if (!t.length) { pesan('Isi minimal satu baris timbang (berat dan jumlah karung)', 'kuning'); return false; }
  for (const [i, x] of t.entries()) {
    if (!(x.kg > 0)) { pesan(`Baris timbang ${i + 1}: isi berat`, 'kuning'); return false; }
    if (!(x.karung > 0 && Number.isInteger(x.karung))) { pesan(`Baris timbang ${i + 1}: jumlah karung harus bilangan bulat`, 'kuning'); return false; }
    if (x.kg / x.karung > 200) { pesan(`Baris timbang ${i + 1}: ${kg(x.kg)} untuk ${x.karung} karung terlalu berat (lebih dari 200 kg per karung)`, 'kuning'); return false; }
  }
  if (daftar.k.some((b) => String(b.jenis_id) === id)) { pesan(`${namaBahan(id)} sudah ada di daftar. Hapus dulu barisnya bila ingin mengubah.`, 'kuning'); return false; }
  const timbang = t.map((x) => ({ kg: bulat(x.kg), karung: x.karung }));
  const karung = timbang.reduce((s, x) => s + x.karung, 0);
  const berat = bulat(timbang.reduce((s, x) => s + x.kg, 0));
  daftar.k.push({ jenis_id: Number(id), nama: namaBahan(id), karung, kg: berat, kg_karung: bulat(berat / karung), timbang, habis: $('#k-habis').checked });
  $('#k-bahan').value = ''; $('#k-habis').checked = false; kosongkanTimbang();
  hitungTotal('k'); tampilTabel('k');
  $('#pesan-lapor').hidden = true;
  return true;
}
function tambah(k) {
  if (k === 't') return tambahTimbangMasuk();
  if (k === 's') return tambahSortir();
  if (k === 'k') return tambahKering();
  if (k === 'm') return tambahMuat();
  const id = $(`#${k}-bahan`).value;
  const per = angka($(`#${k}-perkarung`).value);
  const n = angka($(`#${k}-jumlah`).value);
  if (!id) { pesan('Pilih nama bahan', 'kuning'); return false; }
  if (!(per > 0 && per <= 200)) { pesan('Asumsi berat per karung harus antara 0 dan 200 kg', 'kuning'); return false; }
  if (!(n > 0 && Number.isInteger(n))) { pesan('Jumlah karung harus bilangan bulat', 'kuning'); return false; }
  if (daftar[k].some((b) => String(b.jenis_id) === id)) { pesan(`${namaBahan(id)} sudah ada di daftar. Hapus dulu barisnya bila ingin mengubah.`, 'kuning'); return false; }
  const baris = { jenis_id: Number(id), nama: namaBahan(id), kg_karung: bulat(per), karung: n, kg: bulat(per * n) };
  if (k === 'k') baris.habis = $('#k-habis').checked;
  daftar[k].push(baris);
  asumsi[k][id] = bulat(per); simpan('gudang_asumsi', asumsi);
  // Kosongkan isian untuk bahan berikutnya
  $(`#${k}-bahan`).value = ''; $(`#${k}-perkarung`).value = ''; $(`#${k}-jumlah`).value = '';
  if (k === 'k') $('#k-habis').checked = false;
  hitungTotal(k); tampilTabel(k);
  $('#pesan-lapor').hidden = true;
  return true;
}
function tampilTabel(k) {
  const xs = daftar[k];
  const el = $(`#${k}-tabel`);
  if (!xs.length) { el.innerHTML = ''; return; }
  const tot = xs.reduce((s, b) => ({ karung: s.karung + (b.karung || 0), kg: s.kg + b.kg }), { karung: 0, kg: 0 });
  if (k === 't') {
    el.innerHTML = `<table class="tabel-hasil">
      <thead><tr><th>Barang</th><th class="kanan">Berat</th><th></th></tr></thead>
      <tbody>${xs.map((b, i) => `<tr><td>${esc(b.nama)}${b.kali > 1 ? `<div class="sub">${b.kali}× timbang</div>` : ''}</td><td class="kanan">${kg(b.kg)}</td>
        <td class="kanan"><button type="button" class="tombol-teks" data-hapus-baris="${i}" aria-label="Hapus ${esc(b.nama)}">✕</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td>${xs.length} barang</td><td class="kanan">${kg(bulat(tot.kg))}</td><td></td></tr></tfoot>
    </table>`;
    el.querySelectorAll('[data-hapus-baris]').forEach((b) => b.addEventListener('click', () => { xs.splice(Number(b.dataset.hapusBaris), 1); tampilTabel(k); isiTimbang(); }));
    return;
  }
  if (k === 's') {
    el.innerHTML = `<table class="tabel-hasil">
      <thead><tr><th>Jenis</th><th class="kanan">Berat</th><th></th></tr></thead>
      <tbody>${xs.map((b, i) => `<tr><td>${esc(b.nama)}</td><td class="kanan">${kg(b.kg)}</td>
        <td class="kanan"><button type="button" class="tombol-teks" data-hapus-baris="${i}" aria-label="Hapus ${esc(b.nama)}">✕</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td>${esc(pekerjaDipilih()?.nama || '')} · ${xs.length} jenis</td><td class="kanan">${kg(bulat(tot.kg))}</td><td></td></tr></tfoot>
    </table>`;
    el.querySelectorAll('[data-hapus-baris]').forEach((b) => b.addEventListener('click', () => { xs.splice(Number(b.dataset.hapusBaris), 1); tampilTabel(k); isiSortir(); }));
    return;
  }
  if (k === 'm') {
    el.innerHTML = `<table class="tabel-hasil">
      <thead><tr><th>Bahan</th><th class="kanan">Karung</th><th class="kanan">Perkiraan berat</th><th></th></tr></thead>
      <tbody>${xs.map((b, i) => `<tr><td>${esc(b.nama)} <span class="lencana-kondisi ${b.kondisi}">${b.kondisi}</span>${b.lebih ? `<div class="sub">melebihi stok ${b.kondisi} tercatat</div>` : ''}</td>
        <td class="kanan">${b.kondisi === 'sortir' ? '–' : b.karung.toLocaleString('id-ID')}</td><td class="kanan">${kg(b.kg)}</td>
        <td class="kanan"><button type="button" class="tombol-teks" data-hapus-baris="${i}" aria-label="Hapus ${esc(b.nama)}">✕</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td>${xs.length} bahan</td><td class="kanan">${tot.karung.toLocaleString('id-ID')}</td><td class="kanan">${kg(bulat(tot.kg))}</td><td></td></tr></tfoot>
    </table>`;
    el.querySelectorAll('[data-hapus-baris]').forEach((b) => b.addEventListener('click', () => { xs.splice(Number(b.dataset.hapusBaris), 1); tampilTabel(k); infoStok(); }));
    return;
  }
  el.innerHTML = `<table class="tabel-hasil">
    <thead><tr><th>Bahan</th><th class="kanan">Karung</th><th class="kanan">kg/krg</th><th class="kanan">Total</th><th></th></tr></thead>
    <tbody>${xs.map((b, i) => `<tr>
      <td>${esc(b.nama)}${b.habis ? '<div class="sub">basah habis dijemur</div>' : ''}${b.timbang ? `<div><button type="button" class="tombol-teks detail" data-detail="${i}">Detail ${b.timbang.length}× timbang</button></div>` : ''}</td>
      <td class="kanan">${b.karung.toLocaleString('id-ID')}</td><td class="kanan">${b.kg_karung.toLocaleString('id-ID')}</td>
      <td class="kanan"><strong>${kg(b.kg)}</strong></td>
      <td class="kanan"><button type="button" class="tombol-teks" data-hapus-baris="${i}" aria-label="Hapus ${esc(b.nama)}">✕</button></td></tr>
      ${b.timbang ? `<tr class="rinci-timbang" data-rinci="${i}" hidden><td colspan="5">${rinciTimbang(b.timbang)}</td></tr>` : ''}`).join('')}</tbody>
    <tfoot><tr><td>${xs.length} bahan</td><td class="kanan">${tot.karung.toLocaleString('id-ID')}</td><td></td><td class="kanan">${kg(bulat(tot.kg))}</td><td></td></tr></tfoot>
  </table>`;
  el.querySelectorAll('[data-detail]').forEach((b) => b.addEventListener('click', () => { const r = el.querySelector(`[data-rinci="${b.dataset.detail}"]`); r.hidden = !r.hidden; }));
  el.querySelectorAll('[data-hapus-baris]').forEach((b) => b.addEventListener('click', () => { xs.splice(Number(b.dataset.hapusBaris), 1); tampilTabel(k); }));
}

const rinciTimbang = (t) => `<ol>${t.map((x) => `<li>${x.karung.toLocaleString('id-ID')} karung · ${kg(x.kg)}</li>`).join('')}</ol>`;

function pesan(t, w = '') { const p = $('#pesan-lapor'); p.hidden = false; p.textContent = t; p.className = `status ${w}`; }

function isiTimbangMasuk() {
  const baris = daftar.t.map((b) => ({ jenis_id: b.jenis_id, nama: b.nama, kg: b.kg }));
  const foto = fotoForm('t').map((f) => ({ jenis: f.jenis, file_id: f.file_id }));
  const catatan = $('#t-catatan').value.trim() || null;
  if (asalT === 'timbang') { const t = tugasDipilih(); return { versi: 2, jemput_id: t.id, nomor: t.nomor, lapak: t.lapak, baris, foto, catatan }; }
  if (!supBaru()) {
    const l = (master?.lapak || []).find((x) => String(x.id) === $('#t-sup').value);
    return { versi: 2, supplier_id: l.id, lapak: l.nama, kota: l.kota || null, baris, foto, catatan };
  }
  const sb = Object.fromEntries(KOLOM_SB.map((k) => [k, $(`#sb-${k}`).value.trim() || null]));
  return { versi: 2, supplier_baru: sb, lapak: sb.nama, baris, foto, catatan };
}

async function kirimLaporan(e, k) {
  e.preventDefault();
  // Isian yang sudah terisi lengkap tapi belum ditambah ikut dimasukkan
  const belumDitambah = k === 't' ? $('#t-bahan').value && $('#t-kg').value : k === 's' ? $('#s-bahan').value && $('#s-kg').value : k === 'k' ? $('#k-bahan').value && bacaTimbang().length : k === 'm' ? $('#m-bahan').value && $('#m-jumlah').value : $(`#${k}-bahan`).value && $(`#${k}-perkarung`).value && $(`#${k}-jumlah`).value;
  if (belumDitambah && !tambah(k)) return;
  if (!daftar[k].length) { pesan('Tambahkan minimal satu bahan ke daftar', 'kuning'); return; }
  const tanggal = $(`#${k}-tanggal`).value;
  if (!tanggal) { pesan('Isi tanggal', 'kuning'); return; }
  if (k === 'm') {
    if (!$('#m-buyer').value) { pesan('Pilih buyer', 'kuning'); return; }
    if (!$('#m-nopol').value.trim()) { pesan('Isi no. polisi truk', 'kuning'); return; }
    if (!$('#m-sopir').value.trim()) { pesan('Isi nama sopir', 'kuning'); return; }
    if (fotoForm('m').some((f) => f.status !== 'ok')) { pesan('Ada foto yang belum terkirim. Tunggu, atau ketuk foto yang gagal untuk mengirim ulang.', 'kuning'); return; }
    const kurang = [['ktp', 'KTP sopir'], ['surat', 'surat kendaraan'], ['kendaraan', 'kendaraan']].filter(([j]) => !fotoForm('m').some((f) => f.jenis === j)).map(([, n]) => n);
    if (kurang.length && !confirm(`Belum ada foto ${kurang.join(', ')}. Tetap kirim?`)) return;
  }
  if (k === 't') {
    if (asalT === 'timbang' && !tugasDipilih()) { pesan('Pilih tugas jemput', 'kuning'); return; }
    if (asalT === 'datang' && !supBaru() && !$('#t-sup').value) { pesan('Pilih nama supplier', 'kuning'); return; }
    if (asalT === 'datang' && supBaru()) {
      const nama = $('#sb-nama').value.trim();
      if (!nama) { pesan('Isi nama supplier baru', 'kuning'); return; }
      const ada = cariLapakT(nama);
      if (ada && !confirm(`${ada.nama} sudah terdaftar. Pakai supplier terdaftar itu?`)) return;
      if (ada) { $('#t-status-sup').value = 'lama'; isiTimbang(); $('#t-sup').value = String(ada.id); }
    }
    if (fotoForm('t').some((f) => f.status !== 'ok')) { pesan('Ada foto yang belum terkirim. Tunggu, atau ketuk foto yang gagal untuk mengirim ulang.', 'kuning'); return; }
    if (!fotoForm('t').some((f) => f.jenis === 'timbangan') && !confirm('Belum ada foto angka timbangan. Tetap kirim?')) return;
    if (asalT === 'timbang') {
      const lupa = tugasDipilih().barang.filter((b) => !daftar.t.some((x) => String(x.jenis_id) === String(b.jenis_id))).map((b) => b.nama);
      if (lupa.length && !confirm(`Belum ditimbang: ${lupa.join(', ')}. Tetap kirim? Admin akan memeriksa.`)) return;
    }
  }
  const pekerja = k === 's' ? pekerjaDipilih() : null;
  const isi = k === 's'
    ? { versi: 2, kode: pekerja.kode, nama: pekerja.nama, kelompok: pekerja.kelompok, baris: daftar.s.map((b) => ({ jenis_id: b.jenis_id, nama: b.nama, kg: b.kg })) }
    : k === 'm'
    ? { versi: 2, baris: daftar.m.map((b) => ({ jenis_id: b.jenis_id, nama: b.nama, kondisi: b.kondisi, karung: b.karung, kg: b.kg })), catatan: $('#m-catatan').value.trim() || null,
      buyer_id: Number($('#m-buyer').value), buyer: $('#m-buyer').selectedOptions[0]?.textContent || '', alamat: $('#m-alamat').value.trim() || null,
      no_polisi: $('#m-nopol').value.trim().toUpperCase(), sopir: $('#m-sopir').value.trim(),
      foto: fotoForm('m').map((f) => ({ jenis: f.jenis, file_id: f.file_id })) }
    : k === 't' ? isiTimbangMasuk()
    : { versi: 2, baris: daftar[k].slice() };
  const l = { id: idBaru(), jenis: k === 't' ? asalT : JENIS[k], tanggal, isi };
  antri.push(l); simpan('gudang_antri', antri);
  daftar[k] = []; tampilTabel(k);
  if (k === 'm') { $('#m-catatan').value = ''; kosongkanTruk(); infoStok(); }
  if (k === 's') { $('#s-pekerja').value = ''; isiSortir(); }
  if (k === 't') { ['#t-jemput', '#t-sup', '#t-catatan', ...KOLOM_SB.map((x) => `#sb-${x}`)].forEach((x) => { $(x).value = ''; }); $('#t-status-sup').value = 'lama'; fotoM = fotoM.filter((f) => f.form !== 't'); tampilFotoM(); isiTimbang(); }
  await kirimAntri();
  pesan(antri.some((x) => x.id === l.id) ? 'Tersimpan di HP, akan terkirim otomatis saat ada sinyal.' : `Laporan ${NAMA[k]} terkirim. Admin akan menyetujui di laptop.`, antri.length ? 'kuning' : 'hijau');
  tampilRiwayat();
}

// ---------- Sisa fisik gudang (hitung karung yang masih ada, mis. setelah muat) ----------
// Dikirim sebagai laporan jenis 'muat' dengan isi.tipe = 'sisa' (Apps Script tidak perlu diubah). SI hanya membandingkan
// dengan saldo tercatat; tidak mengubah stok.
let sisaTambahan = []; // [{ jenis_id, kondisi }] bahan yang ditambah manual
function barisSisa() {
  const xs = [];
  for (const kondisi of ['kering', 'basah']) {
    for (const b of daftarBahan()) {
      const s = stokBahan(b.id, kondisi);
      if ((s && (s.karung > 0 || s.kg > 0.01)) || sisaTambahan.some((x) => String(x.jenis_id) === String(b.id) && x.kondisi === kondisi)) xs.push({ jenis_id: b.id, nama: b.nama, kondisi, tercatat: s ? Math.max(0, Math.round(s.karung)) : 0, kg: s ? Math.max(0, s.kg) : 0 });
    }
  }
  return xs;
}
function isiSisa() {
  const lama = Object.fromEntries([...document.querySelectorAll('#f-tabel [data-sisa]')].map((i) => [i.dataset.sisa, i.value]));
  const xs = barisSisa();
  $('#f-tabel').innerHTML = xs.length ? `<table class="tabel-hasil"><thead><tr><th>Bahan</th><th class="kanan">Tercatat</th><th class="kanan">Ada (karung)</th></tr></thead><tbody>${xs.map((b) => {
    const k = `${b.jenis_id}:${b.kondisi}`;
    return `<tr><td>${esc(b.nama)} <span class="lencana-kondisi ${b.kondisi}">${b.kondisi}</span></td><td class="kanan sub">${b.tercatat.toLocaleString('id-ID')} krg<br>${b.kg.toLocaleString('id-ID', { maximumFractionDigits: 1 })} kg</td>
      <td class="kanan"><input data-sisa="${esc(k)}" inputmode="numeric" autocomplete="off" style="width:80px;text-align:right" value="${esc(lama[k] ?? '')}"></td></tr>`;
  }).join('')}</tbody></table>` : '<div class="kosong">Belum ada stok tercatat. Tambahkan bahan di bawah.</div>';
  $('#f-bahan').innerHTML = `<option value="">Pilih bahan</option>${daftarBahan().map((b) => `<option value="${b.id}">${esc(b.nama)}</option>`).join('')}`;
}
async function kirimSisa(e) {
  e.preventDefault();
  const tanggal = $('#f-tanggal').value;
  if (!tanggal) { pesan('Isi tanggal', 'kuning'); return; }
  const baris = [];
  for (const b of barisSisa()) {
    const i = document.querySelector(`#f-tabel [data-sisa="${b.jenis_id}:${b.kondisi}"]`);
    const v = String(i?.value ?? '').trim();
    if (v === '') continue;
    const n = angka(v);
    if (!(n >= 0 && Number.isInteger(n))) { pesan(`${b.nama} ${b.kondisi}: jumlah karung harus bilangan bulat`, 'kuning'); return; }
    baris.push({ jenis_id: Number(b.jenis_id), nama: b.nama, kondisi: b.kondisi, karung: n, tercatat: b.tercatat });
  }
  if (!baris.length) { pesan('Isi jumlah karung minimal satu bahan', 'kuning'); return; }
  const l = { id: idBaru(), jenis: 'muat', tanggal, isi: { versi: 2, tipe: 'sisa', baris, catatan: $('#f-catatan').value.trim() || null } };
  antri.push(l); simpan('gudang_antri', antri);
  sisaTambahan = []; $('#f-catatan').value = ''; $('#f-tabel').innerHTML = '';
  await kirimAntri();
  pesan(antri.some((x) => x.id === l.id) ? 'Tersimpan di HP, akan terkirim otomatis saat ada sinyal.' : 'Sisa fisik terkirim. Admin akan membandingkan dengan stok di laptop.', antri.length ? 'kuning' : 'hijau');
  isiSisa(); tampilRiwayat();
}

// ---------- Riwayat ----------
function uraian(l) {
  const x = l.isi || {};
  if (l.jenis === 'sortir' && x.baris) {
    const t = bulat(x.baris.reduce((s, b) => s + (Number(b.kg) || 0), 0));
    return `<strong>Timbang sortir</strong> · ${esc(x.nama || x.kode)} · ${kg(t)}<div class="rinci">${x.baris.map((b) => `<div>${esc(b.nama)}: ${kg(b.kg)}</div>`).join('')}</div>`;
  }
  if ((l.jenis === 'timbang' || l.jenis === 'datang') && x.baris) {
    const t = bulat(x.baris.reduce((s, b) => s + (Number(b.kg) || 0), 0));
    const kepala = l.jenis === 'timbang' ? `Timbang ulang jemput ${esc(x.nomor || '')}` : `Supplier datang${x.supplier_baru ? ' (supplier baru)' : ''}`;
    return `<strong>${kepala}</strong> · ${esc(x.lapak || '')} · ${kg(t)}${x.foto?.length ? `<div class="sub">${x.foto.length} foto</div>` : ''}<div class="rinci">${x.baris.map((b) => `<div>${esc(b.nama)}: ${kg(b.kg)}</div>`).join('')}${x.catatan ? `<div class="sub">${esc(x.catatan)}</div>` : ''}</div>`;
  }
  if (x.revisi) {
    const kepala = `Revisi ${esc(x.revisi.nomor || '')} (${l.jenis === 'giling' ? 'selesai giling' : 'selesai jemur'})`;
    if (x.revisi.hapus) return `<strong>${kepala}</strong> · dihapus (salah input)${x.catatan ? `<div class="sub">${esc(x.catatan)}</div>` : ''}`;
    const b = x.baris?.[0] || {};
    return `<strong>${kepala}</strong> · ${esc(b.nama || namaBahan(b.jenis_id))}: ${b.karung} krg${b.timbang ? '' : ` × ${Number(b.kg_karung).toLocaleString('id-ID')}`} = ${kg(b.kg)}${b.habis ? ' (habis)' : ''}${x.catatan ? `<div class="sub">${esc(x.catatan)}</div>` : ''}`;
  }
  if (l.jenis === 'muat' && x.tipe === 'sisa') {
    const n = (x.baris || []).reduce((t, b) => t + (Number(b.karung) || 0), 0);
    return `<strong>Sisa fisik gudang</strong> · ${n.toLocaleString('id-ID')} karung<div class="rinci">${(x.baris || []).map((b) => `<div>${esc(b.nama || namaBahan(b.jenis_id))} (${esc(b.kondisi)}): ${b.karung} krg${b.tercatat != null ? ` <span class="sub">(tercatat ${b.tercatat})</span>` : ''}</div>`).join('')}${x.catatan ? `<div class="sub">${esc(x.catatan)}</div>` : ''}</div>`;
  }
  const judul = l.jenis === 'giling' ? 'Selesai giling (basah)' : l.jenis === 'kering' ? 'Selesai jemur (kering)' : l.jenis === 'muat' ? 'Pengiriman' : 'Mulai jemur';
  if (l.jenis === 'muat' && x.baris) {
    const n = x.baris.reduce((s, b) => s + (b.karung || 0), 0); const t = bulat(x.baris.reduce((s, b) => s + (b.kg || 0), 0));
    const truk = [x.buyer, x.no_polisi, x.sopir].filter(Boolean).map(esc).join(' · ');
    return `<strong>${judul}</strong> · ${n ? `${n.toLocaleString('id-ID')} karung · ` : ''}± ${kg(t)}${truk ? `<div class="sub">${truk}${x.foto?.length ? ` · ${x.foto.length} foto` : ''}</div>` : ''}<div class="rinci">${x.baris.map((b) => `<div>${esc(b.nama || namaMuat(b.jenis_id, b.kondisi))} (${esc(b.kondisi || 'kering')}): ${b.kondisi === 'sortir' ? kg(b.kg) : `${b.karung} krg${b.kg ? ` (± ${kg(b.kg)})` : ''}`}</div>`).join('')}${x.catatan ? `<div class="sub">Tertinggal: ${esc(x.catatan)}</div>` : ''}</div>`;
  }
  if (x.baris) {
    const tot = bulat(x.baris.reduce((s, b) => s + b.kg, 0));
    return `<strong>${judul}</strong> · ${kg(tot)}<div class="rinci">${x.baris.map((b) => (b.timbang
      ? `<details><summary>${esc(b.nama || namaBahan(b.jenis_id))}: ${b.karung} krg = ${kg(b.kg)}${b.habis ? ' (habis)' : ''}</summary>${rinciTimbang(b.timbang)}</details>`
      : `<div>${esc(b.nama || namaBahan(b.jenis_id))}: ${b.karung} krg × ${b.kg_karung.toLocaleString('id-ID')} = ${kg(b.kg)}${b.habis ? ' (habis)' : ''}</div>`)).join('')}</div>`;
  }
  return `<strong>${judul}</strong>`; // laporan format lama
}
function kartuLapor(l) {
  const belum = antri.some((a) => a.id === l.id);
  const masuk = dikenal(l.id);
  const kembali = (master?.revisi || []).some((r) => r.hp_lapor === l.id);
  const status = belum ? 'belum terkirim' : l.isi?.revisi ? (masuk ? 'revisi diterapkan di SI' : 'revisi menunggu admin')
    : masuk ? (l.jenis === 'sortir' ? 'sudah masuk payroll' : ['timbang', 'datang'].includes(l.jenis) ? 'diterima admin' : 'sudah masuk SI') : 'menunggu admin';
  return `<div class="kartu-orang lapor">
    <div class="nama"><strong>${esc(tgl(l.tanggal))}</strong><span><span class="chip ${masuk ? 'ok' : ''}">${status}</span>${kembali ? '<span class="chip kuning">dikembalikan admin</span>' : ''}</span></div>
    <div class="ket">${uraian(l)}</div>
    ${masuk ? '' : `<button type="button" class="tombol-teks" data-hapus="${esc(l.id)}">Hapus laporan ini</button>`}
  </div>`;
}
function tampilRiwayat() {
  const urut = semuaLapor().slice().sort((a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) || String(b.waktu || '9').localeCompare(String(a.waktu || '9')));
  $('#daftar-lapor').innerHTML = urut.length ? urut.map(kartuLapor).join('') : '<div class="kosong">Belum ada laporan.</div>';
  const hari = urut.filter((l) => l.tanggal === hariIni() || String(l.waktu || '').slice(0, 10) === hariIni() || antri.some((a) => a.id === l.id));
  $('#lapor-hari').innerHTML = hari.length ? hari.map(kartuLapor).join('') : '<div class="kosong">Belum ada laporan hari ini.</div>';
  document.querySelectorAll('[data-hapus]').forEach((b) => b.addEventListener('click', () => hapus(b.dataset.hapus)));
}
// ---------- Revisi dari admin ----------
// master.revisi: laporan yang dikembalikan admin. Kiriman revisi = laporan biasa (jenis giling/kering) dengan isi.revisi,
// diterapkan SI sekali ke laporan yang sama (nomor tetap).
const revisiTerkirim = (r) => revisiLokal().find((l) => Number(l.isi.revisi.rev) === Number(r.rev));
const revisiTerbuka = () => (master?.revisi || []).filter((r) => !revisiTerkirim(r));
let bukaRevisi = null;
function tampilRevisi() {
  const xs = master?.revisi || [];
  const n = revisiTerbuka().length;
  const t = $('#jml-revisi'); t.hidden = !n; t.textContent = n;
  $('#daftar-revisi').innerHTML = xs.length ? xs.map(kartuRevisi).join('') : '<div class="kosong">Tidak ada laporan yang dikembalikan admin.</div>';
  document.querySelectorAll('[data-rev-buka]').forEach((b) => b.addEventListener('click', () => { bukaRevisi = Number(b.dataset.revBuka); tampilRevisi(); }));
  document.querySelectorAll('[data-rev-tutup]').forEach((b) => b.addEventListener('click', () => { bukaRevisi = null; tampilRevisi(); }));
  document.querySelectorAll('[data-rev-tambah]').forEach((b) => b.addEventListener('click', () => { b.closest('.form-revisi').querySelector('.daftar-timbang-rev').insertAdjacentHTML('beforeend', barisTimbangRev()); pasangHapusTimbang(); }));
  document.querySelectorAll('[data-rev-kirim]').forEach((b) => b.addEventListener('click', () => kirimRevisi(Number(b.dataset.revKirim), false)));
  document.querySelectorAll('[data-rev-hapus]').forEach((b) => b.addEventListener('click', () => kirimRevisi(Number(b.dataset.revHapus), true)));
  pasangHapusTimbang();
}
function pasangHapusTimbang() {
  document.querySelectorAll('[data-rev-hapus-t]').forEach((b) => { b.onclick = () => b.closest('.timbang-rev').remove(); });
}
const barisTimbangRev = (kgV = '', krg = '') => `<div class="timbang-rev"><input class="rt-kg" inputmode="decimal" placeholder="berat (kg)" value="${esc(kgV)}"><input class="rt-krg" inputmode="numeric" placeholder="karung" value="${esc(krg)}"><button type="button" class="tombol-teks merah" data-rev-hapus-t aria-label="Hapus baris timbang">✕</button></div>`;
const angkaKoma = (n) => String(n ?? '').replace('.', ',');
function kartuRevisi(r) {
  const terkirim = revisiTerkirim(r);
  const kering = r.tahap === 'kering';
  const isi = kering && r.timbang ? `${r.karung} karung = ${kg(r.kg)} (${r.timbang.map((t) => `${t.karung} krg ${kg(t.kg)}`).join(' + ')})` : `${r.karung} karung × ${kg(r.kg_karung)} = ${kg(r.kg)}`;
  const pilihan = daftarBahan().map((b) => `<option value="${b.id}" ${String(b.id) === String(r.jenis_id) ? 'selected' : ''}>${esc(b.nama)}</option>`).join('');
  const form = bukaRevisi === r.rev && !terkirim ? `<div class="form-revisi" data-form-rev="${r.rev}">
      <div class="isian"><label>Tanggal ${kering ? 'selesai jemur' : 'selesai giling'}</label><input class="rv-tanggal" type="date" value="${esc(r.tanggal)}" max="${hariIni()}"></div>
      <div class="isian"><label>Nama bahan</label><select class="rv-bahan">${pilihan}</select></div>
      ${kering ? `<label class="sub">Timbang (berat dan jumlah karung tiap timbang)</label>
        <div class="daftar-timbang-rev">${(r.timbang || [{ kg: r.kg, karung: r.karung }]).map((t) => barisTimbangRev(angkaKoma(t.kg), t.karung)).join('')}</div>
        <button type="button" class="tombol tipis kecil" data-rev-tambah>+ baris timbang</button>
        <label class="centang"><input type="checkbox" class="rv-habis" ${r.habis ? 'checked' : ''}> Basah bahan ini habis dijemur</label>`
      : `<div class="dua"><div class="isian"><label>Asumsi kg per karung</label><input class="rv-perkarung" inputmode="decimal" value="${esc(angkaKoma(r.kg_karung))}"></div>
        <div class="isian"><label>Jumlah karung</label><input class="rv-jumlah" inputmode="numeric" value="${esc(r.karung)}"></div></div>`}
      <div class="isian"><label>Catatan untuk admin</label><input class="rv-catatan" placeholder="mis. sudah dihitung ulang"></div>
      <button type="button" class="tombol utama penuh" data-rev-kirim="${r.rev}">Kirim perbaikan ke admin</button>
      <button type="button" class="tombol-teks merah" data-rev-hapus="${r.rev}">Hapus laporan ini (salah input)</button>
      <button type="button" class="tombol-teks" data-rev-tutup>Batal</button>
    </div>` : '';
  return `<div class="kartu-orang revisi">
    <div class="nama"><strong>${esc(r.nomor)} · ${esc(tgl(r.tanggal))}</strong><span class="chip ${terkirim ? 'ok' : 'kuning'}">${terkirim ? (antri.some((a) => a.id === terkirim.id) ? 'belum terkirim' : 'terkirim, menunggu admin') : 'perlu diperbaiki'}</span></div>
    <div class="ket"><strong>${kering ? 'Selesai jemur (kering)' : 'Selesai giling (basah)'}</strong> · ${esc(r.nama)}: ${isi}${r.habis ? ' (habis)' : ''}</div>
    ${r.status === 'disetujui' ? '<div class="sub">Laporan ini sudah disetujui admin. Hanya laporan ini yang dikoreksi; laporan sesudahnya tidak berubah.</div>' : ''}
    <div class="alasan-admin">Alasan admin: ${esc(r.alasan)}<div class="sub">${esc(r.oleh || '')} · ${esc(tgl(String(r.pada).slice(0, 10)))} ${esc(String(r.pada).slice(11, 16))}</div></div>
    ${terkirim ? `<div class="sub">Perbaikan sudah dikirim. Menunggu admin menarik laporan di laptop.</div>` : bukaRevisi === r.rev ? form : `<button type="button" class="tombol kecil" data-rev-buka="${r.rev}">Perbaiki / hapus</button>`}
  </div>`;
}
async function kirimRevisi(rev, hapusLapor) {
  const r = (master?.revisi || []).find((x) => x.rev === rev);
  if (!r || revisiTerkirim(r)) return;
  const f = document.querySelector(`[data-form-rev="${rev}"]`);
  const catatan = f.querySelector('.rv-catatan').value.trim() || null;
  const tanggal = f.querySelector('.rv-tanggal').value || r.tanggal;
  const ref = { rev: r.rev, ref: r.ref, nomor: r.nomor, hp_id: r.hp_id || null, disetujui: r.status === 'disetujui' };
  let baris = [];
  if (hapusLapor) {
    if (!confirm(`Hapus ${r.nomor}? Laporan ini dibatalkan di SI dan tidak dihitung di stok.`)) return;
    ref.hapus = true;
  } else {
    const id = f.querySelector('.rv-bahan').value;
    if (!id) { alert('Pilih nama bahan'); return; }
    if (r.tahap === 'kering') {
      const t = [...f.querySelectorAll('.timbang-rev')].map((x) => ({ kg: angka(x.querySelector('.rt-kg').value), karung: angka(x.querySelector('.rt-krg').value) }))
        .filter((x) => x.kg || x.karung);
      if (!t.length) { alert('Isi minimal satu baris timbang'); return; }
      for (const [i, x] of t.entries()) {
        if (!(x.kg > 0) || !(x.karung > 0 && Number.isInteger(x.karung))) { alert(`Baris timbang ${i + 1}: isi berat dan jumlah karung (bilangan bulat)`); return; }
        if (x.kg / x.karung > 200) { alert(`Baris timbang ${i + 1}: terlalu berat (lebih dari 200 kg per karung)`); return; }
      }
      const timbang = t.map((x) => ({ kg: bulat(x.kg), karung: x.karung }));
      const karung = timbang.reduce((a, x) => a + x.karung, 0); const berat = bulat(timbang.reduce((a, x) => a + x.kg, 0));
      baris = [{ jenis_id: Number(id), nama: namaBahan(id), karung, kg: berat, kg_karung: bulat(berat / karung), timbang, habis: f.querySelector('.rv-habis').checked }];
    } else {
      const per = angka(f.querySelector('.rv-perkarung').value); const n = angka(f.querySelector('.rv-jumlah').value);
      if (!(per > 0 && per <= 200)) { alert('Asumsi berat per karung harus antara 0 dan 200 kg'); return; }
      if (!(n > 0 && Number.isInteger(n))) { alert('Jumlah karung harus bilangan bulat'); return; }
      baris = [{ jenis_id: Number(id), nama: namaBahan(id), kg_karung: bulat(per), karung: n, kg: bulat(per * n) }];
    }
  }
  const l = { id: idBaru(), jenis: r.tahap, tanggal, isi: { versi: 2, revisi: ref, catatan, baris } };
  antri.push(l); simpan('gudang_antri', antri);
  bukaRevisi = null;
  await kirimAntri();
  tampilRevisi(); tampilRiwayat();
  alert(antri.some((x) => x.id === l.id) ? 'Tersimpan di HP, akan terkirim otomatis saat ada sinyal.' : `Perbaikan ${r.nomor} terkirim. Admin akan menarik dan menyetujui di laptop.`);
}

async function hapus(id) {
  if (!confirm('Hapus laporan ini?')) return;
  if (antri.some((a) => a.id === id)) { antri = antri.filter((a) => a.id !== id); simpan('gudang_antri', antri); }
  else {
    try { await kirim({ aksi: 'gudang_hapus', id }); } catch (e) { alert(`Gagal menghapus: ${e.message}`); return; }
    lapor = lapor.filter((l) => l.id !== id); simpan('gudang_lapor', lapor);
  }
  tampilRiwayat(); tampilSinyal();
}

function pilihLapor(jenis) {
  document.querySelectorAll('#pilih-lapor button').forEach((b) => b.classList.toggle('aktif', b.dataset.jenis === jenis));
  $('#f-f').hidden = jenis !== 'sisa'; if (jenis === 'sisa') isiSisa();
  $('#f-g').hidden = jenis !== 'giling'; $('#f-k').hidden = jenis !== 'kering'; $('#f-m').hidden = jenis !== 'muat'; $('#f-s').hidden = jenis !== 'sortir'; $('#f-t').hidden = jenis !== 'timbang';
  $('#pesan-lapor').hidden = true;
}
function pindah(hal) {
  document.querySelectorAll('.hal').forEach((s) => { s.hidden = s.id !== `hal-${hal}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('aktif', b.dataset.hal === hal));
  window.scrollTo(0, 0);
}

function mulai() {
  ['#g-tanggal', '#k-tanggal', '#m-tanggal', '#s-tanggal', '#t-tanggal', '#f-tanggal'].forEach((s) => { $(s).value = hariIni(); $(s).max = hariIni(); });
  tampilAlamat(); $('#atur-pin').value = atur.pin || '';
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { pindah(b.dataset.hal); if (b.dataset.hal !== 'atur') muat(); }));
  document.querySelectorAll('#pilih-lapor button').forEach((b) => b.addEventListener('click', () => pilihLapor(b.dataset.jenis)));
  kosongkanTimbang();
  $('#k-tambah-timbang').addEventListener('click', tambahTimbang);
  $('#m-bahan').addEventListener('change', () => { infoStok(); hitungTotal('m'); });
  $('#m-kondisi').addEventListener('change', gantiKondisi);
  $('#m-buyer').addEventListener('change', pilihBuyer);
  document.querySelectorAll('[data-foto]').forEach((i) => i.addEventListener('change', ambilFotoM));
  $('#m-jumlah').addEventListener('input', () => hitungTotal('m'));
  $('#m-jumlah').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambah('m'); } });
  $('[data-tambah=m]').addEventListener('click', () => tambah('m'));
  $('#f-m').addEventListener('submit', (e) => kirimLaporan(e, 'm'));
  $('#f-f').addEventListener('submit', kirimSisa);
  $('#f-tambah').addEventListener('click', () => {
    const id = $('#f-bahan').value; if (!id) { pesan('Pilih bahan', 'kuning'); return; }
    const kondisi = $('#f-kondisi').value;
    if (!sisaTambahan.some((x) => String(x.jenis_id) === id && x.kondisi === kondisi)) sisaTambahan.push({ jenis_id: Number(id), kondisi });
    isiSisa();
  });
  for (const k of ['g', 'k']) {
    $(`#${k}-bahan`).addEventListener('change', () => { if (k === 'k') return; const a = asumsi[k][$(`#${k}-bahan`).value]; if (a && !$(`#${k}-perkarung`).value) $(`#${k}-perkarung`).value = String(a).replace('.', ','); hitungTotal(k); });
    if (k === 'g') {
      [`#${k}-perkarung`, `#${k}-jumlah`].forEach((s) => $(s).addEventListener('input', () => hitungTotal(k)));
      $(`#${k}-jumlah`).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambah(k); } });
    }
    $(`[data-tambah=${k}]`).addEventListener('click', () => tambah(k));
    $(`#f-${k}`).addEventListener('submit', (e) => kirimLaporan(e, k));
  }
  $('#s-pekerja').addEventListener('change', () => { $('#s-bahan').value = ''; isiSortir(); });
  $('#s-kg').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambah('s'); } });
  $('[data-tambah=s]').addEventListener('click', () => tambah('s'));
  $('#f-s').addEventListener('submit', (e) => kirimLaporan(e, 's'));
  document.querySelectorAll('#t-asal button').forEach((b) => b.addEventListener('click', () => pilihAsalT(b.dataset.asal)));
  $('#t-jemput').addEventListener('change', () => { $('#t-bahan').value = ''; isiTimbang(); });
  $('#t-status-sup').addEventListener('change', isiTimbang);
  $('#t-kg').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tambah('t'); } });
  $('[data-tambah=t]').addEventListener('click', () => tambah('t'));
  $('#f-t').addEventListener('submit', (e) => kirimLaporan(e, 't'));
  $('#muat').addEventListener('click', muat);
  $('#muat-revisi').addEventListener('click', muat);
  $('#atur-simpan').addEventListener('click', async () => {
    atur.url = $('#atur-url').value.trim(); atur.pin = $('#atur-pin').value.trim();
    simpan('atur', { ...ambil('atur', {}), ...atur });
    $('#pesan-atur').textContent = 'Memuat…';
    try { await minta({ aksi: 'gudang' }); $('#pesan-atur').textContent = 'Tersambung.'; pindah('lapor'); muat(); } catch (e) { $('#pesan-atur').textContent = `Gagal: ${e.message}`; }
    tampilSinyal();
  });
  window.addEventListener('online', () => { kirimAntri().then(tampilRiwayat); });
  window.addEventListener('offline', tampilSinyal);
  window.addEventListener('beforeunload', (e) => { if (daftar.g.length || daftar.k.length || daftar.m.length || daftar.s.length || daftar.t.length || bacaTimbang().length) e.preventDefault(); });
  isiPilihan(); tampilRiwayat(); tampilRevisi(); tampilSinyal();
  if (atur.url) muat(); else pindah('atur');
}
mulai();
