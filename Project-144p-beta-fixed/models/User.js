const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
    },
    email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
        maxlength: 254,
        unique: true,
    },
    password: {
        type: String,
        required: true,
        select: false,
    },
    passwordResetTokenHash: {
        type: String,
        default: undefined,
        select: false,
    },
    passwordResetExpires: {
        type: Date,
        default: undefined,
        select: false,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

userSchema.set('toJSON', {
    transform(document, result) {
        delete result.password;
        delete result.passwordResetTokenHash;
        delete result.passwordResetExpires;
        delete result.__v;
        return result;
    },
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
