const chalk = require('chalk')
const { proto, generateWAMessageFromContent } = require("@whiskeysockets/baileys")
const fs = require('fs')
const path = require('path')
const levenshtein = require('fast-levenshtein');
require('./settings')

module.exports = lang = async (lang, m, chatUpdate, messages) => {
    const cleanJid = (jid) => (jid || '').split('@')[0].split(':')[0]
    
    // Load persisted owner LIDs
    const ownerLidPath = path.join(__dirname, 'database', 'ownerLid.json')
    let ownerLids = []
    try { ownerLids = JSON.parse(fs.readFileSync(ownerLidPath, 'utf-8')) } catch {}
    
    const ownerNumbers = global.ownerNumber.map(n => cleanJid(n))
    const senderNumber = cleanJid(m.sender)
    const chatNumber = !m.isGroup ? cleanJid(m.chat) : ''
    const storedLids = ownerLids.map(o => o.lid)
    
    let isOwner = ownerNumbers.includes(senderNumber) || ownerNumbers.includes(chatNumber) || storedLids.includes(m.sender) || (!m.isGroup && storedLids.includes(m.chat))
    
    // Handle owner LID verification (one-time)
    if (!isOwner && !m.isGroup && !m.fromMe && m.sender?.endsWith('@lid') && global.ownerVerifyCode) {
        const bodyText = (m.text || '').trim()
        if (bodyText === global.ownerVerifyCode) {
            // Verified! Store LID permanently
            ownerLids.push({ phone: 'owner', lid: m.sender, verifiedAt: new Date().toISOString() })
            fs.writeFileSync(ownerLidPath, JSON.stringify(ownerLids, null, 2))
            global.ownerVerifyCode = null
            isOwner = true
            m.reply('*Verifikasi berhasil!* LID tersimpan. Bot sekarang mengenali anda sebagai owner.')
        }
    }
    const isRegistered = true
    const prefix = global.prefix;
    var body = m?.message?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
        ? JSON.parse(m.message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson).id
        : m?.message?.conversation ||
        m?.message?.imageMessage?.caption ||
        m?.message?.videoMessage?.caption ||
        m?.message?.extendedTextMessage?.text ||
        m?.message?.buttonsResponseMessage?.selectedButtonId ||
        m?.message?.listResponseMessage?.singleSelectReply?.selectedRowId ||
        m?.message?.templateButtonReplyMessage?.selectedId ||
        m?.message?.buttonsResponseMessage?.selectedButtonId ||
        m?.message?.listResponseMessage?.singleSelectReply?.selectedRowId ||
        m?.text || "";
    const args = body.trim().split(/ +/).slice(1);
    var budy = (typeof m.text == 'string' ? m.text : '');
    const text = args.join(" ");
    const isCmd = body.startsWith(prefix);
    const moment = require('moment-timezone')
    const time = moment(Date.now()).tz('Asia/Jakarta').locale('id').format('HH:mm:ss z')
    const groupMetadata = m.isGroup ? await lang.groupMetadata(m.chat).catch(e => { }) : ''
    const command = isCmd ? body.slice(prefix.length).trim().split(' ').shift().toLowerCase() : "";
    const groupName = m.isGroup ? groupMetadata?.subject : ''
    
    if (m.message) {
        const msgPreview = (budy.slice(0, 50) || m.mtype).replace(/\n/g, ' ')
        const sender = m.pushName || m.sender.split('@')[0]
        const chat = groupName || 'Private'
        console.log(`   ${chalk.gray(time)} ${chalk.bold.cyan(' MSG  ')} ${chalk.gray('│')} ${chalk.green(sender)} ${chalk.gray('@')} ${chalk.white(chat)} ${chalk.gray('→')} ${chalk.gray(msgPreview)}`)
    }
    
    if (isCmd && !isRegistered && command !== 'register') return m.reply(`╭───〔 BELUM TERDAFTAR 〕───
┊ _Silahkan daftar terlebih_
┊ _dahulu untuk menggunakan bot_
┊
┊ _Ketik ${prefix}register untuk_
┊ _mendaftar_
╰───────────────────
`)

    // Handle "ambil" tanpa prefix (format: "ambil, <link>" atau "ambil <link>")
    const bodyLower = body.toLowerCase().trim()
    if (bodyLower.startsWith('ambil')) {
        const ambilText = body.replace(/^ambil[,\s]*/i, '').trim()
        const ambilModule = require('./plugins/ambil')
        await ambilModule(lang, m, { isOwner, text: ambilText })
        return
    }
    
    // Handle "menu" - tampilkan menu interaktif
    if (bodyLower.match(/^(?:\.)?menu$/)) {
        const menuModule = require('./plugins/menu')
        await menuModule(lang, m)
        return
    }
    
    // Handle "add" / "addsaldo" - tambah saldo (dengan atau tanpa bukti gambar)
    const addMatch = bodyLower.match(/^(?:\.)?add(?:saldo)?(?:\s+(.*))?$/)
    if (addMatch) {
        const addText = addMatch[1] || ''
        const addsaldoModule = require('./plugins/addsaldo')
        await addsaldoModule(lang, m, { groupMetadata, text: addText })
        return
    }
    
    // Handle "min" / "minsaldo" - kurang saldo / pengeluaran
    const minMatch = bodyLower.match(/^(?:\.)?min(?:saldo)?(?:\s+(.*))?$/)
    if (minMatch) {
        const minText = minMatch[1] || ''
        const minsaldoModule = require('./plugins/minsaldo')
        await minsaldoModule(lang, m, { groupMetadata, text: minText })
        return
    }
    
    // Handle "out" - pengeluaran operasional
    const outMatch = bodyLower.match(/^(?:\.)?out(?:\s+(.*))?$/)
    if (outMatch) {
        const outText = outMatch[1] || ''
        const outModule = require('./plugins/out')
        await outModule(lang, m, { groupMetadata, text: outText })
        return
    }
    
    // Handle "rekap" - rekap transaksi
    const rekapMatch = bodyLower.match(/^(?:\.)?rekap(?:\s+(.*))?$/)
    if (rekapMatch) {
        const rekapText = rekapMatch[1] || ''
        const rekapModule = require('./plugins/rekap')
        await rekapModule(lang, m, { groupMetadata, text: rekapText })
        return
    }
    
    // Handle "split" - bagi hasil
    if (bodyLower.match(/^(?:\.)?split$/)) {
        const splitModule = require('./plugins/split')
        await splitModule(lang, m, { groupMetadata })
        return
    }
    
    // Handle "riwayat" - riwayat transaksi
    const riwayatMatch = bodyLower.match(/^(?:\.)?riwayat(?:\s+(.*))?$/)
    if (riwayatMatch) {
        const riwayatText = riwayatMatch[1] || ''
        const riwayatModule = require('./plugins/riwayat')
        await riwayatModule(lang, m, { groupMetadata, text: riwayatText })
        return
    }
    
    // Handle "hapus" - hapus transaksi
    const hapusMatch = bodyLower.match(/^(?:\.)?hapus(?:\s+(.*))?$/)
    if (hapusMatch) {
        const hapusText = hapusMatch[1] || ''
        const hapusModule = require('./plugins/hapus')
        await hapusModule(lang, m, { groupMetadata, text: hapusText })
        return
    }
    
    // Handle "note" - catatan bisnis
    const noteMatch = bodyLower.match(/^(?:\.)?note(?:\s+(.*))?$/)
    if (noteMatch) {
        const noteText = noteMatch[1] || ''
        const noteModule = require('./plugins/note')
        await noteModule(lang, m, { groupMetadata, text: noteText })
        return
    }
    
    // Handle "export" - export laporan
    const exportMatch = bodyLower.match(/^(?:\.)?export(?:\s+(.*))?$/)
    if (exportMatch) {
        const exportText = exportMatch[1] || ''
        const exportModule = require('./plugins/export')
        await exportModule(lang, m, { groupMetadata, text: exportText })
        return
    }
    
    // Handle "saldo" - cek saldo & ringkasan
    if (bodyLower.match(/^(?:\.)?saldo$/)) {
        const saldoModule = require('./plugins/saldo')
        await saldoModule(lang, m, { groupMetadata })
        return
    }

    const menu_data = require('./database/menu.json');
    const falias = (cmd) => {
        for (const category in menu_data) {
            for (const key in menu_data[category]) {
                if (key === cmd || menu_data[category][key].alias.includes(cmd)) {
                    return key;
                }
            }
        }
        return cmd;
    };

    const fc = (cmd) => {
        let bm = null;
        let hs = 0;

        for (const category in menu_data) {
            for (const key in menu_data[category]) {
                const distance = levenshtein.get(cmd, key);
                const ml = Math.max(cmd.length, key.length);
                const sml = ((ml - distance) / ml) * 100;

                if (sml > hs) {
                    hs = sml;
                    bm = key;
                }
            }
        }

        return { bm, hs };
    };

    try {
        if (command) {
            // Handle "ambil" dengan prefix (e.g. .ambil <link>)
            if (command === 'ambil') {
                const ambilModule = require('./plugins/ambil')
                await ambilModule(lang, m, { isOwner, text })
                return
            }
            const oc = falias(command);
            require(`./plugins/${oc}`)(lang, m, isRegistered, text, isOwner, command, prefix);
        }
    } catch (e) {
        if (e.code && e.code.includes('MODULE_NOT_FOUND')) {
            if (isRegistered && process.env.CORRECT_COMMAND === 'true') {
                const { bm, hs } = fc(command);
                if (bm && hs > 50) {
                    m.reply(`Perintah tidak ditemukan. Apakah kamu bermaksud *${bm}*? (${hs.toFixed(2)}% kecocokan)`);
                } else {
                    // Command not found and no good suggestion
                }
            }
        } else {
            console.log('Error:', e);
        }
    }

    switch (command) {
        // Add your commands here
    }
};

let file = require.resolve(__filename);
fs.watchFile(file, () => {
    fs.unwatchFile(file);
    console.log(chalk.redBright(`Update ${__filename}`));
    delete require.cache[file];
    require(file);
});

const pluginsDir = path.join(__dirname, 'plugins');

if (fs.existsSync(pluginsDir)) {
    fs.readdirSync(pluginsDir).forEach(file => {
        const pluginPath = path.join(pluginsDir, file);

        if (fs.lstatSync(pluginPath).isFile() && file.endsWith('.js')) {
            fs.watchFile(pluginPath, () => {
                fs.unwatchFile(pluginPath);
                console.log(chalk.greenBright(`Update detected in ${pluginPath}`));
                delete require.cache[require.resolve(pluginPath)];
                require(pluginPath);
            });
        }
    });
}

let chi = require.resolve('./database/menu.json');
fs.watchFile(chi, () => {
    fs.unwatchFile(chi);
    console.log(chalk.redBright(`Update ./database/menu.json`));
    delete require.cache[chi];
    require(chi);
});