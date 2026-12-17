const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const RESET_TOKEN_PATTERN = /^[a-f0-9]{64}$/u;

function validateRegistration(body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmation = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
    const errors = [];

    if (Array.from(name).length < 1 || Array.from(name).length > 100) {
        errors.push('Nama wajib diisi dan maksimal 100 karakter.');
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        errors.push('Masukkan alamat email yang valid.');
    }
    if (Array.from(password).length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
        errors.push('Password harus minimal 8 karakter dan maksimal 72 byte.');
    }
    if (password !== confirmation) {
        errors.push('Konfirmasi password tidak cocok.');
    }

    return { errors, name, email, password };
}

function validateLogin(body) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (email.length > 254 || !EMAIL_PATTERN.test(email) || password.length === 0) {
        return { error: 'Email atau password salah.' };
    }

    return { email, password };
}

function validateForgotPassword(body) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        return { error: 'Masukkan alamat email yang valid.' };
    }

    return { email };
}

function validateResetPassword(body) {
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmation = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
    const errors = [];

    if (!RESET_TOKEN_PATTERN.test(token)) {
        errors.push('Tautan reset password tidak valid atau sudah kedaluwarsa. Minta tautan baru.');
    }
    if (Array.from(password).length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
        errors.push('Password harus minimal 8 karakter dan maksimal 72 byte.');
    }
    if (password !== confirmation) {
        errors.push('Konfirmasi password tidak cocok.');
    }

    return { errors, token, password };
}

module.exports = {
    validateForgotPassword,
    validateLogin,
    validateRegistration,
    validateResetPassword,
};
