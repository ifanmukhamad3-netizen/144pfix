const mongoose = require('mongoose');

async function connectDatabase(uri) {
    if (!uri) {
        throw new Error('MONGODB_URI belum diatur. Salin .env.example ke .env dan periksa connection string MongoDB.');
    }

    try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
        console.log(`MongoDB terhubung ke database "${mongoose.connection.name}".`);
    } catch (error) {
        throw new Error(
            `Tidak dapat terhubung ke MongoDB. Periksa MONGODB_URI, kredensial database, dan Network Access di MongoDB Atlas. Detail: ${error.message}`
        );
    }
}

module.exports = { connectDatabase };
