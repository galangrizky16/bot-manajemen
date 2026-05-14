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

function fmtRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

/**
 * Command: rekap
 * Usage: rekap / rekap hari / rekap minggu / rekap bulan
 * Rekap transaksi per periode
 * Hanya admin grup terdaftar
 */
module.exports = async (lang, m, { groupMetadata, text }) => {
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

    const now = moment().tz('Asia/Jakarta')
    const arg = (text || '').toLowerCase().trim()

    let label, startDate, endDate

    if (arg === 'minggu' || arg === 'week') {
        label = `Minggu ini (${now.clone().startOf('isoWeek').format('DD/MM')} - ${now.clone().endOf('isoWeek').format('DD/MM')})`
        startDate = now.clone().startOf('isoWeek')
        endDate = now.clone().endOf('isoWeek')
    } else if (arg === 'bulan' || arg === 'month') {
        label = `Bulan ${now.format('MMMM YYYY')}`
        startDate = now.clone().startOf('month')
        endDate = now.clone().endOf('month')
    } else {
        label = `Hari ini (${now.format('DD/MM/YYYY')})`
        startDate = now.clone().startOf('day')
        endDate = now.clone().endOf('day')
    }

    const trx = data.transactions.filter(t => {
        const d = moment(t.date).tz('Asia/Jakarta')
        return d.isSameOrAfter(startDate) && d.isSameOrBefore(endDate)
    })

    if (trx.length === 0) {
        return m.reply(`Tidak ada transaksi untuk periode: ${label}`)
    }

    const income = trx.filter(t => t.type !== 'out' && t.type !== 'min')
    const expense = trx.filter(t => t.type === 'out' || t.type === 'min')
    const totalIn = income.reduce((s, t) => s + (t.amount || 0), 0)
    const totalOut = expense.reduce((s, t) => s + (t.amount || 0), 0)
    const net = totalIn - totalOut

    // Per admin breakdown
    const byAdmin = {}
    for (const t of trx) {
        const name = t.addedBy || '-'
        if (!byAdmin[name]) byAdmin[name] = { in: 0, out: 0, count: 0 }
        const isOut = t.type === 'out' || t.type === 'min'
        if (isOut) {
            byAdmin[name].out += (t.amount || 0)
        } else {
            byAdmin[name].in += (t.amount || 0)
        }
        byAdmin[name].count++
    }

    let msg = `*Rekap — ${data.groupName || 'Grup'}*\n`
    msg += `${label}\n\n`

    msg += `Pemasukan: +${fmtRp(totalIn)} (${income.length}x)\n`
    msg += `Pengeluaran: -${fmtRp(totalOut)} (${expense.length}x)\n`
    msg += `Bersih: *${net >= 0 ? '+' : ''}${fmtRp(net)}*\n\n`

    // Per admin
    const admins = Object.keys(byAdmin)
    if (admins.length > 0) {
        msg += `*Per admin*\n`
        for (const name of admins) {
            const a = byAdmin[name]
            msg += `${name}: +${fmtRp(a.in)} / -${fmtRp(a.out)} (${a.count}x)\n`
        }
        msg += `\n`
    }

    // Detail transaksi
    msg += `*Detail (${trx.length}x)*\n`
    for (const t of trx) {
        const isOut = t.type === 'out' || t.type === 'min'
        const prefix = isOut ? '-' : '+'
        const time = moment(t.date).tz('Asia/Jakarta').format('HH:mm')
        const date = moment(t.date).tz('Asia/Jakarta').format('DD/MM')
        const bukti = t.buktiFile ? ' 📎' : ''
        const note = t.manualNote ? ` — _${t.manualNote}_` : ''
        msg += `${prefix}${fmtRp(t.amount || 0)} ${date} ${time} ${t.addedBy || '-'}${bukti}${note}\n`
    }

    msg += `\n_${now.format('DD/MM/YYYY HH:mm')} WIB_`

    m.reply(msg)
}
