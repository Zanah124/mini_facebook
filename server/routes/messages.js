const express = require('express');
const router = express.Router();
const db = require('../db');

// Importation des fonctions depuis users.js
const { authenticate, areUsersFriends } = require('./users');

console.log('DB dans messages.js:', db ? 'Défini' : 'Non défini');

// ========== MESSAGES PRIVÉS ==========

router.get('/private/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  const currentUserId = req.userId;
  
  console.log('Récupération messages privés entre', currentUserId, 'et', friendId);
  
  // Vérifier d'abord si les utilisateurs sont amis
  areUsersFriends(currentUserId, friendId, (err, areFriends) => {
    if (err) {
      console.error('Erreur lors de la vérification d\'amitié:', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    
    if (!areFriends) {
      console.log('Utilisateurs ne sont pas amis:', currentUserId, friendId);
      return res.status(403).json({ error: 'Vous ne pouvez discuter qu\'avec vos amis' });
    }
    
    // Récupérer les messages entre les deux utilisateurs
    const query = `
      SELECT 
        m.id,
        m.sender_id,
        u.username as sender_username,
        m.receiver_id,
        m.content,
        m.created_at,
        m.read_at
      FROM messages m
      INNER JOIN users u ON m.sender_id = u.id
      WHERE 
        ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
        AND m.group_id IS NULL
      ORDER BY m.created_at ASC
    `;
    
    db.query(query, [currentUserId, friendId, friendId, currentUserId], (err, results) => {
      if (err) {
        console.error('Erreur SQL récupération messages privés:', err);
        return res.status(500).json({ error: 'Erreur lors de la récupération des messages' });
      }
      
      console.log('Messages récupérés:', results.length);
      res.json(results);
    });
  });
});

// Route pour envoyer un message privé
router.post('/private/:friendId', authenticate, (req, res) => {
  const { friendId } = req.params;
  const { content } = req.body;
  const currentUserId = req.userId;
  
  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Le contenu du message ne peut pas être vide' });
  }
  
  console.log('Envoi message privé de', currentUserId, 'vers', friendId);
  
  // Vérifier d'abord si les utilisateurs sont amis
  areUsersFriends(currentUserId, friendId, (err, areFriends) => {
    if (err) {
      console.error('Erreur lors de la vérification d\'amitié:', err);
      return res.status(500).json({ error: 'Erreur serveur' });
    }
    
    if (!areFriends) {
      return res.status(403).json({ error: 'Vous ne pouvez envoyer des messages qu\'à vos amis' });
    }
    
    // Insérer le nouveau message
    const insertQuery = `
      INSERT INTO messages (sender_id, receiver_id, content, created_at)
      VALUES (?, ?, ?, NOW())
    `;
    
    db.query(insertQuery, [currentUserId, friendId, content], (err, result) => {
      if (err) {
        console.error('Erreur SQL insertion message:', err);
        return res.status(500).json({ error: 'Erreur lors de l\'envoi du message' });
      }
      
      // Récupérer le message inséré avec les informations du sender
      const selectQuery = `
        SELECT 
          m.id,
          m.sender_id,
          u.username as sender_username,
          m.receiver_id,
          m.content,
          m.created_at,
          m.read_at
        FROM messages m
        INNER JOIN users u ON m.sender_id = u.id
        WHERE m.id = ?
      `;
      
      db.query(selectQuery, [result.insertId], (err, results) => {
        if (err) {
          console.error('Erreur récupération message inséré:', err);
          return res.status(500).json({ error: 'Message envoyé mais erreur de récupération' });
        }
        
        res.status(201).json(results[0]);
      });
    });
  });
});

// ========== MESSAGES DE GROUPE ==========

// Récupérer les messages d'un groupe
router.get('/group/:groupId', authenticate, (req, res) => {
  const { groupId } = req.params;
  console.log('Récupération des messages pour groupId:', groupId, 'par userId:', req.userId);

  // Vérifier l'appartenance au groupe
  db.query(
    'SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.userId],
    (err, membership) => {
      if (err) {
        console.error('Erreur SQL vérification appartenance groupe:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      
      if (membership.length === 0) {
        console.log('Utilisateur non membre du groupe:', req.userId, 'groupe:', groupId);
        return res.status(403).json({ error: 'Vous n\'êtes pas membre de ce groupe' });
      }

      console.log('Appartenance au groupe vérifiée, récupération des messages...');

      const query = `
        SELECT m.id, m.sender_id, m.group_id, m.content, m.created_at,
               u.username AS sender_username, u.profile_picture AS sender_profile
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.group_id = ? AND m.receiver_id IS NULL
        ORDER BY m.created_at ASC
      `;
      
      db.query(query, [groupId], (err, results) => {
        if (err) {
          console.error('Erreur SQL récupération messages groupe:', err);
          return res.status(500).json({ error: 'Erreur lors de la récupération des messages' });
        }
        console.log('Messages groupe récupérés:', results.length);
        res.json(results || []);
      });
    }
  );
});

// Envoyer un message dans un groupe
router.post('/group/:groupId', authenticate, (req, res) => {
  const { groupId } = req.params;
  const { content } = req.body;
  const io = req.app.get('socketio');
  
  console.log('Envoi de message dans groupId:', groupId, 'par userId:', req.userId, ':', content);

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Le message ne peut pas être vide' });
  }

  // Vérifier l'appartenance au groupe
  db.query(
    'SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.userId],
    (err, membership) => {
      if (err) {
        console.error('Erreur SQL vérification appartenance groupe:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      
      if (membership.length === 0) {
        console.log('Tentative d\'envoi de message dans un groupe non autorisé:', req.userId, 'groupe:', groupId);
        return res.status(403).json({ error: 'Vous n\'êtes pas membre de ce groupe' });
      }

      console.log('Appartenance au groupe vérifiée, envoi du message...');

      db.query(
        'INSERT INTO messages (sender_id, group_id, content, created_at) VALUES (?, ?, ?, NOW())',
        [req.userId, groupId, content.trim()],
        (err, result) => {
          if (err) {
            console.error('Erreur SQL envoi message groupe:', err);
            return res.status(500).json({ error: 'Erreur lors de l\'envoi du message' });
          }

          console.log('Message groupe inséré avec ID:', result.insertId);

          // Récupérer le message envoyé
          db.query(
            `SELECT m.id, m.sender_id, m.group_id, m.content, m.created_at,
                    u.username AS sender_username, u.profile_picture AS sender_profile
             FROM messages m
             JOIN users u ON m.sender_id = u.id
             WHERE m.id = ?`,
            [result.insertId],
            (err, messages) => {
              if (err) {
                console.error('Erreur SQL récupération message groupe envoyé:', err);
                return res.status(500).json({ error: 'Erreur serveur' });
              }

              const messageData = messages[0];
              console.log('Message groupe récupéré:', messageData);

              // Notifier les membres du groupe via WebSocket
              if (io) {
                db.query(
                  'SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?',
                  [groupId, req.userId],
                  (err, members) => {
                    if (err) {
                      console.error('Erreur SQL récupération membres groupe:', err);
                    } else {
                      members.forEach(({ user_id }) => {
                        io.to(`user:${user_id}`).emit('newMessage', {
                          type: 'group',
                          id: parseInt(groupId),
                          message: messageData,
                        });
                      });
                      console.log('Messages WebSocket envoyés aux membres du groupe');
                    }
                  }
                );
              }

              res.status(201).json(messageData);
            }
          );
        }
      );
    }
  );
});

// ========== UTILITAIRES ==========

// Marquer les messages comme lus
router.put('/mark-read/:conversationId', authenticate, (req, res) => {
  const { conversationId } = req.params;
  const { type } = req.body; // 'direct' ou 'group'
  
  console.log('Marquage messages comme lus:', conversationId, type, 'par userId:', req.userId);

  let query;
  let params;

  if (type === 'direct') {
    query = `UPDATE messages SET read_at = NOW() 
             WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)) 
             AND read_at IS NULL AND group_id IS NULL`;
    params = [conversationId, req.userId, req.userId, conversationId];
  } else if (type === 'group') {
    // Pour les groupes, on pourrait avoir une table message_reads séparée
    // Pour l'instant, on retourne juste un succès
    return res.json({ message: 'Messages marqués comme lus' });
  } else {
    return res.status(400).json({ error: 'Type de conversation invalide' });
  }

  db.query(query, params, (err, result) => {
    if (err) {
      console.error('Erreur SQL marquage messages lus:', err);
      return res.status(500).json({ error: 'Erreur lors du marquage des messages' });
    }
    
    console.log('Messages marqués comme lus:', result.affectedRows);
    res.json({ message: 'Messages marqués comme lus', count: result.affectedRows });
  });
});

// Supprimer un message (seulement par l'expéditeur)
router.delete('/:messageId', authenticate, (req, res) => {
  const { messageId } = req.params;
  console.log('Suppression message:', messageId, 'par userId:', req.userId);

  // Vérifier que l'utilisateur est l'expéditeur du message
  db.query(
    'SELECT sender_id FROM messages WHERE id = ?',
    [messageId],
    (err, results) => {
      if (err) {
        console.error('Erreur SQL vérification message:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      
      if (results.length === 0) {
        return res.status(404).json({ error: 'Message non trouvé' });
      }
      
      if (results[0].sender_id !== req.userId) {
        return res.status(403).json({ error: 'Vous ne pouvez supprimer que vos propres messages' });
      }

      db.query(
        'DELETE FROM messages WHERE id = ?',
        [messageId],
        (err, result) => {
          if (err) {
            console.error('Erreur SQL suppression message:', err);
            return res.status(500).json({ error: 'Erreur lors de la suppression du message' });
          }
          
          console.log('Message supprimé:', messageId);
          res.json({ message: 'Message supprimé avec succès' });
        }
      );
    }
  );
});

module.exports = router;