import { daftarStatus, kelompokBaru, mendesak, sehat } from "./state.js";

const URL_SURAT = "https://simaster.ugm.ac.id/surat/surat/";
// Tanpa sesi, /surat/surat/ berakhir di halaman "not found", jadi login harus lewat beranda.
const URL_MASUK = "https://simaster.ugm.ac.id/";
const MAKS_TERPISAH = 3;
const MAKS_BARIS = 4;

const judulSurat = (s) => `${s.subjek || "(tanpa subjek)"}\n${s.pengirim || "(pengirim tidak terbaca)"}`;
// Chrome membatasi ID notifikasi 500 karakter, sedangkan ID disposisi memuat subjek.
const idNotif = (awalan, s) => `${awalan}-${s.id}`.slice(0, 500);
const label = (s) => (s.klasifikasi ? ` (${s.klasifikasi})` : "");
const ringkas = (surat) => {
  const sisa = surat.length - MAKS_BARIS;
  const baris = surat.slice(0, MAKS_BARIS).map((s) => `• ${s.subjek || "(tanpa subjek)"}${label(s)}`);
  return [...baris, ...(sisa > 0 ? [`dan ${sisa} lainnya`] : [])].join("\n");
};

const MASALAH = {
  "sesi-habis": ["Sesi SIMASTER habis, klik untuk login", "Pemantauan surat berhenti sampai Anda login lagi."],
  "error-jaringan": ["SIMASTER tidak terjangkau", "Beberapa kali cek berturut-turut gagal. Surat baru belum terpantau."],
  "struktur-berubah": ["Halaman SIMASTER tidak terbaca", "Surat baru tidak terpantau. Periksa SIMASTER secara manual."],
};

// ID notifikasi tetap per surat, jadi pengiriman ulang setelah service worker mati menimpa, bukan menggandakan.
export function susunNotifikasi(acara) {
  switch (acara.jenis) {
    case "baseline":
      return [{ id: "baseline", judul: "Pemantauan SIMASTER aktif",
        isi: `${Object.entries(acara.dicatat).map(([nama, n]) => `${n} ${nama}`).join(" dan ")} yang sudah ada dicatat. Yang berikutnya akan diberitahukan.` }];
    case "surat": {
      const semua = [...acara.baru, ...acara.aktivitas];
      if (semua.length > MAKS_TERPISAH) {
        const bagian = [...kelompokBaru(acara.baru).map(([nama, surat]) => `${surat.length} ${nama}`),
          acara.aktivitas.length && `${acara.aktivitas.length} surat dengan aktivitas baru`].filter(Boolean);
        const lagi = acara.mungkinAdaLagi ? "\nMungkin ada surat lain di halaman berikutnya." : "";
        return [{ id: idNotif("ringkasan", semua[0]), judul: bagian.join(", "), isi: ringkas(semua) + lagi, tahan: semua.some(mendesak) }];
      }
      return [
        ...acara.baru.map((s) => ({ id: idNotif("surat", s), judul: `${s.jenis === "disposisi" ? "Disposisi" : "Surat"} baru${label(s)}`, isi: judulSurat(s), tahan: mendesak(s) })),
        ...acara.aktivitas.map((s) => ({ id: idNotif("surat", s), judul: `Ada aktivitas baru${label(s)}`, isi: judulSurat(s), tahan: mendesak(s) })),
      ];
    }
    case "belum-dibaca":
      return [{ id: "belum-dibaca", isi: ringkas(acara.surat),
        judul: `${acara.surat.length}${acara.surat.length >= 15 ? "+" : ""} surat belum dibaca di SIMASTER` }];
    case "tindak-lanjut":
      return [{ id: "tindak-lanjut", judul: `${acara.surat.length} surat perlu ditinjau`, isi: ringkas(acara.surat), tahan: acara.surat.some(mendesak) }];
    case "tunda":
      return [{ id: idNotif("tunda", acara.surat[0]), judul: "Pengingat surat", isi: ringkas(acara.surat), tahan: true }];
    case "masalah": {
      const [judul, isi] = MASALAH[acara.keadaan];
      return [{ id: `masalah-${acara.keadaan}`, judul, isi: [isi, acara.rincian].filter(Boolean).join("\n"), tahan: true }];
    }
    default: // "jeda" dan "ringkasan" hanya untuk Telegram.
      return [];
  }
}

// Mengembalikan pesan galat agar kegagalan notifikasi tampil di popup, bukan hilang.
export async function kirimNotifikasi(acara) {
  let galat = "";
  for (const { id, judul, isi, tahan } of acara.flatMap(susunNotifikasi)) {
    try {
      await chrome.notifications.create(id, {
        type: "basic", iconUrl: chrome.runtime.getURL("ikon/128.png"), title: judul, message: isi, priority: 2, requireInteraction: !!tahan,
      });
    } catch (e) {
      galat = e.message;
    }
  }
  return galat;
}

export function tampilanBadge(state) {
  if (state.keadaan && !sehat(state.keadaan)) return { teks: "!", warna: "#b3261e" };
  const n = daftarStatus(state, "perlu").length;
  return { teks: n ? String(n) : "", warna: "#1a5fb4" };
}

export async function pasangBadge(state) {
  const { teks, warna } = tampilanBadge(state);
  await chrome.action.setBadgeBackgroundColor({ color: warna });
  await chrome.action.setBadgeText({ text: teks });
}

export async function bukaSimaster(keadaan) {
  const url = keadaan === "sesi-habis" ? URL_MASUK : URL_SURAT;
  // Di macOS Chrome bisa berjalan tanpa jendela, dan tabs.create gagal pada kondisi itu.
  await chrome.tabs.create({ url }).catch(() => chrome.windows.create({ url }));
}
