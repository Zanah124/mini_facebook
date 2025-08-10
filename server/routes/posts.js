const express = require('express');
const router = express.Router();
const db = require('../db'); // Utilise la connexion MySQL
const jwt = require('jsonwebtoken');
const multer = require('multer'); // Ajouter multer pour gérer les fichiers
const path = require('path');

// Configuration de multer pour stocker les fichiers
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/'); // Dossier où les images seront stockées
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname)); // Nom unique pour le fichier
  }
});

const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /jpeg|jpg|png|gif/;
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = filetypes.test(file.mimetype);
    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(new Error('Seuls les fichiers JPEG, PNG et GIF sont autorisés'));
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 } // Limite de taille : 5MB
});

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

// Middleware pour valider le contenu de la publication
const validatePostContent = (req, res, next) => {
  const { content, post_type, description } = req.body;
  const hasFile = req.file !== undefined;

  // Vérifier qu'au moins un des éléments est présent
  const hasContent = content && typeof content === 'string' && content.trim() !== '';
  const hasDescription = description && typeof description === 'string' && description.trim() !== '';
  
  if (!hasContent && !hasDescription && !hasFile) {
    return res.status(400).json({ 
      error: 'Au moins un contenu, une description ou une image est requis' 
    });
  }
  
  // Validation du contenu si fourni
  if (content !== undefined) {
    if (typeof content !== 'string') {
      return res.status(400).json({ error: 'Le contenu doit être une chaîne' });
    }
    
    // Validation selon le type de publication
    if (post_type === 'text' && content.trim() !== '') {
      if (content.length > 200) {
        return res.status(400).json({ error: 'Le texte stylisé ne peut pas dépasser 200 caractères' });
      }
    } else if (content.trim() !== '' && content.length > 1000) {
      return res.status(400).json({ error: 'Le contenu ne peut pas dépasser 1000 caractères' });
    }
  }
  
  // Validation de la description si fournie
  if (description !== undefined) {
    if (typeof description !== 'string') {
      return res.status(400).json({ error: 'La description doit être une chaîne' });
    }
    if (description.length > 500) {
      return res.status(400).json({ error: 'La description ne peut pas dépasser 500 caractères' });
    }
  }
  
  next();
};

// Créer une publication
router.post('/', authenticate, upload.single('pub'), validatePostContent, (req, res) => {
  const { content, post_type, background, description } = req.body;
  if (!req.userId) {
    return res.status(400).json({ error: 'ID utilisateur invalide' });
  }

  // Valider le type de publication
  const validPostTypes = ['text', 'photo'];
  const finalPostType = validPostTypes.includes(post_type) ? post_type : null;

  // Valider les fonds disponibles pour les publications textuelles
  const validBackgrounds = [
    'gradient1', 'gradient2', 'gradient3', 'gradient4', 'gradient5', 'gradient6', 'gradient7', 'gradient8',
    'solid1', 'solid2', 'solid3', 'solid4', 'solid5', 'solid6'
  ];
  
  let finalBackground = null;
  if (finalPostType === 'text' && validBackgrounds.includes(background)) {
    finalBackground = background;
  }

  const pub = req.file ? `/uploads/${req.file.filename}` : null; // Chemin de l'image
  
  // Traiter le contenu et la description
  // Si content est requis NOT NULL dans la DB, utiliser une chaîne vide au lieu de null
  const finalContent = content && content.trim() ? content.trim() : '';
  const finalDescription = description && description.trim() ? description.trim() : null;
  
  // Requête pour insérer la publication
  const query = 'INSERT INTO posts (content, description, author_id, post_date, pub, post_type, background) VALUES (?, ?, ?, NOW(), ?, ?, ?)';
  
  db.query(query, [finalContent, finalDescription, req.userId, pub, finalPostType, finalBackground], (err, result) => {
    if (err) {
      console.error('Erreur lors de la création de la publication :', err.message);
      return res.status(500).json({ error: 'Erreur de la base de données', details: err.message });
    }
    
    res.status(201).json({ 
      id: result.insertId, 
      content: finalContent, 
      description: finalDescription,
      author_id: req.userId, 
      post_date: new Date(), 
      pub,
      post_type: finalPostType,
      background: finalBackground
    });
  });
});

// Récupérer toutes les publications avec les informations de l'utilisateur
router.get('/', authenticate, (req, res) => {
  const query = `
    SELECT p.id, p.content, p.description, p.author_id, p.post_date, p.pub, p.post_type, p.background, u.username, u.profile_picture
    FROM posts p
    LEFT JOIN users u ON p.author_id = u.id
    ORDER BY p.post_date DESC
  `;
  db.query(query, (err, results) => {
    if (err) {
      console.error('Erreur lors de la récupération des publications :', err.message);
      return res.status(500).json({ error: 'Erreur lors de la récupération des publications', details: err.message });
    }
    res.json(results);
  });
});

module.exports = router;