const mysql = require('mysql2');
const dotenv = require('dotenv');

dotenv.config();

const db = mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: 'mini_facebook'
});

db.connect(err => {
    if (err) {
        console.error('Erreur de connexion à MySQL:', err);
        throw err;
    }
    console.log('Connecté à MySQL via EasyPHP');
});

module.exports = db;