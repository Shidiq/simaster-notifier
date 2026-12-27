import { uraiDaftar } from "./parser.js";

chrome.runtime.onMessage.addListener((pesan, _pengirim, balas) => {
  if (pesan.tujuan === "offscreen") balas(uraiDaftar(pesan.html, pesan.jenis));
});
