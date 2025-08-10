// routes/notifications.js
const express = require('express');
const router = express.Router();
const { authenticate } = require('./users');
const {
  getUserNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount
} = require('../services/notificationService');

// Obtenir toutes les notifications d'un utilisateur
router.get('/', authenticate, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const notifications = await getUserNotifications(req.userId, limit);
    res.json(notifications);
  } catch (error) {
    console.error('Erreur récupération notifications:', error);
    res.status(500).json({
      error: 'Erreur lors de la récupération des notifications',
      details: error.message
    });
  }
});

// Obtenir le nombre de notifications non lues
router.get('/unread-count', authenticate, async (req, res) => {
  try {
    const count = await getUnreadCount(req.userId);
    res.json({ count });
  } catch (error) {
    console.error('Erreur comptage notifications:', error);
    res.status(500).json({
      error: 'Erreur lors du comptage des notifications',
      details: error.message
    });
  }
});

// Marquer une notification comme lue
router.put('/:id/read', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const success = await markAsRead(id, req.userId);
    
    if (success) {
      res.json({ message: 'Notification marquée comme lue' });
    } else {
      res.status(404).json({ error: 'Notification non trouvée' });
    }
  } catch (error) {
    console.error('Erreur marquage notification:', error);
    res.status(500).json({
      error: 'Erreur lors du marquage de la notification',
      details: error.message
    });
  }
});

// Marquer toutes les notifications comme lues
router.put('/mark-all-read', authenticate, async (req, res) => {
  try {
    const count = await markAllAsRead(req.userId);
    res.json({ 
      message: 'Toutes les notifications marquées comme lues',
      count 
    });
  } catch (error) {
    console.error('Erreur marquage toutes notifications:', error);
    res.status(500).json({
      error: 'Erreur lors du marquage des notifications',
      details: error.message
    });
  }
});

module.exports = router;