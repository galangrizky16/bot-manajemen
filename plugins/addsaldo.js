const fs = require('fs')
const path = require('path')
const { downloadMediaMessage } = require('@whiskeysockets/baileys')
const Tesseract = require('tesseract.js')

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

/**
 * Extract nominal/amount from OCR text
 * Handles Indonesian bank transfer formats:
 * - Rp 50.000, Rp50.000, Rp 50,000
 * - Nominal: 50.000
 * - 50.000,00
 * - IDR 50.000
 */
function extractAmount(ocrText) {
    const lines = ocrText.split('\n')
    let amount = 0
    
    // Pattern 1: Look for "Nominal" or "Jumlah" or "Total" lines
    const nominalPatterns = [
        /(?:nominal|jumlah|total|amount|transfer)\s*[:\s]*(?:rp\.?|idr)?\s*([\d.,]+)/i,
        /(?:rp\.?|idr)\s*([\d.,]+)/i,
        /(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{2})?/
    ]
    
    for (const line of lines) {
        for (const pattern of nominalPatterns) {
            const match = line.match(pattern)
            if (match) {
                // Clean the number: remove dots/commas used as thousand separators
                let numStr = match[1].replace(/\./g, '').replace(/,/g, '')
                // If ends with 00 and is very long, might include cents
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
 * Extract transaction time from OCR text
 * Prioritas:
 * 1. Jam di dalam body transfer (keyword: waktu, jam, pukul, tanggal)
 * 2. Jam di status bar HP (baris pertama/kedua OCR — area paling atas screenshot)
 */
function extractTime(ocrText) {
    const lines = ocrText.split('\n').filter(l => l.trim())
    
    // Helper: validate & format time string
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
    
    // 1. Cari jam di body transfer (keyword-based)
    for (const line of lines) {
        const keywordMatch = line.match(/(?:jam|waktu|time|pukul|tanggal)\s*[:\s]*.*?(\d{1,2}[:.]\d{2})/i)
        if (keywordMatch) {
            const t = parseTime(keywordMatch[1])
            if (t) return t
        }
    }
    
    // 2. Cari jam di body transfer (standalone time, bukan bagian dari nominal)
    for (const line of lines) {
        // Skip baris yang mengandung Rp/IDR/nominal — hindari "6.000" jadi "6:00"
        if (/rp|idr|nominal|transaksi|total|biaya|gratis/i.test(line)) continue
        
        const timeMatch = line.match(/(?:^|\s)(\d{1,2}[:.]\d{2})(?:\s|$|[^\d])/)
        if (timeMatch) {
            const t = parseTime(timeMatch[1])
            if (t) return t
        }
    }
    
    // 3. Fallback: baca status bar HP (baris 1-3 dari atas — area clock)
    const topLines = lines.slice(0, 3)
    for (const line of topLines) {
        // Pattern: "12.00", "12:00", "1200", "12.00 ©" dll dari status bar
        // Status bar sering terbaca sebagai angka 4 digit tanpa separator
        const barMatch = line.match(/(?:^|\s)(\d{2})[.:]?(\d{2})(?:\s|$|[^\d])/)
        if (barMatch) {
            const h = parseInt(barMatch[1])
            const min = parseInt(barMatch[2])
            if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
                return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
            }
        }
    }
    
    return null
}

/**
 * Extract date from OCR text
 */
function extractDate(ocrText) {
    const months = {
        'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
        'mei': '05', 'may': '05', 'jun': '06', 'jul': '07',
        'agu': '08', 'aug': '08', 'sep': '09', 'okt': '10',
        'oct': '10', 'nov': '11', 'des': '12', 'dec': '12'
    }
    
    // Pattern: 13 Mei 2026, 13/05/2026, 13-05-2026
    const datePatterns = [
        /(\d{1,2})\s*(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)\w*\s*(\d{2,4})/i,
        /(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/
    ]
    
    for (const pattern of datePatterns) {
        const match = ocrText.match(pattern)
        if (match) {
            if (isNaN(match[2])) {
                const monthKey = match[2].toLowerCase().substring(0, 3)
                return `${match[1]}/${months[monthKey] || '01'}/${match[3]}`
            } else {
                return `${match[1]}/${match[2]}/${match[3]}`
            }
        }
    }
    
    return null
}

/**
 * Command: addsaldo / add
 * Usage: Kirim gambar dengan caption "add" di grup yang terdaftar
 * Hanya admin grup yang bisa menggunakan
 * OCR otomatis detect nominal dan waktu transaksi dari bukti
 */
module.exports = async (lang, m, { groupMetadata, text }) => {
    // Validasi: hanya di grup
    if (!m.isGroup) {
        return m.reply('Perintah ini hanya bisa digunakan di dalam grup.')
    }

    // Validasi: grup terdaftar di allowedGroups
    const allowedGroups = loadAllowedGroups()
    const isAllowed = allowedGroups.some(g => g.id === m.chat)
    if (!isAllowed) {
        return m.reply('Grup ini tidak terdaftar. Minta owner untuk mendaftarkan grup ini.')
    }

    // Validasi: hanya admin grup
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

    // Validasi: harus ada gambar ATAU nominal manual
    if (!isImage && !manualAmount) {
        return m.reply('Kirim gambar bukti dengan caption *add*\natau ketik *add <nominal>* tanpa gambar.')
    }

    try {
        if (!fs.existsSync(buktiDir)) {
            fs.mkdirSync(buktiDir, { recursive: true })
        }

        const timestamp = Date.now()
        const moment = require('moment-timezone')
        const now = moment().tz('Asia/Jakarta')
        
        let buffer = null
        let filename = null
        let ocrText = ''
        let detectedAmount = 0
        let detectedTime = null
        let detectedDate = null
        let processingMsg = null

        if (isImage) {
            // === MODE: Dengan bukti gambar ===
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

            // Simpan bukti
            filename = `bukti_${m.chat.split('@')[0]}_${timestamp}.jpg`
            fs.writeFileSync(path.join(buktiDir, filename), buffer)

            // Kirim "memproses" lalu edit
            processingMsg = await lang.sendMessage(m.chat, {
                text: '_Memproses bukti transfer..._'
            }, { quoted: m })

            // OCR
            try {
                const { data } = await Tesseract.recognize(buffer, 'ind+eng', {
                    logger: () => {}
                })
                ocrText = data.text || ''
                detectedAmount = extractAmount(ocrText)
                detectedTime = extractTime(ocrText)
                detectedDate = extractDate(ocrText)
            } catch (ocrError) {}
        }

        // Final amount: manual > OCR
        const finalAmount = manualAmount > 0 ? manualAmount : detectedAmount
        
        // Jam: OCR > waktu admin kirim pesan
        const finalTime = detectedTime || now.format('HH:mm')
        const finalDate = detectedDate || now.format('DD/MM/YYYY')

        // Simpan data saldo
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
            addedBy: m.pushName || m.sender.split('@')[0],
            addedBySender: m.sender,
            buktiFile: filename,
            amount: finalAmount,
            detectedAmount: detectedAmount,
            detectedTime: detectedTime,
            detectedDate: detectedDate,
            manualNote: text || '',
            ocrRaw: ocrText.substring(0, 500),
            date: new Date().toISOString()
        }

        saldo[groupId].transactions.push(transaction)
        saveSaldo(saldo)

        // Hitung total
        const total = saldo[groupId].transactions.reduce((sum, t) => sum + (t.amount || 0), 0)
        const totalTrx = saldo[groupId].transactions.length

        // Format reply
        const fmtRp = (n) => 'Rp ' + (n || 0).toLocaleString('id-ID')

        let reply = `*+${fmtRp(finalAmount)}*\n`
        reply += `${m.pushName || '-'} — ${finalDate} ${finalTime}\n`
        if (isImage) reply += `Bukti tersimpan 📎\n`
        reply += `\n`
        reply += `Saldo: *${fmtRp(total)}* (${totalTrx}x)`
        
        if (isImage && detectedAmount > 0 && !manualAmount) {
            reply += `\n_Auto-detect dari bukti_`
        }

        // Kirim atau edit
        if (processingMsg) {
            await lang.sendMessage(m.chat, { text: reply, edit: processingMsg.key })
        } else {
            m.reply(reply)
        }

    } catch (error) {
        m.reply(`Gagal memproses: ${error.message}`)
    }
}
