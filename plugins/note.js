const fs = require('fs')
const path = require('path')
const moment = require('moment-timezone')

const notePath = path.join(__dirname, '..', 'database', 'notes.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadNotes() {
    try { return JSON.parse(fs.readFileSync(notePath, 'utf-8')) } catch { return {} }
}

function saveNotes(data) {
    fs.writeFileSync(notePath, JSON.stringify(data, null, 2))
}

function loadAllowedGroups() {
    try { return JSON.parse(fs.readFileSync(allowedGroupsPath, 'utf-8')) } catch { return [] }
}

/**
 * Command: note
 * Usage:
 *   note <isi>         — tambah catatan
 *   note               — lihat semua catatan
 *   note hapus <nomor> — hapus catatan
 *   note clear         — hapus semua catatan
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

    const notes = loadNotes()
    if (!notes[m.chat]) notes[m.chat] = []

    const arg = (text || '').trim()
    const now = moment().tz('Asia/Jakarta')

    // note (tanpa argumen) — lihat semua
    if (!arg) {
        if (notes[m.chat].length === 0) {
            return m.reply('Belum ada catatan.\nTambah: *note beli stok besok*')
        }

        let msg = `*Catatan*\n\n`
        for (let i = 0; i < notes[m.chat].length; i++) {
            const n = notes[m.chat][i]
            const time = moment(n.date).tz('Asia/Jakarta').format('DD/MM HH:mm')
            msg += `${i + 1}. ${n.text}\n`
            msg += `   _${n.addedBy} • ${time}_\n`
        }
        msg += `\nHapus: *note hapus <nomor>*`
        return m.reply(msg)
    }

    // note hapus <nomor>
    const hapusMatch = arg.match(/^hapus\s+(\d+)$/i)
    if (hapusMatch) {
        const idx = parseInt(hapusMatch[1]) - 1
        if (idx < 0 || idx >= notes[m.chat].length) {
            return m.reply('Nomor catatan tidak valid.')
        }
        const removed = notes[m.chat].splice(idx, 1)[0]
        saveNotes(notes)
        return m.reply(`Catatan dihapus: _${removed.text}_`)
    }

    // note clear
    if (arg.toLowerCase() === 'clear') {
        const count = notes[m.chat].length
        notes[m.chat] = []
        saveNotes(notes)
        return m.reply(`${count} catatan dihapus.`)
    }

    // note <isi> — tambah catatan
    notes[m.chat].push({
        text: arg,
        addedBy: m.pushName || m.sender.split('@')[0],
        addedBySender: m.sender,
        date: new Date().toISOString()
    })
    saveNotes(notes)

    m.reply(`Catatan ditambahkan: _${arg}_\nTotal: ${notes[m.chat].length}`)
}
