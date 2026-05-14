const fs = require('fs')
const path = require('path')

const dbPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')

function loadGroups() {
    try {
        const data = fs.readFileSync(dbPath, 'utf-8')
        return JSON.parse(data)
    } catch {
        return []
    }
}

function saveGroups(groups) {
    fs.writeFileSync(dbPath, JSON.stringify(groups, null, 2))
}

/**
 * Command: ambil
 * Usage: ambil, <link grup> atau .ambil <link grup>
 * Mengambil ID grup dari link invite WhatsApp dan menyimpannya ke allowedGroups
 * Hanya owner | Hanya private chat
 */
module.exports = async (lang, m, { isOwner, text }) => {
    // Validasi: hanya owner
    if (!isOwner) {
        return m.reply('Perintah ini hanya untuk owner.')
    }

    // Validasi: hanya di private chat
    if (m.isGroup) {
        return m.reply('Perintah ini hanya bisa digunakan di private chat.')
    }

    // Ambil link dari text
    const linkMatch = text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/)
    if (!linkMatch) {
        return m.reply(
            `*Format salah.*\n\n` +
            `Gunakan:\n` +
            `• ambil, https://chat.whatsapp.com/xxxxx\n` +
            `• .ambil https://chat.whatsapp.com/xxxxx`
        )
    }

    const inviteCode = linkMatch[1]

    try {
        // Ambil metadata grup dari invite code
        const groupInfo = await lang.groupGetInviteInfo(inviteCode)
        const groupId = groupInfo.id
        const groupName = groupInfo.subject || 'Unknown'

        // Load existing groups
        const groups = loadGroups()

        // Cek apakah sudah ada
        const exists = groups.find(g => g.id === groupId)
        if (exists) {
            return m.reply(
                `*Grup sudah terdaftar.*\n\n` +
                `• Nama: ${groupName}\n` +
                `• ID: ${groupId}`
            )
        }

        // Simpan ke database
        groups.push({
            id: groupId,
            name: groupName,
            addedAt: new Date().toISOString(),
            addedBy: m.sender.split('@')[0]
        })
        saveGroups(groups)

        m.reply(
            `*Berhasil mengambil ID grup!*\n\n` +
            `• Nama: ${groupName}\n` +
            `• ID: ${groupId}\n` +
            `• Status: Aktif\n\n` +
            `Bot sekarang aktif di grup ini.`
        )
    } catch (error) {
        if (error.message?.includes('not-authorized')) {
            m.reply('Link grup tidak valid atau sudah expired.')
        } else {
            m.reply(`Gagal mengambil info grup: ${error.message}`)
        }
    }
}
