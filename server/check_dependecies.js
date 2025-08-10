const fs = require('fs');
const path = require('path');

// Fonction pour extraire les imports require() d'un fichier
function extractRequires(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const requires = [];
    
    // Regex pour trouver les require() relatifs
    const requireRegex = /require\(['"](\..+?)['"]\)/g;
    let match;
    
    while ((match = requireRegex.exec(content)) !== null) {
      requires.push(match[1]);
    }
    
    return requires;
  } catch (error) {
    console.error(`Erreur lecture ${filePath}:`, error.message);
    return [];
  }
}

// Vérifier si un fichier existe
function checkFileExists(basePath, requirePath) {
  const possibleExtensions = ['', '.js', '.json'];
  
  for (const ext of possibleExtensions) {
    const fullPath = path.resolve(basePath, requirePath + ext);
    if (fs.existsSync(fullPath)) {
      return { exists: true, path: fullPath };
    }
  }
  
  return { exists: false, path: path.resolve(basePath, requirePath) };
}

// Vérifier les dépendances d'un fichier
function checkFileDependencies(filePath) {
  console.log(`\n🔍 Vérification de : ${filePath}`);
  
  if (!fs.existsSync(filePath)) {
    console.log(`❌ Fichier non trouvé : ${filePath}`);
    return false;
  }
  
  const requires = extractRequires(filePath);
  const basePath = path.dirname(filePath);
  let allExists = true;
  
  if (requires.length === 0) {
    console.log('✅ Aucune dépendance relative trouvée');
    return true;
  }
  
  requires.forEach(req => {
    const result = checkFileExists(basePath, req);
    if (result.exists) {
      console.log(`✅ ${req} → ${result.path}`);
    } else {
      console.log(`❌ ${req} → ${result.path} (MANQUANT)`);
      allExists = false;
    }
  });
  
  return allExists;
}

// Liste des fichiers à vérifier
const filesToCheck = [
  'index.js',
  'routes/users.js',
  'routes/friends.js',
  'routes/posts.js',
  'routes/comments.js',
  'routes/group.js',
  'routes/messages.js'
];

console.log('🚀 Vérification des dépendances du projet');
console.log('=' .repeat(50));

let allFilesOk = true;

filesToCheck.forEach(file => {
  const isOk = checkFileDependencies(file);
  if (!isOk) {
    allFilesOk = false;
  }
});

console.log('\n' + '='.repeat(50));
if (allFilesOk) {
  console.log('🎉 Toutes les dépendances sont satisfaites !');
  process.exit(0);
} else {
  console.log('⚠️  Certaines dépendances sont manquantes.');
  console.log('Créez les fichiers manquants ou corrigez les imports.');
  process.exit(1);
}