const express = require('express');
const router = express.Router();
const db = require('../db');

// Importer le middleware d'authentification depuis users.js
const { authenticate } = require('./users');

// Vérifier si db est défini
console.log('DB dans friends.js:', db ? 'Défini' : 'Non défini');

// ========== UTILITAIRES ==========

// Fonction pour vérifier le statut de relation entre deux utilisateurs
const getRelationshipStatus = (userId, friendId) => {
  return new Promise((resolve, reject) => {
    const query = `
      SELECT 
        CASE 
          WHEN user_id = ? AND friend_id = ? AND status = 'accepté' THEN 'friends'
          WHEN user_id = ? AND friend_id = ? AND status = 'accepté' THEN 'friends'
          WHEN user_id = ? AND friend_id = ? AND status = 'En attente' THEN 'pending_sent'
          WHEN user_id = ? AND friend_id = ? AND status = 'En attente' THEN 'pending_received'
          ELSE 'none'
        END as status
      FROM friendships 
      WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
      LIMIT 1
    `;
    
    db.query(query, [
      userId, friendId, friendId, userId, 
      userId, friendId, friendId, userId,
      userId, friendId, friendId, userId
    ], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results.length > 0 ? results[0].status : 'none');
      }
    });
  });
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

// ========== ROUTES ==========

// Récupérer les suggestions d'amis
router.get('/suggestions', authenticate, (req, res) => {
  console.log('Route /friends/suggestions appelée pour userId:', req.userId);
  
  const query = `
    SELECT DISTINCT u.id, u.username, u.profile_picture
    FROM users u
    WHERE u.id != ? 
    AND u.id NOT IN (
      SELECT DISTINCT f.friend_id 
      FROM friendships f 
      WHERE f.user_id = ? 
      AND f.status IN ('accepté', 'En attente')
    )
    AND u.id NOT IN (
      SELECT DISTINCT f.user_id 
      FROM friendships f 
      WHERE f.friend_id = ? 
      AND f.status IN ('accepté', 'En attente')
    )
    ORDER BY u.username
    LIMIT 10
  `;
  
  db.query(query, [req.userId, req.userId, req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /friends/suggestions:', err);
      return res.status(500).json({ 
        error: 'Erreur lors de la récupération des suggestions'
      });
    }
    console.log('Résultats /friends/suggestions pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Récupérer les demandes d'amis en attente (reçues)
router.get('/pending-requests', authenticate, (req, res) => {
  console.log('Route /friends/pending-requests appelée pour userId:', req.userId);
  
  const query = `
    SELECT u.id, u.username, u.profile_picture, f.created_at
    FROM users u
    JOIN friendships f ON u.id = f.user_id
    WHERE f.friend_id = ? AND f.status = 'En attente'
    ORDER BY f.created_at DESC
  `;
  
  db.query(query, [req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /friends/pending-requests:', err);
      return res.status(500).json({ 
        error: 'Erreur lors de la récupération des demandes en attente'
      });
    }
    console.log('Résultats /friends/pending-requests pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Récupérer les demandes envoyées
router.get('/sent-requests', authenticate, (req, res) => {
  console.log('Route /friends/sent-requests appelée pour userId:', req.userId);
  
  const query = `
    SELECT u.id, u.username, u.profile_picture, f.created_at
    FROM users u
    JOIN friendships f ON u.id = f.friend_id
    WHERE f.user_id = ? AND f.status = 'En attente'
    ORDER BY f.created_at DESC
  `;
  
  db.query(query, [req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /friends/sent-requests:', err);
      return res.status(500).json({ 
        error: 'Erreur lors de la récupération des demandes envoyées'
      });
    }
    console.log('Résultats /friends/sent-requests pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Récupérer la liste des amis
router.get('/list', authenticate, (req, res) => {
  console.log('Route /friends/list appelée pour userId:', req.userId);
  
  const query = `
    SELECT DISTINCT u.id, u.username, u.profile_picture
    FROM users u
    JOIN friendships f ON (
      (u.id = f.friend_id AND f.user_id = ?) OR 
      (u.id = f.user_id AND f.friend_id = ?)
    )
    WHERE f.status = 'accepté'
    ORDER BY u.username
  `;
  
  db.query(query, [req.userId, req.userId], (err, results) => {
    if (err) {
      console.error('Erreur SQL dans /friends/list:', err);
      return res.status(500).json({ 
        error: 'Erreur lors de la récupération des amis'
      });
    }
    console.log('Résultats /friends/list pour userId', req.userId, ':', results);
    res.json(results);
  });
});

// Envoyer une demande d'ami
router.post('/request/:friendId', authenticate, async (req, res) => {
  const { friendId } = req.params;
  console.log('Demande d\'ami de', req.userId, 'vers', friendId);
  
  // Validations de base
  if (!friendId || friendId == req.userId) {
    return res.status(400).json({ 
      error: 'ID invalide',
      message: 'Vous ne pouvez pas vous envoyer une demande d\'ami à vous-même'
    });
  }

  try {
    // Vérifier si l'utilisateur cible existe
    const targetUser = await validateUserExists(friendId);
    if (!targetUser) {
      return res.status(404).json({ 
        error: 'Utilisateur non trouvé'
      });
    }

    // Vérifier le statut de la relation existante
    const relationStatus = await getRelationshipStatus(req.userId, friendId);
    
    switch (relationStatus) {
      case 'friends':
        return res.status(400).json({ 
          error: 'Déjà amis'
        });
      case 'pending_sent':
        return res.status(400).json({ 
          error: 'Demande déjà envoyée'
        });
      case 'pending_received':
        return res.status(400).json({ 
          error: 'Demande reçue en attente'
        });
    }

    // Insérer la nouvelle demande
    db.query(
      'INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, ?, NOW())',
      [req.userId, friendId, 'En attente'],
      (err, result) => {
        if (err) {
          console.error('Erreur SQL dans /friends/request:', err);
          return res.status(500).json({ 
            error: 'Erreur lors de l\'envoi de la demande'
          });
        }

        res.status(201).json({ 
          message: 'Demande d\'ami envoyée avec succès'
        });
      }
    );

  } catch (error) {
    console.error('Erreur dans /friends/request:', error);
    res.status(500).json({ 
      error: 'Erreur serveur'
    });
  }
});

// Accepter une demande d'ami
router.post('/accept/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Acceptation de demande de', friendId, 'par', req.userId);
  
  db.query(
    'UPDATE friendships SET status = ?, accepted_at = NOW() WHERE user_id = ? AND friend_id = ? AND status = ?',
    ['accepté', friendId, req.userId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /friends/accept:', err);
        return res.status(500).json({ 
          error: 'Erreur lors de l\'acceptation de la demande'
        });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ 
          error: 'Demande non trouvée'
        });
      }

      res.json({ 
        message: 'Demande d\'ami acceptée avec succès'
      });
    }
  );
});

// Rejeter une demande d'ami
router.post('/reject/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Rejet de demande de', friendId, 'par', req.userId);
  
  db.query(
    'DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = ?',
    [friendId, req.userId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /friends/reject:', err);
        return res.status(500).json({ 
          error: 'Erreur lors du rejet de la demande'
        });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ 
          error: 'Demande non trouvée'
        });
      }
      res.json({ 
        message: 'Demande d\'ami rejetée avec succès'
      });
    }
  );
});

// Annuler une demande d'ami envoyée
router.delete('/cancel/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Annulation de demande de', req.userId, 'vers', friendId);
  
  db.query(
    'DELETE FROM friendships WHERE user_id = ? AND friend_id = ? AND status = ?',
    [req.userId, friendId, 'En attente'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /friends/cancel:', err);
        return res.status(500).json({ 
          error: 'Erreur lors de l\'annulation de la demande'
        });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ 
          error: 'Demande non trouvée'
        });
      }
      res.json({ 
        message: 'Demande d\'ami annulée avec succès'
      });
    }
  );
});

// Supprimer un ami
router.delete('/remove/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  console.log('Suppression d\'ami entre', req.userId, 'et', friendId);
  
  db.query(
    'DELETE FROM friendships WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) AND status = ?',
    [req.userId, friendId, friendId, req.userId, 'accepté'],
    (err, result) => {
      if (err) {
        console.error('Erreur SQL dans /friends/remove:', err);
        return res.status(500).json({ 
          error: 'Erreur lors de la suppression de l\'ami'
        });
      }
      if (result.affectedRows === 0) {
        return res.status(404).json({ 
          error: 'Relation d\'amitié non trouvée'
        });
      }
      res.json({ 
        message: 'Ami supprimé avec succès'
      });
    }
  );
});

// Obtenir le statut de relation avec un utilisateur spécifique
router.get('/status/:friendId', authenticate, async (req, res) => {
  const { friendId } = req.params;
  
  try {
    const status = await getRelationshipStatus(req.userId, friendId);
    res.json({ 
      status: status,
      userId: req.userId,
      friendId: friendId
    });
  } catch (error) {
    console.error('Erreur dans /friends/status:', error);
    res.status(500).json({ 
      error: 'Erreur lors de la vérification du statut'
    });
  }
});

module.exports = router;