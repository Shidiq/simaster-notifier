import { PENGATURAN_BAWAAN } from "./state.js";
import { IZIN_TELEGRAM } from "./telegram.js";

const formulir = document.querySelector("#formulir");
const isian = formulir.elements;
const formulirTelegram = document.querySelector("#telegram");
const isianTelegram = formulirTelegram.elements;

async function tampilkan() {
  const { pengaturan, telegram } = await chrome.storage.local.get(["pengaturan", "telegram"]);
  const p = { ...PENGATURAN_BAWAAN, ...pengaturan };
  isian.interval.value = p.interval;
  isian.jamMulai.value = p.jamMulai;
  isian.jamSelesai.value = p.jamSelesai;
  isian.pengingat1.value = p.jamPengingat[0];
  isian.pengingat2.value = p.jamPengingat[1] || "";
  isian.hariKerjaSaja.checked = p.hariKerjaSaja;
  isianTelegram.token.value = telegram?.token || "";
  isianTelegram.chatId.value = telegram?.chatId || "";
  isianTelegram.aktif.checked = !!telegram?.aktif;
  isianTelegram.detail.checked = !!telegram?.detail;
}

function tulis(tempat, teks, bahaya = false) {
  const status = document.querySelector(tempat);
  status.classList.toggle("bahaya", bahaya);
  status.textContent = teks;
}

async function minta(tempat, aksi, data, berhasil) {
  const { galat } = await chrome.runtime.sendMessage({ tujuan: "latar", aksi, ...data });
  tulis(tempat, galat || berhasil, !!galat);
}

formulir.addEventListener("submit", (e) => {
  e.preventDefault();
  minta("#status", "simpanPengaturan", { pengaturan: {
    interval: isian.interval.valueAsNumber,
    jamMulai: isian.jamMulai.value,
    jamSelesai: isian.jamSelesai.value,
    jamPengingat: [...new Set([isian.pengingat1.value, isian.pengingat2.value].filter(Boolean))].sort(),
    hariKerjaSaja: isian.hariKerjaSaja.checked,
  } }, "Tersimpan");
});

const bacaTelegram = () => ({
  token: isianTelegram.token.value.trim(),
  chatId: isianTelegram.chatId.value.trim(),
  aktif: isianTelegram.aktif.checked,
  detail: isianTelegram.detail.checked,
});

// permissions.request harus menjadi hal pertama setelah klik, sebelum await lain.
async function denganIzin(kerja) {
  if (await chrome.permissions.request(IZIN_TELEGRAM)) await kerja();
  else tulis("#status-telegram", "Izin akses Telegram ditolak, jadi pesan tidak bisa dikirim.", true);
}

formulirTelegram.addEventListener("submit", (e) => {
  e.preventDefault();
  const telegram = bacaTelegram();
  const simpan = () => minta("#status-telegram", "simpanTelegram", { telegram }, telegram.aktif ? "Tersimpan, Telegram aktif" : "Tersimpan, Telegram tidak aktif");
  if (telegram.aktif) denganIzin(simpan);
  else simpan();
});

document.querySelector("#uji").addEventListener("click", () => {
  const telegram = bacaTelegram();
  tulis("#status-telegram", "Mengirim…");
  denganIzin(() => minta("#status-telegram", "ujiTelegram", { telegram }, "Pesan uji terkirim"));
});

document.querySelector("#hapus").addEventListener("click", async () => {
  if (!confirm("Hapus semua data? Daftar tindak lanjut hilang dan tidak bisa dikembalikan. Surat yang ada nanti dicatat ulang sebagai surat lama.")) return;
  await minta("#status-hapus", "hapusSemua", {}, "Semua data dihapus");
  await tampilkan();
});

tampilkan();
