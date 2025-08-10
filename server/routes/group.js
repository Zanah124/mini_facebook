// routes/group.js
const express = require('express');
const router = express.Router();
const db = require('../db');

// Importation correcte de la fonction authenticate
const { authenticate } = require('./users');

console.log('DB dans group.js:', db ? 'Défini' : 'Non défini');

// Créer un groupe
router.post('/', authenticate, (req, res) => {
  const { name, members } = req.body;
  console.log('Création de groupe par userId:', req.userId, 'avec nom:', name, 'et membres:', members);

  if (!name || !members || !Array.isArray(members) || members.length < 2) {
    return res.status(400).json({ error: 'Nom du groupe et au moins 2 membres requis' });
  }

  db.query('INSERT INTO groups (name, created_by) VALUES (?, ?)', [name, req.userId], (err, result) => {
    if (err) {
      console.error('Erreur SQL dans POST /groups:', err);
      return res.status(500).json({ error: 'Erreur lors de la création du groupe' });
    }

    const groupId = result.insertId;
    // Inclure le créateur du groupe dans la liste des membres
    const allMembers = [...new Set([...members, req.userId])]; // Éviter les doublons
    const memberInserts = allMembers.map((userId) => [groupId, userId]);

    // Correction de la syntaxe SQL pour l'insertion multiple
    const placeholders = memberInserts.map(() => '(?, ?)').join(', ');
    const flatValues = memberInserts.flat();

    db.query(
      `INSERT INTO group_members (group_id, user_id) VALUES ${placeholders}`,
      flatValues,
      (err) => {
        if (err) {
          console.error('Erreur SQL dans l\'ajout des membres:', err);
          return res.status(500).json({ error: 'Erreur lors de l\'ajout des membres au groupe' });
        }

        // Récupérer les informations du groupe créé
        db.query(
          'SELECT g.id, g.name, g.created_by, g.created_at FROM groups g WHERE g.id = ?',
          [groupId],
          (err, groupResults) => {
            if (err) {
              console.error('Erreur SQL dans la récupération du groupe:', err);
              return res.status(500).json({ error: 'Erreur lors de la récupération du groupe' });
            }

            // Récupérer les membres du groupe
            db.query(
              `SELECT u.id, u.username, u.profile_picture 
               FROM users u 
               JOIN group_members gm ON u.id = gm.user_id 
               WHERE gm.group_id = ?`,
              [groupId],
              (err, memberResults) => {
                if (err) {
                  console.error('Erreur SQL dans la récupération des membres:', err);
                  return res.status(500).json({ error: 'Erreur lors de la récupération des membres' });
                }

                const group = groupResults[0];
                group.members = memberResults;
                res.status(201).json(group);
              }
            );
          }
        );
      }
    );
  });
});

// Récupérer les groupes de l'utilisateur
router.get('/', authenticate, (req, res) => {
  const userId = req.userId;
  console.log(`Récupération des groupes pour l'utilisateur ${userId}`);
  
  db.query(
    `SELECT g.id, g.name, g.created_by, g.created_at
     FROM groups g
     JOIN group_members gm ON g.id = gm.group_id
     WHERE gm.user_id = ?`,
    [userId],
    (err, results) => {
      if (err) {
        console.error('Erreur SQL lors de la récupération des groupes:', err);
        return res.status(500).json({ error: 'Erreur lors de la récupération des groupes' });
      }
      console.log('Groupes récupérés:', results);
      res.status(200).json(results);
    }
  );
});

// Récupérer les messages d'un groupe
router.get('/messages/:groupId', authenticate, (req, res) => {
  const { groupId } = req.params;
  console.log('Récupération des messages pour groupId:', groupId, 'par userId:', req.userId);

  db.query(
    'SELECT * FROM group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.userId],
    (err, membership) => {
      if (err) {
        console.error('Erreur SQL dans la vérification de l\'appartenance:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      if (membership.length === 0) {
        return res.status(403).json({ error: 'Vous n\'êtes pas membre de ce groupe' });
      }

      const query = `
        SELECT m.id, m.sender_id, u.username AS sender_username, m.content, m.created_at
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.group_id = ?
        ORDER BY m.created_at ASC
      `;
      db.query(query, [groupId], (err, results) => {
        if (err) {
          console.error('Erreur SQL dans GET /groups/messages:', err);
          return res.status(500).json({ error: 'Erreur lors de la récupération des messages' });
        }
        res.json(results || []);
      });
    }
  );
});

// Envoyer un message dans un groupe
router.post('/messages/:groupId', authenticate, (req, res) => {
  const { groupId } = req.params;
  const { content } = req.body;
  const io = req.app.get('socketio');
  console.log('Envoi de message dans groupId:', groupId, 'par userId:', req.userId, ':', content);

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Le message ne peut pas être vide' });
  }

  db.query(
    'SELECT * FROM group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.userId],
    (err, membership) => {
      if (err) {
        console.error('Erreur SQL dans la vérification de l\'appartenance:', err);
        return res.status(500).json({ error: 'Erreur serveur' });
      }
      if (membership.length === 0) {
        return res.status(403).json({ error: 'Vous n\'êtes pas membre de ce groupe' });
      }

      db.query(
        'INSERT INTO messages (sender_id, group_id, content) VALUES (?, ?, ?)',
        [req.userId, groupId, content],
        (err, result) => {
          if (err) {
            console.error('Erreur SQL dans POST /groups/messages:', err);
            return res.status(500).json({ error: 'Erreur lors de l\'envoi du message' });
          }

          // Récupérer le message envoyé
          db.query(
            `SELECT m.id, m.sender_id, u.username AS sender_username, m.content, m.created_at
             FROM messages m
             JOIN users u ON m.sender_id = u.id
             WHERE m.id = ?`,
            [result.insertId],
            (err, messages) => {
              if (err) {
                console.error('Erreur SQL dans la récupération du message:', err);
                return res.status(500).json({ error: 'Erreur serveur' });
              }

              // Notifier les membres du groupe via WebSocket
              db.query(
                'SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?',
                [groupId, req.userId],
                (err, members) => {
                  if (err) {
                    console.error('Erreur SQL dans la récupération des membres:', err);
                  } else {
                    members.forEach(({ user_id }) => {
                      io.to(`user:${user_id}`).emit('newMessage', {
                        type: 'group',
                        id: parseInt(groupId),
                        message: messages[0],
                      });
                    });
                  }
                }
              );

              res.status(201).json(messages[0] || {});
            }
          );
        }
      );
    }
  );
});

module.exports = router;