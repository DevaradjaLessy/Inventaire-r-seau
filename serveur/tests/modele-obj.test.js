/* Fichier 3D d'une pièce (format OBJ) : ce que NetCarto lit, ce qu'il refuse, et ce que le serveur garde.
   Le lecteur est un module de l'interface (js/services/modele-obj.js) ; il se lance tel quel sous Node.js.
   La forme d'une ligne admise est écrite à deux endroits (ce module et serveur/donnees/schema.js) : un essai vérifie qu'ils s'accordent. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { versLigne } = require('../donnees/schema');
const { RACINE, demo, dossierTemporaire } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const PIECE = { w: 6, h: 5, hauteur: 2.7 };
const CUBE = 'o Cube\nusemtl bois\nv 1 0 1\nv 2 0 1\nv 2 0 2\nv 1 0 2\nv 1 1 1\nv 2 1 1\nv 2 1 2\nv 1 1 2\nf 1 2 3 4\nf 8 7 6 5\nf 1 5 6 2\nf 2 6 7 3\nf 3 7 8 4\nf 4 8 5 1\n';

test('Un fichier OBJ est lu : sommets, faces découpées en triangles, matières, encombrement', async () => {
  const { lireObj, boitesVersObj, MATIERES } = await interface_('services/modele-obj.js');
  const { erreur, modele } = lireObj(CUBE, PIECE);
  assert.strictEqual(erreur, '');
  assert.deepStrictEqual([modele.sommets, modele.triangles, modele.matieres, modele.objets], [8, 12, ['bois'], ['Cube']]);
  assert.deepStrictEqual([modele.boite.min, modele.boite.max], [[1, 0, 1], [2, 1, 2]]);
  assert.strictEqual(modele.groupes[0].positions.length, 12 * 9, 'trois sommets de trois coordonnées par triangle');
  // Formes d'écriture courantes : indices négatifs, « sommet/texture/normale », notation scientifique, tabulations, fins de ligne Windows, lignes ignorées
  const varie = '# Exporté par un logiciel 3D\r\nmtllib piece.mtl\r\no Plan.001\r\nv 0 0 0\r\nv 1.5e0 0 0\r\nv 1.5 0 2\r\nv 0 0 2\r\nvn 0 1 0\r\nvt 0.5 0.5\r\ns off\r\nusemtl Material.001\r\nf -4/1/1 -3/1/1\t-2/1/1 -1//1\r\nl 1 2\r\n';
  const r = lireObj(varie, PIECE);
  assert.strictEqual(r.erreur, ''); assert.deepStrictEqual([r.modele.sommets, r.modele.triangles, r.modele.matieres], [4, 2, ['mur']], 'une matière inconnue prend la couleur de « mur »');
  // Les boîtes de l'aide d'écriture donnent un fichier lisible, aux faces tournées vers l'extérieur
  const boites = lireObj(boitesVersObj([{ nom: 'Bureau', matiere: 'bois', x: 1, y: 0.7, z: 1, l: 1.6, h: 0.04, p: 0.8 }, { nom: 'Armoire', matiere: 'metal', x: 5, y: 0, z: 0.2, l: 0.9, h: 2, p: 0.45 }], ['Exemple']), PIECE);
  assert.strictEqual(boites.erreur, ''); assert.deepStrictEqual([boites.modele.sommets, boites.modele.triangles, boites.modele.matieres], [16, 24, ['bois', 'metal']]);
  const p = boites.modele.groupes[0].positions; let volume = 0;   // volume signé : positif si toutes les faces regardent dehors
  for (let i = 0; i < p.length; i += 9) volume += (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) / 6;
  assert.ok(Math.abs(volume - 1.6 * 0.04 * 0.8) < 1e-9, `volume ${volume}`);
  assert.ok(Object.keys(MATIERES).length >= 8 && MATIERES.constructor === undefined);
});

test('Un fichier OBJ fautif est refusé, avec la ligne et la raison', async () => {
  const { lireObj, TAILLE_MAX } = await interface_('services/modele-obj.js');
  const refus = (texte, motif, piece = PIECE) => { const r = lireObj(texte, piece); assert.match(r.erreur, motif, `attendu ${motif}, reçu « ${r.erreur} »`); assert.strictEqual(r.modele, null); };
  refus('', /vide/); refus('   \n\n', /vide/); refus(null, /vide/);
  refus('# seulement un commentaire\nv 0 0 0\nv 1 0 0\nv 0 0 1\n', /aucune face/);
  refus('v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 4\n', /Ligne 4.*sommet 4.*n'existe pas/s);
  refus('v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 -9\n', /Ligne 4.*n'existe pas/s);
  refus('v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2 0\n', /Ligne 4.*n'existe pas/s);
  refus('v 0 0\nf 1 1 1\n', /Ligne 1.*n'est pas une ligne admise/s);
  refus('v 0 0 zero\n', /Ligne 1/);
  refus('v 0 0 0\nv 1 0 0\nv 0 0 1\nf 1 2\n', /Ligne 4/);
  refus('<script>alert(1)</script>\n', /Ligne 1.*n'est pas une ligne admise/s);
  refus('o <img src=x onerror=alert(1)>\nv 0 0 0\n', /Ligne 1/);
  refus('usemtl ../../etc/passwd\n', /Ligne 1/);
  refus('newmtl rouge\nKd 1 0 0\n', /Ligne 1.*admise/s);
  refus('map_Kd https://exemple.invalid/t.png\n', /Ligne 1/);
  refus('v ' + '1'.repeat(600) + ' 0 0\n', /Ligne 1.*trop longue/s);
  refus('v 0 0 0\n'.repeat(TAILLE_MAX / 8 + 10), /trop volumineux/);
  // Le modèle doit tenir dans la pièce : c'est ce qui le fait coïncider avec les baies et les prises
  refus('v 0 0 0\nv 7 0 0\nv 0 0 1\nf 1 2 3\n', /dépasse de la pièce sur l'axe X.*de 0 à 7 m.*de 0 à 6 m/s);
  refus('v 0 0 0\nv 1 3,5 0\n', /Ligne 2/);
  refus('v 0 0 0\nv 1 3.5 0\nv 0 0 1\nf 1 2 3\n', /axe Y \(hauteur\)/);
  refus('v 0 0 -2\nv 1 0 0\nv 0 0 1\nf 1 2 3\n', /axe Z \(profondeur\)/);
  // Sans pièce, l'encombrement n'est pas contrôlé ; une marge de quelques centimètres est tolérée
  assert.strictEqual(lireObj('v 0 0 0\nv 70 0 0\nv 0 0 1\nf 1 2 3\n').erreur, '');
  assert.strictEqual(lireObj('v -0.04 0 0\nv 6.04 0 0\nv 0 0 5.04\nf 1 2 3\n', PIECE).erreur, '');
});

test('Trop de sommets ou de triangles : refus, sans épuiser la mémoire', async () => {
  const { lireObj } = await interface_('services/modele-obj.js');
  const t = Date.now(), eventail = 'v 0 0 0\n' + Array.from({ length: 33 }, (_, i) => `v ${(i % 6).toFixed(1)} 0 ${(i % 5).toFixed(1)}`).join('\n') + '\n';
  // Des faces de 32 sommets répétées : 30 triangles chacune, la limite de 120 000 triangles est atteinte avant celle de la taille
  const faces = ('f ' + Array.from({ length: 32 }, (_, i) => i + 1).join(' ') + '\n').repeat(4200);
  assert.match(lireObj(eventail + faces).erreur, /120000 triangles au plus/);
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test('Le serveur garde le fichier 3D d\'une pièce ; sa règle de forme est celle de l\'interface', async t => {
  const { formeObj, boitesVersObj } = await interface_('services/modele-obj.js'), { defautSaisie } = await interface_('forme.js');
  const d = await demo(), piece = d.rooms[0], bon = boitesVersObj([{ nom: 'Table', matiere: 'bois', x: 1, y: 0.7, z: 1, l: 1, h: 0.05, p: 1 }]);
  const serveur = v => { try { versLigne('rooms', { ...piece, model3d: v }); return ''; } catch (e) { assert.ok(e instanceof ErreurMetier, e.message); return e.message; } }, page = v => defautSaisie('rooms', { ...piece, model3d: v }, () => true, false);
  const BONS = [bon, CUBE, '# vide\nv 0 0 0\n', 'v 1e-3 .5 -2.\nv 1 2 3 0.5 0.5 0.5\nf 1/1/1 2//2 -1\n', 'g groupe 1\ns 1\nusemtl bois-clair\nmtllib piece.mtl\nl 1 2\n'];
  const MAUVAIS = ['<script>alert(1)</script>', 'v 0 0', 'v a b c', 'f 1 2', 'o <img>', 'map_Kd t.png', 'v 0 0 0\nnewmtl x', 'https://exemple.invalid/a.obj', 'data:model/obj;base64,AAAA', 'v 0 0 0 ; DROP TABLE pieces', 'x'.repeat(600), 'v 0 0 0\n'.repeat(70000), 12, {}, [], true];
  for (const v of BONS) { assert.strictEqual(formeObj(v), true, JSON.stringify(v.slice(0, 40))); assert.strictEqual(serveur(v), '', `serveur : ${JSON.stringify(v.slice(0, 40))}`); assert.strictEqual(page(v), '', `interface : ${JSON.stringify(v.slice(0, 40))}`); }
  for (const v of MAUVAIS) { assert.strictEqual(formeObj(v), false, JSON.stringify(String(v).slice(0, 40))); assert.ok(serveur(v), `serveur : ${JSON.stringify(String(v).slice(0, 40))} doit être refusé`); assert.ok(page(v), `interface : ${JSON.stringify(String(v).slice(0, 40))} doit être refusé`); }
  // Vide ou absent : pas de fichier 3D
  for (const v of ['', null, undefined]) { assert.strictEqual(serveur(v), ''); assert.strictEqual(page(v), ''); }
  // De bout en bout : rangé, rendu, retiré ; une pièce sans fichier n'en porte pas la propriété
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'm.sqlite') }); t.after(() => depot.fermer());
  assert.strictEqual(depot.versionSchema(), 10);
  d.rooms[0].model3d = bon; depot.remplacerBase(JSON.parse(JSON.stringify(d)));
  const lue = depot.lireBase();
  assert.strictEqual(lue.rooms.find(r => r.id === piece.id).model3d, bon);
  assert.ok(!('model3d' in lue.rooms.find(r => r.id !== piece.id)), 'aucune propriété pour une pièce sans fichier 3D');
  const avant = lue.rooms.find(r => r.id === piece.id), apres = { ...avant }; delete apres.model3d;
  depot.appliquerLot({ changements: [{ collection: 'rooms', op: 'modifier', cle: piece.id, avant, apres }] });
  assert.ok(!('model3d' in depot.lireBase().rooms.find(r => r.id === piece.id)), 'fichier 3D retiré');
});

test('La règle du fichier 3D dit vrai : son exemple se lit et tient dans la pièce annoncée, ses matières sont celles du code', async () => {
  const { regleModele, exempleModele } = await interface_('services/regle-import.js'), { lireObj, MATIERES } = await interface_('services/modele-obj.js');
  const regle = regleModele(), ex = exempleModele();
  assert.match(regle, /^# /);
  const bloc = /```\n([\s\S]*?)\n```/.exec(regle);
  assert.ok(bloc, 'la règle contient un exemple');
  assert.strictEqual(bloc[1] + '\n', ex.texte, 'l\'exemple de la règle est celui que le bouton donne');
  const { erreur, modele } = lireObj(ex.texte, ex.piece);
  assert.strictEqual(erreur, ''); assert.ok(modele.triangles >= 24 && modele.matieres.length >= 2);
  assert.match(regle, new RegExp(`${ex.piece.w} m de large.*${ex.piece.h} m de profondeur`, 's'), 'la règle annonce les dimensions de la pièce de l\'exemple');
  for (const k of Object.keys(MATIERES)) assert.ok(regle.includes('`' + k + '`'), `matière « ${k} »`);
  assert.deepStrictEqual([...regle.matchAll(/^\| `([a-z]+)` \| [^|]*\|$/gm)].map(m => m[1]).filter(k => k !== 'usemtl').sort(), Object.keys(MATIERES).sort());
  assert.ok(!/https?:\/\//.test(regle));
});

/* Ce que la règle du fichier 3D affirme en toutes lettres depuis l'audit par l'usage du 28 décembre 2026 */
test('La règle du fichier 3D dit vrai sur les points qui laissaient un doute : accents, lignes vides, matière qui dure, tolérance sous le sol, refus au-delà', async () => {
  const { regleModele } = await interface_('services/regle-import.js'), { lireObj } = await interface_('services/modele-obj.js'), regle = regleModele();
  const T = 'v 1 0 1\nv 2 0 1\nv 2 0 2\n', tri = '\nf 1 2 3\n';
  // « lettres sans accent » pour un nom d'objet ; « les accents y sont admis » dans un commentaire
  assert.match(regle, /lettres \*\*sans accent\*\*/); assert.match(lireObj('o Étagère\n' + T + tri, PIECE).erreur, /Ligne 1/);
  assert.strictEqual(lireObj('# Étagère du côté fenêtre\no Etagere\n' + T + tri, PIECE).erreur, '');
  // « Facultatif ; deux objets peuvent porter le même nom » ; « Les lignes vides sont ignorées »
  assert.strictEqual(lireObj(T + '\n\n   \n' + tri, PIECE).erreur, '');
  assert.strictEqual(lireObj('o Pied\n' + T + 'f 1 2 3\no Pied\nf 3 2 1\n', PIECE).erreur, '');
  // « jusqu'à la ligne usemtl suivante, même si un nouvel objet commence entre-temps »
  assert.match(regle, /jusqu'à la ligne `usemtl` suivante/);
  const m = lireObj('usemtl bois\no A\n' + T + 'f 1 2 3\no B\nf 3 2 1\nusemtl metal\nf 1 3 2\n', PIECE).modele;
  assert.deepStrictEqual(m.groupes.map(g => [g.matiere, g.positions.length / 9]), [['bois', 2], ['metal', 1]]);
  // « seul le premier nombre de chaque groupe compte »
  assert.strictEqual(lireObj(T + 'vt 0 0\nvn 0 1 0\nf 1/1/1 2/1/1 3/1/1\n', PIECE).modele.triangles, 1);
  // « Cinq centimètres de dépassement sont tolérés […] sous le sol compris ; au-delà, le fichier est refusé »
  assert.match(regle, /au-delà, le fichier est refusé/);
  assert.strictEqual(lireObj('v 1 -0.04 1\nv 2 0 1\nv 2 0 2' + tri, PIECE).erreur, '');
  assert.match(lireObj('v 1 -0.2 1\nv 2 0 1\nv 2 0 2' + tri, PIECE).erreur, /axe Y/);
  assert.match(regle, /Décrivez l'étage d'abord/); assert.match(regle, /Pas de sol/); assert.match(regle, /un conseil, pas une obligation/);
});
