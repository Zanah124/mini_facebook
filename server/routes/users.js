const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const router = express.Router();
const db = require('../db');

// Vérifier si db est défini
console.log('DB dans users.js:', db ? 'Défini' : 'Non défini');

// Configuration de multer pour le stockage des images
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = path.join(__dirname, '../uploads');
    if (!require('fs').existsSync(uploadPath)) {
      require('fs').mkdirSync(uploadPath);
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /jpeg|jpg|png/;
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = filetypes.test(file.mimetype);
    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(new Error('Erreur : Seules les images JPEG et PNG sont autorisées !'));
    }
  }
});

const SECRET = process.env.JWT_SECRET || 'une-cle-secrete';

// Fonction utilitaire pour générer des tokens
const generateTokens = (userId) => {
  const accessToken = jwt.sign({ id: userId }, SECRET, { expiresIn: '15m' });
  const refreshToken = jwt.sign({ id: userId }, SECRET + '_refresh', { expiresIn: '7d' });
  return { accessToken, refreshToken };
};

// Middleware pour vérifier le token avec meilleure gestion d'erreur
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    console.error('Aucun token fourni ou format incorrect');
    return res.status(401).json({ 
      error: 'Non autorisé', 
      code: 'NO_TOKEN',
      message: 'Token d\'authentification requis'
    });
  }

  const token = authHeader.split(' ')[1];
  
  jwt.verify(token, SECRET, (err, decoded) => {
    if (err) {
      console.error('Erreur de vérification du token :', err.message);
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ 
          error: 'Token expiré', 
          code: 'TOKEN_EXPIRED',
          message: 'Votre session a expiré, veuillez vous reconnecter'
        });
      }
      if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({ 
          error: 'Token invalide', 
          code: 'INVALID_TOKEN',
          message: 'Token d\'authentification invalide'
        });
      }
      return res.status(401).json({ 
        error: 'Erreur d\'authentification', 
        code: 'AUTH_ERROR',
        message: 'Erreur lors de la vérification du token'
      });
    }

    req.userId = decoded.id;
    console.log('UserId extrait du token:', req.userId);
    
    // Vérifier si l'utilisateur existe
    db.query('SELECT id FROM users WHERE id = ?', [req.userId], (err, results) => {
      if (err) {
        console.error('Erreur SQL dans authenticate:', err);
        return res.status(500).json({ 
          error: 'Erreur serveur', 
          code: 'DB_ERROR',
          message: 'Erreur de base de données'
        });
      }
      if (results.length === 0) {
        console.error('Utilisateur non trouvé pour l\'ID:', req.userId);
        return res.status(404).json({ 
          error: 'Utilisateur non trouvé', 
          code: 'USER_NOT_FOUND',
          message: 'L\'utilisateur associé à ce token n\'existe plus'
        });
      }
      console.log('Utilisateur authentifié avec succès:', req.userId);
      next();
    });
  });
};

// ========== ROUTES PUBLIQUES (sans authentification) ==========

// Inscription
router.post('/register', upload.single('profile_picture'), async (req, res) => {
  console.log('Requête reçue pour /register:', req.body, req.file);
  const { username, numero, password, genre } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur et le mot de passe sont requis' });
  }
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const profile_picture = req.file ? `/uploads/${req.file.filename}` : null;
    db.query(
      'INSERT INTO users (username, numero, password, genre, profile_picture, signup_date) VALUES (?, ?, ?, ?, ?, NOW())',
      [username, numero || null, hashedPassword, genre || null, profile_picture],
      (err, result) => {
        if (err) {
          console.error('Erreur SQL dans /register:', err);
          if (err.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ error: 'Nom d\'utilisateur déjà pris' });
          }
          return res.status(500).json({ error: 'Erreur lors de l\'inscription' });
        }
        res.status(201).json({ message: 'Utilisateur créé', userId: result.insertId });
      }
    );
  } catch (error) {
    console.error('Erreur dans /register:', error);
    res.status(500).json({ error: 'Erreur serveur lors de l\'inscription' });
  }
});

// Connexion avec refresh token
router.post('/login', (req, res) => {
  console.log('Requête reçue pour /login:', req.body);
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Le nom d\'utilisateur et le mot de passe sont requis' });
  }
  db.query('SELECT * FROM users WHERE username = ?', [username], async (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /login:', err);
      return res.status(500).json({ error: 'Erreur serveur lors de la connexion' });
    }
    if (results.length === 0) {
      return res.status(400).json({ error: 'Utilisateur non trouvé' });
    }
    const user = results[0];
    try {
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Mot de passe incorrect' });
      }
      
      const { accessToken, refreshToken } = generateTokens(user.id);
      
      // Stocker le refresh token en base (optionnel, pour invalidation)
      db.query(
        'UPDATE users SET refresh_token = ? WHERE id = ?',
        [refreshToken, user.id],
        (err) => {
          if (err) {
            console.error('Erreur lors de la sauvegarde du refresh token:', err);
          }
        }
      );
      
      res.json({ 
        token: accessToken, 
        refreshToken: refreshToken,
        userId: user.id 
      });
    } catch (error) {
      console.error('Erreur dans /login:', error);
      res.status(500).json({ error: 'Erreur serveur lors de la connexion' });
    }
  });
});

// Route pour rafraîchir le token
router.post('/refresh-token', (req, res) => {
  const { refreshToken } = req.body;
  
  if (!refreshToken) {
    return res.status(401).json({ 
      error: 'Refresh token requis',
      code: 'NO_REFRESH_TOKEN'
    });
  }

  jwt.verify(refreshToken, SECRET + '_refresh', (err, decoded) => {
    if (err) {
      console.error('Erreur refresh token:', err.message);
      return res.status(401).json({ 
        error: 'Refresh token invalide ou expiré',
        code: 'INVALID_REFRESH_TOKEN'
      });
    }

    // Vérifier que l'utilisateur existe et que le refresh token est valide
    db.query(
      'SELECT id FROM users WHERE id = ? AND refresh_token = ?', 
      [decoded.id, refreshToken], 
      (err, results) => {
        if (err) {
          console.error('Erreur SQL refresh token:', err);
          return res.status(500).json({ error: 'Erreur serveur' });
        }
        
        if (results.length === 0) {
          return res.status(401).json({ 
            error: 'Refresh token non valide',
            code: 'INVALID_REFRESH_TOKEN'
          });
        }

        // Générer de nouveaux tokens
        const { accessToken, refreshToken: newRefreshToken } = generateTokens(decoded.id);
        
        // Mettre à jour le refresh token en base
        db.query(
          'UPDATE users SET refresh_token = ? WHERE id = ?',
          [newRefreshToken, decoded.id],
          (err) => {
            if (err) {
              console.error('Erreur mise à jour refresh token:', err);
            }
          }
        );

        res.json({ 
          token: accessToken, 
          refreshToken: newRefreshToken 
        });
      }
    );
  });
});

// ========== ROUTES SPÉCIFIQUES (AVANT /:id) ==========

// Récupérer les suggestions d'amis
router.get('/suggestions', authenticate, (req, res) => {
  console.log('Route /suggestions appelée pour userId:', req.userId);
  const query = `
    SELECT id, username, profile_picture
    FROM users
    WHERE id != ? AND id NOT IN (
        SELECT friend_id FROM friendships WHERE user_id = ? AND status = 'accepté'
    ) AND id NOT IN (
        SELECT user_id FROM friendships WHERE friend_id = ? AND status = 'accepté'
    ) AND id NOT IN (
        SELECT friend_id FROM friendships WHERE user_id = ? AND status = 'En attente'
    ) AND id NOT IN (
        SELECT user_id FROM friendships WHERE friend_id = ? AND status = 'En attente'
    )
    LIMIT 5;
  `;
  db.query(query, [req.userId, req.userId, req.userId, req.userId, req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /suggestions:', err);
      return res.status(500).json({ error: 'Erreur lors de la récupération des suggestions' });
    }
    console.log('Résultats /suggestions pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Récupérer les demandes d'amis en attente
router.get('/pending-requests', authenticate, (req, res) => {
  console.log('Route /pending-requests appelée pour userId:', req.userId);
  const query = `
    SELECT u.id, u.username, u.profile_picture
    FROM users u
    JOIN friendships f ON u.id = f.user_id
    WHERE f.friend_id = ? AND f.status = 'En attente'
  `;
  db.query(query, [req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /pending-requests:', err);
      return res.status(500).json({ error: 'Erreur lors de la récupération des demandes en attente' });
    }
    console.log('Résultats /pending-requests pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Récupérer les amis
router.get('/friends', authenticate, (req, res) => {
  console.log('Route /friends appelée pour userId:', req.userId);
  
  // Requête corrigée avec UNION pour récupérer les amis dans les deux sens
  const query = `
    (SELECT u.id, u.username, u.profile_picture
     FROM users u
     INNER JOIN friendships f ON f.friend_id = u.id
     WHERE f.user_id = ? AND f.status = 'accepté')
    UNION
    (SELECT u.id, u.username, u.profile_picture
     FROM users u
     INNER JOIN friendships f ON f.user_id = u.id
     WHERE f.friend_id = ? AND f.status = 'accepté')
    ORDER BY username
  `;
  
  db.query(query, [req.userId, req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /friends:', err);
      return res.status(500).json({ error: 'Erreur lors de la récupération des amis' });
    }
    console.log('Résultats /friends pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Fonction utilitaire pour vérifier si deux utilisateurs sont amis
const areUsersFriends = (userId1, userId2, callback) => {
  console.log('Vérification amitié entre', userId1, 'et', userId2);
  const query = `
    SELECT COUNT(*) as count
    FROM friendships
    WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))
    AND status = 'accepté'
  `;
  
  db.query(query, [userId1, userId2, userId2, userId1], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans areUsersFriends:', err);
      return callback(err, false);
    }
    const areFriends = results[0].count > 0;
    console.log('Résultat vérification amitié:', areFriends);
    callback(null, areFriends);
  });
};

// Récupérer les demandes envoyées
router.get('/sent-requests', authenticate, (req, res) => {
  console.log('Route /sent-requests appelée pour userId:', req.userId);
  const query = `
    SELECT u.id, u.username, u.profile_picture
    FROM users u
    JOIN friendships f ON u.id = f.friend_id
    WHERE f.user_id = ? AND f.status = 'En attente'
  `;
  db.query(query, [req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /sent-requests:', err);
      return res.status(500).json({ error: 'Erreur lors de la récupération des demandes envoyées' });
    }
    console.log('Résultats /sent-requests pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Envoyer une demande d'ami
router.post('/friend-request/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Demande d\'ami de', req.userId, 'vers', friendId);
  
  if (!friendId || friendId == req.userId) {
    return res.status(400).json({ error: 'ID invalide' });
  }
  
  // Vérifier si une demande existe déjà
  db.query(
    'SELECT * FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
    [req.userId, friendId, friendId, req.userId],
    (err, existing) => {
      if (err) {
        console.error('Erreur SQL dans la vérification:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      
      if (existing.length > 0) {
        return res.status(400).json({ error: 'Une relation existe déjà entre ces utilisateurs' });
      }
      
      // Insérer la nouvelle demande
      db.query(
        'INSERT INTO friendships (user_id, friend_id, status) VALUES (?, ?, ?)',
        [req.userId, friendId, 'En attente'],
        (err, result) => {
          if (err) {
            console.error('Erreur SQL dans /friend-request:', err);
            return res.status(500).json({ error: 'Erreur lors de l\'envoi de la demande' });
          }
          res.status(201).json({ message: 'Demande d\'ami envoyée' });
        }
      );
    }
  );
});

// Accepter une demande d'ami
router.post('/accept-request/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Acceptation de demande de', friendId, 'par', req.userId);
  
  db.query(
    'UPDATE friendships SET status = ? WHERE user_id = ? AND friend_id = ? AND status = ?',
    ['accepté', friendId, req.userId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /accept-request:', err);
        return res.status(500).json({ error: 'Erreur lors de l\'acceptation de la demande' });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Demande non trouvée' });
      }
      res.json({ message: 'Demande d\'ami acceptée' });
    }
  );
});

// Rejeter une demande d'ami
router.post('/reject-request/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Rejet de demande de', friendId, 'par', req.userId);
  
  db.query(
    'DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = ?',
    [friendId, req.userId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /reject-request:', err);
        return res.status(500).json({ error: 'Erreur lors du rejet de la demande' });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Demande non trouvée' });
      }
      res.json({ message: 'Demande d\'ami rejetée' });
    }
  );
});

// Annuler une demande d'ami envoyée
router.delete('/cancel-request/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Annulation de demande de', req.userId, 'vers', friendId);
  
  db.query(
    'DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = ?',
    [req.userId, friendId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /cancel-request:', err);
        return res.status(500).json({ error: 'Erreur lors de l\'annulation de la demande' });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Demande non trouvée' });
      }
      res.json({ message: 'Demande d\'ami annulée' });
    }
  );
});

// Supprimer un ami
router.delete('/remove-friend/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Suppression d\'ami entre', req.userId, 'et', friendId);
  
  // Supprimer la relation dans les deux sens
  db.query(
    'DELETE FROM friendships WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) AND status = ?',
    [req.userId, friendId, friendId, req.userId, 'accepté'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /remove-friend:', err);
        return res.status(500).json({ error: 'Erreur lors de la suppression de l\'ami' });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Relation d\'amitié non trouvée' });
      }
      res.json({ message: 'Ami supprimé avec succès' });
    }
  );
});

// ========== ROUTES DYNAMIQUES (APRÈS les routes spécifiques) ==========

// Récupérer les informations d'un utilisateur
router.get('/:id', authenticate, (req, res) => {
  const userId = req.params.id;
  console.log('Récupération profil pour userId:', userId);
  
  db.query('SELECT id, username, numero, genre, profile_picture, signup_date FROM users WHERE id = ?', [userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /users/:id:', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    if (results.length === 0) {
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    }
    res.json(results[0]);
  });
});

// Mettre à jour le profil
router.put('/:id', authenticate, upload.single('profile_picture'), async (req, res) => {
  const userId = req.params.id;
  if (userId !== req.userId.toString()) {
    return res.status(403).json({ error: 'Non autorisé à modifier ce profil' });
  }
  const { username, numero, genre, password } = req.body;
  const profile_picture = req.file ? `/uploads/${req.file.filename}` : null;

  try {
    let updates = {};
    if (username) updates.username = username;
    if (numero) updates.numero = numero;
    if (genre) updates.genre = genre;
    if (password) updates.password = await bcrypt.hash(password, 10);
    if (profile_picture) updates.profile_picture = profile_picture;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'Aucune donnée à mettre à jour' });
    }

    const fields = Object.keys(updates).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updates);

    db.query(
      `UPDATE users SET ${fields} WHERE id = ?`,
      [...values, userId],
      (err, result) => {
        if (err) {
          console.error('Erreur SQL dans /users/:id:', err);
          if (err.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ error: 'Nom d\'utilisateur déjà pris' });
          }
          return res.status(500).json({ error: 'Erreur lors de la mise à jour' });
        }
        if (result.affectedRows === 0) {
          return res.status(404).json({ error: 'Utilisateur non trouvé' });
        }
        res.json({ message: 'Profil mis à jour' });
      }
    );
  } catch (error) {
    console.error('Erreur dans /users/:id:', error);
    res.status(500).json({ error: 'Erreur serveur lors de la mise à jour' });
  }
});

// Récupérer les publications d'un utilisateur
router.get('/:id/posts', authenticate, (req, res) => {
  const userId = req.params.id;
  console.log('Récupération posts pour userId:', userId);
  
  db.query('SELECT * FROM posts WHERE author_id = ? ORDER BY post_date DESC', [userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /users/:id/posts:', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    res.json(results);
  });
});

// ========== EXPORTS ==========
module.exports = router;
module.exports.authenticate = authenticate;
module.exports.areUsersFriends = areUsersFriends;