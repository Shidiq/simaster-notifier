const MENIT = 60_000;
const JAM = 60 * MENIT;
const HARI = 24 * JAM;
const BULAN = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const BACKOFF_MAKS_MENIT = 120;
const JEDA_NOTIF_MASALAH = 4 * JAM;
const GAGAL_SEBELUM_LAPOR = 4;
const JEDA_MINIMAL_MENIT = 30;
const COBA_CEPAT_SETELAH_JEDA = 5;
const JAM_RINGKASAN = "08:00";
export const BARIS_PER_HALAMAN = 15;

export const PENGATURAN_BAWAAN = {
  interval: 15,
  jamMulai: "06:00",
  jamSelesai: "21:00",
  jamPengingat: ["08:00", "15:00"],
  hariKerjaSaja: false,
};

export const stateAwal = () => ({
  baseline: false,
  disposisiTerakhir: null, // jumlah tiap "pengirim|subjek" pada halaman terakhir; null = belum ada baseline
  surat: {},
  keadaan: null,
  rincian: "",
  cekTerakhir: null,
  suksesTerakhir: null,
  gagal: 0,
  cekBerikut: 0,
  slotTerakhir: "",
  tindakLanjutTerakhir: "",
  masalahTerakhir: {},
  ringkasanTerakhir: "",
  jeda: null,
  galatNotifikasi: "",
});

export const sehat = (keadaan) => keadaan === "ok" || keadaan === "kosong";
export const mendesak = (s) => /segera/i.test(s.klasifikasi);
export const kelompokBaru = (baru) => [
  ["surat baru", baru.filter((s) => s.jenis !== "disposisi")],
  ["disposisi baru", baru.filter((s) => s.jenis === "disposisi")],
].filter(([, surat]) => surat.length);
export const daftarStatus = (state, status) => Object.values(state.surat).filter((s) => s.status === status);

// WIB selalu UTC+7 tanpa DST, jadi aman dihitung dengan geseran tetap.
export const wib = (ms) => {
  const d = new Date(ms + 7 * JAM);
  const iso = d.toISOString();
  return { tanggal: iso.slice(0, 10), jam: iso.slice(11, 16), hari: d.getUTCDay() };
};
export const teksWaktu = (ms) => new Date(ms).toLocaleString("id-ID", {
  timeZone: "Asia/Jakarta", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
}) + " WIB";
export const besokJam8 = (now) => Date.parse(`${wib(now + 24 * JAM).tanggal}T08:00:00+07:00`);

// Hasil dapat dibandingkan sebagai teks: "2026-12-23 08:26" atau "2026-12-21". Format asing menjadi null.
export function waktuSurat(teks, now) {
  const { tanggal } = wib(now);
  if (/^\d{1,2}:\d{2}$/.test(teks)) return `${tanggal} ${teks.padStart(5, "0")}`;
  const m = teks.match(/^(\d{1,2}) (\p{L}{3})\p{L}*(?: (\d{4}))?$/u);
  const bulan = m ? BULAN.indexOf(m[2].toLowerCase().replace("agt", "agu")) : -1;
  if (bulan < 0) return null;
  const susun = (tahun) => `${tahun}-${String(bulan + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (m[3]) return susun(m[3]);
  const tahun = +tanggal.slice(0, 4);
  return susun(tahun) > tanggal ? susun(tahun - 1) : susun(tahun);
}

// Halaman Disposisi tidak memuat ID maupun tanggal. Yang baru adalah baris yang jumlah kembarannya (pengirim dan subjek
// sama) bertambah dibanding halaman pada cek sebelumnya; dibaca dari bawah supaya kembaran teratas yang dianggap baru.
// shortcut: kembaran yang datang tepat saat yang lama keluar dari halaman tidak terdeteksi; perbaiki jika SIMASTER memberi ID.
export function bandingkanDisposisi(sebelumnya, daftar, now) {
  const { tanggal, jam } = wib(now);
  const jumlah = {};
  const baru = [];
  for (const s of daftar.toReversed()) {
    const isi = `${s.pengirim}|${s.subjek}`;
    jumlah[isi] = (jumlah[isi] || 0) + 1;
    if (sebelumnya && jumlah[isi] > (sebelumnya[isi] || 0)) {
      baru.unshift({ ...s, id: `disposisi-${tanggal}-${jumlah[isi]}|${isi}`, waktu: `${tanggal} ${jam}`, status: "perlu", sejak: now, ingatkan: null });
    }
  }
  return { jumlah, baru };
}

export const hariAktif = (p, now) => !p.hariKerjaSaja || ![0, 6].includes(wib(now).hari);
export const jamAktif = (p, now) => hariAktif(p, now) && wib(now).jam >= p.jamMulai && wib(now).jam <= p.jamSelesai;

// Slot pengingat terakhir yang sudah lewat hari ini tetapi belum diproses.
export function slotJatuhTempo(state, p, now) {
  if (!jamAktif(p, now)) return null;
  const { tanggal, jam } = wib(now);
  const slot = p.jamPengingat.filter((j) => j <= jam).at(-1);
  return slot && `${tanggal} ${slot}` > state.slotTerakhir ? `${tanggal} ${slot}` : null;
}

export function perluCek(state, p, now) {
  if (!jamAktif(p, now)) return false;
  // Jadwal yang terlalu jauh berarti jam sistem sempat salah; tanpa ini pemantauan berhenti diam-diam.
  const jadwalJanggal = state.cekBerikut - now > 2 * BACKOFF_MAKS_MENIT * MENIT;
  return now >= state.cekBerikut || jadwalJanggal || (sehat(state.keadaan) && !!slotJatuhTempo(state, p, now));
}

// Jitter hanya menambah, sehingga jeda tidak pernah di bawah interval.
export function jadwalBerikut(p, gagal, now, acak) {
  const menit = Math.min(p.interval * 2 ** Math.max(0, gagal - 1), BACKOFF_MAKS_MENIT);
  return now + menit * MENIT * (1 + 0.2 * acak);
}

/**
 * hasil: { keadaan, rincian, surat, disposisi, belumDibaca: null | [], slot: null | string }
 * Daftar null berarti gagal atau tidak dibaca, sehingga perbandingannya dilewati.
 */
export function terapkanHasil(lama, p, hasil, now, acak = Math.random()) {
  const state = structuredClone(lama);
  const acara = [];
  state.cekTerakhir = now;
  state.keadaan = hasil.keadaan;
  state.rincian = hasil.rincian || "";

  const baru = [];
  const aktivitas = [];
  const dicatat = {};
  let mungkinAdaLagi = false;
  if (hasil.surat) {
    for (const s of hasil.surat) {
      const waktu = waktuSurat(s.tanggal, now);
      const dikenal = state.surat[s.id];
      if (!dikenal) {
        state.surat[s.id] = { ...s, waktu, status: state.baseline ? "perlu" : "dikenal", sejak: now, ingatkan: null };
        if (state.baseline) baru.push(state.surat[s.id]);
      } else if (waktu && dikenal.waktu && waktu > dikenal.waktu) {
        Object.assign(dikenal, s, { waktu, status: "perlu", sejak: now, ingatkan: null });
        aktivitas.push(dikenal);
      } else {
        dikenal.waktu ??= waktu;
      }
    }
    if (!state.baseline) dicatat.surat = hasil.surat.length;
    state.baseline = true;
    mungkinAdaLagi = baru.length >= BARIS_PER_HALAMAN;
  }
  if (hasil.disposisi) {
    const { jumlah, baru: disposisiBaru } = bandingkanDisposisi(state.disposisiTerakhir, hasil.disposisi, now);
    if (!state.disposisiTerakhir) dicatat.disposisi = hasil.disposisi.length;
    state.disposisiTerakhir = jumlah;
    for (const s of disposisiBaru) state.surat[s.id] = s;
    baru.push(...disposisiBaru);
    mungkinAdaLagi ||= disposisiBaru.length >= BARIS_PER_HALAMAN;
  }
  if (Object.keys(dicatat).length) acara.push({ jenis: "baseline", dicatat });
  if (baru.length || aktivitas.length) acara.push({ jenis: "surat", baru, aktivitas, mungkinAdaLagi });

  if (hasil.slot && hasil.belumDibaca) {
    state.slotTerakhir = hasil.slot;
    if (hasil.belumDibaca.length) acara.push({ jenis: "belum-dibaca", surat: hasil.belumDibaca });
  }

  if (sehat(hasil.keadaan)) state.suksesTerakhir = now;
  state.gagal = hasil.keadaan === "error-jaringan" ? state.gagal + 1 : 0;
  const layakLapor = !sehat(hasil.keadaan) && (hasil.keadaan !== "error-jaringan" || state.gagal >= GAGAL_SEBELUM_LAPOR);
  if (layakLapor && now - (state.masalahTerakhir[hasil.keadaan] ?? -Infinity) >= JEDA_NOTIF_MASALAH) {
    state.masalahTerakhir[hasil.keadaan] = now;
    acara.push({ jenis: "masalah", keadaan: hasil.keadaan, rincian: state.rincian });
  }
  state.cekBerikut = jadwalBerikut(p, state.gagal, now, acak);

  if (state.jeda) {
    if (hasil.keadaan === "error-jaringan" && state.jeda.coba < COBA_CEPAT_SETELAH_JEDA) {
      // Wi-Fi sering belum tersambung saat Mac baru bangun: coba lagi pada detak berikutnya tanpa menaikkan backoff.
      state.jeda.coba += 1;
      state.gagal = lama.gagal;
      state.cekBerikut = now;
    } else {
      const { mulai, selesai } = state.jeda;
      const baru = daftarStatus(state, "perlu").filter((s) => s.sejak === now).length;
      acara.push({ jenis: "jeda", mulai, selesai, menit: menitAktif(p, mulai, selesai), keadaan: hasil.keadaan, baru });
      state.jeda = null;
    }
  }
  ringkasTuntas(state);
  return { state, acara };
}

// Surat tuntas cukup menyimpan waktu dan status supaya tetap dikenali. Disposisi tuntas tidak pernah dicari lewat ID lagi.
// Tanpa ini storage tumbuh terus, padahal dibaca utuh setiap menit.
const ringkasTuntas = (state) => {
  for (const [id, { jenis, waktu, status }] of Object.entries(state.surat)) {
    if (status === "perlu" || status === "tunda") continue;
    if (jenis === "disposisi") delete state.surat[id];
    else state.surat[id] = { waktu, status };
  }
};

// Dihitung per hari, bukan per menit: setelah jam sistem salah, jedanya bisa bertahun-tahun.
const menitAktif = (p, mulai, selesai) => {
  const keMs = (jam) => Date.parse(`1970-01-01T${jam}:00Z`);
  let menit = 0;
  for (let hari = Date.parse(`${wib(mulai).tanggal}T00:00:00+07:00`); hari < selesai; hari += HARI) {
    if (!hariAktif(p, hari)) continue;
    const dari = Math.max(mulai, hari + keMs(p.jamMulai));
    const sampai = Math.min(selesai, hari + keMs(p.jamSelesai) + MENIT); // menit jamSelesai masih aktif
    menit += Math.max(0, Math.ceil((sampai - mulai) / MENIT) - Math.ceil((dari - mulai) / MENIT));
  }
  return menit;
};

// Detak yang terputus berarti Mac tidur atau Chrome tertutup. Hanya jeda pada jam aktif yang dihitung.
export function catatJeda(lama, p, detakTerakhir, now) {
  if (!detakTerakhir || now - detakTerakhir < JEDA_MINIMAL_MENIT * MENIT) return null;
  if (menitAktif(p, detakTerakhir, now) < JEDA_MINIMAL_MENIT) return null;
  const jeda = { mulai: lama.jeda?.mulai ?? detakTerakhir, selesai: now, coba: 0 };
  return { state: { ...lama, jeda, cekBerikut: 0 }, acara: [] };
}

// Dikirim walaupun tidak ada surat baru, supaya ketiadaannya menandakan pemantauan mati.
export function ringkasanHarian(lama, p, now) {
  const { tanggal, jam } = wib(now);
  if (!hariAktif(p, now) || jam < JAM_RINGKASAN || lama.ringkasanTerakhir === tanggal) return null;
  return {
    state: { ...lama, ringkasanTerakhir: tanggal },
    acara: [{ jenis: "ringkasan", keadaan: lama.keadaan, suksesTerakhir: lama.suksesTerakhir, perlu: daftarStatus(lama, "perlu").length }],
  };
}

// Tidak bergantung pada SIMASTER: tetap mengingatkan walaupun sesi habis atau surat sudah dibaca. null = tidak ada perubahan.
export function ingatkan(lama, p, now) {
  const { tanggal, jam } = wib(now);
  const tunda = daftarStatus(lama, "tunda").filter((s) => s.ingatkan <= now).map((s) => s.id);
  const harian = jamAktif(p, now) && jam >= p.jamPengingat[0] && lama.tindakLanjutTerakhir !== tanggal;
  if (!tunda.length && !harian) return null;

  const state = structuredClone(lama);
  const acara = [];
  if (tunda.length) {
    const surat = tunda.map((id) => Object.assign(state.surat[id], { status: "perlu", ingatkan: null, sejak: now }));
    acara.push({ jenis: "tunda", surat });
  }
  if (harian) {
    state.tindakLanjutTerakhir = tanggal;
    // Surat yang baru diberitahukan hari ini tidak diulang pada hari yang sama.
    const surat = daftarStatus(state, "perlu").filter((s) => wib(s.sejak).tanggal !== tanggal);
    if (surat.length) acara.push({ jenis: "tindak-lanjut", surat });
  }
  return { state, acara };
}

export function ubahStatus(lama, id, status, waktuIngat, now) {
  if (!lama.surat[id]) throw new Error("Surat tidak ditemukan.");
  if (!["selesai", "abaikan", "tunda"].includes(status)) throw new Error("Status tidak dikenal.");
  if (status === "tunda" && !(waktuIngat > now)) throw new Error("Waktu pengingat harus setelah sekarang.");
  const state = structuredClone(lama);
  Object.assign(state.surat[id], { status, ingatkan: status === "tunda" ? waktuIngat : null });
  return { state, acara: [] };
}

export function periksaPengaturan(p) {
  const jam = (j) => /^([01]\d|2[0-3]):[0-5]\d$/.test(j);
  if (!Number.isInteger(p.interval) || p.interval < 10 || p.interval > 120) return "Interval harus 10 sampai 120 menit.";
  if (!jam(p.jamMulai) || !jam(p.jamSelesai) || p.jamMulai >= p.jamSelesai) return "Jam mulai harus sebelum jam selesai.";
  if (!p.jamPengingat.length || !p.jamPengingat.every(jam)) return "Isi setidaknya satu jam pengingat.";
  if (p.jamPengingat.some((j) => j < p.jamMulai || j > p.jamSelesai)) return "Jam pengingat harus berada di dalam jam aktif.";
  return "";
}
