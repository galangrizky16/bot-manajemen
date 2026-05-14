const { makeWASocket, jidDecode, useMultiFileAuthState, downloadContentFromMessage, DisconnectReason, generateWAMessageFromContent, generateWAMessageContent, proto, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = require("@whiskeysockets/baileys")
const readline = require('readline')
const question = (text) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); return new Promise((resolve) => { rl.question(text, resolve) }) };
const pino = require('pino')
const packageJson = require('./package.json');
const { Boom } = require('@hapi/boom')
const fs = require('fs')
const FileType = require('file-type')
const path = require('path')
const { messageParser } = require('./lib/parser')
const chalk = require('chalk')
const dotenv = require('dotenv')
require('dotenv').config()
require('./settings')
const PhoneNumber = require('awesome-phonenumber')

// Suppress Baileys internal debug noise (SessionEntry, Buffer dumps, etc.)
const _origLog = console.log
const _origDebug = console.debug
const noisePatterns = ['SessionEntry', 'Closing session', 'chainKey', 'ephemeralKeyPair', 'rootKey', 'indexInfo', 'baseKey', 'remoteIdentityKey', '_chains', 'registrationId', 'currentRatchet', 'previousCounter', '<Buffer']
console.log = function (...args) {
    const str = args.map(a => typeof a === 'string' ? a : '').join(' ')
    if (noisePatterns.some(p => str.includes(p))) return
    if (typeof args[0] === 'object' && args[0] !== null && ('_chains' in args[0] || 'registrationId' in args[0] || 'currentRatchet' in args[0])) return
    _origLog.apply(console, args)
}
console.debug = function (...args) {
    const str = args.map(a => typeof a === 'string' ? a : '').join(' ')
    if (noisePatterns.some(p => str.includes(p))) return
    _origDebug.apply(console, args)
}

// ═══════════════════════════════════════════════════════════════

const c = {
    r: chalk.reset,
    g: chalk.green,
    c: chalk.cyan,
    m: chalk.magenta,
    y: chalk.yellow,
    rd: chalk.red,
    w: chalk.white,
    gr: chalk.gray,
    b: chalk.bold,
    bg: chalk.bold.green,
    bc: chalk.bold.cyan,
    bm: chalk.bold.magenta,
    bw: chalk.bold.white,
    by: chalk.bold.yellow,
    br: chalk.bold.red
}

const timestamp = () => new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const logo = [
    `${c.bg('    ╦ ╦')}${c.bw('╔═╗  ╔╗ ╔═╗╔╦╗')}`,
    `${c.bg('    ║║║')}${c.bw('╠═╣  ╠╩╗║ ║ ║ ')}`,
    `${c.bg('    ╚╩╝')}${c.bw('╩ ╩  ╚═╝╚═╝ ╩ ')}`,
]

const sysInfo = [
    `${c.bg('OS')}${c.gr('........')}${c.w('Node.js ' + process.version)}`,
    `${c.bg('Engine')}${c.gr('....')}${c.w('Baileys v7.x')}`,
    `${c.bg('Mode')}${c.gr('......')}${c.w(global.pairing ? 'Pairing Code' : 'QR Code')}`,
    `${c.bg('Prefix')}${c.gr('....')}${c.w('"' + global.prefix + '"')}`,
    `${c.bg('Owner')}${c.gr('.....')}${c.w(global.ownerNumber[0])}`,
    `${c.bg('PID')}${c.gr('.......')}${c.w(String(process.pid))}`,
]

function printBanner() {
    console.clear()
    const pad = '   '
    console.log('')
    
    const maxLines = Math.max(logo.length, sysInfo.length)
    for (let i = 0; i < maxLines; i++) {
        const left = logo[i] || '                       '
        const right = sysInfo[i] || ''
        if (i === 0) {
            console.log(`${pad}${left}   ${right}`)
        } else {
            console.log(`${pad}${left}   ${right}`)
        }
    }
    
    console.log('')
    console.log(`${pad}${c.gr('─'.repeat(55))}`)
    console.log('')
}

function log(level, message) {
    const ts = c.gr(timestamp())
    const tag = {
        info: c.bc(' INFO '),
        ok:   c.bg('  OK  '),
        warn: c.by(' WARN '),
        err:  c.br(' FAIL '),
        wait: c.bm(' WAIT '),
        sys:  c.bw(' SYS  ')
    }
    console.log(`   ${ts} ${tag[level]} ${c.gr('│')} ${message}`)
}

printBanner()

async function startBot() {
    log('info', 'Initializing bot...')
    
    try {
        await fs.promises.mkdir('temp', { recursive: true })
        
        const { state, saveCreds } = await useMultiFileAuthState("sessionlang")
        const { version, isLatest } = await fetchLatestBaileysVersion()
        
        log('info', `WA Version: ${chalk.white(version.join('.'))} ${isLatest ? chalk.green('(latest)') : chalk.yellow('(outdated)')}`)

        const silentLogger = pino({ level: 'silent' })
        
        const lang = makeWASocket({
            version,
            logger: silentLogger,
            printQRInTerminal: !global.pairing,
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, silentLogger)
            },
            connectTimeoutMs: 60000,
            generateHighQualityLinkPreview: true,
            markOnlineOnConnect: true,
            getMessage: async (key) => {
                return proto.Message.create({})
            }
        });

        // Store lang instance globally
        global.lang = lang;
        
        // LID ↔ Phone Number mapping for Baileys v7
        if (!global.lidMap) global.lidMap = {}
        
        lang.ev.on('contacts.upsert', (contacts) => {
            for (const contact of contacts) {
                // Map any available lid↔phone relationships
                if (contact.id && contact.lid) {
                    global.lidMap[contact.lid] = contact.id
                    global.lidMap[contact.id] = contact.lid
                }
                // Also try id↔pnJid mapping
                if (contact.pnJid && contact.id) {
                    global.lidMap[contact.id] = contact.pnJid
                    global.lidMap[contact.pnJid] = contact.id
                }
            }
            log('info', `Contacts synced: ${c.w(Object.keys(global.lidMap).length + ' mappings')}`)
        })
        
        lang.ev.on('contacts.update', (updates) => {
            for (const update of updates) {
                if (update.id && update.lid) {
                    global.lidMap[update.lid] = update.id
                    global.lidMap[update.id] = update.lid
                }
                if (update.pnJid && update.id) {
                    global.lidMap[update.id] = update.pnJid
                    global.lidMap[update.pnJid] = update.id
                }
            }
        })
        
        // Also listen for messaging-history for LID mappings
        lang.ev.on('messaging-history.set', ({ contacts }) => {
            if (contacts) {
                for (const contact of contacts) {
                    if (contact.id && contact.lid) {
                        global.lidMap[contact.lid] = contact.id
                        global.lidMap[contact.id] = contact.lid
                    }
                    if (contact.pnJid && contact.id) {
                        global.lidMap[contact.id] = contact.pnJid
                        global.lidMap[contact.pnJid] = contact.id
                    }
                }
                log('info', `History sync: ${c.w(Object.keys(global.lidMap).length + ' mappings')}`)
            }
        })

        let pairingRequested = false

        lang.ev.on('creds.update', saveCreds)
        
        lang.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update

            // Handle pairing code request when QR is generated
            if (qr && global.pairing && !pairingRequested && !lang.authState.creds.registered) {
                pairingRequested = true
                log('wait', 'Waiting for phone number input...')
                console.log('')
                const nomer = await question(`   ${c.bg('?')} ${c.w('Enter WhatsApp number')} ${c.gr('(e.g. 628xxx):')} `)
                log('wait', 'Requesting pairing code...')
                try {
                    const code = await lang.requestPairingCode(nomer.replace(/\D/g, ''))
                    const formatted = code.match(/.{1,4}/g)?.join(' - ')
                    console.log('')
                    console.log(`   ${c.gr('┌─────────────────────────────────────┐')}`)
                    console.log(`   ${c.gr('│')}  ${c.bg('PAIRING CODE')}  ${c.bw(formatted)}${' '.repeat(Math.max(0, 19 - formatted.length))}${c.gr('│')}`)
                    console.log(`   ${c.gr('└─────────────────────────────────────┘')}`)
                    console.log('')
                    log('info', `Link: ${c.w('WhatsApp > Linked Devices > Link with Phone Number')}`)
                } catch (error) {
                    log('err', `Pairing failed: ${error.message}`)
                    process.exit(1)
                }
            }
            
            if (connection === 'close') {
                const reason = new Boom(lastDisconnect?.error)?.output?.statusCode

                const reconnectReasons = [
                    DisconnectReason.connectionClosed,
                    DisconnectReason.connectionLost,
                    DisconnectReason.restartRequired,
                    DisconnectReason.timedOut
                ]

                if (reason === DisconnectReason.loggedOut) {
                    log('err', 'Session logged out. Please delete sessionlang folder and restart.')
                    process.exit(1)
                } else if (reason === DisconnectReason.badSession) {
                    log('err', 'Bad session detected. Delete sessionlang folder and restart.')
                    process.exit(1)
                } else if (reason === DisconnectReason.connectionReplaced) {
                    log('err', 'Connection replaced by another session.')
                    process.exit(1)
                } else if (reconnectReasons.includes(reason)) {
                    log('warn', `Disconnected (${reason}). Reconnecting...`)
                    startBot()
                } else {
                    log('warn', `Connection closed (${reason || 'unknown'}). Reconnecting...`)
                    startBot()
                }
            }

            if (connection === 'connecting') {
                log('wait', 'Connecting to WhatsApp...')
            }

            if (connection === 'open') {
                const botNumber = lang.user.id.split(':')[0]
                const botName = lang.user.name || 'Unknown'
                
                console.log('')
                log('ok', `${c.bg('Connected')} ${c.gr('as')} ${c.bw(botName)}`)
                console.log('')
                console.log(`   ${c.gr('┌─────────────────────────────────────┐')}`)
                console.log(`   ${c.gr('│')}  ${c.bg('Number')}${c.gr('....')}${c.w(botNumber)}${' '.repeat(Math.max(0, 23 - botNumber.length))}${c.gr('│')}`)
                console.log(`   ${c.gr('│')}  ${c.bg('Name')}${c.gr('......')}${c.w(botName)}${' '.repeat(Math.max(0, 23 - botName.length))}${c.gr('│')}`)
                console.log(`   ${c.gr('│')}  ${c.bg('Status')}${c.gr('....')}${c.g('Online')}${' '.repeat(17)}${c.gr('│')}`)
                console.log(`   ${c.gr('│')}  ${c.bg('Uptime')}${c.gr('....')}${c.w('0s')}${' '.repeat(21)}${c.gr('│')}`)
                console.log(`   ${c.gr('└─────────────────────────────────────┘')}`)
                console.log('')
                console.log(`   ${c.gr('─'.repeat(55))}`)
                console.log(`   ${c.gr('Incoming messages:')}`)
                console.log('')
                
                // Check if owner LID is already registered
                const ownerLidPath = path.join(__dirname, 'database', 'ownerLid.json')
                let ownerLids = []
                try { ownerLids = JSON.parse(fs.readFileSync(ownerLidPath, 'utf-8')) } catch {}
                
                const ownerJid = `${global.ownerNumber[0].split('@')[0].split(':')[0]}@s.whatsapp.net`
                
                if (ownerLids.length === 0) {
                    // First time - send verification code
                    const code = Math.random().toString(36).substring(2, 8).toUpperCase()
                    global.ownerVerifyCode = code
                    try {
                        await lang.sendMessage(ownerJid, {
                            text: `*Bot Online*\n\n` +
                                `Bot berhasil terhubung!\n` +
                                `Waktu: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}\n\n` +
                                `⚠️ *Verifikasi Owner*\n` +
                                `Kirim kode berikut untuk verifikasi:\n\n` +
                                `*${code}*\n\n` +
                                `_Balas dengan kode di atas (sekali saja)_`
                        })
                        log('wait', `Owner verify code sent: ${c.w(code)}`)
                    } catch (error) {
                        log('warn', 'Failed to send verification to owner')
                    }
                } else {
                    log('info', `Owner LID: ${c.w(ownerLids[0].lid)}`)
                    try {
                        await lang.sendMessage(ownerJid, {
                            text: `*Bot Online*\n\nBot berhasil terhubung!\nWaktu: ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}`
                        })
                    } catch (error) {
                        log('warn', 'Failed to send notification to owner')
                    }
                }
                
                // Scheduler auto-split setiap Minggu 07:00 WIB
                if (!global.splitSchedulerStarted) {
                    global.splitSchedulerStarted = true
                    const startSplitScheduler = () => {
                        const moment = require('moment-timezone')
                        const checkSplit = () => {
                            const now = moment().tz('Asia/Jakarta')
                            if (now.day() === 0 && now.hour() === 7 && now.minute() === 0) {
                                const { autoSplit } = require('./plugins/split')
                                autoSplit(lang).catch(() => {})
                                log('info', 'Auto-split mingguan dijalankan')
                            }
                        }
                        setInterval(checkSplit, 60 * 1000)
                        log('info', 'Split scheduler started (Minggu 07:00 WIB)')
                    }
                    startSplitScheduler()
                }
            }
        })

        lang.getFile = async (PATH, returnAsFilename) => {
            let res, filename
            let data = Buffer.isBuffer(PATH) ? PATH : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split`,`[1], 'base64') : /^https?:\/\//.test(PATH) ? await (res = await fetch(PATH)).buffer() : fs.existsSync(PATH) ? (filename = PATH, fs.readFileSync(PATH)) : typeof PATH === 'string' ? PATH : Buffer.alloc(0)
            if (!Buffer.isBuffer(data)) throw new TypeError('Result is not a buffer')
            let type = await FileType.fromBuffer(data) || {
                mime: 'application/octet-stream',
                ext: '.bin'
            }
            if (data && returnAsFilename && !filename) (filename = path.join(__dirname, './temp/' + new Date * 1 + '.' + type.ext), await fs.promises.writeFile(filename, data))
            return {
                res,
                filename,
                ...type,
                data
            }
        }

        lang.downloadMediaMessage = async (message) => {
            let mime = (message.msg || message).mimetype || ''
            let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
            const stream = await downloadContentFromMessage(message, messageType)
            let buffer = Buffer.from([])
            for await (const chunk of stream) {
                buffer = Buffer.concat([buffer, chunk])
            }
            return buffer
        }

        lang.sendButtonMsg = async (jid, content = {}, options = {}) => {
            const { text, caption, footer = '', headerType = 1, ai, contextInfo = {}, buttons = [], mentions = [], ...media } = content;
            const msg = await generateWAMessageFromContent(jid, {
                viewOnceMessage: {
                    message: {
                        messageContextInfo: {
                            deviceListMetadata: {},
                            deviceListMetadataVersion: 2,
                        },
                        buttonsMessage: {
                            ...(media && typeof media === 'object' && Object.keys(media).length > 0 ? await generateWAMessageContent(media, {
                                upload: lang.waUploadToServer
                            }) : {}),
                            contentText: text || caption || '',
                            footerText: footer,
                            buttons,
                            headerType: media && Object.keys(media).length > 0 ? Math.max(...Object.keys(media).map((a) => ({ document: 3, image: 4, video: 5, location: 6 })[a] || headerType)) : headerType,
                            contextInfo: {
                                ...contextInfo,
                                ...options.contextInfo,
                                mentionedJid: options.mentions || mentions,
                                ...(options.quoted ? {
                                    stanzaId: options.quoted.key.id,
                                    remoteJid: options.quoted.key.remoteJid,
                                    participant: options.quoted.key.participant || options.quoted.key.remoteJid,
                                    fromMe: options.quoted.key.fromMe,
                                    quotedMessage: options.quoted.message
                                } : {})
                            }
                        }
                    }
                }
            }, {});
            const hasil = await lang.relayMessage(msg.key.remoteJid, msg.message, {
                messageId: msg.key.id,
                additionalNodes: [{
                    tag: 'biz',
                    attrs: {},
                    content: [{
                        tag: 'interactive',
                        attrs: {
                            type: 'native_flow',
                            v: '1'
                        },
                        content: [{
                            tag: 'native_flow',
                            attrs: {
                                name: 'quick_reply'
                            }
                        }]
                    }]
                }, ...(ai ? [{ attrs: { biz_bot: '1' }, tag: 'bot' }] : [])]
            })
            return msg
        }

        lang.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
            let type = await lang.getFile(path, true)
            let {
                res,
                data: file,
                filename: pathFile
            } = type
            if (res && res.status !== 200 || file.length <= 65536) {
                try {
                    throw {
                        json: JSON.parse(file.toString())
                    }
                }
                catch (e) {
                    if (e.json) throw e.json
                }
            }
            let opt = {
                filename
            }
            if (quoted) opt.quoted = quoted
            if (!type) options.asDocument = true
            let mtype = '',
                mimetype = type.mime,
                convert
            if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker'
            else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image'
            else if (/video/.test(type.mime)) mtype = 'video'
            else if (/audio/.test(type.mime)) (
                convert = await toAudio(file, type.ext),
                file = convert.data,
                pathFile = convert.filename,
                mtype = 'audio',
                mimetype = 'audio/ogg; codecs=opus'
            )
            else mtype = 'document'
            if (options.asDocument) mtype = 'document'

            delete options.asSticker
            delete options.asLocation
            delete options.asVideo
            delete options.asDocument
            delete options.asImage

            let message = {
                ...options,
                caption,
                ptt,
                [mtype]: {
                    url: pathFile
                },
                mimetype,
                fileName: filename || pathFile.split('/').pop()
            }
            let m
            try {
                m = await lang.sendMessage(jid, message, {
                    ...opt,
                    ...options
                })
            }
            catch (e) {
                //console.error(e)
                m = null
            }
            finally {
                if (!m) m = await lang.sendMessage(jid, {
                    ...message,
                    [mtype]: file
                }, {
                    ...opt,
                    ...options
                })
                file = null
                return m
            }
        }

        lang.getName = (jid, withoutContact = false) => {
            id = lang.decodeJid(jid)
            withoutContact = lang.withoutContact || withoutContact
            let v
            if (id.endsWith("@g.us")) return new Promise(async (resolve) => {
                v = {}
                if (!(v.name || v.subject)) v = lang.groupMetadata(id) || {}
                resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'))
            })
            else v = id === '0@s.whatsapp.net' ? {
                id,
                name: 'WhatsApp'
            } : id === lang.decodeJid(lang.user.id) ?
                lang.user :
                {}
            return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
        }

        lang.sendContact = async (jid, kon, quoted = '', opts = {}) => {
            let list = []
            for (let i of kon) {
                list.push({
                    displayName: await lang.getName(i + '@s.whatsapp.net'),
                    vcard: `BEGIN:VCARD\nVERSION:3.0\nN:${await lang.getName(i + '@s.whatsapp.net')}\nFN:${await lang.getName(i + '@s.whatsapp.net')}\nitem1.TEL;waid=${i}:${i}\nitem1.X-ABLabel:Ponsel\nitem2.EMAIL;type=INTERNET:kawaii@chiwa.id\nitem2.X-ABLabel:Email\nitem3.URL:https://chiwa.id\nitem3.X-ABLabel:Instagram\nitem4.ADR:;;Indonesia;;;;\nitem4.X-ABLabel:Region\nEND:VCARD`
                })
            }
            lang.sendMessage(jid, { contacts: { displayName: `${list.length} Kontak`, contacts: list }, ...opts }, { quoted })
        }

        lang.decodeJid = (jid) => {
            if (!jid) return jid
            if (/:\d+@/gi.test(jid)) {
                let decode = jidDecode(jid) || {}
                return decode.user && decode.server && decode.user + '@' + decode.server || jid
            } else return jid
        }

        lang.sendText = (jid, text, quoted = '', options) => lang.sendMessage(jid, { text: text, ...options }, { quoted, ...options })

        lang.sendMedia = async (jid, path, fileName = '', caption = '', quoted = '', options = {}) => {
            let types = await lang.getFile(path, true)
            let { mime, ext, res, data, filename } = types
            if (res && res.status !== 200 || file.length <= 65536) {
                try { throw { json: JSON.parse(file.toString()) } }
                catch (e) { if (e.json) throw e.json }
            }
            let type = '', mimetype = mime, pathFile = filename
            if (options.asDocument) type = 'document'
            if (options.asSticker || /webp/.test(mime)) {
                let media = { mimetype: mime, data }
                pathFile = await writeExif(media, { packname: options.packname ? options.packname : global.packname, author: options.author ? options.author : global.author, categories: options.categories ? options.categories : [] })
                await fs.promises.unlink(filename)
                type = 'sticker'
                mimetype = 'image/webp'
            }
            else if (/image/.test(mime)) type = 'image'
            else if (/video/.test(mime)) type = 'video'
            else if (/audio/.test(mime)) type = 'audio'
            else type = 'document'
            await lang.sendMessage(jid, { [type]: { url: pathFile }, caption, mimetype, fileName, ...options }, { quoted, ...options })
            return fs.promises.unlink(pathFile)
        }

        lang.ev.on('messages.upsert', async chatUpdate => {
            try {
                for (let messages of chatUpdate.messages) {
                    if (!messages.message) return
                    messages.message = (Object.keys(messages.message)[0] === 'ephemeralMessage') ? messages.message.ephemeralMessage.message : messages.message
                    if (messages.key && messages.key.remoteJid === 'status@broadcast') return
                    if (messages.key.id.startsWith('BAE5') && messages.key.id.length === 16) return
                    const m = messageParser(lang, messages)
                    require("./langs")(lang, m, chatUpdate, messages)
                }
            } catch (err) {
                log('err', `Message processing: ${err.message}`)
            }
        })

        lang.ev.on('contacts.update', update => {
            for (let contact of update) {
                let id = lang.decodeJid(contact.id)
                // Store contact info in memory if needed
            }
        })

        // Handle group updates
        lang.ev.on('groups.update', async (updates) => {
            for (const update of updates) {
                try {
                    // Handle group updates if needed
                } catch (error) {
                    log('err', `Group update: ${error.message}`)
                }
            }
        });

        // Handle participants update  
        lang.ev.on('group-participants.update', async (update) => {
            try {
                // Handle participant updates if needed
            } catch (error) {
                log('err', `Participant update: ${error.message}`)
            }
        });

    } catch (error) {
        log('err', `Fatal: ${error.message}`)
        process.exit(1)
    }
}

// Handle graceful shutdown
function gracefulShutdown(signal) {
    console.log('')
    log('sys', `${c.y(signal)} ${c.gr('received. Shutting down...')}`)
    if (global.lang) {
        try {
            if (global.lang.ws && global.lang.ws.readyState === 1) {
                global.lang.ws.close()
            }
            global.lang = null
        } catch (error) {
            // Silently handle shutdown errors
        }
    }
    setTimeout(() => process.exit(0), 1000)
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))

process.on('uncaughtException', (error) => {
    log('err', `Uncaught: ${error.message}`)
})

process.on('unhandledRejection', (error) => {
    log('err', `Unhandled: ${error.message}`)
})

startBot().catch(error => {
    log('err', `Fatal: ${error.message}`)
    process.exit(1)
})