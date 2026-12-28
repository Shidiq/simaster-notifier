import { expect, test } from "vitest";
import { teksKirim } from "../ekstensi/telegram.js";

test("pemotongan pesan panjang tidak membelah emoji, karena Telegram menolak teks seperti itu selamanya", () => {
  const lengkap = "a".repeat(3999) + "📩".repeat(10);
  const teks = teksKirim({ dibuat: 0, lengkap }, true, 0);
  expect(teks.isWellFormed()).toBe(true);
  expect(teks.length).toBeLessThanOrEqual(4000);
});
