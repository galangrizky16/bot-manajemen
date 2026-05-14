const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const splitHistoryPath = path.join(__dirname, '..', 'database', 'splitHistory.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadSaldo() {
    try { return JSON.parse(fs.readFileSync(saldoPath, 'utf-8')) } catch { return {} }
}

function loadSplitHistory() {
    try { return JSON.parse(fs.readFileSync(splitHistoryPath, 'utf-8')) } catch { return {} }
}

function loadAllowedGroups() {
    try { return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8')) } catch { return [] }
}

function fmtRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

/**
 * Command: export
 * Usage: export / export bulan / export semua
 * Export laporan ke teks rapi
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
        return m.reply('Belum ada transaksi untuk di-export.')
    }

    const now = moment().tz('Asia/Jakarta')
    const arg = (text || '').toLowerCase().trim()

    let trx = data.transactions
    let periodLabel = 'Semua'

    if (arg === 'bulan' || arg === 'month') {
        const startMonth = now.clone().startOf('month')
        trx = trx.filter(t => moment(t.date).tz('Asia/Jakarta').isSameOrAfter(startMonth))
        periodLabel = now.format('MMMM YYYY')
    } else if (arg === 'minggu' || arg === 'week') {
        const startWeek = now.clone().startOf('isoWeek')
        trx = trx.filter(t => moment(t.date).tz('Asia/Jakarta').isSameOrAfter(startWeek))
        periodLabel = `${now.clone().startOf('isoWeek').format('DD/MM')} - ${now.clone().endOf('isoWeek').format('DD/MM/YYYY')}`
    } else if (arg === 'hari' || arg === 'today') {
        const startDay = now.clone().startOf('day')
        trx = trx.filter(t => moment(t.date).tz('Asia/Jakarta').isSameOrAfter(startDay))
        periodLabel = now.format('DD/MM/YYYY')
    }

    if (trx.length === 0) {
        return m.reply(`Tidak ada transaksi untuk periode: ${periodLabel}`)
    }

    const income = trx.filter(t => t.type !== 'out' && t.type !== 'min')
    const expense = trx.filter(t => t.type === 'out' || t.type === 'min')
    const totalIn = income.reduce((s, t) => s + (t.amount || 0), 0)
    const totalOut = expense.reduce((s, t) => s + (t.amount || 0), 0)
    const balance = totalIn - totalOut

    // Per admin
    const byAdmin = {}
    for (const t of trx) {
        const name = t.addedBy || '-'
        if (!byAdmin[name]) byAdmin[name] = { in: 0, out: 0, count: 0 }
        if (t.type === 'out' || t.type === 'min') {
            byAdmin[name].out += (t.amount || 0)
        } else {
            byAdmin[name].in += (t.amount || 0)
        }
        byAdmin[name].count++
    }

    // Per hari
    const byDate = {}
    for (const t of trx) {
        const dateKey = moment(t.date).tz('Asia/Jakarta').format('DD/MM/YYYY')
        if (!byDate[dateKey]) byDate[dateKey] = { in: 0, out: 0, count: 0 }
        if (t.type === 'out' || t.type === 'min') {
            byDate[dateKey].out += (t.amount || 0)
        } else {
            byDate[dateKey].in += (t.amount || 0)
        }
        byDate[dateKey].count++
    }

    let msg = `*LAPORAN ${(data.groupName || 'Grup').toUpperCase()}*\n`
    msg += `Periode: ${periodLabel}\n`
    msg += `Dibuat: ${now.format('DD/MM/YYYY HH:mm')} WIB\n\n`

    msg += `*Ringkasan*\n`
    msg += `Pemasukan: +${fmtRp(totalIn)} (${income.length}x)\n`
    msg += `Pengeluaran: -${fmtRp(totalOut)} (${expense.length}x)\n`
    msg += `Saldo: *${fmtRp(balance)}*\n\n`

    msg += `*Per Admin*\n`
    for (const [name, a] of Object.entries(byAdmin)) {
        msg += `${name}: +${fmtRp(a.in)} / -${fmtRp(a.out)} (${a.count}x)\n`
    }
    msg += `\n`

    msg += `*Per Hari*\n`
    for (const [date, d] of Object.entries(byDate)) {
        const net = d.in - d.out
        msg += `${date}: +${fmtRp(d.in)} / -${fmtRp(d.out)} = ${net >= 0 ? '+' : ''}${fmtRp(net)} (${d.count}x)\n`
    }
    msg += `\n`

    msg += `*Detail Transaksi (${trx.length}x)*\n`
    for (let i = 0; i < trx.length; i++) {
        const t = trx[i]
        const isOut = t.type === 'out' || t.type === 'min'
        const prefix = isOut ? '-' : '+'
        const time = moment(t.date).tz('Asia/Jakarta').format('DD/MM HH:mm')
        const bukti = t.buktiFile ? ' 📎' : ''
        const note = t.manualNote ? ` (${t.manualNote})` : ''
        msg += `${i + 1}. ${prefix}${fmtRp(t.amount || 0)} ${time} ${t.addedBy || '-'}${bukti}${note}\n`
    }

    // Split history
    const splitHistory = loadSplitHistory()
    const groupSplits = splitHistory[m.chat] || []
    if (groupSplits.length > 0) {
        msg += `\n*Riwayat Split (${groupSplits.length}x)*\n`
        for (const s of groupSplits.slice(-5)) {
            const date = moment(s.date).tz('Asia/Jakarta').format('DD/MM/YY HH:mm')
            msg += `${date} — ${fmtRp(s.balance)} (${s.shares.length} admin)${s.auto ? ' [auto]' : ''}\n`
        }
    }

    m.reply(msg)
}
