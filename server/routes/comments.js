const express = require('express');
const router = express.Router();
const db = require('../db');
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'une-cle-secrete';

// Middleware pour vérifier le token
const authenticate = (req, res, next) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
        console.error('Aucun token fourni');
        return res.status(401).json({ error: 'Non autorisé' });
    }
    jwt.verify(token, SECRET, (err, decoded) => {
        if (err) {
            console.error('Erreur de vérification du token :', err.message);
            return res.status(401).json({ error: 'Token invalide' });
        }
        req.userId = decoded.id;
        next();
    });
};

// Récupérer les commentaires d'une publication
router.get('/:postId', (req, res) => {
    const postId = req.params.postId;
    db.query('SELECT id, content, author_id, post_id, comment_date FROM comments WHERE post_id = ?', [postId], (err, results) => {
        if (err) {
            console.error('Erreur lors de la récupération des commentaires :', err);
            return res.status(500).json({ error: 'Erreur de la base de données' });
        }
        // Renommer les clés pour correspondre au frontend
        const formattedResults = results.map(comment => ({
            id: comment.id,
            content: comment.content,
            userId: comment.author_id,
            postId: comment.post_id,
            dateCommented: comment.comment_date
        }));
        res.json(formattedResults);
    });
});

// Créer un commentaire
router.post('/', authenticate, (req, res) => {
    const { content, postId } = req.body;
    if (!content || !postId) {
        return res.status(400).json({ error: 'Le contenu et l\'ID de la publication sont requis' });
    }
    if (!req.userId) {
        return res.status(400).json({ error: 'ID utilisateur invalide' });
    }
    db.query(
        'INSERT INTO comments (content, author_id, post_id, comment_date) VALUES (?, ?, ?, NOW())',
        [content, req.userId, postId],
        (err, result) => {
            if (err) {
                console.error('Erreur lors de la création du commentaire :', err);
                return res.status(500).json({ error: 'Erreur de la base de données' });
            }
            res.status(201).json({
                id: result.insertId,
                content,
                userId: req.userId,
                postId,
                dateCommented: new Date()
            });
        }
    );
});

module.exports = router;