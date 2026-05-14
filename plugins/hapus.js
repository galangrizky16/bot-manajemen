const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadSaldo() {
    try { return JSON.parse(fs.readFileSync(saldoPath, 'utf-8')) } catch { return {} }
}

function saveSaldo(data) {
    fs.writeFileSync(saldoPath, JSON.stringify(data, null, 2))
}

function loadAllowedGroups() {
    try { return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8')) } catch { return [] }
}

function fmtRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

/**
 * Command: hapus <id>
 * Hapus/koreksi transaksi yang salah input
 */
module.exports = async (lang, m, { groupMetadata, text }) => {
    if (!m.isGroup) return m.reply('Perintah ini hanya bisa digunakan di dalam grup.')

    const allowedGroups = loadAllowedGroups()
    if (!allowedGroups.some(g => g.id === m.chat)) return m.reply('Grup ini tidak terdaftar.')

    if (!groupMetadata || !groupMetadata.participants) return m.reply('Gagal mengambil data grup.')

    const senderParticipant = groupMetadata.participants.find(p => {
        const pClean = (p.id || '').split('@')[0].split(':')[0]
        const sClean = (m.sender || '').split('@')[0].split(':')[0]
        return p.id === m.sender || pClean === sClean
    })
    const isAdmin = senderParticipant && (senderParticipant.admin === 'admin' || senderParticipant.admin === 'superadmin')
    if (!isAdmin) return m.reply('Hanya admin grup yang bisa menggunakan perintah ini.')

    const id = (text || '').trim()
    if (!id) {
        return m.reply('Masukkan ID transaksi.\nContoh: *hapus 1778653426420*\n\nLihat ID di *riwayat*')
    }

    const saldo = loadSaldo()
    const data = saldo[m.chat]

    if (!data || !data.transactions || data.transactions.length === 0) {
        return m.reply('Belum ada transaksi di grup ini.')
    }

    const idx = data.transactions.findIndex(t => String(t.id) === id)
    if (idx === -1) {
        return m.reply(`Transaksi dengan ID *${id}* tidak ditemukan.`)
    }

    const removed = data.transactions.splice(idx, 1)[0]
    saveSaldo(saldo)

    const isOut = removed.type === 'out' || removed.type === 'min'
    const prefix = isOut ? '-' : '+'
    const time = moment(removed.date).tz('Asia/Jakarta').format('DD/MM/YY HH:mm')

    // Hitung saldo baru
    const totalIn = data.transactions.filter(t => t.type !== 'out' && t.type !== 'min').reduce((s, t) => s + (t.amount || 0), 0)
    const totalOut = data.transactions.filter(t => t.type === 'out' || t.type === 'min').reduce((s, t) => s + (t.amount || 0), 0)
    const balance = totalIn - totalOut

    let msg = `*Transaksi dihapus*\n\n`
    msg += `${prefix}${fmtRp(removed.amount || 0)}\n`
    msg += `${removed.addedBy || '-'} • ${time}\n`
    if (removed.manualNote) msg += `Ket: ${removed.manualNote}\n`
    msg += `\nSaldo sekarang: *${fmtRp(balance)}*`

    m.reply(msg)
}
