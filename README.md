# Bot Manajemen Usaha

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-v20+-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/Baileys-v7-25D366?style=flat-square&logo=whatsapp&logoColor=white" alt="Baileys">
  <img src="https://img.shields.io/badge/OCR-Tesseract.js-blue?style=flat-square" alt="Tesseract">
  <img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License">
</p>

WhatsApp Bot untuk manajemen keuangan usaha bersama. Dibangun dengan Baileys v7, dilengkapi fitur OCR untuk membaca bukti transfer secara otomatis.

---

## Fitur

| No | Command | Deskripsi |
|----|---------|-----------|
| 1 | `add` / `add 5000` | Tambah saldo — manual atau OCR dari bukti transfer |
| 2 | `saldo` | Cek total saldo, ringkasan hari ini, 5 transaksi terakhir |
| 3 | `min` / `min 5000` | Kurang saldo / catat penarikan |
| 4 | `rekap` / `rekap minggu` / `rekap bulan` | Rekap transaksi per periode |
| 5 | `out 10000 beli stok` | Catat pengeluaran operasional + keterangan |
| 6 | `split` | Bagi hasil rata ke semua admin grup (hanya hari Minggu) |
| 7 | `riwayat` / `riwayat semua` | Riwayat transaksi lengkap dengan ID |
| 8 | `hapus <id>` | Hapus/koreksi transaksi yang salah |
| 9 | `note <isi>` | Catatan bisnis bersama (memo, to-do) |
| 10 | `export` / `export bulan` | Export laporan keuangan lengkap |
| 11 | `menu` | Tampilkan daftar fitur |

### Fitur Unggulan

- **OCR Otomatis** — Kirim bukti transfer, nominal dan jam terdeteksi otomatis via Tesseract.js
- **Auto Split** — Setiap Minggu jam 07:00 WIB, saldo otomatis dibagi rata ke admin grup
- **Multi-Group** — Satu bot bisa mengelola banyak grup sekaligus
- **Admin Only** — Semua fitur hanya bisa digunakan oleh admin grup terdaftar
- **Edit Message** — Bot mengedit pesan "Memproses..." menjadi hasil akhir (tidak spam)

---

## Instalasi

### Prasyarat

- Node.js v20.0.0+
- NPM

### Langkah

```bash
git clone https://github.com/galangrizky16/bot-manajemen.git
cd bot-manajemen
npm install
```

### Konfigurasi

Edit `settings.js`:

```javascript
global.ownerNumber = ["6285714608649"];  // Nomor owner
global.prefix = ".";                     // Prefix command
global.pairing = true;                   // Pairing code (tanpa QR)
```

### Jalankan

```bash
npm start
```

Masukkan nomor WhatsApp saat diminta, lalu input pairing code ke WhatsApp.

---

## Struktur Proyek

```
bot-manajemen/
├── lang.js                  # Entry point & koneksi Baileys
├── langs.js                 # Handler pesan & routing command
├── settings.js              # Konfigurasi global
├── lib/
│   └── parser.js            # Message parser
├── plugins/
│   ├── addsaldo.js          # Tambah saldo + OCR
│   ├── minsaldo.js          # Kurang saldo
│   ├── saldo.js             # Cek saldo
│   ├── out.js               # Pengeluaran
│   ├── rekap.js             # Rekap transaksi
│   ├── split.js             # Bagi hasil + auto scheduler
│   ├── riwayat.js           # Riwayat transaksi
│   ├── hapus.js             # Hapus transaksi
│   ├── note.js              # Catatan bisnis
│   ├── export.js            # Export laporan
│   ├── menu.js              # Menu fitur
│   └── ambil.js             # Daftarkan grup (owner)
├── database/
│   ├── saldo.json           # Data transaksi per grup
│   ├── allowedGroups.json   # Grup terdaftar
│   ├── splitHistory.json    # Riwayat bagi hasil
│   ├── notes.json           # Catatan bisnis
│   ├── ownerLid.json        # Owner LID mapping
│   ├── menu.json            # Metadata command
│   └── bukti/               # Bukti transfer (gambar)
└── temp/                    # File temporary
```

---

## Cara Penggunaan

### 1. Daftarkan Grup

Owner bot kirim ke chat pribadi bot:
```
ambil https://chat.whatsapp.com/xxxxx
```

### 2. Tambah Saldo

Admin grup kirim gambar bukti transfer + caption:
```
add
```
Atau manual tanpa gambar:
```
add 50000
```

### 3. Catat Pengeluaran

```
out 10000 beli stok bahan
```

### 4. Cek Saldo

```
saldo
```

### 5. Bagi Hasil (Minggu)

```
split
```
Otomatis juga jalan setiap Minggu jam 07:00 WIB.

---

## Tech Stack

| Teknologi | Fungsi |
|-----------|--------|
| [Baileys v7](https://github.com/WhiskeySockets/Baileys) | WhatsApp Web API |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | OCR — baca bukti transfer |
| [Moment.js](https://momentjs.com/) | Timezone & format tanggal |
| [Chalk](https://github.com/chalk/chalk) | Console styling |

---

## Troubleshooting

| Masalah | Solusi |
|---------|--------|
| Bot tidak connect | Hapus folder `sessionlang/`, jalankan ulang |
| OCR lambat | Normal, proses pertama ~10 detik (download model) |
| Command tidak jalan | Pastikan pengirim adalah admin grup terdaftar |
| Split ditolak | Hanya bisa hari Minggu |

---

## License

Proyek ini dilisensikan di bawah [MIT License](LICENSE).

---

<p align="center">
  <b>GRA TECH SOLUTION</b><br>
  <a href="https://github.com/galangrizky16">github.com/galangrizky16</a>
</p>
