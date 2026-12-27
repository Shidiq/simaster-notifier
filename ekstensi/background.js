import { bukaSimaster, kirimNotifikasi, pasangBadge, susunNotifikasi } from "./notifier.js";
import {
  PENGATURAN_BAWAAN, catatJeda, hariAktif, ingatkan, jadwalBerikut, periksaPengaturan, perluCek, ringkasanHarian, sehat,
  slotJatuhTempo, stateAwal, terapkanHasil, ubahStatus,
} from "./state.js";
import { IZIN_TELEGRAM, buatAntrean, jedaUlang, kirimPesan, periksaTelegram, teksKirim } from "./telegram.js";

const ASAL = "https://simaster.ugm.ac.id";
const TITIK_MASUK = "/surat/surat/";
const BATAS_WAKTU_MS = 25_000;

// ---------- Penyimpanan ----------

const muat = async () => {
  const { pengaturan, pantau, telegram, antreanTelegram = [], statusTelegram = {} } = await chrome.storage.local.get(
    ["pengaturan", "pantau", "telegram", "antreanTelegram", "statusTelegram"]);
  return { p: { ...PENGATURAN_BAWAAN, ...pengaturan }, s: { ...stateAwal(), ...pantau }, telegram, antreanTelegram, statusTelegram };
};

let antrean = Promise.resolve();
const berurutan = (kerja) => {
  const hasil = antrean.then(kerja);
  antrean = hasil.catch(() => {});
  return hasil;
};

// Notifikasi dikirim sebelum state disimpan: jika service worker mati di antaranya, notifikasi terulang
// dengan ID yang sama (menimpa), bukan hilang. Pesan Telegram masuk antrean dalam satu tulisan dengan state,
// jadi satu kejadian tidak bisa mengantre dua kali. Beberapa fungsi berbagi satu baca dan satu tulis.
const ubah = (...daftarFungsi) => berurutan(async () => {
  const { p, s, telegram, antreanTelegram } = await muat();
  let state = s;
  const acara = [];
  for (const fungsi of daftarFungsi) {
    const hasil = fungsi(state, p, telegram);
    if (!hasil) continue;
    state = hasil.state;
    acara.push(...hasil.acara);
  }
  if (state === s) return { p, s };
  const notifikasi = acara.flatMap(susunNotifikasi);
  if (notifikasi.length) state.galatNotifikasi = await kirimNotifikasi(notifikasi);
  const pesan = telegram?.aktif ? buatAntrean(acara, Date.now()) : [];
  await chrome.storage.local.set({ pantau: state, ...(pesan.length && { antreanTelegram: [...antreanTelegram, ...pesan] }) });
  await pasangBadge(state);
  return { p, s: state };
});

// ---------- Antrean Telegram ----------

let sedangKirim = null;
const kirimAntrean = () => {
  sedangKirim ??= (async () => {
    for (;;) {
      const { telegram, antreanTelegram: [pesan], statusTelegram } = await muat();
      if (!pesan || !telegram?.aktif || Date.now() < (statusTelegram.cobaLagi || 0)) return;
      const { galat, tungguMs } = await kirimPesan(telegram, teksKirim(pesan, telegram.detail, Date.now()));
      await berurutan(async () => {
        const kini = await muat();
        if (!kini.telegram?.aktif) return;
        const gagal = (kini.statusTelegram.gagal || 0) + 1;
        await chrome.storage.local.set(galat
          ? { statusTelegram: { galat, gagal, cobaLagi: Date.now() + jedaUlang(gagal, tungguMs) } }
          : { statusTelegram: {}, antreanTelegram: kini.antreanTelegram.filter((x) => x.id !== pesan.id) });
      });
      if (galat) return;
    }
  })().finally(() => { sedangKirim = null; });
  return sedangKirim;
};

// ---------- Mengambil dan mengurai ----------

async function urai(html, jenis) {
  const ada = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (!ada.length) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html", reasons: ["DOM_PARSER"], justification: "Mengurai daftar surat SIMASTER.",
    });
  }
  const hasil = await chrome.runtime.sendMessage({ tujuan: "offscreen", html, jenis });
  if (!hasil) throw new Error("Pengurai tidak menjawab.");
  return hasil;
}

async function periksaDaftar(url, jenis = "surat") {
  const u = new URL(url, ASAL);
  if (u.origin !== ASAL || !u.pathname.startsWith(TITIK_MASUK)) {
    return { keadaan: "struktur-berubah", rincian: "Tautan daftar mengarah ke luar persuratan.", surat: [] };
  }
  let html;
  try {
    const r = await fetch(u, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: { "X-Requested-With": "XMLHttpRequest" },
      signal: AbortSignal.timeout(BATAS_WAKTU_MS),
    });
    if (r.status >= 500 || r.status === 429) return { keadaan: "error-jaringan", rincian: `Server membalas ${r.status}.`, surat: [] };
    html = await r.text();
  } catch (e) {
    return { keadaan: "error-jaringan", rincian: e.name === "TimeoutError" ? "Waktu tunggu habis." : "Permintaan gagal.", surat: [] };
  }
  return urai(html, jenis);
}

async function kumpulkan(slot) {
  const utama = await periksaDaftar(TITIK_MASUK);
  if (!sehat(utama.keadaan)) return { ...utama, surat: null };
  const hasil = { keadaan: utama.keadaan, rincian: "", surat: utama.surat, disposisi: null, belumDibaca: null, slot };
  const lanjutan = [["disposisi", "Disposisi", "disposisi"], ...(slot ? [["belumDibaca", "Belum Dibaca", "surat"]] : [])];
  for (const [kunci, nama, jenis] of lanjutan) {
    const tautan = utama.tautan[kunci];
    const h = tautan ? await periksaDaftar(tautan, jenis) : { keadaan: "struktur-berubah", rincian: "Menu tidak ditemukan." };
    if (sehat(h.keadaan)) hasil[kunci] = h.surat;
    else if (sehat(hasil.keadaan)) Object.assign(hasil, { keadaan: h.keadaan, rincian: `${nama}: ${h.rincian}` });
  }
  return hasil;
}

let sedangCek = null;
const cek = () => {
  sedangCek ??= (async () => {
    const mulai = Date.now();
    let slot = null;
    // Jadwal dimajukan lebih dulu supaya cek yang mati di tengah jalan tidak diulang setiap menit.
    await berurutan(async () => {
      const { p, s } = await muat();
      slot = slotJatuhTempo(s, p, mulai);
      await chrome.storage.local.set({ pantau: { ...s, cekBerikut: jadwalBerikut(p, s.gagal, mulai, 0) } });
    });
    const hasil = await kumpulkan(slot).catch((e) => ({
      keadaan: "struktur-berubah", rincian: `Kesalahan internal: ${e.message}`, surat: null,
    }));
    // Dokumen pengurai memakan memori satu proses; ditutup di sela cek. Gagal berarti memang tidak pernah dibuka.
    await chrome.offscreen.closeDocument().catch(() => {});
    await ubah((s, p) => terapkanHasil(s, p, hasil, mulai));
  })().finally(() => { sedangCek = null; });
  return sedangCek;
};

// ---------- Jadwal ----------

const ALARM = "detak";

// Satu alarm per menit; semua keputusan jatuh tempo dibaca dari storage, jadi tahan restart dan sleep.
async function detak(paksaCek = false) {
  const now = Date.now();
  const { detakTerakhir } = await chrome.storage.local.get("detakTerakhir");
  const { p, s } = await ubah((state, pengaturan) => catatJeda(state, pengaturan, detakTerakhir, now));
  await chrome.storage.local.set({ detakTerakhir: now });

  if (sedangCek || (paksaCek && hariAktif(p, now)) || perluCek(s, p, now)) await cek();
  await ubah(
    (state, pengaturan) => ingatkan(state, pengaturan, Date.now()),
    (state, pengaturan, telegram) => telegram?.aktif && ringkasanHarian(state, pengaturan, Date.now()),
  );
  await kirimAntrean();
}

async function pastikanAlarm() {
  if (!(await chrome.alarms.get(ALARM))) await chrome.alarms.create(ALARM, { periodInMinutes: 1 });
}

const mulaiChrome = async () => {
  await pastikanAlarm();
  await pasangBadge((await muat()).s);
  await detak(true);
};

chrome.runtime.onInstalled.addListener(mulaiChrome);
chrome.runtime.onStartup.addListener(mulaiChrome);
chrome.alarms.onAlarm.addListener((a) => (a.name === ALARM ? detak() : undefined));
pastikanAlarm();

chrome.notifications.onClicked.addListener(async (id) => {
  chrome.notifications.clear(id);
  await bukaSimaster((await muat()).s.keadaan);
});

// ---------- Pesan dari popup dan options ----------

const AKSI = {
  cek: async () => { await cek(); await kirimAntrean(); },
  buka: async () => bukaSimaster((await muat()).s.keadaan),
  status: ({ id, status, ingatkan: waktu }) => ubah((s) => ubahStatus(s, id, status, waktu, Date.now())),
  simpanPengaturan: ({ pengaturan }) => berurutan(async () => {
    const galat = periksaPengaturan(pengaturan);
    if (galat) throw new Error(galat);
    const { s } = await muat();
    await chrome.storage.local.set({ pengaturan, pantau: { ...s, cekBerikut: 0 } });
  }),
  simpanTelegram: async ({ telegram }) => {
    const galat = telegram.aktif && periksaTelegram(telegram);
    if (galat) throw new Error(galat);
    await berurutan(() => chrome.storage.local.set({ telegram, statusTelegram: {}, ...(!telegram.aktif && { antreanTelegram: [] }) }));
    if (!telegram.aktif) await chrome.permissions.remove(IZIN_TELEGRAM);
  },
  ujiTelegram: async ({ telegram }) => {
    const galat = periksaTelegram(telegram) || (await kirimPesan(telegram, "Pesan uji dari SIMASTER Notifier. Telegram tersambung.")).galat;
    if (galat) throw new Error(galat);
  },
  hapusSemua: () => berurutan(async () => {
    await chrome.storage.local.clear();
    for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
    await pasangBadge(stateAwal());
    await chrome.permissions.remove(IZIN_TELEGRAM);
  }),
};

chrome.runtime.onMessage.addListener((pesan, _pengirim, balas) => {
  if (pesan.tujuan !== "latar" || !Object.hasOwn(AKSI, pesan.aksi)) return;
  Promise.resolve(AKSI[pesan.aksi](pesan)).then(() => balas({}), (e) => balas({ galat: e.message }));
  return true;
});
