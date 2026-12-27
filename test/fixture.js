// HTML sintetis. Tidak ada data surat asli.
const TOKEN = "TOKENPALSU0000000000000000000000000000000000";
const sidebar = ["Kotak Surat", "Surat Masuk", "Belum Dibaca", "Disposisi", "Komentar"].map((nama) =>
  `<a class="list-group-item xhr dest_subcontent-element" href="/surat/surat/view/${nama[0]}${TOKEN}/${TOKEN}"><i class="fa"></i> ${nama} <span class="badge">3</span></a>`).join("");

export const baris = ({ id, pengirim = "Pengirim Uji", subjek = `Subjek ${id}`, klasifikasi = "Biasa", tanggal = "08:26" }) => `
  <tr id="mainListSurat${id}"><td>
    <a class="page-messages-item-from suratBaca${id}" href="/surat/surat/baca/${id}">${pengirim}</a>
    <div class="page-messages-item-date"> </div>
    <div class="page-messages-item-subject">${klasifikasi ? `<span class="label label-info">${klasifikasi}</span>` : ""}
      <a class="suratBaca${id}" href="/surat/surat/baca/${id}">${subjek}</a></div>
    <div class="page-messages-item-date">${tanggal.replace(" ", "&nbsp; ")}</div>
  </td></tr>`;

export const daftar = (...surat) => `${sidebar}<table><tbody>${surat.map(baris).join("")}</tbody></table>`;
export const kosong = `${sidebar}<p>Mohon maaf, data tidak ditemukan.</p>`;
export const sesiHabis = '{"scripts":["location.reload(true);"]}';
export const halamanLogin = '<html><body><form action="/login"><input name="u"><input type="password" name="p"></form></body></html>';
export const strukturBerubah = `${sidebar}<div class="kartu-surat" data-id="1">Tata letak baru</div>`;
export const tidakDitemukan = "<!DOCTYPE html><html><head><title>Universitas Gadjah Mada :: Page Not Found</title></head><body>404</body></html>";

const barisDisposisi = ({ pengirim = "Pimpinan Uji", subjek, klasifikasi = "Biasa" }) => `
  <tr><td><div class="box m-a-0 bg-transparent">
    <div class="page-messages-item-from box-cell"><div class="grid-list"><div><img class="widget-profile-avatar"></div>
      <div class="m-l-1"><a class="xhr dest_subcontent-element text-default" href="/surat/surat/detail/${TOKEN}"><span class="font-weight-bold">${pengirim}</span><br>Jabatan</a></div></div></div>
    <div class="page-messages-item-subject box-cell"><span class="label label-primary label-tag">Label lain</span>
      <span class="label label-success">${klasifikasi}</span><br><a class="xhr dest_subcontent-element text-default" href="/surat/surat/detail/${TOKEN}">${subjek}</a></div>
    <div class="page-messages-item-date box-cell text-muted"> </div>
  </div></td></tr>`;
export const daftarDisposisi = (...d) => `${sidebar}<div class="note"><span class="label label-danger">Sangat segera</span></div>
  <table class="page-messages-items table"><tbody>${d.map(barisDisposisi).join("")}</tbody></table>`;
