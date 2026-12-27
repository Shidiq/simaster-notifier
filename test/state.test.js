import { expect, test } from "vitest";
import {
  PENGATURAN_BAWAAN as P, bandingkanDisposisi, besokJam8, catatJeda, ingatkan, jadwalBerikut, periksaPengaturan, perluCek,
  slotJatuhTempo, stateAwal, terapkanHasil, ubahStatus, waktuSurat, wib,
} from "../ekstensi/state.js";

const t = (teks) => Date.parse(`${teks.replace(" ", "T")}:00+07:00`);
const surat = (id, tanggal = "08:26") => ({ id: String(id), pengirim: "A", subjek: `S${id}`, klasifikasi: "Biasa", tanggal });
const ok = (...s) => ({ keadaan: "ok", surat: s, belumDibaca: null, slot: null });
const RABU = "2026-12-23";
const dasar = () => terapkanHasil(stateAwal(), P, ok(surat(1), surat(2)), t(`${RABU} 09:00`), 0).state;

test("waktuSurat", () => {
  const now = t(`${RABU} 09:00`);
  expect(waktuSurat("8:26", now)).toBe("2026-12-23 08:26");
  expect(waktuSurat("21 Des", now)).toBe("2026-12-21");
  expect(waktuSurat("5 Agt", now)).toBe("2026-08-05");
  expect(waktuSurat("31 Des", t("2027-01-01 09:00"))).toBe("2026-12-31");
  expect(waktuSurat("21 Des 2025", now)).toBe("2025-12-21");
  expect(waktuSurat("21/12/2025", now)).toBeNull();
});

test("wib tidak bergantung zona waktu sistem", () => {
  expect(wib(Date.parse("2026-12-22T23:30:00Z"))).toEqual({ tanggal: RABU, jam: "06:30", hari: 3 });
  expect(besokJam8(t(`${RABU} 23:30`))).toBe(t("2026-12-24 08:00"));
});

test("run pertama hanya baseline", () => {
  const { state, acara } = terapkanHasil(stateAwal(), P, ok(surat(1), surat(2)), t(`${RABU} 09:00`));
  expect(acara).toEqual([{ jenis: "baseline", dicatat: { surat: 2 } }]);
  expect(Object.values(state.surat).map((s) => s.status)).toEqual(["dikenal", "dikenal"]);
});

test("baseline kosong tetap baseline", () => {
  const s = terapkanHasil(stateAwal(), P, { ...ok(), keadaan: "kosong" }, t(`${RABU} 09:00`)).state;
  expect(terapkanHasil(s, P, ok(surat(1)), t(`${RABU} 09:15`)).acara[0].baru).toHaveLength(1);
});

test("surat baru dikenali walaupun ID-nya lebih kecil, dan hanya sekali", () => {
  const satu = terapkanHasil({ ...dasar() }, P, ok(surat(0, "09:05"), surat(1), surat(2)), t(`${RABU} 09:15`));
  expect(satu.acara[0].baru.map((s) => s.id)).toEqual(["0"]);
  expect(satu.state.surat[0].status).toBe("perlu");
  expect(terapkanHasil(satu.state, P, ok(surat(0, "09:05"), surat(1), surat(2)), t(`${RABU} 09:30`)).acara).toEqual([]);
});

test("15 baris baru semuanya memberi tanda halaman berikutnya", () => {
  const banyak = Array.from({ length: 15 }, (_, i) => surat(100 + i));
  expect(terapkanHasil(dasar(), P, ok(...banyak), t(`${RABU} 09:15`)).acara[0].mungkinAdaLagi).toBe(true);
});

test("tanggal lebih baru membuka lagi surat selesai; ganti hari tidak", () => {
  const s = ubahStatus(dasar(), "1", "selesai", null, t(`${RABU} 09:01`)).state;
  expect(terapkanHasil(s, P, ok(surat(1, "23 Des"), surat(2, "23 Des")), t("2026-12-24 09:00")).acara).toEqual([]);
  const h = terapkanHasil(s, P, ok(surat(1, "10:12"), surat(2, "23 Des")), t("2026-12-24 10:15"));
  expect(h.acara[0].aktivitas.map((x) => x.id)).toEqual(["1"]);
  expect(h.state.surat[1].status).toBe("perlu");
});

test("pengingat harian muncul tiap hari sampai status diubah, tanpa melihat status baca", () => {
  let s = terapkanHasil(dasar(), P, ok(surat(3)), t(`${RABU} 09:15`)).state;
  s = ingatkan(s, P, t(`${RABU} 09:16`)).state;
  for (const hari of ["2026-12-24", "2026-12-25"]) {
    expect(ingatkan(s, P, t(`${hari} 07:59`))).toBeNull();
    // Belum Dibaca kosong: suratnya sudah dibuka di SIMASTER.
    s = terapkanHasil(s, P, { ...ok(surat(3, "23 Des")), belumDibaca: [], slot: `${hari} 08:00` }, t(`${hari} 08:00`)).state;
    const h = ingatkan(s, P, t(`${hari} 08:00`));
    expect(h.acara[0]).toMatchObject({ jenis: "tindak-lanjut", surat: [{ id: "3" }] });
    s = h.state;
    expect(ingatkan(s, P, t(`${hari} 15:00`))).toBeNull();
  }
  s = ubahStatus(s, "3", "selesai", null, t("2026-12-25 16:00")).state;
  expect(ingatkan(s, P, t("2026-12-26 08:00")).acara).toEqual([]);
});

test("tunda mengingatkan tepat waktu lalu kembali perlu ditinjau", () => {
  const now = t(`${RABU} 20:00`);
  let s = terapkanHasil(dasar(), P, ok(surat(3)), t(`${RABU} 09:15`)).state;
  s = ingatkan(s, P, t(`${RABU} 09:16`)).state;
  s = ubahStatus(s, "3", "tunda", now + 3 * 3_600_000, now).state;
  expect(ingatkan(s, P, t(`${RABU} 22:59`))).toBeNull();
  const h = ingatkan(s, P, t(`${RABU} 23:00`));
  expect(h.acara[0].jenis).toBe("tunda");
  expect(h.state.surat[3]).toMatchObject({ status: "perlu", ingatkan: null });
  expect(() => ubahStatus(s, "3", "tunda", NaN, now)).toThrow();
  expect(() => ubahStatus(s, "3", "tunda", now - 1, now)).toThrow();
});

test("sesi habis dilaporkan sekali per 4 jam, lalu pulih", () => {
  const habis = { keadaan: "sesi-habis", surat: null };
  let h = terapkanHasil(dasar(), P, habis, t(`${RABU} 10:00`));
  expect(h.acara).toMatchObject([{ jenis: "masalah", keadaan: "sesi-habis" }]);
  h = terapkanHasil(h.state, P, habis, t(`${RABU} 13:59`));
  expect(h.acara).toEqual([]);
  h = terapkanHasil(h.state, P, habis, t(`${RABU} 14:00`));
  expect(h.acara).toHaveLength(1);
  h = terapkanHasil(h.state, P, ok(surat(9), surat(1), surat(2)), t(`${RABU} 14:15`));
  expect(h.state.keadaan).toBe("ok");
  expect(h.acara[0].baru.map((s) => s.id)).toEqual(["9"]);
});

test("error jaringan memakai backoff dan dilaporkan setelah 4 kegagalan", () => {
  let h = { state: dasar() };
  const jeda = [];
  const acara = [];
  let now = t(`${RABU} 10:00`);
  for (let i = 0; i < 5; i++) {
    h = terapkanHasil(h.state, P, { keadaan: "error-jaringan", surat: null }, now, 0);
    jeda.push((h.state.cekBerikut - now) / 60_000);
    acara.push(h.acara.length);
    now = h.state.cekBerikut;
  }
  expect(jeda).toEqual([15, 30, 60, 120, 120]);
  expect(acara).toEqual([0, 0, 0, 1, 0]);
});

test("jitter tidak pernah di bawah interval", () => {
  expect(jadwalBerikut({ ...P, interval: 10 }, 0, 0, 0)).toBe(600_000);
  expect(jadwalBerikut({ ...P, interval: 10 }, 0, 0, 1)).toBe(720_000);
});

test("perluCek: jam aktif, hari kerja, dan jadwal janggal", () => {
  const s = { ...stateAwal(), keadaan: "ok", slotTerakhir: "9999" };
  expect(perluCek(s, P, t(`${RABU} 05:59`))).toBe(false);
  expect(perluCek(s, P, t(`${RABU} 06:00`))).toBe(true);
  expect(perluCek(s, P, t(`${RABU} 21:01`))).toBe(false);
  expect(perluCek(s, { ...P, hariKerjaSaja: true }, t("2026-12-26 10:00"))).toBe(false);
  const now = t(`${RABU} 10:00`);
  expect(perluCek({ ...s, cekBerikut: now + 60_000 }, P, now)).toBe(false);
  expect(perluCek({ ...s, cekBerikut: now + 90 * 86_400_000 }, P, now)).toBe(true);
});

test("slot pengingat hanya dianggap selesai bila Belum Dibaca terbaca", () => {
  let s = dasar();
  const now = t(`${RABU} 10:00`);
  const slot = slotJatuhTempo(s, P, now);
  expect(slot).toBe(`${RABU} 08:00`);
  s = terapkanHasil(s, P, { keadaan: "struktur-berubah", surat: [surat(1)], belumDibaca: null, slot }, now).state;
  expect(slotJatuhTempo(s, P, now)).toBe(slot);
  const h = terapkanHasil(s, P, { ...ok(surat(1)), belumDibaca: [surat(1)], slot }, now);
  expect(h.acara).toMatchObject([{ jenis: "belum-dibaca" }]);
  expect(slotJatuhTempo(h.state, P, now)).toBeNull();
  expect(slotJatuhTempo(h.state, P, t(`${RABU} 15:00`))).toBe(`${RABU} 15:00`);
});

test("periksaPengaturan", () => {
  expect(periksaPengaturan(P)).toBe("");
  for (const salah of [{ interval: 9 }, { interval: NaN }, { jamMulai: "22:00" }, { jamPengingat: [] }, { jamPengingat: ["05:00"] }]) {
    expect(periksaPengaturan({ ...P, ...salah })).not.toBe("");
  }
});

test("jeda malam di luar jam aktif tidak dianggap pemantauan terhenti", () => {
  expect(catatJeda(dasar(), P, t(`${RABU} 20:55`), t("2026-12-24 06:10"))).toBeNull();
  expect(catatJeda(dasar(), P, t(`${RABU} 20:55`), t("2026-12-24 07:30")).state.jeda.mulai).toBe(t(`${RABU} 20:55`));
  expect(catatJeda(dasar(), P, undefined, t(`${RABU} 10:00`))).toBeNull();
  expect(catatJeda(dasar(), { ...P, hariKerjaSaja: true }, t("2026-12-25 21:00"), t("2026-12-28 06:10"))).toBeNull();
});

const disp = (subjek, klasifikasi = "Segera") => ({ jenis: "disposisi", pengirim: "P", subjek, klasifikasi });

test("disposisi dibandingkan dengan halaman sebelumnya, tanpa ID dan tanggal", () => {
  const now = t(`${RABU} 09:00`);
  const cek = (lama, ...daftar) => bandingkanDisposisi(lama, daftar, now);
  const awal = cek(null, disp("A"), disp("B"));
  expect(awal.baru).toEqual([]);
  expect(cek(awal.jumlah, disp("A", "Biasa"), disp("B")).baru).toEqual([]); // label berubah bukan disposisi baru
  expect(cek(awal.jumlah, disp("A")).baru).toEqual([]);
  // Subjek dan pengirim sama, tetapi yang lama masih ada: tetap terdeteksi sebagai baru.
  expect(cek(awal.jumlah, disp("B"), disp("A"), disp("B")).baru).toMatchObject([{ subjek: "B" }]);
  // Yang lama sudah keluar dari halaman, lalu datang lagi dengan subjek sama.
  const tanpaB = cek(awal.jumlah, disp("C"), disp("A"));
  expect(cek(tanpaB.jumlah, disp("B"), disp("C"), disp("A")).baru).toMatchObject([{ subjek: "B" }]);
});

test("disposisi memiliki baseline sendiri, termasuk pada pemasangan lama", () => {
  let h = terapkanHasil(dasar(), P, { ...ok(surat(1)), disposisi: [disp("A")] }, t(`${RABU} 09:15`));
  expect(h.acara).toEqual([{ jenis: "baseline", dicatat: { disposisi: 1 } }]);
  h = terapkanHasil(h.state, P, { ...ok(surat(1)), disposisi: [disp("B"), disp("A")] }, t(`${RABU} 09:30`));
  expect(h.acara[0].baru).toMatchObject([{ jenis: "disposisi", subjek: "B", status: "perlu" }]);
  // Gagal dibaca (null) tidak mengubah catatan, jadi tidak ada disposisi yang tampak baru saat pulih.
  h = terapkanHasil(h.state, P, { ...ok(surat(1)), keadaan: "struktur-berubah", disposisi: null }, t(`${RABU} 09:45`));
  h = terapkanHasil(h.state, P, { ...ok(surat(1)), disposisi: [disp("B"), disp("A")] }, t(`${RABU} 10:00`));
  expect(h.acara).toEqual([]);
  // Hari berganti tidak membuatnya baru lagi, dan pengingat harian tetap berlaku.
  h = terapkanHasil(h.state, P, { ...ok(), disposisi: [disp("B"), disp("A")] }, t("2026-12-24 08:00"));
  expect(h.acara).toEqual([]);
  expect(ingatkan(h.state, P, t("2026-12-24 08:01")).acara[0].surat).toMatchObject([{ subjek: "B" }]);
});

test("jeda sangat panjang dihitung cepat dan tepat", () => {
  const mulai = performance.now();
  const { jeda } = catatJeda(dasar(), P, t("2001-01-01 00:00"), t(`${RABU} 10:00`)).state;
  terapkanHasil({ ...dasar(), jeda }, P, ok(surat(1)), t(`${RABU} 10:00`));
  expect(performance.now() - mulai).toBeLessThan(500);
  const menit = (p, dari, sampai) => terapkanHasil(
    { ...dasar(), jeda: { mulai: t(dari), selesai: t(sampai), coba: 0 } }, p, ok(surat(1)), t(sampai)).acara.find((a) => a.jenis === "jeda").menit;
  expect(menit(P, `${RABU} 09:00`, `${RABU} 12:20`)).toBe(200);
  expect(menit(P, `${RABU} 20:00`, "2026-12-24 07:00")).toBe(61 + 60); // menit 21:00 masih aktif
  expect(menit({ ...P, hariKerjaSaja: true }, "2026-12-25 20:00", "2026-12-28 07:00")).toBe(61 + 60);
});

test("surat tuntas diringkas tanpa mengubah perilaku, disposisi tuntas dibuang", () => {
  let s = terapkanHasil(dasar(), P, { ...ok(surat(3), surat(1)), disposisi: [] }, t(`${RABU} 09:15`)).state;
  s = terapkanHasil(s, P, { ...ok(surat(3), surat(1)), disposisi: [disp("A"), disp("B")] }, t(`${RABU} 09:20`)).state;
  const idA = Object.keys(s.surat).find((id) => id.endsWith("|A"));
  s = ubahStatus(s, idA, "selesai", null, t(`${RABU} 09:21`)).state;
  s = terapkanHasil(s, P, { ...ok(surat(3), surat(1)), disposisi: [disp("A"), disp("B")] }, t(`${RABU} 09:30`)).state;
  expect(s.surat[1]).toEqual({ waktu: `${RABU} 08:26`, status: "dikenal" });
  expect(s.surat[3]).toMatchObject({ subjek: "S3", status: "perlu" });
  expect(Object.values(s.surat).filter((x) => x.jenis === "disposisi").map((x) => x.subjek)).toEqual(["B"]);
  // Tetap dikenal saat muncul lagi, dan kembali lengkap jika ada aktivitas baru.
  const h = terapkanHasil(s, P, ok(surat(1, "10:12"), surat(2)), t(`${RABU} 10:15`));
  expect(h.acara[0]).toMatchObject({ baru: [], aktivitas: [{ id: "1", subjek: "S1", pengirim: "A", status: "perlu" }] });
});
