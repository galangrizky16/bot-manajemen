const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadSaldo() {
    try {
        return JSON.parse(fs.readFileSync(saldoPath, 'utf-8'))
    } catch {
        return {}
    }
}

function loadAllowedGroups() {
    try {
        return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8'))
    } catch {
        return []
    }
}

function formatRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

/**
 * Command: saldo
 * Usage: saldo
 * Lihat total saldo, 5 transaksi terakhir, ringkasan
 * Hanya admin grup terdaftar
 */
module.exports = async (lang, m, { groupMetadata }) => {
    if (!m.isGroup) {
        return m.reply('Perintah ini hanya bisa digunakan di dalam grup.')
    }

    const allowedGroups = loadAllowedGroups()
    if (!allowedGroups.some(g => g.id === m.chat)) {
        return m.reply('Grup ini tidak terdaftar.')
    }

    if (!groupMetadata || !groupMetadata.participants) {
        return m.reply('Gagal mengambil data grup.')
    }

    const senderParticipant = groupMetadata.participants.find(p => {
        const pClean = (p.id || '').split('@')[0].split(':')[0]
        const sClean = (m.sender || '').split('@')[0].split(':')[0]
        return p.id === m.sender || pClean === sClean
    })
    const isAdmin = senderParticipant && (senderParticipant.admin === 'admin' || senderParticipant.admin === 'superadmin')

    if (!isAdmin) {
        return m.reply('Hanya admin grup yang bisa menggunakan perintah ini.')
    }

    const saldo = loadSaldo()
    const data = saldo[m.chat]

    if (!data || !data.transactions || data.transactions.length === 0) {
        return m.reply('Belum ada transaksi di grup ini.')
    }

    const trx = data.transactions
    const now = moment().tz('Asia/Jakarta')

    // Total saldo (add = +, min/out = -)
    const totalIn = trx.filter(t => t.amount > 0 && t.type !== 'out' && t.type !== 'min').reduce((s, t) => s + t.amount, 0)
    const totalOut = trx.filter(t => t.type === 'out' || t.type === 'min').reduce((s, t) => s + Math.abs(t.amount), 0)
    const balance = totalIn - totalOut

    // Transaksi hari ini
    const todayStart = now.clone().startOf('day')
    const todayTrx = trx.filter(t => moment(t.date).tz('Asia/Jakarta').isSameOrAfter(todayStart))
    const todayIn = todayTrx.filter(t => t.type !== 'out' && t.type !== 'min').reduce((s, t) => s + (t.amount || 0), 0)
    const todayOut = todayTrx.filter(t => t.type === 'out' || t.type === 'min').reduce((s, t) => s + Math.abs(t.amount || 0), 0)

    // 5 transaksi terakhir
    const last5 = trx.slice(-5).reverse()

    let msg = `*Saldo ${data.groupName || 'Grup'}*\n`
    msg += `*${formatRp(balance)}*\n\n`

    msg += `Pemasukan: ${formatRp(totalIn)}\n`
    msg += `Pengeluaran: ${formatRp(totalOut)}\n`
    msg += `Transaksi: ${trx.length}x\n\n`

    if (todayTrx.length > 0) {
        const todayInCount = todayTrx.filter(t => t.type !== 'out' && t.type !== 'min').length
        const todayOutCount = todayTrx.filter(t => t.type === 'out' || t.type === 'min').length
        msg += `*Hari ini*\n`
        msg += `+ ${formatRp(todayIn)} (${todayInCount}x)\n`
        msg += `- ${formatRp(todayOut)} (${todayOutCount}x)\n\n`
    }

    msg += `*Terakhir*\n`
    for (const t of last5) {
        const isExpense = t.type === 'out' || t.type === 'min'
        const prefix = isExpense ? '-' : '+'
        const time = moment(t.date).tz('Asia/Jakarta').format('DD/MM HH:mm')
        const amountStr = formatRp(Math.abs(t.amount || 0))
        const bukti = t.buktiFile ? ' 📎' : ''
        const note = t.manualNote ? ` — _${t.manualNote}_` : ''
        msg += `${prefix}${amountStr} ${time} ${t.addedBy || '-'}${bukti}${note}\n`
    }

    msg += `\n_${now.format('DD/MM/YYYY HH:mm')} WIB_`

    m.reply(msg)
}
