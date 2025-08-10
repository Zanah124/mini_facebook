// index.js
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');
const http = require('http'); // Ajout pour créer le serveur HTTP
const { Server } = require('socket.io'); // Ajout pour Socket.IO

dotenv.config();

const app = express();
const server = http.createServer(app); // Créer un serveur HTTP
const io = new Server(server, {
  cors: {
    origin: 'http://localhost:3000',
    methods: ['GET', 'POST'],
  },
});

app.use(cors({ origin: 'http://localhost:3000' }));
app.use(express.json());

app.use('/uploads', express.static(path.join(__dirname, 'Uploads')));

// Importer la connexion à la base de données
const db = require('./db');

// Configurer Socket.IO
io.on('connection', (socket) => {
  console.log('Client connecté:', socket.id);
  socket.on('join', ({ userId }) => {
    socket.join(`user:${userId}`);
    console.log(`Utilisateur ${userId} a rejoint la salle user:${userId}`);
  });
});

// Stocker io dans app pour l'utiliser dans les routes
app.set('socketio', io);

// Importer et utiliser les routes
const userRoutes = require('./routes/users');
app.use('/api/users', userRoutes);

const commentRoutes = require('./routes/comments');
app.use('/api/comments', commentRoutes);

const postRoutes = require('./routes/posts');
app.use('/api/posts', postRoutes);

const groupRoutes = require('./routes/group');
app.use('/api/groups', groupRoutes);

const friendRoutes = require('./routes/friends');
app.use('/api/friends', friendRoutes);

const messageRoutes = require('./routes/messages');
app.use('/api/messages', messageRoutes);


app.get('/', (req, res) => {
  res.send('API Mini Facebook');
});

const PORT = process.env.PORT || 8000;
server.listen(PORT, () => console.log(`Serveur démarré sur le port ${PORT}`));

module.exports = app;