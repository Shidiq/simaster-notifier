# SIMASTER Notifier

Ekstensi Chrome pribadi yang memantau Kotak Surat dan Disposisi SIMASTER UGM memakai sesi login yang sudah ada, memberi notifikasi surat baru, dan mengingatkan tindak lanjut. Ekstensi tidak pernah login, membaca cookie, membuka surat, atau mengubah apa pun di SIMASTER.

## Memasang

1. Login ke SIMASTER di Chrome.
2. Buka `chrome://extensions` dan aktifkan **Developer mode**.
3. Klik **Load unpacked**, pilih folder `ekstensi`.
4. Notifikasi "Pemantauan SIMASTER aktif" akan muncul. Jika tidak, buka System Settings > Notifications > Google Chrome dan izinkan notifikasi. Pilih gaya **Alerts/Persistent** supaya surat "Segera" tidak hilang sendiri.

Setelah mengubah kode, klik ikon muat ulang pada kartu ekstensi.

## Cara kerja

- Tiap siklus membaca dua daftar: Kotak Surat dan Disposisi. Belum Dibaca hanya dibaca pada jam pengingat.
- Cek pertama hanya mencatat surat dan disposisi yang sudah ada. Yang berikutnya diberitahukan dan berstatus "Perlu ditinjau".
- Status tindak lanjut hanya tersimpan di Chrome ini. Surat tetap diingatkan setiap hari sampai Anda memilih Selesai, Ingatkan nanti, atau Abaikan, walaupun sudah dibaca di SIMASTER.
- Jika tanggal surat lama di daftar menjadi lebih baru, surat itu diberitahukan sebagai "Ada aktivitas baru" dan kembali ke "Perlu ditinjau", apa pun status sebelumnya.
- Surat yang tidak perlu ditindaklanjuti hanya disimpan ID, waktu, dan statusnya. Disposisi yang selesai atau diabaikan dihapus dari catatan pada cek berikutnya.
- Badge berisi jumlah "Perlu ditinjau", atau "!" jika pemantauan bermasalah.

| Keadaan | Penanda | Yang terjadi |
|---|---|---|
| OK | Ada baris surat yang terbaca | Dibandingkan dengan catatan |
| Kosong | Teks "data tidak ditemukan" | Dianggap normal |
| Sesi habis | SIMASTER meminta login ulang | Badge "!", notifikasi maksimal sekali per 4 jam |
| Error jaringan | Fetch gagal, 5xx, atau 429 | Badge "!", jeda cek naik sampai 2 jam, notifikasi setelah 4 kegagalan beruntun |
| Struktur berubah | Tidak ada baris dan tidak ada teks kosong | Badge "!", notifikasi maksimal sekali per 4 jam |

## Telegram (opsional)

1. Di Telegram, buka @BotFather, kirim `/newbot`, dan salin token yang diberikan.
2. Buka bot baru itu dan kirim `/start`. Bot tidak bisa mengirim pesan sebelum langkah ini.
3. Dapatkan chat ID Anda: buka `https://api.telegram.org/bot<TOKEN>/getUpdates` di browser dan salin angka pada `"chat":{"id":...}`.
4. Buka **Pengaturan** ekstensi, isi token dan chat ID, klik **Kirim pesan uji**, lalu setujui izin yang diminta Chrome.
5. Centang **Aktifkan Telegram** dan klik **Simpan Telegram**.

Yang dikirim: surat baru, pengingat tindak lanjut, sesi habis, halaman tidak terbaca, ringkasan harian pukul 08.00, dan laporan jeda jika pemantauan terhenti 30 menit atau lebih pada jam aktif (Mac tidur atau Chrome tertutup).

- Pesan hanya berisi klasifikasi dan jumlah surat, kecuali **Sertakan subjek dan pengirim** dicentang. Jika dicentang, isi itu melewati server Telegram.
- **Jika ringkasan pukul 08.00 tidak datang, anggap pemantauan mati.** Ringkasan dikirim saat Chrome pertama aktif setelah pukul 08.00, dan tidak dikirim pada akhir pekan jika "Hanya Senin sampai Jumat" aktif.
- Pesan yang gagal mengantre dan dicoba lagi dengan jeda sampai 60 menit. Popup menampilkan galat dan jumlah antrean.
- Satu kejadian hanya mengantre sekali. Duplikat masih mungkin jika Telegram menerima pesan tetapi balasannya hilang, karena API Telegram tidak menyediakan penanda duplikat.
- Token disimpan tanpa enkripsi di `chrome.storage.local`. API Telegram mengharuskan token berada di URL, jadi token terlihat di panel Network DevTools milik service worker. Jangan membagikan tangkapan layarnya.
- Menonaktifkan Telegram mengosongkan antrean dan mencabut izinnya.

## Izin

| Izin | Alasan |
|---|---|
| `https://simaster.ugm.ac.id/*` | Mengambil halaman daftar surat dengan sesi Chrome |
| `https://api.telegram.org/*` (opsional) | Mengirim pesan Telegram; baru diminta saat fitur dipakai |
| `alarms` | Menjadwalkan cek dan pengingat |
| `notifications` | Menampilkan notifikasi |
| `offscreen` | Mengurai HTML, karena service worker tidak memiliki `DOMParser` |
| `storage` | Menyimpan daftar surat, status, dan pengaturan di `chrome.storage.local` |

## Menghapus data

Buka **Pengaturan > Hapus semua data**. Token Telegram ikut terhapus. Menghapus ekstensi dari `chrome://extensions` juga menghapus semua datanya.

## Keterbatasan

- Mac harus menyala dan Chrome berjalan. Saat Mac tidur tidak ada pemantauan; cek langsung dilakukan setelah bangun, pada jam aktif. Jika Wi-Fi belum tersambung, cek diulang tiap menit sampai 5 kali.
- **Menu Komentar belum dipantau.**
- Halaman Disposisi tidak menyediakan ID maupun tanggal, jadi disposisi dikenali dengan membandingkan pengirim dan subjek terhadap halaman pada cek sebelumnya. Akibatnya:
  - Popup menampilkan waktu terdeteksi, bukan tanggal disposisi.
  - Jika subjek atau nama pengirim diubah di SIMASTER, atau disposisi lama kembali ke halaman pertama, disposisi itu diberitahukan sebagai baru.
  - Disposisi baru bisa terlewat jika pengirim dan subjeknya sama persis dengan disposisi lama yang keluar dari halaman pertama di antara dua cek yang sama.
- Satu surat bisa muncul dua kali, sebagai surat dan sebagai disposisi, karena keduanya tidak bisa dicocokkan lewat ID.
- Aktivitas baru pada surat lama tidak terdeteksi jika terjadi setelah cek terakhir hari itu, karena keesokan harinya SIMASTER hanya menampilkan tanggal tanpa jam.
- Hanya halaman pertama (15 baris) dari tiap daftar yang dibaca.
- Jika sesi SIMASTER habis, pemantauan berhenti sampai Anda login lagi di Chrome.
- Surat lama yang naik ke halaman pertama, misalnya karena surat lain dihapus, bisa diberitahukan sebagai surat baru.

## Pengujian

```bash
npm install
npm test
```

Fixture di `test/fixture.js` sepenuhnya sintetis.

## Lisensi

[MIT](LICENSE)
