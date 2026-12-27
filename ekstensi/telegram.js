import { kelompokBaru, sehat, teksWaktu } from "./state.js";

const API = "https://api.telegram.org";
export const IZIN_TELEGRAM = { origins: [`${API}/*`] };
const MENIT = 60_000;
const BACKOFF_MAKS_MENIT = 60;
const MAKS_RINCIAN = 20;
const MAKS_KARAKTER = 4000;
const TERTUNDA_MENIT = 10;

const NAMA_KEADAAN = {
  "sesi-habis": "sesi SIMASTER habis, perlu login ulang",
  "error-jaringan": "SIMASTER tidak terjangkau",
  "struktur-berubah": "halaman SIMASTER tidak terbaca",
};
const sebutKeadaan = (k) => NAMA_KEADAAN[k] || "belum pernah berhasil dicek";

const hitungKlasifikasi = (surat) => {
  const hitung = {};
  for (const s of surat) hitung[s.klasifikasi || "tanpa klasifikasi"] = (hitung[s.klasifikasi || "tanpa klasifikasi"] || 0) + 1;
  return Object.entries(hitung).map(([k, n]) => `${n} ${k}`).join(", ");
};
const rincian = (surat) => {
  const baris = surat.slice(0, MAKS_RINCIAN).map((s) => `• ${s.subjek || "(tanpa subjek)"} (${s.pengirim || "pengirim tidak terbaca"})`);
  return [...baris, ...(surat.length > MAKS_RINCIAN ? [`dan ${surat.length - MAKS_RINCIAN} lainnya`] : [])].join("\n");
};
const durasi = (menit) => [Math.floor(menit / 60) && `${Math.floor(menit / 60)} jam`, menit % 60 && `${menit % 60} menit`].filter(Boolean).join(" ");

const denganRincian = (ringkas, surat) => ({ ringkas, lengkap: `${ringkas}\n${rincian(surat)}` });
const polos = (teks) => ({ ringkas: teks, lengkap: teks });

// "ringkas" hanya berisi klasifikasi dan jumlah; "lengkap" memuat subjek dan pengirim. Pilihannya diputuskan saat mengirim.
export function susunPesan(acara) {
  switch (acara.jenis) {
    case "surat": {
      const bagian = [
        ...kelompokBaru(acara.baru).map(([nama, surat]) => `${surat.length} ${nama} (${hitungKlasifikasi(surat)})`),
        acara.aktivitas.length && `${acara.aktivitas.length} surat dengan aktivitas baru (${hitungKlasifikasi(acara.aktivitas)})`,
        acara.mungkinAdaLagi && "Mungkin ada surat lain di halaman berikutnya",
      ].filter(Boolean);
      return denganRincian(bagian.join("\n"), [...acara.baru, ...acara.aktivitas]);
    }
    case "tindak-lanjut":
      return denganRincian(`${acara.surat.length} surat perlu ditinjau (${hitungKlasifikasi(acara.surat)})`, acara.surat);
    case "tunda":
      return denganRincian(`Pengingat: ${acara.surat.length} surat (${hitungKlasifikasi(acara.surat)})`, acara.surat);
    case "masalah":
      if (acara.keadaan === "sesi-habis") return polos("Sesi SIMASTER habis. Pemantauan berhenti sampai Anda login di Chrome.");
      if (acara.keadaan === "struktur-berubah") return polos("Halaman SIMASTER tidak terbaca. Surat baru tidak terpantau, periksa secara manual.");
      return null;
    case "jeda": {
      const hasil = sehat(acara.keadaan) ? `Cek susulan berhasil, ${acara.baru} surat atau disposisi baru.` : `Cek susulan gagal: ${sebutKeadaan(acara.keadaan)}.`;
      return polos(`Pemantauan terhenti ${durasi(acara.menit)} pada jam aktif (${teksWaktu(acara.mulai)} sampai ${teksWaktu(acara.selesai)}).\n${hasil}`);
    }
    case "ringkasan": {
      const sukses = acara.suksesTerakhir ? `cek terakhir berhasil ${teksWaktu(acara.suksesTerakhir)}` : "belum ada cek yang berhasil";
      const awal = sehat(acara.keadaan) ? "Pemantauan aktif" : `Pemantauan bermasalah: ${sebutKeadaan(acara.keadaan)}`;
      return polos(`${awal}, ${sukses}.\n${acara.perlu} surat perlu ditinjau.`);
    }
    default:
      return null;
  }
}

export const buatAntrean = (acara, now) => acara.map(susunPesan).filter(Boolean)
  .map((pesan) => ({ id: crypto.randomUUID(), dibuat: now, ...pesan }));

export function teksKirim(pesan, detail, now) {
  const tertunda = now - pesan.dibuat > TERTUNDA_MENIT * MENIT ? `[Tertunda, dibuat ${teksWaktu(pesan.dibuat)}]\n` : "";
  return (tertunda + (detail ? pesan.lengkap : pesan.ringkas)).slice(0, MAKS_KARAKTER).toWellFormed(); // emoji yang terpotong membuat Telegram menolak pesan
}

const CHAT_ID_BOT = "Chat ID itu milik bot, bukan milik Anda. Ambil chat ID Anda dari getUpdates.";
const ALASAN_403 = [
  [/blocked by the user/i, "Bot diblokir. Buka bot di Telegram, klik Unblock, lalu kirim /start."],
  [/initiate conversation/i, "Bot belum Anda mulai. Kirim /start ke bot dulu."],
  [/messages to (the )?bot/i, CHAT_ID_BOT],
  [/not a member|kicked/i, "Bot bukan anggota grup atau channel itu. Tambahkan bot dulu."],
];

export function periksaTelegram({ token, chatId }) {
  if (!/^\d+:[\w-]{30,}$/.test(token)) return "Format token bot tidak sesuai.";
  if (!/^(-?\d+|@\w+)$/.test(chatId)) return "Chat ID harus berupa angka atau @namachannel.";
  if (token.split(":")[0] === chatId) return CHAT_ID_BOT;
  return "";
}

export const jedaUlang = (gagal, tungguMs = 0) => Math.max(tungguMs, Math.min(2 ** (gagal - 1), BACKOFF_MAKS_MENIT) * MENIT);

// Token hanya ada di URL permintaan ini. Pesan galat sengaja disusun sendiri supaya token tidak pernah ikut.
export async function kirimPesan({ token, chatId }, teks) {
  if (!(await chrome.permissions.contains(IZIN_TELEGRAM))) return { galat: "Izin akses Telegram belum diberikan." };
  try {
    const r = await fetch(`${API}/bot${token}/sendMessage`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: teks }),
      signal: AbortSignal.timeout(20_000),
    });
    const isi = await r.json().catch(() => ({}));
    if (r.ok && isi.ok) return {};
    if (r.status === 401 || r.status === 404) return { galat: "Token bot ditolak." };
    if (r.status === 403) {
      const alasan = ALASAN_403.find(([pola]) => pola.test(isi.description));
      return { galat: alasan?.[1] || "Telegram menolak pengiriman ke chat ID ini (403). Periksa chat ID dan pastikan bot tidak diblokir." };
    }
    if (/chat not found/i.test(isi.description)) return { galat: "Chat ID tidak ditemukan. Kirim /start ke bot dulu." };
    return { galat: `Telegram membalas ${r.status}.`, tungguMs: (isi.parameters?.retry_after || 0) * 1000 };
  } catch {
    return { galat: "Telegram tidak terjangkau." };
  }
}
