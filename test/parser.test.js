// @vitest-environment jsdom
import { expect, test } from "vitest";
import { uraiDaftar } from "../ekstensi/parser.js";
import * as f from "./fixture.js";

test("daftar normal", () => {
  const h = uraiDaftar(f.daftar({ id: 11, klasifikasi: "Sangat segera" }, { id: 12, tanggal: "21 Des" }));
  expect(h.keadaan).toBe("ok");
  expect(h.surat).toEqual([
    { id: "11", pengirim: "Pengirim Uji", subjek: "Subjek 11", klasifikasi: "Sangat segera", tanggal: "08:26" },
    { id: "12", pengirim: "Pengirim Uji", subjek: "Subjek 12", klasifikasi: "Biasa", tanggal: "21 Des" },
  ]);
  expect(h.tautan.belumDibaca).toMatch(/^\/surat\/surat\/view\/B/);
  expect(h.tautan.disposisi).toMatch(/^\/surat\/surat\/view\/D/);
});

test("tanpa label klasifikasi", () => {
  expect(uraiDaftar(f.daftar({ id: 11, klasifikasi: "" })).surat[0]).toMatchObject({ klasifikasi: "", subjek: "Subjek 11" });
});

test("kosong berbeda dari parser rusak", () => {
  expect(uraiDaftar(f.kosong)).toMatchObject({ keadaan: "kosong", surat: [] });
  expect(uraiDaftar(f.strukturBerubah).keadaan).toBe("struktur-berubah");
  expect(uraiDaftar(f.tidakDitemukan).keadaan).toBe("struktur-berubah");
  expect(uraiDaftar("").keadaan).toBe("struktur-berubah");
});

test("sesi habis dari balasan XHR dan dari halaman login", () => {
  expect(uraiDaftar(f.sesiHabis).keadaan).toBe("sesi-habis");
  expect(uraiDaftar(f.halamanLogin).keadaan).toBe("sesi-habis");
});

test("baris ada tetapi isinya tidak terbaca", () => {
  const html = f.daftar({ id: 11 });
  expect(uraiDaftar(html.replaceAll("page-messages-item-from", "x")).keadaan).toBe("struktur-berubah");
  expect(uraiDaftar(html.replaceAll("page-messages-item-subject", "x")).keadaan).toBe("struktur-berubah");
  expect(uraiDaftar(html.replace("mainListSurat11", "mainListSuratAbc")).keadaan).toBe("struktur-berubah");
});

test("disposisi: tanpa ID, dua label, dan legenda di luar tabel", () => {
  const h = uraiDaftar(f.daftarDisposisi({ subjek: "Tindak lanjuti", klasifikasi: "Sangat segera" }), "disposisi");
  expect(h.surat).toEqual([{ jenis: "disposisi", pengirim: "Pimpinan Uji", subjek: "Tindak lanjuti", klasifikasi: "Sangat segera" }]);
  expect(h.tautan.disposisi).toMatch(/\/view\/D/);
});

test("disposisi kosong dan rusak dibedakan", () => {
  expect(uraiDaftar(f.kosong, "disposisi").keadaan).toBe("kosong");
  expect(uraiDaftar(f.strukturBerubah, "disposisi").keadaan).toBe("struktur-berubah");
});
