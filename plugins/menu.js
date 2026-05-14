/**
 * Command: menu
 * Tampilkan daftar fitur dalam format teks
 */
module.exports = async (lang, m) => {
    let msg = `*Menu Bot Manajemen Usaha*\n\n`

    msg += `*Keuangan*\n`
    msg += `1. *add* — Tambah saldo (gambar/manual)\n`
    msg += `2. *min* — Kurang saldo\n`
    msg += `3. *out* — Pengeluaran + keterangan\n`
    msg += `4. *saldo* — Cek saldo & ringkasan\n\n`

    msg += `*Laporan*\n`
    msg += `5. *rekap* — Rekap harian/mingguan/bulanan\n`
    msg += `6. *riwayat* — Riwayat transaksi\n`
    msg += `7. *export* — Export laporan\n\n`

    msg += `*Lainnya*\n`
    msg += `8. *split* — Bagi hasil (Minggu)\n`
    msg += `9. *hapus* — Hapus transaksi salah\n`
    msg += `10. *note* — Catatan bisnis\n`

    m.reply(msg)
}
