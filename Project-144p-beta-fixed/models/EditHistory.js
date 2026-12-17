const mongoose = require('mongoose');

const projectSettingsSchema = new mongoose.Schema({
    quality: { type: Number, required: true, min: 0, max: 100 },
    saturation: { type: Number, required: true, min: 0, max: 200 },
    hue: { type: Number, required: true, min: 0, max: 360 },
    rotation: { type: Number, required: true, enum: [0, 90, 180, 270] },
    flipHorizontal: { type: Number, required: true, enum: [-1, 1] },
    flipVertical: { type: Number, required: true, enum: [-1, 1] },
    cropAspect: { type: String, required: true, enum: ['original', 'square', '3:4', '9:16'] },
    cropZoom: { type: Number, required: true, min: 1, max: 4 },
    cropOffsetX: { type: Number, required: true, min: -100000, max: 100000 },
    cropOffsetY: { type: Number, required: true, min: -100000, max: 100000 },
    upscale: { type: Number, required: true, enum: [1, 2, 4, 8] },
    caption: { type: String, default: '', maxlength: 160 },
    captionSize: { type: Number, required: true, min: 24, max: 180 },
    text: { type: String, default: '', maxlength: 80 },
    textPosition: { type: String, required: true, enum: ['top', 'center', 'bottom'] },
    textColor: { type: String, required: true, match: /^#[0-9a-f]{6}$/iu },
    textSize: { type: Number, required: true, min: 24, max: 180 },
    textApplied: { type: Boolean, required: true },
}, { _id: false, strict: 'throw' });

const editHistorySchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
    },
    projectName: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
    },
    sourceFilename: {
        type: String,
        required: true,
        maxlength: 180,
    },
    sourceAssetId: {
        type: String,
        required: true,
        match: /^[a-f0-9-]{36}\.(?:jpg|png|webp)$/u,
    },
    thumbnailAssetId: {
        type: String,
        required: true,
        match: /^[a-f0-9-]{36}\.(?:jpg|png|webp)$/u,
    },
    resultAssetId: {
        type: String,
        required: true,
        match: /^[a-f0-9-]{36}\.jpg$/u,
    },
    sourceMime: {
        type: String,
        required: true,
        enum: ['image/jpeg', 'image/png', 'image/webp'],
    },
    format: {
        type: String,
        required: true,
        enum: ['jpeg'],
        default: 'jpeg',
    },
    status: {
        type: String,
        required: true,
        enum: ['saved'],
        default: 'saved',
    },
    settings: {
        type: projectSettingsSchema,
        required: true,
    },
}, { timestamps: true, strict: 'throw' });

editHistorySchema.index({ userId: 1, updatedAt: -1 });

module.exports = mongoose.models.EditHistory || mongoose.model('EditHistory', editHistorySchema);
