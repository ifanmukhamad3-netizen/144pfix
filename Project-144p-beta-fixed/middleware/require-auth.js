const mongoose = require('mongoose');

function requireAuthenticated(request, response, next) {
    if (!mongoose.isValidObjectId(request.session.user?.id)) {
        return response.status(401).json({ message: 'Silakan masuk untuk menggunakan fitur ini.' });
    }

    return next();
}

module.exports = { requireAuthenticated };
