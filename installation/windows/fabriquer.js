#!/usr/bin/env node
/* Fabrique l'archive d'installation pour Windows : NetCarto-windows-<version>.zip, et sa somme de contrôle à côté.
   Usage : node installation/windows/fabriquer.js --sortie <dossier> [--node <node.exe> --version-node 26.x.y]

   L'archive contient tout ce qu'il faut pour installer sans accès à Internet : le programme, ses composants (ceux du fichier
   de verrouillage, pris dans node_modules : lancer « npm ci » dans serveur/ et connecteurs/ d'abord), Node.js pour Windows 64 bits
   (téléchargé sur nodejs.org et vérifié par sa somme, sauf option --node), les scripts d'installation et le mode d'emploi.
   Elle ne contient ni essais, ni base, ni réglages locaux, ni clé. Ce fichier n'a besoin d'aucun outil : il écrit le ZIP lui-même,
   et fonctionne sur toute machine (GitHub la fabrique et l'essaie sous Windows à chaque version). */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { icone } = require('./icone.js');

const sha256 = octets => crypto.createHash('sha256').update(octets).digest('hex');
const crlf = texte => texte.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
const MARQUE = Buffer.from([0xef, 0xbb, 0xbf]);
const avecMarque = octets => (octets.subarray(0, 3).equals(MARQUE) ? octets : Buffer.concat([MARQUE, octets]));

/* Version de Node.js : une seule source, le script d'installation Linux (un essai vérifie que tout le dépôt dit la même chose) */
function minimumNode(racine) {
  const commun = fs.readFileSync(path.join(racine, 'installation', 'linux', 'commun.sh'), 'utf8');
  const minimum = (/^NODE_MINIMUM=(\d+\.\d+\.\d+)\s*$/m.exec(commun) || [])[1], branche = (/^NODE_BRANCHE=(\S+)/m.exec(commun) || [])[1];
  if (!minimum || !branche) throw new Error('NODE_MINIMUM ou NODE_BRANCHE introuvable dans installation/linux/commun.sh');
  return { minimum, branche };
}
const auMoins = (v, min) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return true; };

/* Télécharge node.exe (Windows 64 bits) de la branche voulue et vérifie sa somme de contrôle. Renvoie { octets, version }. */
async function telechargerNode(branche) {
  const base = `https://nodejs.org/dist/${branche}`;
  const lire = async (adresse, binaire) => { const r = await fetch(adresse); if (!r.ok) throw new Error(`${adresse} : réponse ${r.status}`); return binaire ? Buffer.from(await r.arrayBuffer()) : r.text(); };
  let sommes;
  try { sommes = await lire(`${base}/SHASUMS256.txt`); } catch (e) { throw new Error(`téléchargement impossible depuis nodejs.org (${e.message}). Sans accès à Internet : option --node, avec un node.exe pris sur ${base}/win-x64/`); }
  const attendue = (/^([0-9a-f]{64})\s+win-x64\/node\.exe$/m.exec(sommes) || [])[1], version = (/node-v(\d+\.\d+\.\d+)-win-x64\.zip$/m.exec(sommes) || [])[1];
  if (!attendue || !version) throw new Error('node.exe pour Windows 64 bits introuvable dans SHASUMS256.txt');
  const octets = await lire(`${base}/win-x64/node.exe`, true);
  if (sha256(octets) !== attendue) throw new Error('le node.exe téléchargé ne correspond pas à sa somme de contrôle');
  let licence = '';
  try { licence = await lire(`https://raw.githubusercontent.com/nodejs/node/v${version}/LICENSE`); } catch { /* remplacée par un renvoi, plus bas */ }
  return { octets, version, licence };
}

/* --- Écriture d'un ZIP (format simple : compression « deflate », noms en UTF-8, sans dossier vide) --- */
const DATE_DOS = (() => { const d = new Date(); return { heure: d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, jour: (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate() }; })();
function nomSur(nom) {
  // Chemin relatif, barres obliques, aucun retour en arrière : rien ne s'extrait hors du dossier choisi
  // Caractères simples seulement : tous les outils d'extraction de Windows, anciens compris, les lisent de la même façon
  if (typeof nom !== 'string' || !nom || /[^\x20-\x7e]|[<>:"|?*]/.test(nom) || nom.startsWith('/') || nom.includes('\\') || /^[A-Za-z]:/.test(nom) || nom.split('/').some(s => !s || s === '.' || s === '..')) throw new Error(`nom de fichier refusé dans l'archive : « ${nom} »`);
  return nom;
}
function ecrireZip(fichiers, cible) {
  if (fichiers.length > 65000) throw new Error('trop de fichiers pour ce format d\'archive');
  for (const f of fichiers) nomSur(f.nom);
  const sortie = fs.openSync(cible, 'w'), centrale = [];
  let position = 0;
  const ecrire = octets => { fs.writeSync(sortie, octets); position += octets.length; };
  try {
    for (const f of [...fichiers].sort((a, b) => (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0))) {
      const nom = Buffer.from(f.nom, 'utf8'), brut = f.contenu, compresse = zlib.deflateRawSync(brut, { level: 9 }), garde = compresse.length < brut.length;
      const donnees = garde ? compresse : brut, crc = zlib.crc32(brut), debut = position;
      const commun = Buffer.alloc(26);
      commun.writeUInt16LE(20, 0); commun.writeUInt16LE(0x0800, 2);            // version 2.0 ; noms en UTF-8
      commun.writeUInt16LE(garde ? 8 : 0, 4);                                   // 8 : deflate ; 0 : tel quel
      commun.writeUInt16LE(DATE_DOS.heure, 6); commun.writeUInt16LE(DATE_DOS.jour, 8);
      commun.writeUInt32LE(crc, 10); commun.writeUInt32LE(donnees.length, 14); commun.writeUInt32LE(brut.length, 18);
      commun.writeUInt16LE(nom.length, 22); commun.writeUInt16LE(0, 24);
      const locale = Buffer.alloc(4); locale.writeUInt32LE(0x04034b50, 0);
      ecrire(locale); ecrire(commun); ecrire(nom); ecrire(donnees);
      const entree = Buffer.alloc(46);
      entree.writeUInt32LE(0x02014b50, 0); entree.writeUInt16LE(20, 4); commun.copy(entree, 6);
      entree.writeUInt32LE(debut, 42);
      centrale.push(Buffer.concat([entree, nom]));
    }
    const debutCentrale = position, octetsCentrale = Buffer.concat(centrale);
    ecrire(octetsCentrale);
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(centrale.length, 8); fin.writeUInt16LE(centrale.length, 10);
    fin.writeUInt32LE(octetsCentrale.length, 12); fin.writeUInt32LE(debutCentrale, 16);
    ecrire(fin);
  } finally { fs.closeSync(sortie); }
}

/* Fichiers d'un dossier du dépôt, chemins relatifs avec des barres obliques */
function lister(dossier, garder = () => true, prefixe = '') {
  const liste = [];
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    const rel = prefixe + e.name;
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { if (garder(rel + '/', true)) liste.push(...lister(path.join(dossier, e.name), garder, rel + '/')); }
    else if (e.isFile() && garder(rel, false)) liste.push(rel);
  }
  return liste;
}
/* Rien de local ni de secret : mêmes exclusions que le script d'installation Linux */
const EXCLUS = /(^|\/)(node_modules|tests|donnees-locales)\/$|(^|\/)(netcarto\.toml|\.env(\..*)?|config\.json|\.gitignore)$|\.(sqlite|sqlite-.*|key|pem|p12|pfx)$/;

/* options : { racine, sortie, node (chemin d'un node.exe déjà téléchargé), versionNode (sa version) }
   Renvoie { zip, somme, version, node, fichiers }. */
async function fabriquer({ racine, sortie, node = '', versionNode = '' }) {
  const version = JSON.parse(fs.readFileSync(path.join(racine, 'serveur', 'package.json'), 'utf8')).version, { minimum, branche } = minimumNode(racine);
  const fichiers = [], ajouter = (nom, contenu) => fichiers.push({ nom, contenu });
  // Programme : la page, le serveur, la supervision
  for (const partie of ['index.html', 'css', 'js', 'serveur', 'connecteurs']) {
    const chemin = path.join(racine, partie);
    if (fs.statSync(chemin).isFile()) { ajouter(`programme/${partie}`, fs.readFileSync(chemin)); continue; }
    for (const f of lister(chemin, rel => !EXCLUS.test(rel))) ajouter(`programme/${partie}/${f}`, fs.readFileSync(path.join(chemin, f)));
  }
  // Composants : exactement ceux du fichier de verrouillage, hors outils de développement, à la version verrouillée
  for (const partie of ['serveur', 'connecteurs']) {
    const verrou = JSON.parse(fs.readFileSync(path.join(racine, partie, 'package-lock.json'), 'utf8')).packages;
    for (const [chemin, p] of Object.entries(verrou)) {
      if (!chemin || p.dev) continue;
      const dossier = path.join(racine, partie, chemin);
      let installe = '';
      try { installe = JSON.parse(fs.readFileSync(path.join(dossier, 'package.json'), 'utf8')).version; } catch { /* absent */ }
      if (installe !== p.version) throw new Error(`composant ${partie}/${chemin} absent ou à une autre version (${installe || 'absent'} au lieu de ${p.version}) : lancez « npm ci » dans ${partie}/`);
      for (const f of lister(dossier, rel => !/(^|\/)node_modules\/$/.test(rel))) ajouter(`programme/${partie}/${chemin}/${f}`, fs.readFileSync(path.join(dossier, f)));
    }
  }
  // Node.js pour Windows 64 bits
  let exe, licence = '';
  if (node) { exe = fs.readFileSync(node); if (!/^\d+\.\d+\.\d+$/.test(versionNode)) throw new Error('avec --node, indiquez sa version : --version-node 26.x.y'); }
  else ({ octets: exe, version: versionNode, licence } = await telechargerNode(branche));
  if (exe.toString('latin1', 0, 2) !== 'MZ') throw new Error('le fichier Node.js donné n\'est pas un programme Windows');
  if (!auMoins(versionNode, minimum)) throw new Error(`Node.js ${versionNode} est plus ancien que le minimum exigé (${minimum})`);
  ajouter('programme/noeud/node.exe', exe);
  ajouter('programme/noeud/LICENCE-NODE.txt', Buffer.from(crlf(`Node.js ${versionNode} pour Windows (64 bits), tel que publié sur https://nodejs.org/dist/v${versionNode}/win-x64/node.exe\r\nSomme de contrôle SHA-256 : ${sha256(exe)}\r\n\r\n${licence || `Licence de Node.js : https://github.com/nodejs/node/blob/v${versionNode}/LICENSE`}\r\n`)));
  // Scripts Windows. Les scripts PowerShell portent la marque UTF-8 (sans elle, PowerShell 5.1 abîme les accents) ; tout est en CRLF.
  const win = path.join(racine, 'installation', 'windows'), texte = f => fs.readFileSync(path.join(win, f), 'utf8').replace(/^\uFEFF/, '');
  for (const f of fs.readdirSync(win).sort()) {
    // Ni les outils de fabrication, ni le lanceur de l'installateur .exe (il n'a de sens que dans le .exe)
    if (['fabriquer.js', 'fabriquer-exe.js', 'icone.js', 'lancer-exe.cmd', 'LISEZ-MOI.txt'].includes(f) || fs.statSync(path.join(win, f)).isDirectory()) continue;
    if (f.endsWith('.ps1')) ajouter(`programme/installation/windows/${f}`, avecMarque(Buffer.from(crlf(texte(f)))));
    else if (f.endsWith('.cmd')) {
      const contenu = Buffer.from(crlf(texte(f)), 'latin1');
      if (!contenu.every(o => o < 128)) throw new Error(`${f} : un lanceur .cmd ne contient que des caractères ASCII`);
      // Les lanceurs que l'on double-clique sont à la racine de l'archive ; la commande « netcarto » est dans le programme
      ajouter(f === 'netcarto.cmd' ? 'programme/netcarto.cmd' : f, contenu);
    } else ajouter(`programme/installation/windows/${f}`, f.endsWith('.toml') ? Buffer.from(crlf(texte(f))) : fs.readFileSync(path.join(win, f)));
  }
  // Icône du menu Démarrer et de la liste des programmes : fabriquée ici, aucun fichier binaire dans le dépôt
  ajouter('programme/netcarto.ico', icone());
  ajouter('programme/installation/windows/archive.json', Buffer.from(JSON.stringify({ version, node: versionNode, nodeMinimum: minimum }, null, 2) + '\r\n'));
  ajouter('LISEZ-MOI.txt', avecMarque(Buffer.from(crlf(texte('LISEZ-MOI.txt').replace(/@VERSION@/g, version)))));
  // Sommes de contrôle de tout le programme : l'installateur refuse une archive abîmée ou incomplète
  const duProgramme = fichiers.filter(f => f.nom.startsWith('programme/')).sort((a, b) => (a.nom < b.nom ? -1 : 1));
  ajouter('programme/SOMMES.txt', Buffer.from(duProgramme.map(f => `${sha256(f.contenu)}  ${f.nom.slice('programme/'.length)}`).join('\r\n') + '\r\n'));
  const noms = new Set(); for (const f of fichiers) { const cle = f.nom.toLowerCase(); if (noms.has(cle)) throw new Error(`deux fichiers portent le même nom sous Windows : ${f.nom}`); noms.add(cle); }
  fs.mkdirSync(sortie, { recursive: true });
  const zip = path.join(sortie, `NetCarto-windows-${version}.zip`);
  ecrireZip(fichiers, zip);
  const somme = sha256(fs.readFileSync(zip));
  fs.writeFileSync(zip + '.sha256', `${somme}  ${path.basename(zip)}\n`);
  return { zip, somme, version, node: versionNode, fichiers: fichiers.length };
}

module.exports = { fabriquer, ecrireZip, minimumNode };

if (require.main === module) {
  const arg = nom => { const i = process.argv.indexOf('--' + nom); return i >= 0 ? process.argv[i + 1] || '' : ''; };
  const sortie = arg('sortie');
  if (!sortie) { console.error('Usage : node installation/windows/fabriquer.js --sortie <dossier> [--node <node.exe> --version-node 26.x.y]'); process.exit(2); }
  fabriquer({ racine: path.join(__dirname, '..', '..'), sortie: path.resolve(sortie), node: arg('node'), versionNode: arg('version-node') })
    .then(a => console.log(`Archive : ${a.zip}\nNetCarto ${a.version}, Node.js ${a.node}, ${a.fichiers} fichiers, ${(fs.statSync(a.zip).size / 1048576).toFixed(1)} Mo\nSHA-256 : ${a.somme}`))
    .catch(e => { console.error(`Fabrication impossible : ${e.message}`); process.exit(1); });
}
