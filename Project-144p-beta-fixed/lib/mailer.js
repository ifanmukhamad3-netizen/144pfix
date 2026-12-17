let nodemailer = null;
let warnedNotConfigured = false;

function loadNodemailer() {
    if (!nodemailer) {
        // Nodemailer hanya dibutuhkan saat layanan email dikonfigurasi.
        nodemailer = require('nodemailer');
    }
    return nodemailer;
}

function getMailConfig() {
    const port = Number(process.env.SMTP_PORT) || 587;
    return {
        host: process.env.SMTP_HOST || '',
        port,
        secure: process.env.SMTP_SECURE === 'true' || port === 465,
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
        from: process.env.MAIL_FROM || '',
    };
}

function isMailConfigured() {
    const config = getMailConfig();
    return Boolean(config.host && config.from);
}

async function sendPasswordResetEmail({ to, name, resetUrl }) {
    if (!isMailConfigured()) {
        if (!warnedNotConfigured) {
            warnedNotConfigured = true;
            console.warn('Layanan email belum dikonfigurasi (SMTP_HOST dan MAIL_FROM). Email reset password tidak dikirim.');
        }
        return { sent: false, reason: 'not-configured' };
    }

    const config = getMailConfig();
    const transportOptions = {
        host: config.host,
        port: config.port,
        secure: config.secure,
    };
    if (config.user) {
        transportOptions.auth = { user: config.user, pass: config.pass };
    }

    const transporter = loadNodemailer().createTransport(transportOptions);
    const greeting = name ? `Halo ${name},` : 'Halo,';

    try {
        await transporter.sendMail({
            from: config.from,
            to,
            subject: 'Atur ulang password PROJECT 144p',
            text: [
                greeting,
                '',
                'Kami menerima permintaan untuk mengatur ulang password akun PROJECT 144p kamu.',
                'Buka tautan berikut untuk membuat password baru (berlaku 15 menit dan hanya dapat digunakan satu kali):',
                resetUrl,
                '',
                'Jika kamu tidak meminta ini, abaikan email ini. Password kamu tidak akan berubah.',
            ].join('\n'),
            html: [
                `<p>${greeting}</p>`,
                '<p>Kami menerima permintaan untuk mengatur ulang password akun PROJECT 144p kamu.</p>',
                '<p>Buka tautan berikut untuk membuat password baru (berlaku 15 menit dan hanya dapat digunakan satu kali):</p>',
                `<p><a href="${resetUrl}">${resetUrl}</a></p>`,
                '<p>Jika kamu tidak meminta ini, abaikan email ini. Password kamu tidak akan berubah.</p>',
            ].join(''),
        });
        return { sent: true };
    } catch (error) {
        console.error('Gagal mengirim email reset password:', error.message);
        return { sent: false, reason: 'send-failed' };
    }
}

module.exports = { isMailConfigured, sendPasswordResetEmail };
