const rapikan = (t) => (t || "").replace(/\s+/g, " ").trim();

// Tanpa sesi, permintaan XHR dibalas {"scripts":["location.reload(true);"]}. Script itu tidak pernah dijalankan.
const mintaMuatUlang = (html) => {
  try {
    return JSON.parse(html).scripts.some((s) => s.includes("location.reload"));
  } catch {
    return false;
  }
};

const uraiBaris = (tr) => {
  const subjek = tr.querySelector(".page-messages-item-subject")?.cloneNode(true);
  const klasifikasi = rapikan(subjek?.querySelector("span.label")?.textContent);
  subjek?.querySelectorAll("span.label").forEach((l) => l.remove());
  return {
    id: tr.id.slice("mainListSurat".length),
    pengirim: rapikan(tr.querySelector("a.page-messages-item-from")?.textContent),
    subjek: rapikan(subjek?.textContent),
    klasifikasi,
    tanggal: [...tr.querySelectorAll(".page-messages-item-date")].map((e) => rapikan(e.textContent)).find(Boolean) || "",
  };
};

// Baris Disposisi tidak memiliki ID, dan kolom tanggalnya kosong. Selain klasifikasi ada label lain, jadi klasifikasi dikenali dari teksnya.
const uraiBarisDisposisi = (tr) => ({
  jenis: "disposisi",
  pengirim: rapikan(tr.querySelector(".page-messages-item-from .font-weight-bold")?.textContent),
  subjek: rapikan(tr.querySelector(".page-messages-item-subject a")?.textContent),
  klasifikasi: [...tr.querySelectorAll(".page-messages-item-subject span.label")].map((l) => rapikan(l.textContent))
    .find((t) => /^(biasa|segera|sangat segera)$/i.test(t)) || "",
});

export function uraiDaftar(html, jenis = "surat") {
  const gagal = (keadaan, rincian = "") => ({ keadaan, rincian, surat: [], tautan: {} });
  if (mintaMuatUlang(html)) return gagal("sesi-habis");

  const d = new DOMParser().parseFromString(html, "text/html");
  // Hanya menu sidebar (list-group-item). Tautan di baris Disposisi memakai class serupa tetapi membuka surat.
  const menu = [...d.querySelectorAll('a.list-group-item.dest_subcontent-element:not([class*="suratBaca"])')];
  const cariMenu = (nama) => menu.find((a) => rapikan(a.textContent).toLowerCase().startsWith(nama))?.getAttribute("href") || null;
  const tautan = { belumDibaca: cariMenu("belum dibaca"), disposisi: cariMenu("disposisi") };
  const surat = jenis === "disposisi"
    ? [...d.querySelectorAll("table.page-messages-items tr")].filter((tr) => tr.querySelector(".page-messages-item-subject")).map(uraiBarisDisposisi)
    : [...d.querySelectorAll('tr[id^="mainListSurat"]')].map(uraiBaris);

  if (!surat.length) {
    if (/data tidak ditemukan/i.test(d.body.textContent)) return { ...gagal("kosong"), tautan };
    if (d.querySelector('input[type="password"]')) return gagal("sesi-habis");
    return gagal("struktur-berubah", "Tidak ada baris surat dan tidak ada teks daftar kosong.");
  }
  if (jenis === "surat" && surat.some((s) => !/^\d+$/.test(s.id))) return gagal("struktur-berubah", "ID surat bukan angka.");
  if (surat.every((s) => !s.pengirim)) return gagal("struktur-berubah", "Pengirim tidak terbaca.");
  if (surat.every((s) => !s.subjek)) return gagal("struktur-berubah", "Subjek tidak terbaca.");
  return { keadaan: "ok", rincian: "", surat, tautan };
}
