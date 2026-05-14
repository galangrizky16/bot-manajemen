const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')
const splitHistoryPath = path.join(__dirname, '..', 'database', 'splitHistory.json')

function loadSaldo() {
    try {
        return JSON.parse(fs.readFileSync(saldoPath, 'utf-8'))
    } catch {
        return {}
    }
}

function saveSaldo(data) {
    fs.writeFileSync(saldoPath, JSON.stringify(data, null, 2))
}

function loadAllowedGroups() {
    try {
        return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8'))
    } catch {
        return []
    }
}

function loadSplitHistory() {
    try {
        return JSON.parse(fs.readFileSync(splitHistoryPath, 'utf-8'))
    } catch {
        return {}
    }
}

function saveSplitHistory(data) {
    fs.writeFileSync(splitHistoryPath, JSON.stringify(data, null, 2))
}

function fmtRp(num) {
    return 'Rp ' + (num || 0).toLocaleString('id-ID')
}

function buildSplitMessage(data, admins, groupName) {
    const trx = data.transactions || []
    const totalIn = trx.filter(t => t.type !== 'out' && t.type !== 'min').reduce((s, t) => s + (t.amount || 0), 0)
    const totalOut = trx.filter(t => t.type === 'out' || t.type === 'min').reduce((s, t) => s + (t.amount || 0), 0)
    const balance = totalIn - totalOut
    const now = moment().tz('Asia/Jakarta')

    if (balance <= 0) {
        return { msg: null, balance }
    }

    const perAdmin = Math.floor(balance / admins.length)
    const sisa = balance - (perAdmin * admins.length)

    let msg = `*Bagi Hasil — ${groupName}*\n\n`
    msg += `Total saldo: *${fmtRp(balance)}*\n`
    msg += `Pemasukan: ${fmtRp(totalIn)}\n`
    msg += `Pengeluaran: ${fmtRp(totalOut)}\n`
    msg += `Dibagi ${admins.length} admin\n\n`

    const shares = []
    for (let i = 0; i < admins.length; i++) {
        const a = admins[i]
        const name = a.notify || a.vname || a.name || a.id.split('@')[0]
        const extra = (i === 0 && sisa > 0) ? ` (+${fmtRp(sisa)} sisa)` : ''
        const share = (i === 0 && sisa > 0) ? perAdmin + sisa : perAdmin
        msg += `${i + 1}. ${name}\n`
        msg += `   *${fmtRp(share)}*${extra}\n`
        shares.push({ name, id: a.id, amount: share })
    }

    msg += `\n_${now.format('DD/MM/YYYY HH:mm')} WIB_`

    return { msg, balance, shares }
}

/**
 * Command: split (manual) — hanya bisa hari Minggu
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

    // Hanya bisa hari Minggu
    const now = moment().tz('Asia/Jakarta')
    if (now.day() !== 0) {
        const nextSunday = now.clone().day(7).startOf('day').hour(7)
        return m.reply(`Split hanya bisa dilakukan hari *Minggu*.\nJadwal berikutnya: ${nextSunday.format('DD/MM/YYYY')} jam 07:00 WIB`)
    }

    const saldo = loadSaldo()
    const data = saldo[m.chat]

    if (!data || !data.transactions || data.transactions.length === 0) {
        return m.reply('Belum ada transaksi di grup ini.')
    }

    const botJid = lang.user && lang.user.id ? lang.user.id : ''
    const botClean = botJid.split('@')[0].split(':')[0]

    const admins = groupMetadata.participants.filter(p => {
        if (p.admin !== 'admin' && p.admin !== 'superadmin') return false
        const pClean = (p.id || '').split('@')[0].split(':')[0]
        if (pClean === botClean && botClean) return false
        return true
    })

    if (admins.length === 0) {
        return m.reply('Tidak ada admin ditemukan di grup ini.')
    }

    const { msg, balance, shares } = buildSplitMessage(data, admins, data.groupName || 'Grup')

    if (!msg || balance <= 0) {
        return m.reply('Saldo kosong atau minus, tidak ada yang bisa dibagi.')
    }

    // Simpan history split
    const history = loadSplitHistory()
    if (!history[m.chat]) history[m.chat] = []
    history[m.chat].push({
        date: new Date().toISOString(),
        balance,
        shares,
        transactionCount: data.transactions.length
    })
    saveSplitHistory(history)

    // Reset saldo
    saldo[m.chat].transactions = []
    saveSaldo(saldo)

    m.reply(msg + `\n\n_Saldo telah direset_`)
}

/**
 * Auto-split: dipanggil dari scheduler setiap Minggu 07:00 WIB
 */
module.exports.autoSplit = async (lang) => {
    const allowedGroups = loadAllowedGroups()
    const saldo = loadSaldo()

    const botJid = lang.user && lang.user.id ? lang.user.id : ''
    const botClean = botJid.split('@')[0].split(':')[0]

    for (const group of allowedGroups) {
        const groupId = group.id
        const data = saldo[groupId]

        if (!data || !data.transactions || data.transactions.length === 0) continue

        try {
            const metadata = await lang.groupMetadata(groupId)
            if (!metadata || !metadata.participants) continue

            const admins = metadata.participants.filter(p => {
                if (p.admin !== 'admin' && p.admin !== 'superadmin') return false
                const pClean = (p.id || '').split('@')[0].split(':')[0]
                if (pClean === botClean && botClean) return false
                return true
            })

            if (admins.length === 0) continue

            const { msg, balance, shares } = buildSplitMessage(data, admins, data.groupName || metadata.subject || 'Grup')

            if (!msg || balance <= 0) continue

            // Simpan history
            const history = loadSplitHistory()
            if (!history[groupId]) history[groupId] = []
            history[groupId].push({
                date: new Date().toISOString(),
                balance,
                shares,
                transactionCount: data.transactions.length,
                auto: true
            })
            saveSplitHistory(history)

            // Reset saldo
            saldo[groupId].transactions = []
            saveSaldo(saldo)

            // Kirim ke grup
            await lang.sendMessage(groupId, {
                text: `*Auto Split Mingguan*\n\n` + msg + `\n\n_Saldo telah direset_`
            })
        } catch (err) {}
    }
}
