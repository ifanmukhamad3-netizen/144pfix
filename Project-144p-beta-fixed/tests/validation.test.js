const test = require('node:test');
const assert = require('node:assert/strict');
const { validateLogin, validateRegistration } = require('../lib/validation');

test('registration normalizes valid name and email', () => {
    const result = validateRegistration({
        name: '  Pengguna 144p  ',
        email: '  USER@example.com ',
        password: 'secure-password',
        confirmPassword: 'secure-password',
    });

    assert.deepEqual(result.errors, []);
    assert.equal(result.name, 'Pengguna 144p');
    assert.equal(result.email, 'user@example.com');
});

test('registration rejects invalid required fields and confirmation', () => {
    const result = validateRegistration({
        name: ' ',
        email: 'not-an-email',
        password: 'short',
        confirmPassword: 'different',
    });

    assert.equal(result.errors.length, 4);
});

test('registration rejects passwords exceeding bcrypt byte limit', () => {
    const password = 'é'.repeat(37);
    const result = validateRegistration({
        name: 'Pengguna',
        email: 'user@example.com',
        password,
        confirmPassword: password,
    });

    assert.ok(result.errors.some((error) => error.includes('72 byte')));
});

test('login normalizes valid email and rejects malformed credentials', () => {
    assert.deepEqual(
        validateLogin({ email: ' USER@example.com ', password: 'password' }),
        { email: 'user@example.com', password: 'password' }
    );
    assert.equal(validateLogin({ email: 'invalid', password: 'password' }).error, 'Email atau password salah.');
});

test('forgot password validates email', () => {
    const { validateForgotPassword } = require('../lib/validation');
    assert.equal(validateForgotPassword({ email: ' USER@example.com ' }).email, 'user@example.com');
    assert.ok(validateForgotPassword({ email: 'salah' }).error);
    assert.ok(validateForgotPassword({}).error);
});

test('reset password validates token format and password confirmation', () => {
    const { validateResetPassword } = require('../lib/validation');
    const ok = validateResetPassword({ token: 'a'.repeat(64), password: 'password-baru', confirmPassword: 'password-baru' });
    assert.deepEqual(ok.errors, []);
    const bad = validateResetPassword({ token: 'xyz', password: 'pendek', confirmPassword: 'beda' });
    assert.equal(bad.errors.length, 3);
});
