const { createHash, randomBytes } = require('node:crypto');
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const mailer = require('../lib/mailer');
const { createCsrfToken, verifyCsrf } = require('../middleware/csrf');
const {
    validateForgotPassword,
    validateLogin,
    validateRegistration,
    validateResetPassword,
} = require('../lib/validation');

const router = Router();

const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const GENERIC_RESET_MESSAGE = 'Jika email tersebut terdaftar, kami sudah mengirim tautan untuk mengatur ulang password. Periksa kotak masuk dan folder spam.';
// Hash pengganti agar waktu respons login untuk email yang tidak terdaftar mirip dengan email terdaftar.
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7Q3l9u3qH3kb0Xj9rN8L6cB2z1yH8Uu';

function createLimiter(windowMs, limit, message) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: false,
        message: { message },
    });
}

const loginLimiter = createLimiter(15 * 60 * 1000, 8, 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.');
const registerLimiter = createLimiter(15 * 60 * 1000, 20, 'Terlalu banyak percobaan pendaftaran. Coba lagi dalam 15 menit.');
const forgotPasswordLimiter = createLimiter(15 * 60 * 1000, 5, 'Terlalu banyak permintaan reset password. Coba lagi dalam 15 menit.');
const resetPasswordLimiter = createLimiter(15 * 60 * 1000, 10, 'Terlalu banyak percobaan reset password. Coba lagi dalam 15 menit.');

function currentUser(user) {
    return { id: user.id, name: user.name, email: user.email };
}

function regenerateSession(request) {
    return new Promise((resolve, reject) => {
        request.session.regenerate((error) => error ? reject(error) : resolve());
    });
}

function saveSession(request) {
    return new Promise((resolve, reject) => {
        request.session.save((error) => error ? reject(error) : resolve());
    });
}

function hashToken(token) {
    return createHash('sha256').update(token).digest('hex');
}

function getAppUrl() {
    const configured = (process.env.APP_URL || '').trim();
    const base = configured || `http://localhost:${process.env.PORT || 3000}`;
    return base.replace(/\/+$/u, '');
}

router.get('/me', (request, response) => {
    response.json({
        authenticated: Boolean(request.session.user),
        user: request.session.user || null,
        csrfToken: createCsrfToken(request),
    });
});

router.post('/register', verifyCsrf, registerLimiter, async (request, response) => {
    const { errors, name, email, password } = validateRegistration(request.body || {});
    if (errors.length > 0) {
        return response.status(400).json({ message: errors[0], errors });
    }

    try {
        const passwordHash = await bcrypt.hash(password, 12);
        const user = await User.create({ name, email, password: passwordHash });
        return response.status(201).json({
            message: 'Pendaftaran berhasil. Silakan masuk.',
            user: currentUser(user),
        });
    } catch (error) {
        if (error.code === 11000) {
            return response.status(409).json({ message: 'Email tersebut sudah terdaftar.' });
        }
        if (error.name === 'ValidationError') {
            return response.status(400).json({ message: 'Data pendaftaran tidak valid.' });
        }
        throw error;
    }
});

router.post('/login', verifyCsrf, loginLimiter, async (request, response) => {
    const credentials = validateLogin(request.body || {});
    if (credentials.error) {
        return response.status(400).json({ message: credentials.error });
    }

    const user = await User.findOne({ email: credentials.email }).select('+password');
    const passwordMatches = await bcrypt.compare(credentials.password, user ? user.password : DUMMY_HASH);
    if (!user || !passwordMatches) {
        return response.status(401).json({ message: 'Email atau password salah.' });
    }

    await regenerateSession(request);
    request.session.user = currentUser(user);
    createCsrfToken(request);
    await saveSession(request);

    return response.json({ message: 'Login berhasil.', user: request.session.user });
});

router.post('/logout', verifyCsrf, (request, response, next) => {
    request.session.destroy((error) => {
        if (error) {
            return next(error);
        }

        response.clearCookie('144p.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
        });
        return response.json({ message: 'Logout berhasil.' });
    });
});

router.post('/forgot-password', verifyCsrf, forgotPasswordLimiter, async (request, response) => {
    const { error, email } = validateForgotPassword(request.body || {});
    if (error) {
        return response.status(400).json({ message: error });
    }

    const user = await User.findOne({ email });
    if (user) {
        const token = randomBytes(32).toString('hex');
        user.passwordResetTokenHash = hashToken(token);
        user.passwordResetExpires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
        await user.save();

        const resetUrl = `${getAppUrl()}/reset-password.html?token=${token}`;
        const emailResult = await mailer.sendPasswordResetEmail({
    to: user.email,
    name: user.name,
    resetUrl
});

console.log('[RESET PASSWORD] Hasil pengiriman email:', emailResult);
    }

    return response.json({ message: GENERIC_RESET_MESSAGE });
});

router.post('/reset-password', verifyCsrf, resetPasswordLimiter, async (request, response) => {
    const { errors, token, password } = validateResetPassword(request.body || {});
    if (errors.length > 0) {
        return response.status(400).json({ message: errors[0], errors });
    }

    const user = await User.findOne({
        passwordResetTokenHash: hashToken(token),
        passwordResetExpires: { $gt: new Date() },
    }).select('+password +passwordResetTokenHash +passwordResetExpires');

    if (!user) {
        return response.status(400).json({ message: 'Tautan reset password tidak valid atau sudah kedaluwarsa. Minta tautan baru.' });
    }

    user.password = await bcrypt.hash(password, 12);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    return response.json({ message: 'Password berhasil diubah. Silakan masuk dengan password baru.' });
});

module.exports = router;
