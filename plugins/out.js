const fs = require('fs')
const path = require('path')
const { downloadMediaMessage } = require('@whiskeysockets/baileys')
const Tesseract = require('tesseract.js')
const moment = require('moment-timezone')

const saldoPath = path.join(__dirname, '..', 'database', 'saldo.json')
const allowedGroupsPath = path.join(__dirname, '..', 'database', 'allowedGroups.json')
const buktiDir = path.join(__dirname, '..', 'database', 'bukti')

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

function extractAmount(ocrText) {
    const lines = ocrText.split('\n')
    let amount = 0
    const patterns = [
        /(?:nominal|jumlah|total|amount|transfer)\s*[:\s]*(?:rp\.?|idr)?\s*([\d.,]+)/i,
        /(?:rp\.?|idr)\s*([\d.,]+)/i,
        /(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{2})?/
    ]
    for (const line of lines) {
        for (const pattern of patterns) {
            const match = line.match(pattern)
            if (match) {
                let numStr = match[1].replace(/\./g, '').replace(/,/g, '')
                if (numStr.length > 2 && numStr.endsWith('00') && line.includes(',00')) {
                    numStr = numStr.slice(0, -2)
                }
                const parsed = parseInt(numStr)
                if (parsed > amount && parsed >= 1000 && parsed <= 999999999) {
                    amount = parsed
                }
            }
        }
    }
    return amount
}

/**
 * Command: out
 * Usage: out <nominal> <keterangan> atau out + gambar bukti
 * Catat pengeluaran operasional dengan keterangan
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

    const isImage = m.mtype === 'imageMessage' || (m.quoted && m.quoted.mtype === 'imageMessage')

    // Parse: out 10000 beli stok
    let manualAmount = 0
    let keterangan = ''
    if (text) {
        const parts = text.match(/^(\d+)\s*(.*)$/)
        if (parts) {
            manualAmount = parseInt(parts[1]) || 0
            keterangan = parts[2] || ''
        } else {
            keterangan = text
        }
    }

    if (!isImage && !manualAmount) {
        return m.reply('Contoh:\n*out 10000 beli stok*\n*out 5000*\natau kirim gambar + caption *out*')
    }

    try {
        if (!fs.existsSync(buktiDir)) {
            fs.mkdirSync(buktiDir, { recursive: true })
        }

        const timestamp = Date.now()
        const now = moment().tz('Asia/Jakarta')

        let buffer = null
        let filename = null
        let ocrText = ''
        let detectedAmount = 0
        let processingMsg = null

        if (isImage) {
            if (m.mtype === 'imageMessage') {
                buffer = await downloadMediaMessage(
                    { key: m.key, message: m.message },
                    'buffer',
                    {},
                    { reuploadRequest: lang.updateMediaMessage }
                )
            } else if (m.quoted && m.quoted.mtype === 'imageMessage') {
                buffer = await lang.downloadMediaMessage(m.quoted)
            }

            if (!buffer) {
                return m.reply('Gagal mendownload gambar. Coba lagi.')
            }

            filename = `bukti_out_${m.chat.split('@')[0]}_${timestamp}.jpg`
            fs.writeFileSync(path.join(buktiDir, filename), buffer)

            processingMsg = await lang.sendMessage(m.chat, {
                text: '_Memproses bukti..._'
            }, { quoted: m })

            try {
                const { data } = await Tesseract.recognize(buffer, 'ind+eng', {
                    logger: () => {}
                })
                ocrText = data.text || ''
                detectedAmount = extractAmount(ocrText)
            } catch (ocrError) {}
        }

        const finalAmount = manualAmount > 0 ? manualAmount : detectedAmount

        if (finalAmount <= 0) {
            const errMsg = 'Nominal tidak terdeteksi. Contoh: *out 10000 beli stok*'
            if (processingMsg) {
                await lang.sendMessage(m.chat, { text: errMsg, edit: processingMsg.key })
            } else {
                m.reply(errMsg)
            }
            return
        }

        const saldo = loadSaldo()
        const groupId = m.chat

        if (!saldo[groupId]) {
            saldo[groupId] = {
                groupName: groupMetadata.subject || '',
                transactions: []
            }
        }

        const transaction = {
            id: timestamp,
            type: 'out',
            addedBy: m.pushName || m.sender.split('@')[0],
            addedBySender: m.sender,
            buktiFile: filename,
            amount: finalAmount,
            detectedAmount: detectedAmount,
            manualNote: keterangan || text || '',
            ocrRaw: ocrText.substring(0, 500),
            date: new Date().toISOString()
        }

        saldo[groupId].transactions.push(transaction)
        saveSaldo(saldo)

        const totalIn = saldo[groupId].transactions.filter(t => t.type !== 'out' && t.type !== 'min').reduce((s, t) => s + (t.amount || 0), 0)
        const totalOut = saldo[groupId].transactions.filter(t => t.type === 'out' || t.type === 'min').reduce((s, t) => s + (t.amount || 0), 0)
        const balance = totalIn - totalOut
        const totalTrx = saldo[groupId].transactions.length
        const fmtRp = (n) => 'Rp ' + (n || 0).toLocaleString('id-ID')

        let reply = `*-${fmtRp(finalAmount)}*\n`
        reply += `${m.pushName || '-'} — ${now.format('DD/MM/YYYY HH:mm')}\n`
        if (keterangan) reply += `Ket: ${keterangan}\n`
        if (isImage) reply += `Bukti tersimpan 📎\n`
        reply += `\n`
        reply += `Saldo: *${fmtRp(balance)}* (${totalTrx}x)`

        if (isImage && detectedAmount > 0 && !manualAmount) {
            reply += `\n_Auto-detect dari bukti_`
        }

        if (processingMsg) {
            await lang.sendMessage(m.chat, { text: reply, edit: processingMsg.key })
        } else {
            m.reply(reply)
        }

    } catch (error) {
        m.reply(`Gagal memproses: ${error.message}`)
    }
}
