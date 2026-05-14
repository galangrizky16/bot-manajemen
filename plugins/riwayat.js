const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadSaldo() {
    try { return JSON.parse(fs.readFileSync(saldoPath, 'utf-8')) } catch { return {} }
}

function loadAllowedGroups() {
    try { return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8')) } catch { return [] }
}

function fmtRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

/**
 * Command: riwayat
 * Usage: riwayat / riwayat 10 / riwayat semua
 * Lihat riwayat transaksi lengkap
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

    const saldo = loadSaldo()
    const data = saldo[m.chat]

    if (!data || !data.transactions || data.transactions.length === 0) {
        return m.reply('Belum ada transaksi di grup ini.')
    }

    const trx = data.transactions
    const arg = (text || '').toLowerCase().trim()

    let limit = 10
    if (arg === 'semua' || arg === 'all') {
        limit = trx.length
    } else if (parseInt(arg) > 0) {
        limit = Math.min(parseInt(arg), trx.length)
    }

    const shown = trx.slice(-limit).reverse()
    const now = moment().tz('Asia/Jakarta')

    let msg = `*Riwayat ${data.groupName || 'Grup'}*\n`
    msg += `${shown.length} dari ${trx.length} transaksi\n\n`

    for (let i = 0; i < shown.length; i++) {
        const t = shown[i]
        const isOut = t.type === 'out' || t.type === 'min'
        const prefix = isOut ? '-' : '+'
        const time = moment(t.date).tz('Asia/Jakarta').format('DD/MM/YY HH:mm')
        const bukti = t.buktiFile ? ' 📎' : ''
        const note = t.manualNote ? ` — _${t.manualNote}_` : ''
        const typeLabel = t.type === 'out' ? ' [out]' : t.type === 'min' ? ' [min]' : ''
        msg += `${i + 1}. ${prefix}${fmtRp(t.amount || 0)}${typeLabel}\n`
        msg += `   ${t.addedBy || '-'} • ${time}${bukti}${note}\n`
        msg += `   ID: ${t.id}\n`
    }

    if (shown.length < trx.length) {
        msg += `\nKetik *riwayat semua* untuk lihat semua`
    }

    msg += `\n_${now.format('DD/MM/YYYY HH:mm')} WIB_`

    m.reply(msg)
}
