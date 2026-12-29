#!/usr/bin/env node
/* Essai de NetCarto sans installation : c'est ce que lance « Essayer.cmd ».
   Rien n'est installé et aucun droit d'administrateur n'est demandé : le serveur tourne dans cette fenêtre, n'écoute que sur ce poste
   (127.0.0.1) et range tout dans le dossier « essai », à côté du programme. Fermer la fenêtre l'arrête ; supprimer le dossier efface tout.
   Usage : node essai.js [--dossier <dossier d'essai>] */
'use strict';
const fs = require('fs'), path = require('path');

const i = process.argv.indexOf('--dossier');
const PROGRAMME = path.join(__dirname, '..', '..'), DOSSIER = path.resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : path.join(PROGRAMME, '..', 'essai')), REGLAGES = path.join(DOSSIER, 'netcarto.toml');
const aide = process.argv.includes('--aide');

// Réglages de l'essai, créés une seule fois : modifiés à la main ensuite, ils sont gardés
if (!fs.existsSync(REGLAGES)) {
  fs.mkdirSync(DOSSIER, { recursive: true });
  const web = path.relative(DOSSIER, PROGRAMME).split(path.sep).join('/') || '.';
  fs.writeFileSync(REGLAGES, [
    '# Essai de NetCarto sans installation. Ce fichier est créé par « Essayer.cmd » ; vous pouvez le modifier.',
    '# NetCarto n\'écoute ici que sur ce poste : personne d\'autre sur le réseau ne peut l\'ouvrir.',
    '',
    '[serveur]',
    'hote = "127.0.0.1"',
    'port = 8443',
    '',
    '[donnees]',
    'dossier = "donnees"     # à côté de ce fichier',
    '',
    '[web]',
    `dossier = ${JSON.stringify(web)}`,
    '',
  ].join('\r\n'));
}
if (aide) { console.log(`Essai de NetCarto sans installation.\nDossier d'essai : ${DOSSIER}\nRéglages : ${REGLAGES}`); process.exit(0); }

const port = /^\d+$/.test(process.env.NETCARTO_PORT || '') ? process.env.NETCARTO_PORT : (/^port\s*=\s*(\d+)/m.exec(fs.readFileSync(REGLAGES, 'utf8')) || [])[1] || '8443';
console.log([
  '',
  '  Essai de NetCarto sans installation',
  '  -----------------------------------',
  `  Ouvrez dans votre navigateur :  https://localhost:${port}`,
  '  Le navigateur affiche un avertissement (certificat créé sur ce poste) : c\'est attendu, continuez.',
  '  Pour arrêter NetCarto : fermez cette fenêtre.',
  `  Tout ce que vous saisissez reste dans : ${DOSSIER}`,
  '',
].join('\n'));

// Fenêtre fermée : Windows prévient le programme (signal SIGHUP), qui s'arrête alors proprement, comme sur Ctrl+C
process.on('SIGHUP', () => { if (!process.emit('SIGTERM')) process.exit(0); });
process.env.NETCARTO_CONFIG = REGLAGES;
process.argv.length = 2;
require(path.join(PROGRAMME, 'serveur', 'netcarto.js'));
