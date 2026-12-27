import { besokJam8, daftarStatus, sehat, stateAwal, teksWaktu as waktu } from "./state.js";

const $ = (s) => document.querySelector(s);
const KEADAAN = {
  ok: "Pemantauan berjalan",
  kosong: "Pemantauan berjalan, kotak surat kosong",
  "sesi-habis": "Sesi SIMASTER habis. Buka SIMASTER lalu login.",
  "error-jaringan": "SIMASTER tidak terjangkau",
  "struktur-berubah": "Halaman SIMASTER tidak terbaca. Periksa surat secara manual.",
};

const elemen = (tag, atribut = {}, ...anak) => {
  const e = Object.assign(document.createElement(tag), atribut);
  e.append(...anak);
  return e;
};

async function minta(aksi, data = {}) {
  const { galat } = await chrome.runtime.sendMessage({ tujuan: "latar", aksi, ...data });
  if (galat) $("#galat").textContent = galat;
  else await gambar(); // mengembalikan galat yang tersimpan, bukan mengosongkannya
}

function pilihanTunda(s) {
  const atur = (ingatkan) => minta("status", { id: s.id, status: "tunda", ingatkan });
  const pilih = elemen("select", { ariaLabel: `Ingatkan nanti: ${s.subjek}` },
    new Option("Ingatkan nanti…", ""), new Option("3 jam lagi", "3jam"),
    new Option("Besok 08.00", "besok"), new Option("Pilih tanggal…", "tanggal"));
  const input = elemen("input", { type: "datetime-local", hidden: true, ariaLabel: "Tanggal pengingat (WIB)" });
  const simpan = elemen("button", { textContent: "Simpan", hidden: true });
  pilih.addEventListener("change", () => {
    input.hidden = simpan.hidden = pilih.value !== "tanggal";
    if (pilih.value === "3jam") atur(Date.now() + 3 * 3_600_000);
    if (pilih.value === "besok") atur(besokJam8(Date.now()));
  });
  simpan.addEventListener("click", () => {
    if (input.value) atur(Date.parse(`${input.value}:00+07:00`));
    else input.focus();
  });
  return [pilih, input, simpan];
}

function barisSurat(s) {
  const tombol = (teks, status) => {
    const b = elemen("button", { textContent: teks, ariaLabel: `${teks}: ${s.subjek}` });
    b.addEventListener("click", () => minta("status", { id: s.id, status }));
    return b;
  };
  const tanggal = s.waktu?.includes(":") ? waktu(Date.parse(`${s.waktu.replace(" ", "T")}:00+07:00`)) : s.tanggal;
  const meta = [s.jenis === "disposisi" && "Disposisi", s.pengirim, s.klasifikasi, s.jenis === "disposisi" ? `terdeteksi ${tanggal}` : tanggal].filter(Boolean).join(", ");
  return elemen("li", {},
    elemen("p", { className: "subjek", textContent: s.subjek || "(tanpa subjek)" }),
    elemen("p", { className: "redup", textContent: meta }),
    ...(s.ingatkan ? [elemen("p", { textContent: `Diingatkan ${waktu(s.ingatkan)}` })] : []),
    elemen("div", { className: "aksi" }, tombol("Selesai", "selesai"), tombol("Abaikan", "abaikan"), ...pilihanTunda(s)));
}

const tergambar = {};
function isiBagian(id, judul, surat) {
  // Menggambar ulang membuang tanggal pengingat yang sedang diisi, jadi hanya dilakukan jika isinya berubah.
  const isi = JSON.stringify(surat);
  if (tergambar[id] === isi) return;
  tergambar[id] = isi;
  $(id).hidden = !surat.length;
  $(`${id} h2`).textContent = `${judul} (${surat.length})`;
  $(`${id} ul`).replaceChildren(...surat.map(barisSurat));
}

async function gambar() {
  const { pantau, antreanTelegram = [], statusTelegram } = await chrome.storage.local.get(["pantau", "antreanTelegram", "statusTelegram"]);
  const s = { ...stateAwal(), ...pantau };
  $("#keadaan").textContent = KEADAAN[s.keadaan] || "Belum pernah dicek";
  $("#keadaan").classList.toggle("bahaya", !!s.keadaan && !sehat(s.keadaan));
  $("#rincian").textContent = s.rincian;
  $("#sukses").textContent = s.suksesTerakhir ? `Cek terakhir berhasil: ${waktu(s.suksesTerakhir)}` : "Belum ada cek yang berhasil.";
  $("#galat").textContent = [
    s.galatNotifikasi && `Notifikasi gagal dikirim: ${s.galatNotifikasi}`,
    statusTelegram?.galat && `Telegram gagal: ${statusTelegram.galat} ${antreanTelegram.length} pesan menunggu.`,
  ].filter(Boolean).join(" ");
  const perlu = daftarStatus(s, "perlu").sort((a, b) => b.sejak - a.sejak);
  const tunda = daftarStatus(s, "tunda").sort((a, b) => a.ingatkan - b.ingatkan);
  $("#kosong").hidden = perlu.length + tunda.length > 0;
  isiBagian("#bagian-perlu", "Perlu ditinjau", perlu);
  isiBagian("#bagian-tunda", "Diingatkan nanti", tunda);
}

$("#cek").addEventListener("click", async ({ target }) => {
  target.disabled = true;
  target.textContent = "Memeriksa…";
  await minta("cek").catch((e) => { $("#galat").textContent = e.message; });
  target.disabled = false;
  target.textContent = "Cek sekarang";
});
$("#buka").addEventListener("click", () => minta("buka"));
$("#pengaturan").addEventListener("click", () => chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener((ubahan) => {
  if (ubahan.pantau || ubahan.statusTelegram || ubahan.antreanTelegram) gambar();
});
gambar();
