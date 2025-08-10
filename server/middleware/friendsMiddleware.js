const db = require('../db');

// Rate limiting pour les demandes d'amis (simple implémentation en mémoire)
const requestCounts = new Map();
const RATE_LIMIT_WINDOW = 60 * 60 * 1000; // 1 heure
const MAX_REQUESTS_PER_HOUR = 10;

// Middleware de rate limiting pour les demandes d'amis
const rateLimitFriendRequests = (req, res, next) => {
  const userId = req.userId;
  const now = Date.now();
  const userKey = `friend_requests_${userId}`;
  
  // Récupérer ou initialiser les données de l'utilisateur
  if (!requestCounts.has(userKey)) {
    requestCounts.set(userKey, { count: 0, resetTime: now + RATE_LIMIT_WINDOW });
  }
  
  const userData = requestCounts.get(userKey);
  
  // Réinitialiser si la fenêtre de temps est écoulée
  if (now > userData.resetTime) {
    userData.count = 0;
    userData.resetTime = now + RATE_LIMIT_WINDOW;
  }
  
  // Vérifier la limite
  if (userData.count >= MAX_REQUESTS_PER_HOUR) {
    return res.status(429).json({
      error: 'Trop de demandes d\'amis',
      message: `Vous avez atteint la limite de ${MAX_REQUESTS_PER_HOUR} demandes d'amis par heure`,
      retryAfter: Math.ceil((userData.resetTime - now) / 1000 / 60) // minutes
    });
  }
  
  // Incrémenter le compteur
  userData.count++;
  requestCounts.set(userKey, userData);
  
  next();
};

// Valider qu'un utilisateur existe
const validateUserExists = (userId) => {
  return new Promise((resolve, reject) => {
    db.query('SELECT id, username FROM users WHERE id = ?', [userId], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.length > 0 ? results[0] : null);
      }
    });
  });
};

// Obtenir les statistiques d'amitié d'un utilisateur
const getUserFriendStats = (userId) => {
  return new Promise((resolve, reject) => {
    const queries = {
      // Nombre d'amis
      friends: `
        SELECT COUNT(*) as count
        FROM friendships 
        WHERE ((user_id = ? OR friend_id = ?) AND status = 'accepté')
      `,
      // Demandes en attente reçues
      pendingReceived: `
        SELECT COUNT(*) as count
        FROM friendships 
        WHERE friend_id = ? AND status = 'En attente'
      `,
      // Demandes envoyées en attente
      pendingSent: `
        SELECT COUNT(*) as count
        FROM friendships 
        WHERE user_id = ? AND status = 'En attente'
      `
    };
    
    const stats = {};
    let completedQueries = 0;
    const totalQueries = Object.keys(queries).length;
    
    Object.entries(queries).forEach(([key, query]) => {
      db.query(query, [userId, userId], (err, results) => {
        if (err) {
          reject(err);
          return;
        }
        
        stats[key] = results[0].count;
        completedQueries++;
        
        if (completedQueries === totalQueries) {
          // Ajouter des statistiques calculées
          stats.totalConnections = stats.friends + stats.pendingReceived + stats.pendingSent;
          resolve(stats);
        }
      });
    });
  });
};

// Nettoyer les données de rate limiting (optionnel, à appeler périodiquement)
const cleanupRateLimit = () => {
  const now = Date.now();
  for (const [key, data] of requestCounts.entries()) {
    if (now > data.resetTime) {
      requestCounts.delete(key);
    }
  }
};

// Nettoyer toutes les heures
setInterval(cleanupRateLimit, 60 * 60 * 1000);

module.exports = {
  rateLimitFriendRequests,
  validateUserExists,
  getUserFriendStats,
  cleanupRateLimit
};