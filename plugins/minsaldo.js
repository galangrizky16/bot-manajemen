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

function extractTime(ocrText) {
    const lines = ocrText.split('\n').filter(l => l.trim())
    const parseTime = (raw) => {
        const timeStr = raw.replace(/\./g, ':')
        const parts = timeStr.split(':')
        const hour = parseInt(parts[0])
        const minute = parseInt(parts[1])
        if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
            return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
        }
        return null
    }
    for (const line of lines) {
        const keywordMatch = line.match(/(?:jam|waktu|time|pukul|tanggal)\s*[:\s]*.*?(\d{1,2}[:.]\d{2})/i)
        if (keywordMatch) { const t = parseTime(keywordMatch[1]); if (t) return t }
    }
    for (const line of lines) {
        if (/rp|idr|nominal|transaksi|total|biaya|gratis/i.test(line)) continue
        const timeMatch = line.match(/(?:^|\s)(\d{1,2}[:.]\d{2})(?:\s|$|[^\d])/)
        if (timeMatch) { const t = parseTime(timeMatch[1]); if (t) return t }
    }
    const topLines = lines.slice(0, 3)
    for (const line of topLines) {
        const barMatch = line.match(/(?:^|\s)(\d{2})[.:]?(\d{2})(?:\s|$|[^\d])/)
        if (barMatch) {
            const h = parseInt(barMatch[1]), min = parseInt(barMatch[2])
            if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
                return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
            }
        }
    }
    return null
}

/**
 * Command: min
 * Usage: min <nominal> atau min + bukti gambar
 * Catat pengeluaran/kurang saldo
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
    const manualAmount = text ? parseInt(text.replace(/\D/g, '')) || 0 : 0

    if (!isImage && !manualAmount) {
        return m.reply('Kirim gambar bukti dengan caption *min*\natau ketik *min <nominal>*')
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
        let detectedTime = null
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

            filename = `bukti_min_${m.chat.split('@')[0]}_${timestamp}.jpg`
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
                detectedTime = extractTime(ocrText)
            } catch (ocrError) {}
        }

        const finalAmount = manualAmount > 0 ? manualAmount : detectedAmount
        const finalTime = detectedTime || now.format('HH:mm')
        const finalDate = now.format('DD/MM/YYYY')

        if (finalAmount <= 0) {
            const errMsg = 'Nominal tidak terdeteksi. Gunakan *min <nominal>*'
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
            type: 'min',
            addedBy: m.pushName || m.sender.split('@')[0],
            addedBySender: m.sender,
            buktiFile: filename,
            amount: finalAmount,
            detectedAmount: detectedAmount,
            detectedTime: detectedTime,
            manualNote: text || '',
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
        reply += `${m.pushName || '-'} — ${finalDate} ${finalTime}\n`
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
