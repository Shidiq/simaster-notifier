// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { stateAwal } from "../ekstensi/state.js";

const $ = (s) => document.querySelector(s);
const jeda = () => new Promise((r) => setTimeout(r, 0));
const surat = (id) => ({ id, pengirim: "A", subjek: `S${id}`, klasifikasi: "Biasa", tanggal: "08:26", waktu: null, status: "perlu", sejak: 1, ingatkan: null });
let simpanan, berubah, balasan;

beforeEach(async () => {
  document.body.innerHTML = readFileSync("ekstensi/popup.html", "utf8").match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script.*<\/script>/, "");
  simpanan = { pantau: { ...stateAwal(), keadaan: "ok", surat: { 1: surat("1") } } };
  balasan = async () => ({});
  vi.stubGlobal("chrome", {
    storage: { local: { get: async () => structuredClone(simpanan) }, onChanged: { addListener: (fn) => { berubah = fn; } } },
    runtime: { sendMessage: (p) => balasan(p), openOptionsPage: () => {} },
  });
  vi.resetModules();
  await import("../ekstensi/popup.js");
  await jeda();
});
afterEach(() => vi.unstubAllGlobals());

test("galat yang tersimpan tetap tampil setelah Cek sekarang selesai", async () => {
  balasan = async () => {
    simpanan.pantau.galatNotifikasi = "ditolak";
    berubah({ pantau: {} });
    await jeda();
    return {};
  };
  $("#cek").click();
  await jeda(); await jeda(); await jeda();
  expect($("#cek").disabled).toBe(false);
  expect($("#galat").textContent).toBe("Notifikasi gagal dikirim: ditolak");
});

test("galat aksi tampil", async () => {
  balasan = async () => ({ galat: "Surat tidak ditemukan." });
  $("#bagian-perlu .aksi button").click();
  await jeda();
  expect($("#galat").textContent).toBe("Surat tidak ditemukan.");
});

test("cek di latar tidak menghapus tanggal pengingat yang sedang diisi", async () => {
  const input = $("#bagian-perlu input");
  input.value = "2026-12-30T09:00";
  simpanan.pantau.cekBerikut = 123;
  berubah({ pantau: {} });
  await jeda();
  expect($("#bagian-perlu input")).toBe(input);
  // Daftar yang benar-benar berubah tetap digambar ulang.
  simpanan.pantau.surat[2] = surat("2");
  berubah({ pantau: {} });
  await jeda();
  expect(document.querySelectorAll("#bagian-perlu li")).toHaveLength(2);
});
