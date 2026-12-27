// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { uraiDaftar } from "../ekstensi/parser.js";
import * as f from "./fixture.js";

const t = (teks) => Date.parse(`2026-12-${teks.replace(" ", "T")}:00+07:00`);
const TOKEN = `123456:${"a".repeat(35)}`;
const TELEGRAM = { token: TOKEN, chatId: "42", aktif: true, detail: false };
let simpanan, notif, badge, tab, permintaan, halaman, pendengar, terkirim, balasanTelegram, izin, bacaPantau, offscreen;

const acara = (nama) => ({ addListener: (fn) => { pendengar[nama] = fn; } });

// Memuat ulang modul = service worker dimatikan lalu hidup lagi; hanya storage yang tersisa.
async function hidupkan() {
  pendengar = {};
  vi.resetModules();
  await import("../ekstensi/background.js");
}
const detak = () => pendengar.alarm({ name: "detak" });
const pesan = (data) => new Promise((balas) => pendengar.pesan({ tujuan: "latar", ...data }, {}, balas));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: t("23 09:00") });
  simpanan = {}; notif = []; badge = ""; tab = []; permintaan = [];
  halaman = { utama: f.daftar({ id: 1 }, { id: 2 }), belum: f.kosong, disposisi: f.kosong };
  terkirim = []; izin = true; bacaPantau = 0; offscreen = false;
  balasanTelegram = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", async (u, opsi) => {
    if (String(u).startsWith("https://api.telegram.org/")) {
      const balasan = balasanTelegram();
      if (balasan.ok) terkirim.push(JSON.parse(opsi.body).text);
      return balasan;
    }
    permintaan.push({ url: String(u), metode: opsi.method });
    const isi = u.pathname === "/surat/surat/" ? halaman.utama : u.pathname.includes("/view/D") ? halaman.disposisi : halaman.belum;
    if (isi instanceof Error) throw isi;
    return typeof isi === "number" ? { status: isi, text: async () => "" } : { status: 200, text: async () => isi };
  });
  vi.stubGlobal("chrome", {
    storage: { local: {
      get: async (k) => ([k].flat().includes("pantau") && bacaPantau++, 0) || structuredClone(Object.fromEntries([k].flat().filter((x) => x in simpanan).map((x) => [x, simpanan[x]]))),
      set: async (o) => { Object.assign(simpanan, structuredClone(o)); },
      clear: async () => { simpanan = {}; },
    } },
    notifications: {
      create: async (id, o) => { notif.push({ id, ...o }); }, clear: async () => {}, getAll: async () => ({}), onClicked: acara("klik"),
    },
    alarms: { get: async () => ({}), create: async () => {}, onAlarm: acara("alarm") },
    action: { setBadgeText: async ({ text }) => { badge = text; }, setBadgeBackgroundColor: async () => {} },
    permissions: { contains: async () => izin, remove: async () => { izin = false; } },
    offscreen: {
      createDocument: async () => { if (offscreen) throw new Error("Only a single offscreen document may be created."); offscreen = true; },
      closeDocument: async () => { if (!offscreen) throw new Error("No current offscreen document."); offscreen = false; },
    },
    tabs: { create: async ({ url }) => { tab.push(url); } },
    runtime: {
      getURL: (x) => x, getContexts: async () => (offscreen ? [{}] : []),
      sendMessage: async ({ html, jenis }) => { if (!offscreen) throw new Error("Receiving end does not exist."); return uraiDaftar(html, jenis); },
      onInstalled: acara("pasang"), onStartup: acara("mulai"), onMessage: acara("pesan"),
    },
  });
  await hidupkan();
  await pendengar.pasang();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test("baseline lalu surat baru, tanpa notifikasi ganda setelah service worker restart", async () => {
  expect(notif.map((n) => n.id)).toEqual(["baseline"]);
  halaman.utama = f.daftar({ id: 3, klasifikasi: "Segera", tanggal: "09:10" }, { id: 1 }, { id: 2 });
  vi.setSystemTime(t("23 09:20"));
  await detak();
  expect(notif.at(-1)).toMatchObject({ id: "surat-3", requireInteraction: true });
  expect(badge).toBe("1");

  await hidupkan();
  await pendengar.mulai();
  vi.setSystemTime(t("23 09:40"));
  await detak();
  expect(notif).toHaveLength(2);
});

test("lebih dari 3 surat baru menjadi satu ringkasan", async () => {
  halaman.utama = f.daftar(...[3, 4, 5, 6].map((id) => ({ id })), { id: 1 }, { id: 2 });
  await pesan({ aksi: "cek" });
  expect(notif).toHaveLength(2);
  expect(notif[1].title).toBe("4 surat baru");
});

test("sesi habis memberi badge, klik membuka beranda login, lalu pulih", async () => {
  halaman.utama = f.sesiHabis;
  await pesan({ aksi: "cek" });
  await pesan({ aksi: "cek" });
  expect(notif.filter((n) => n.id === "masalah-sesi-habis")).toHaveLength(1);
  expect(badge).toBe("!");
  await pendengar.klik("masalah-sesi-habis");
  expect(tab).toEqual(["https://simaster.ugm.ac.id/"]);

  halaman.utama = f.daftar({ id: 3 }, { id: 1 }, { id: 2 });
  vi.setSystemTime(t("23 09:30"));
  await detak();
  expect(simpanan.pantau.keadaan).toBe("ok");
  expect(notif.at(-1).id).toBe("surat-3");
  await pendengar.klik("surat-3");
  expect(tab.at(-1)).toBe("https://simaster.ugm.ac.id/surat/surat/");
});

test("parser rusak dilaporkan dan tidak menghapus surat yang dikenal", async () => {
  halaman.utama = f.strukturBerubah;
  await pesan({ aksi: "cek" });
  expect(notif.at(-1).id).toBe("masalah-struktur-berubah");
  expect(Object.keys(simpanan.pantau.surat)).toEqual(["1", "2"]);
});

test("5xx dan jaringan putus dianggap error jaringan", async () => {
  halaman.utama = 503;
  await pesan({ aksi: "cek" });
  halaman.utama = new TypeError("Failed to fetch");
  await pesan({ aksi: "cek" });
  expect(simpanan.pantau).toMatchObject({ keadaan: "error-jaringan", gagal: 2 });
});

test("Belum Dibaca yang rusak dilaporkan, surat baru tetap masuk", async () => {
  Object.assign(halaman, { utama: f.daftar({ id: 3 }, { id: 1 }, { id: 2 }), belum: f.strukturBerubah });
  vi.setSystemTime(t("23 15:01"));
  await detak();
  expect(simpanan.pantau.keadaan).toBe("struktur-berubah");
  expect(notif.map((n) => n.id)).toEqual(expect.arrayContaining(["surat-3", "masalah-struktur-berubah"]));
});

test("pesan status dan pengaturan divalidasi", async () => {
  expect(await pesan({ aksi: "status", id: "999", status: "selesai" })).toHaveProperty("galat");
  expect(await pesan({ aksi: "simpanPengaturan", pengaturan: { interval: 1 } })).toHaveProperty("galat");
  expect(simpanan.pengaturan).toBeUndefined();
  await pesan({ aksi: "hapusSemua" });
  expect(simpanan).toEqual({});
});

test("hanya GET ke daftar, tidak pernah ke tautan surat", async () => {
  vi.setSystemTime(t("23 15:01"));
  halaman.disposisi = f.daftarDisposisi({ subjek: "A" });
  await detak();
  expect(permintaan.length).toBeGreaterThan(4);
  for (const p of permintaan) {
    expect(p.metode).toBe("GET");
    expect(p.url).toMatch(/^https:\/\/simaster\.ugm\.ac\.id\/surat\/surat\/(view\/[BD]TOKEN\w+\/\w+)?$/);
  }
});

// ---------- Telegram ----------

const gagalKirim = (status, isi = {}) => () => ({ ok: false, status, json: async () => isi });
const pasangTelegram = async (ubahan = {}) => {
  expect(await pesan({ aksi: "simpanTelegram", telegram: { ...TELEGRAM, ...ubahan } })).toEqual({});
  await detak(); // ringkasan harian pertama
  terkirim.length = 0;
};
const suratBaru = () => { halaman.utama = f.daftar({ id: 3, klasifikasi: "Segera", subjek: "RAHASIA" }, { id: 1 }, { id: 2 }); };

test("tanpa Telegram tidak ada pesan maupun antrean", async () => {
  suratBaru();
  await pesan({ aksi: "cek" });
  expect(terkirim).toEqual([]);
  expect(simpanan.antreanTelegram).toBeUndefined();
});

test("default hanya klasifikasi dan jumlah; subjek ikut jika diaktifkan", async () => {
  await pasangTelegram();
  suratBaru();
  await pesan({ aksi: "cek" });
  expect(terkirim).toEqual(["1 surat baru (1 Segera)"]);
  await pasangTelegram({ detail: true });
  halaman.utama = f.daftar({ id: 4, subjek: "Undangan" }, { id: 3 }, { id: 1 }, { id: 2 });
  await pesan({ aksi: "cek" });
  expect(terkirim).toEqual(["1 surat baru (1 Biasa)\n• Undangan (Pengirim Uji)"]);
});

test("pesan gagal diantre, bertahan setelah restart, lalu terkirim tepat sekali", async () => {
  await pasangTelegram();
  suratBaru();
  balasanTelegram = () => { throw new TypeError("Failed to fetch"); };
  await pesan({ aksi: "cek" });
  expect(simpanan.antreanTelegram).toHaveLength(1);
  expect(simpanan.statusTelegram.galat).toBe("Telegram tidak terjangkau.");

  balasanTelegram = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  await hidupkan();
  await detak();
  expect(terkirim).toEqual([]); // masih dalam backoff
  vi.setSystemTime(t("23 09:02"));
  await detak();
  await detak();
  expect(terkirim).toEqual(["1 surat baru (1 Segera)"]);
  expect(simpanan).toMatchObject({ antreanTelegram: [], statusTelegram: {} });
});

test("429 mematuhi retry_after, galat tidak memuat token", async () => {
  await pasangTelegram();
  suratBaru();
  balasanTelegram = gagalKirim(429, { parameters: { retry_after: 600 } });
  await pesan({ aksi: "cek" });
  expect(simpanan.statusTelegram.cobaLagi).toBe(t("23 09:10"));
  balasanTelegram = gagalKirim(401, { description: "Unauthorized" });
  const { galat } = await pesan({ aksi: "ujiTelegram", telegram: TELEGRAM });
  expect(galat).toBe("Token bot ditolak.");
  expect(JSON.stringify([galat, simpanan.pantau, simpanan.statusTelegram, simpanan.antreanTelegram])).not.toContain(TOKEN);
});

test.each([
  ["Forbidden: bot was blocked by the user", /^Bot diblokir\. /],
  ["Forbidden: bot can't initiate conversation with a user", /^Bot belum Anda mulai/],
  ["Forbidden: bot can't send messages to bots", /^Chat ID itu milik bot/],
  ["Forbidden: the bot can't send messages to the bot", /^Chat ID itu milik bot/],
  ["Forbidden: bot is not a member of the channel chat", /^Bot bukan anggota/],
  ["Forbidden: bot was kicked from the supergroup chat", /^Bot bukan anggota/],
  ["Forbidden: user is deactivated", /^Telegram menolak pengiriman ke chat ID ini \(403\)/],
  [undefined, /^Telegram menolak pengiriman ke chat ID ini \(403\)/],
])("403 menyebut alasannya: %s", async (description, harapan) => {
  balasanTelegram = gagalKirim(403, { description });
  expect((await pesan({ aksi: "ujiTelegram", telegram: TELEGRAM })).galat).toMatch(harapan);
});

test("chat ID yang sama dengan ID bot ditolak sebelum mengirim", async () => {
  const telegram = { ...TELEGRAM, chatId: TOKEN.split(":")[0] };
  expect((await pesan({ aksi: "ujiTelegram", telegram })).galat).toMatch(/^Chat ID itu milik bot/);
  expect((await pesan({ aksi: "simpanTelegram", telegram })).galat).toMatch(/^Chat ID itu milik bot/);
  expect(terkirim).toEqual([]);
  expect(simpanan.telegram).toBeUndefined();
});

test("ringkasan harian sekali sehari walaupun tanpa surat baru, jujur saat sesi habis", async () => {
  await pasangTelegram();
  halaman.utama = f.daftar({ id: 1, tanggal: "23 Des" }, { id: 2, tanggal: "23 Des" });
  simpanan.detakTerakhir = t("24 07:59");
  vi.setSystemTime(t("24 08:00"));
  await detak();
  await detak();
  expect(terkirim.filter((x) => x.startsWith("Pemantauan aktif, cek terakhir berhasil"))).toHaveLength(1);
  terkirim.length = 0;
  halaman.utama = f.sesiHabis;
  simpanan.detakTerakhir = t("25 07:59");
  vi.setSystemTime(t("25 08:00"));
  await detak();
  expect(terkirim[0]).toMatch(/^Sesi SIMASTER habis/);
  expect(terkirim[1]).toMatch(/^Pemantauan bermasalah: sesi SIMASTER habis/);
});

test("bangun dari sleep: langsung cek, coba ulang saat Wi-Fi belum siap, lalu sebut lama jeda", async () => {
  await pasangTelegram();
  suratBaru();
  const { utama } = halaman;
  halaman.utama = new TypeError("Failed to fetch");
  vi.setSystemTime(t("23 12:20"));
  await detak();
  expect(terkirim).toEqual([]);
  halaman.utama = utama;
  vi.setSystemTime(t("23 12:21"));
  await detak();
  expect(terkirim[0]).toBe("1 surat baru (1 Segera)");
  expect(terkirim[1]).toMatch(/^Pemantauan terhenti 3 jam 20 menit pada jam aktif .*\nCek susulan berhasil, 1 surat atau disposisi baru\.$/s);
  expect(simpanan.pantau).toMatchObject({ jeda: null, gagal: 0 });
});

test("menonaktifkan Telegram mengosongkan antrean dan mencabut izin", async () => {
  await pasangTelegram();
  balasanTelegram = gagalKirim(500);
  suratBaru();
  await pesan({ aksi: "cek" });
  await pesan({ aksi: "simpanTelegram", telegram: { ...TELEGRAM, aktif: false } });
  expect(simpanan.antreanTelegram).toEqual([]);
  expect(izin).toBe(false);
  expect(await pesan({ aksi: "simpanTelegram", telegram: { ...TELEGRAM, token: "salah" } })).toHaveProperty("galat");
});

test("disposisi baru diberitahukan sekali, dan kerusakannya tidak menahan surat baru", async () => {
  await pasangTelegram();
  halaman.disposisi = f.daftarDisposisi({ subjek: "Rapat", klasifikasi: "Segera" });
  await pesan({ aksi: "cek" });
  await hidupkan();
  await pesan({ aksi: "cek" });
  expect(notif.filter((n) => n.title === "Disposisi baru (Segera)")).toHaveLength(1);
  expect(terkirim).toEqual(["1 disposisi baru (1 Segera)"]);

  halaman.disposisi = f.strukturBerubah;
  suratBaru();
  await pesan({ aksi: "cek" });
  expect(notif.map((n) => n.id)).toEqual(expect.arrayContaining(["surat-3", "masalah-struktur-berubah"]));
  expect(simpanan.pantau.rincian).toMatch(/^Disposisi: /);
});

test("coba ulang setelah jeda benar-benar tiap detak, walaupun cek mulai sedikit setelah alarm", async () => {
  halaman.utama = new TypeError("Failed to fetch");
  vi.setSystemTime(t("23 12:20"));
  const asli = chrome.storage.local.get;
  // Membaca storage memakan waktu, jadi cek selalu mulai beberapa milidetik setelah alarm.
  chrome.storage.local.get = async (k) => { vi.setSystemTime(Date.now() + 5); return asli(k); };
  await detak();
  permintaan.length = 0;
  vi.setSystemTime(t("23 12:21"));
  await detak();
  expect(permintaan).toHaveLength(1);
});

test("menonaktifkan Telegram saat pesan sedang dikirim tidak meninggalkan galat", async () => {
  await pasangTelegram();
  suratBaru();
  let gagalkan;
  const terjeda = new Promise((_, tolak) => { gagalkan = tolak; });
  const mulaiKirim = new Promise((lanjut) => {
    balasanTelegram = () => { lanjut(); return { ok: false, status: 500, json: () => terjeda }; };
  });
  const cek = pesan({ aksi: "cek" });
  await mulaiKirim;
  await pesan({ aksi: "simpanTelegram", telegram: { ...TELEGRAM, aktif: false } });
  gagalkan(new Error("putus"));
  await cek;
  expect(simpanan.statusTelegram).toEqual({});
});

test("galat notifikasi tidak dihapus oleh acara yang hanya untuk Telegram", async () => {
  await pasangTelegram();
  simpanan.pantau.ringkasanTerakhir = "";
  chrome.notifications.create = async () => { throw new Error("ditolak"); };
  suratBaru();
  await pesan({ aksi: "cek" });
  expect(simpanan.pantau.galatNotifikasi).toBe("ditolak");
  await detak(); // mengirim ringkasan harian, tanpa notifikasi Chrome
  expect(terkirim.at(-1)).toMatch(/^Pemantauan aktif/);
  expect(simpanan.pantau.galatNotifikasi).toBe("ditolak");
});

test("detak tanpa pekerjaan hemat baca storage, dan dokumen offscreen ditutup setelah cek", async () => {
  await pasangTelegram();
  expect(offscreen).toBe(false);
  bacaPantau = 0;
  await detak();
  expect(bacaPantau).toBeLessThanOrEqual(3);
});
