/* Fichier « étage » : la description d'un étage (pièces, prises, place des baies) qu'une personne ou une IA écrit à partir d'un plan,
   et que NetCarto importe. Les modules essayés ici sont ceux de l'interface (js/services/) : ils ne touchent ni à la page ni au serveur,
   et se lancent donc tels quels sous Node.js.
   La règle du fichier est un texte produit par le code (regle-import.js). Ces essais importent l'exemple qu'elle contient et comparent
   ses listes à celles du code : la règle ne peut pas s'écarter de ce que NetCarto accepte réellement. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), path = require('path');
const { pathToFileURL } = require('url');
const { ouvrirBase } = require('../donnees');
const { RACINE, demo, dossierTemporaire } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const copie = o => JSON.parse(JSON.stringify(o));
/* Un fichier d'étage correct, pour le bâtiment A du jeu de démonstration (niveaux 0, 1 et 2 : le niveau 3 est libre) */
const fichier = (modif = () => {}) => {
  const f = { format: 'netcarto-etage', version: 1, etage: { batiment: 'A', niveau: 3, nom: '3e étage', largeur: 24, profondeur: 12, hauteur: 2.7 },
    pieces: [{ nom: 'Bureau 301', type: 'office', x: 0, y: 0, largeur: 6, profondeur: 5 }, { nom: 'Bureau 302', type: 'office', x: 6, y: 0, largeur: 6, profondeur: 5 },
      { nom: 'Couloir', type: 'hall', x: 0, y: 5, largeur: 24, profondeur: 2 }, { nom: 'Open space', type: 'open', x: 0, y: 7, largeur: 24, profondeur: 5 }],
    prises: [{ repere: 'A3-001', piece: 'Bureau 301', x: 0.3, y: 2.5, usage: 'data' }, { repere: 'A3-002', piece: 'Open space', x: 12, y: 11.7, usage: 'ap' }] };
  modif(f); return JSON.stringify(f);
};

test('Un fichier d\'étage correct crée l\'étage, ses pièces et ses prises, en une base que le contrôle accepte', async t => {
  const { lireEtage, ecrireEtage } = await interface_('services/etage-fichier.js'), { controlerContenu } = await interface_('forme.js');
  const db = await demo(), avant = { floors: db.floors.length, rooms: db.rooms.length, outlets: db.outlets.length };
  const { erreur, plan } = lireEtage(fichier(), db);
  assert.strictEqual(erreur, '');
  assert.deepStrictEqual([plan.etageId, plan.pieces.map(p => p.action), plan.prises.map(p => p.action), plan.gardees], [null, ['creer', 'creer', 'creer', 'creer'], ['creer', 'creer'], []]);
  const id = ecrireEtage(db, plan);
  const etage = db.floors.find(f => f.id === id), pieces = db.rooms.filter(r => r.floorId === id);
  assert.deepStrictEqual([db.floors.length, db.rooms.length, db.outlets.length], [avant.floors + 1, avant.rooms + 4, avant.outlets + 2]);
  assert.deepStrictEqual([etage.level, etage.name, etage.width, etage.height, etage.ceiling, etage.planImage], [3, '3e étage', 24, 12, 2.7, '']);
  assert.deepStrictEqual(pieces.map(r => [r.name, r.type, r.x, r.y, r.w, r.h]), [['Bureau 301', 'office', 0, 0, 6, 5], ['Bureau 302', 'office', 6, 0, 6, 5], ['Couloir', 'hall', 0, 5, 24, 2], ['Open space', 'open', 0, 7, 24, 5]]);
  const prise = db.outlets.find(o => o.label === 'A3-002');
  assert.deepStrictEqual([prise.roomId, prise.x, prise.y, prise.usage], [pieces[3].id, 12, 11.7, 'ap']);
  // Identifiants au préfixe de leur famille, et base entière acceptée par le contrôle de l'interface
  assert.ok(id.startsWith('flr-') && pieces.every(r => r.id.startsWith('room-')) && prise.id.startsWith('o-'));
  assert.strictEqual(controlerContenu(db, Object.keys(db).filter(k => k !== 'meta')), null);
  // Le serveur l'accepte aussi : la hauteur sous plafond est rangée et rendue
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'e.sqlite') }); depot.remplacerBase(copie(db));
  assert.strictEqual(depot.lireBase().floors.find(f => f.id === id).ceiling, 2.7);
  assert.strictEqual(depot.lireBase().floors.find(f => f.level === 0).ceiling, undefined, 'un étage sans hauteur n\'en porte pas');
  depot.fermer();
});

test('Chaque règle du fichier est contrôlée, avec un message qui nomme l\'élément en cause ; rien n\'est importé à moitié', async () => {
  const { lireEtage } = await interface_('services/etage-fichier.js'), db = await demo(), reference = JSON.stringify(db);
  const refus = (modif, motif) => { const r = lireEtage(typeof modif === 'string' ? modif : fichier(modif), db); assert.match(r.erreur, motif, `attendu ${motif}, reçu « ${r.erreur} »`); assert.strictEqual(r.plan, null); };
  refus('pas du JSON', /illisible.*JSON/);
  refus('[1,2]', /objet/); refus('"texte"', /objet/); refus('null', /objet/);
  refus(f => { f.format = 'autre'; }, /« format ».*netcarto-etage/);
  refus(f => { f.version = 2; }, /« version »/);
  refus(f => { f.etage.batiment = 'Z'; }, /bâtiment « Z ».*A, B/s);
  refus(f => { delete f.etage.nom; }, /Étage.*« nom »/s);
  refus(f => { f.etage.niveau = 1.5; }, /« niveau ».*entier/s);
  refus(f => { f.etage.largeur = 1; }, /« largeur ».*entre 2 et 1000/s);
  refus(f => { f.etage.profondeur = '12'; }, /« profondeur ».*nombre/s);
  refus(f => { f.etage.hauteur = 50; }, /« hauteur ».*entre 2 et 20/s);
  refus(f => { f.etage.surface = 288; }, /clé « surface » inconnue.*batiment/s);
  refus(f => { f.pieces = 'x'; }, /« pieces ».*liste/s);
  refus(f => { f.pieces = []; }, /au moins une pièce/);
  refus(f => { f.pieces[1].type = 'cuisine'; }, /Pièce n° 2 \(« Bureau 302 »\).*« type ».*office/s);
  refus(f => { f.pieces[1].type = 'constructor'; }, /Pièce n° 2.*« type »/s);
  refus(f => { f.pieces[0].nom = '  '; }, /Pièce n° 1.*« nom »/s);
  refus(f => { f.pieces[1].nom = 'bureau 301'; }, /Pièce n° 2.*même nom/s);
  refus(f => { f.pieces[0].largeur = 0.5; }, /Pièce n° 1.*« largeur ».*1 m/s);
  refus(f => { f.pieces[0].x = -1; }, /Pièce n° 1.*« x »/s);
  refus(f => { f.pieces[0].x = 2 ** 60; }, /Pièce n° 1.*« x »/s);
  refus(f => { f.pieces[3].largeur = 30; }, /« Open space ».*dépasse de l'étage/s);
  refus(f => { f.pieces[1].x = 4; }, /« Bureau 302 ».*chevauche « Bureau 301 »/s);
  refus(f => { f.pieces[0].couleur = 'rouge'; }, /Pièce n° 1.*clé « couleur » inconnue/s);
  refus(f => { f.prises[0].piece = 'Bureau 999'; }, /Prise n° 1 \(« A3-001 »\).*pièce « Bureau 999 »/s);
  refus(f => { f.prises[0].x = 10; }, /Prise n° 1.*hors de la pièce « Bureau 301 »/s);
  refus(f => { f.prises[0].usage = 'fax'; }, /Prise n° 1.*« usage ».*data/s);
  refus(f => { f.prises[1].repere = 'A3-001'; }, /Prise n° 2.*même repère/s);
  refus(f => { f.prises[0].repere = db.outlets[0].label; }, /Prise n° 1.*existe déjà.*autre étage/s);
  refus(f => { f.baies = [{ nom: 'BAIE-INCONNUE', piece: 'Bureau 301', x: 1, y: 1 }]; }, /Baie n° 1 \(« BAIE-INCONNUE »\).*n'existe pas.*« modele »/s);
  refus(f => { f.baies = [{ nom: db.racks[0].name, piece: 'Bureau 301', x: 1, y: 1 }]; }, /Baie n° 1.*autre étage/s);
  refus(f => { f.pieces = Array.from({ length: 2001 }, (_, i) => ({ nom: 'P' + i, type: 'office', x: 0, y: 0, largeur: 1, profondeur: 1 })); }, /2000 pièces au plus/);
  refus('x'.repeat(2e6 + 1), /trop volumineux/);
  // Une clé qui commence par « _ » est un commentaire laissé dans le fichier : elle est ignorée
  assert.strictEqual(lireEtage(fichier(f => { f._note = 'relevé sur plan'; f.etage._source = 'plan'; f.pieces[0]._remarque = 'à vérifier'; }), db).erreur, '');
  // Un texte piégé n'est qu'un nom : il est gardé tel quel, l'affichage l'échappe
  const piege = lireEtage(fichier(f => { f.pieces[0].nom = '<img src=x onerror=alert(1)>'; f.prises[0].piece = '<img src=x onerror=alert(1)>'; }), db);
  assert.strictEqual(piege.erreur, ''); assert.strictEqual(piege.plan.pieces[0].v.name, '<img src=x onerror=alert(1)>');
  assert.strictEqual(JSON.stringify(db), reference, 'la lecture d\'un fichier ne modifie jamais la base');
});

test('Un étage existant se télécharge au même format et se réimporte sans rien changer ; modifié, il met l\'étage à jour sans rien supprimer', async () => {
  const { lireEtage, ecrireEtage, exporterEtage } = await interface_('services/etage-fichier.js'), { controlerContenu } = await interface_('forme.js');
  const db = await demo();
  // Aller-retour sur chaque étage du jeu de démonstration : aucun changement
  for (const etage of db.floors) {
    const { erreur, plan } = lireEtage(JSON.stringify(exporterEtage(db, etage.id)), db);
    assert.strictEqual(erreur, '', `${etage.name} : ${erreur}`);
    assert.deepStrictEqual([plan.etageId, plan.etageModifie, [...new Set([...plan.pieces, ...plan.prises, ...plan.baies].map(x => x.action))], plan.gardees, plan.suivis.length], [etage.id, false, ['inchangee'], [], 0], etage.name);
    const reference = JSON.stringify(db); ecrireEtage(db, plan); assert.strictEqual(JSON.stringify(db), reference, 'réimporter un étage inchangé ne modifie pas la base');
  }
  // Le fichier téléchargé a la forme de la règle
  const etage = db.floors.find(f => db.racks.some(r => db.rooms.find(x => x.id === r.roomId).floorId === f.id)), f = exporterEtage(db, etage.id);
  assert.deepStrictEqual([f.format, f.version, Object.keys(f)], ['netcarto-etage', 1, ['format', 'version', 'etage', 'pieces', 'prises', 'baies']]);
  assert.ok(f.pieces.length && f.prises.length && f.baies.length);
  assert.deepStrictEqual(Object.keys(f.pieces[0]), ['nom', 'type', 'x', 'y', 'largeur', 'profondeur']);
  assert.deepStrictEqual(Object.keys(f.prises[0]), ['repere', 'piece', 'x', 'y', 'usage']);
  assert.deepStrictEqual(Object.keys(f.baies[0]), ['nom', 'modele', 'piece', 'x', 'y']);
  assert.ok(!JSON.stringify(f).includes('"id"') && !/room-|flr-|rack-|"o-/.test(JSON.stringify(f)), 'aucun identifiant technique dans le fichier');
  // Mise à jour : une pièce renommée en type et agrandie, une prise déplacée, une pièce ajoutée, une pièce retirée du fichier (elle est gardée)
  const pieces = db.rooms.filter(r => r.floorId === etage.id), retiree = f.pieces.find(p => !f.prises.some(x => x.piece === p.nom) && !f.baies.some(x => x.piece === p.nom)) || null;
  const modifie = copie(f), cible = modifie.pieces.find(p => p !== retiree && modifie.prises.some(x => x.piece === p.nom));
  cible.type = 'meeting'; const prise = modifie.prises.find(x => x.piece === cible.nom); prise.x = +(cible.x + cible.largeur / 2).toFixed(2); prise.y = +(cible.y + cible.profondeur / 2).toFixed(2); prise.usage = 'printer';
  const nouveauNom = etage.name + ' (relevé)';
  modifie.etage.hauteur = 3.1; modifie.etage.nom = nouveauNom;
  if (retiree) modifie.pieces = modifie.pieces.filter(p => p.nom !== retiree.nom);
  const r = lireEtage(JSON.stringify(modifie), db);
  assert.strictEqual(r.erreur, '');
  assert.strictEqual(r.plan.etageModifie, true);
  assert.deepStrictEqual(r.plan.pieces.filter(p => p.action !== 'inchangee').map(p => [p.nom, p.action]), [[cible.nom, 'modifier']]);
  assert.deepStrictEqual(r.plan.prises.filter(p => p.action !== 'inchangee').map(p => [p.repere, p.action]), [[prise.repere, 'modifier']]);
  assert.deepStrictEqual(r.plan.gardees, retiree ? [retiree.nom] : []);
  const nPieces = pieces.length; ecrireEtage(db, r.plan);
  assert.strictEqual(db.rooms.filter(x => x.floorId === etage.id).length, nPieces, 'aucune pièce supprimée');
  assert.deepStrictEqual([db.rooms.find(x => x.floorId === etage.id && x.name === cible.nom).type, db.floors.find(x => x.id === etage.id).ceiling, db.floors.find(x => x.id === etage.id).name], ['meeting', 3.1, nouveauNom]);
  assert.deepStrictEqual((o => [o.x, o.y, o.usage])(db.outlets.find(o => o.label === prise.repere)), [prise.x, prise.y, 'printer']);
  assert.strictEqual(controlerContenu(db, Object.keys(db).filter(k => k !== 'meta')), null);
});

test('Une pièce déplacée emmène son contenu ; un contenu qui sortirait de sa pièce fait refuser le fichier', async () => {
  const { lireEtage, ecrireEtage, exporterEtage } = await interface_('services/etage-fichier.js'), db = await demo();
  // Un étage neuf, puis un second import qui décale une pièce : sa prise, absente du second fichier, la suit
  ecrireEtage(db, lireEtage(fichier(), db).plan);
  const decale = fichier(f => { f.pieces[0] = { nom: 'Bureau 301', type: 'office', x: 12, y: 0, largeur: 6, profondeur: 5 }; delete f.prises; });
  const r = lireEtage(decale, db);
  assert.strictEqual(r.erreur, ''); assert.strictEqual(r.plan.suivis.length, 1);
  ecrireEtage(db, r.plan);
  assert.deepStrictEqual((o => [o.x, o.y])(db.outlets.find(o => o.label === 'A3-001')), [12.3, 2.5], 'la prise a suivi sa pièce');
  // Rétrécie au point de laisser sa prise dehors : refus, avec le nom de la prise et de la pièce
  const etroit = lireEtage(fichier(f => { f.pieces[0] = { nom: 'Bureau 301', type: 'office', x: 12.5, y: 0, largeur: 5, profondeur: 2 }; delete f.prises; }), db);
  assert.match(etroit.erreur, /prise « A3-001 ».*hors de la pièce « Bureau 301 »/s);
  // Une baie de l'étage se déplace par le fichier ; sa pièce doit la contenir
  const etage = db.floors.find(f => db.racks.some(k => db.rooms.find(x => x.id === k.roomId).floorId === f.id)), f = exporterEtage(db, etage.id);
  const baie = f.baies[0], piece = f.pieces.find(p => p.nom === baie.piece);
  baie.x = +(piece.x + 0.6).toFixed(2); baie.y = +(piece.y + 0.6).toFixed(2);
  const deplace = lireEtage(JSON.stringify(f), db);
  assert.strictEqual(deplace.erreur, ''); assert.deepStrictEqual(deplace.plan.baies.filter(b => b.action !== 'inchangee').map(b => [b.nom, b.action]), [[baie.nom, 'deplacer']]);
  ecrireEtage(db, deplace.plan);
  assert.deepStrictEqual((k => [k.x, k.y])(db.racks.find(k => k.name === baie.nom)), [baie.x, baie.y]);
  baie.x = piece.x + piece.largeur + 3;
  assert.match(lireEtage(JSON.stringify(f), db).erreur, /Baie n° 1.*hors de la pièce/s);
});

test('La règle affichée dans NetCarto dit vrai : son exemple s\'importe, ses listes sont celles du code', async () => {
  const { regleImport, exempleEtage } = await interface_('services/regle-import.js'), { lireEtage } = await interface_('services/etage-fichier.js'), { ROOM_TYPES, OUTLET_USAGE } = await interface_('config.js');
  const regle = regleImport(), db = await demo();
  assert.match(regle, /^# /, 'du Markdown, avec un titre');
  // L'exemple écrit dans la règle est celui que le bouton « Télécharger un exemple » donne, et il s'importe tel quel
  const bloc = /```json\n([\s\S]*?)\n```/.exec(regle);
  assert.ok(bloc, 'la règle contient un exemple');
  assert.deepStrictEqual(JSON.parse(bloc[1]), exempleEtage());
  const { erreur, plan } = lireEtage(bloc[1], db);
  assert.strictEqual(erreur, ''); assert.ok(plan.pieces.length >= 4 && plan.prises.length >= 2);
  // Chaque type de pièce et chaque usage de prise du code figure dans la règle, et aucun autre
  for (const k of Object.keys(ROOM_TYPES)) assert.ok(regle.includes('`' + k + '`'), `type de pièce « ${k} »`);
  for (const k of Object.keys(OUTLET_USAGE)) assert.ok(regle.includes('`' + k + '`'), `usage de prise « ${k} »`);
  const cites = [...regle.matchAll(/^\| `([a-z]+)` \| [^|]*\|$/gm)].map(m => m[1]).filter(k => !['type', 'usage'].includes(k)).sort();   // tableaux à deux colonnes (valeur, sens), sans leur ligne de titre
  assert.deepStrictEqual(cites, [...Object.keys(ROOM_TYPES), ...Object.keys(OUTLET_USAGE)].sort(), 'les tableaux de la règle ne citent que des valeurs acceptées');
  // Aucune donnée réelle, aucune adresse extérieure dans le texte
  assert.ok(!/https?:\/\//.test(regle), 'aucune adresse dans la règle');
});

/* Ce que la règle affirme en toutes lettres depuis l'audit par l'usage du 28 décembre 2026 (un agent qui n'avait que la règle a relevé ces doutes) */
test('La règle de l\'étage dit vrai sur les points qui laissaient un doute : arrondis, prise sur un mur, notes, majuscules, baie d\'un autre étage', async () => {
  const { lireEtage } = await interface_('services/etage-fichier.js'), { regleImport } = await interface_('services/regle-import.js'), d = await demo(), regle = regleImport();
  const lire = modif => lireEtage(fichier(modif), copie(d));
  // « Un écart de moins de 5 cm n'est pas un chevauchement » : 16,8 + 4,4 vaut 21,200000000000003 pour un ordinateur
  assert.match(regle, /moins de 5 cm n'est pas un chevauchement/);
  assert.strictEqual(lire(f => { f.pieces = [{ nom: 'B8', type: 'office', x: 16.8, y: 0, largeur: 4.4, profondeur: 5 }, { nom: 'B9', type: 'office', x: 21.2, y: 0, largeur: 2.8, profondeur: 5 }, { nom: 'B7', type: 'office', x: 12.44, y: 0, largeur: 4.4, profondeur: 5 }]; f.prises = []; }).erreur, '');
  assert.match(lire(f => { f.pieces[1].x = 5.5; }).erreur, /chevauche/);
  // « bords compris : une prise murale peut être exactement sur un mur »
  assert.match(regle, /bords compris/);
  assert.strictEqual(lire(f => { f.prises[0].x = 0; f.prises[0].y = 0; f.prises[1].y = 12; }).erreur, '');
  // « ignorée, à la racine du fichier comme dans une pièce, une prise ou une baie »
  assert.strictEqual(lire(f => { f._note = 'relevé'; f.etage._note = 'x'; f.pieces[0]._note = 'x'; f.prises[0]._note = 'x'; }).erreur, '');
  // « reconnue par son nom, sans tenir compte des majuscules » ; « prend toutes les valeurs du fichier »
  assert.match(regle, /sans tenir compte des majuscules/); assert.match(regle, /\*\*toutes\*\* les valeurs du fichier/);
  const etage = d.floors.find(f => f.buildingId === d.buildings.find(b => b.code === 'A').id && f.level === 0), piece = d.rooms.find(r => r.floorId === etage.id);
  const maj = lireEtage(JSON.stringify({ format: 'netcarto-etage', version: 1, etage: { batiment: 'A', niveau: 0, nom: etage.name, largeur: etage.width, profondeur: etage.height }, pieces: [{ nom: piece.name.toUpperCase(), type: piece.type === 'office' ? 'meeting' : 'office', x: piece.x, y: piece.y, largeur: piece.w, profondeur: piece.h }] }), copie(d));
  assert.strictEqual(maj.erreur, ''); assert.deepStrictEqual(maj.plan.pieces.map(p => [p.action, p.id]), [['modifier', piece.id]], 'même pièce malgré les majuscules ; son type change');
  // « Une baie d'un autre étage, ou inconnue, fait refuser le fichier » ; sa position est celle de son centre
  assert.match(regle, /centre\*\* ;|centre de la baie/);
  const ailleurs = d.racks.find(k => d.rooms.find(r => r.id === k.roomId).floorId !== etage.id);
  assert.ok(lire(f => { f.baies = [{ nom: ailleurs.name, piece: 'Bureau 301', x: 2, y: 2 }]; }).erreur, 'baie d\'un autre étage refusée');
  assert.ok(lire(f => { f.baies = [{ nom: 'BAIE-INCONNUE', piece: 'Bureau 301', x: 2, y: 2 }]; }).erreur);
});

/* Depuis la version 0.24.0, le fichier d'étage crée aussi les baies : c'est ce qui permet à une IA de décrire un étage complet */
test('Une baie absente de NetCarto est créée quand le fichier donne son modèle ; une baie existante garde le sien', async () => {
  const { lireEtage, ecrireEtage, exporterEtage, resumeEtage } = await interface_('services/etage-fichier.js'), { controlerContenu } = await interface_('forme.js');
  const db = await demo(), modele = db.catalog.find(k => k.category === 'rack' && k.mount === 'floor'), mural = db.catalog.find(k => k.template === 'wallrack');
  const avec = (baies, modif = () => {}) => fichier(f => { f.pieces.push({ nom: 'Local technique', type: 'tech', x: 12, y: 0, largeur: 4, profondeur: 5 }); f.baies = baies; modif(f); });
  const refus = (baies, motif) => { const avant = JSON.stringify(db), r = lireEtage(avec(baies), db); assert.match(r.erreur, motif, JSON.stringify(baies)); assert.strictEqual(r.plan, null); assert.strictEqual(JSON.stringify(db), avant, 'rien n\'a été modifié'); };
  // Le modèle se donne par son nom, avec ou sans la marque ; « x » vaut « × », les majuscules ne comptent pas
  for (const ecrit of [modele.model, `${modele.brand} ${modele.model}`, modele.model.replace(/×/g, 'x').toUpperCase(), `  ${modele.model}  `]) {
    const r = lireEtage(avec([{ nom: 'BAIE-A3-01', modele: ecrit, piece: 'Local technique', x: 14, y: 2.5 }]), db);
    assert.strictEqual(r.erreur, '', ecrit); assert.deepStrictEqual(r.plan.baies.map(b => [b.action, b.nom, b.piece, b.catalogId, b.heightU]), [['creer', 'BAIE-A3-01', 'Local technique', modele.id, modele.heightU]]);
  }
  // Refus : sans modèle, modèle inconnu, modèle qui n'est pas une baie, nom déjà pris à la casse près dans le fichier, position hors de la pièce
  refus([{ nom: 'BAIE-A3-01', piece: 'Local technique', x: 14, y: 2.5 }], /Baie n° 1 \(« BAIE-A3-01 »\).*n'existe pas.*« modele »/s);
  refus([{ nom: 'BAIE-A3-01', modele: 'Baie inventée 99U', piece: 'Local technique', x: 14, y: 2.5 }], new RegExp(`Baie n° 1.*modèle « Baie inventée 99U » .*catalogue.*${modele.model.slice(0, 12)}`, 's'));
  refus([{ nom: 'BAIE-A3-01', modele: db.catalog.find(k => k.category === 'switch').model, piece: 'Local technique', x: 14, y: 2.5 }], /Baie n° 1.*n'est pas un modèle de baie/s);
  refus([{ nom: 'BAIE-A3-01', modele: modele.model, piece: 'Local technique', x: 14, y: 2.5 }, { nom: 'baie-a3-01', modele: modele.model, piece: 'Local technique', x: 15, y: 2.5 }], /Baie n° 2.*même nom/s);
  refus([{ nom: 'BAIE-A3-01', modele: modele.model, piece: 'Local technique', x: 2, y: 2 }], /Baie n° 1.*hors de la pièce « Local technique »/s);
  refus([{ nom: 'x'.repeat(101), modele: modele.model, piece: 'Local technique', x: 14, y: 2.5 }], /trop long/);
  // Le nom d'une baie d'un autre étage reste refusé : une baie ne change pas d'étage par un fichier, et n'est pas créée en double
  refus([{ nom: db.racks[0].name, modele: modele.model, piece: 'Local technique', x: 14, y: 2.5 }], /Baie n° 1.*autre étage/s);

  // Import : la baie est créée dans sa pièce, à la hauteur de son modèle, en service, sans toucher au stock
  const stock = JSON.stringify(db.stock), nombre = db.racks.length;
  const { plan } = lireEtage(avec([{ nom: 'BAIE-A3-01', modele: modele.model, piece: 'Local technique', x: 14, y: 2.5 }, { nom: 'COFFRET-A3-01', modele: mural.model, piece: 'Open space', x: 23.7, y: 9 }]), db);
  assert.deepStrictEqual(resumeEtage(plan).baies, { creees: 2, deplacees: 0 });
  const id = ecrireEtage(db, plan), baie = db.racks.find(r => r.name === 'BAIE-A3-01'), coffret = db.racks.find(r => r.name === 'COFFRET-A3-01');
  assert.strictEqual(db.racks.length, nombre + 2); assert.strictEqual(JSON.stringify(db.stock), stock, 'le stock n\'est pas modifié');
  assert.deepStrictEqual([baie.catalogId, baie.heightU, baie.x, baie.y, baie.status, baie.serial, db.rooms.find(r => r.id === baie.roomId).name], [modele.id, modele.heightU, 14, 2.5, 'active', '', 'Local technique']);
  assert.match(baie.installDate, /^\d{4}-\d\d-\d\d$/); assert.match(baie.id, /^rack-/); assert.strictEqual(coffret.catalogId, mural.id);
  assert.strictEqual(controlerContenu(db, Object.keys(db).filter(k => k !== 'meta')), null, 'la base obtenue passe le contrôle de l\'interface');
  // Réimporté tel quel : plus rien à faire. L'étage se télécharge avec le modèle de ses baies, et ce fichier recrée tout sur une base neuve.
  const encore = lireEtage(avec([{ nom: 'BAIE-A3-01', modele: modele.model, piece: 'Local technique', x: 14, y: 2.5 }]), db);
  assert.deepStrictEqual(encore.plan.baies.map(b => b.action), ['inchangee']);
  const exporte = exporterEtage(db, id);
  assert.deepStrictEqual(exporte.baies.map(b => [b.nom, b.modele]), [['BAIE-A3-01', `${modele.brand} ${modele.model}`], ['COFFRET-A3-01', `${mural.brand} ${mural.model}`]]);
  const neuve = await demo(), ailleurs = lireEtage(JSON.stringify(exporte), neuve);
  assert.strictEqual(ailleurs.erreur, ''); assert.deepStrictEqual(ailleurs.plan.baies.map(b => b.action), ['creer', 'creer']);
  // Une baie existante dont le fichier annonce un autre modèle : refusé, plutôt que de laisser croire que le modèle a changé
  const autre = lireEtage(avec([{ nom: 'BAIE-A3-01', modele: mural.model, piece: 'Local technique', x: 14, y: 2.5 }]), db);
  assert.match(autre.erreur, /Baie n° 1.*existe déjà.*autre modèle/s);
  // Déplacée par le fichier, avec ou sans « modele »
  const deplacee = lireEtage(avec([{ nom: 'BAIE-A3-01', piece: 'Local technique', x: 15, y: 3 }]), db);
  assert.deepStrictEqual(deplacee.plan.baies.map(b => b.action), ['deplacer']);
});
