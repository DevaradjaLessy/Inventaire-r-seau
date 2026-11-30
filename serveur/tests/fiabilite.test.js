/* Fiabilité d'exploitation : ce que l'exploitant doit pouvoir croire.
   Audit d'exploitation du 30 novembre 2026 : le contrôle de santé répondait « ok » pendant une panne totale (E01), des saisies confirmées
   se perdaient sur une coupure du stockage (E02), le serveur démarrait sans rien dire sur une base vide ou abîmée (E03), une sauvegarde
   ratée restait listée comme bonne (E04), un saut d'horloge arrêtait les sauvegardes (E05), une base d'un schéma plus récent était servie (I03). */
'use strict';
process.env.TZ = 'Europe/Paris';   // les essais de changement d'heure en dépendent ; posé avant toute date
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { ouvrirBase } = require('../donnees');
const { ouvrir, controler } = require('../donnees/pilote-sqlite');
const { creerSauvegardes } = require('../donnees/sauvegardes');
const { dossierTemporaire, demo, requete, serveurDeTest } = require('./aide');

const NETCARTO = path.join(__dirname, '..', 'netcarto.js');
const fichiers = d => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);

test('Contrôle de santé : « ok » seulement si la base s\'écrit ; sinon 503, avec la cause, et la commande « sante » échoue', async t => {
  let maintenant = Date.now();
  const s = await serveurDeTest(t, { config: { demo: true, sauvegardes: { actif: false } }, options: { horloge: () => maintenant } });
  const sante = () => requete('GET', s.api + '/sante');
  let r = await sante();
  assert.deepStrictEqual([r.code, r.json.ok, r.json.base], [200, true, 'ok']);
  // La commande est lancée sans bloquer ce processus : c'est lui qui héberge le serveur interrogé
  const commande = () => new Promise(ok => { const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', NETCARTO, 'sante', '--donnees', s.dossier, '--port', String(s.app.port), '--http']); let stderr = ''; p.stderr.on('data', c => { stderr += c; }); p.on('exit', status => ok({ status, stderr })); });
  assert.strictEqual((await commande()).status, 0);
  // Panne : un autre programme tient la base en écriture (même effet qu'un disque plein ou en lecture seule : on lit, on n'écrit plus)
  const intrus = new DatabaseSync(path.join(s.dossier, 'netcarto.sqlite')); t.after(() => { try { intrus.close(); } catch { /* déjà fermé */ } });
  intrus.exec('PRAGMA busy_timeout = 0; BEGIN IMMEDIATE');
  maintenant += 60000;   // le résultat du contrôle précédent est périmé
  r = await sante();
  assert.strictEqual(r.code, 503); assert.strictEqual(r.json.ok, false); assert.match(r.json.base, /écriture impossible/);
  assert.strictEqual((await requete('GET', s.api + '/base', undefined, s.admin)).code, 200, 'la lecture, elle, marche encore');
  const c = await commande(); assert.strictEqual(c.status, 1); assert.match(c.stderr, /écriture impossible/);
  // Une modification, elle, est refusée avec un message que l'utilisateur peut transmettre — pas « Erreur interne »
  const site = (await requete('GET', s.api + '/sites', undefined, s.admin)).json[0];
  const lot = await requete('POST', s.api + '/lots', { changements: [{ collection: 'sites', op: 'modifier', cle: site.id, avant: site, apres: { ...site, name: 'Renommé pendant la panne' } }] }, s.admin);
  assert.strictEqual(lot.code, 503); assert.match(lot.json.erreur, /ne peut plus enregistrer.*verrouillée/); assert.strictEqual(lot.json.code, 'indisponible');
  // Le contrôle n'écrit pas à chaque appel : une rafale de requêtes sans session ne coûte pas une écriture chacune
  const avant = Date.now(); for (let i = 0; i < 20; i++) await sante(); assert.ok(Date.now() - avant < 3000, 'résultat gardé quelques secondes');
  // Retour à la normale
  intrus.exec('ROLLBACK'); intrus.close();
  maintenant += 60000;
  r = await sante();
  assert.deepStrictEqual([r.code, r.json.ok], [200, true]);
});

test('Écriture durable : une modification confirmée est sur le disque avant la réponse', t => {
  const p = ouvrir(path.join(dossierTemporaire(t), 'b.sqlite')); t.after(() => p.fermer());
  assert.strictEqual(p.un('PRAGMA synchronous').synchronous, 2, 'synchronous = FULL : sans cela, les dernières saisies confirmées se perdent sur une coupure de courant');
  assert.strictEqual(p.un('PRAGMA journal_mode').journal_mode, 'wal');
});

test('Démarrage : base absente ou vide alors que des sauvegardes existent → refus, avec la marche à suivre', async t => {
  const d = dossierTemporaire(t), fichier = path.join(d, 'netcarto.sqlite');
  let depot = ouvrirBase({ fichier }); depot.remplacerBase(await demo()); const s = depot.sauvegardes.creer('manuelle'); depot.fermer();
  for (const casse of [() => { for (const f of ['', '-wal', '-shm']) fs.rmSync(fichier + f, { force: true }); }, () => { fs.writeFileSync(fichier, ''); for (const f of ['-wal', '-shm']) fs.rmSync(fichier + f, { force: true }); }]) {
    casse();
    assert.throws(() => ouvrirBase({ fichier }), e => /base est absente ou vide/.test(e.message) && e.message.includes(s.nom) && /restaurer/.test(e.message) && e.message.includes(fichier), 'le message nomme le fichier, la dernière sauvegarde et la commande');
    assert.ok(!fs.existsSync(fichier) || fs.statSync(fichier).size === 0, 'aucune base neuve n\'a été créée par-dessus');
  }
  // Volonté explicite de repartir de zéro : on écarte les sauvegardes, la base neuve se crée
  fs.renameSync(path.join(d, 'sauvegardes'), path.join(d, 'sauvegardes-ecartees'));
  depot = ouvrirBase({ fichier }); assert.strictEqual(depot.estVide(), true); depot.fermer();
  // Une installation neuve (aucune sauvegarde) démarre comme avant
  const neuf = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'netcarto.sqlite') }); assert.strictEqual(neuf.estVide(), true); neuf.fermer();
});

test('Démarrage : base abîmée ou fichier qui n\'est pas une base → refus net, message exploitable', async t => {
  const d = dossierTemporaire(t), fichier = path.join(d, 'netcarto.sqlite');
  const depot = ouvrirBase({ fichier }); depot.remplacerBase(await demo()); const s = depot.sauvegardes.creer('manuelle'); depot.fermer();
  const sain = fs.readFileSync(fichier);
  // Trois pages écrasées au milieu du fichier
  const abime = Buffer.from(sain); abime.fill(0x5a, 4096 * 20, 4096 * 23); fs.writeFileSync(fichier, abime);
  for (const f of ['-wal', '-shm']) fs.rmSync(fichier + f, { force: true });
  assert.throws(() => ouvrirBase({ fichier }), e => /abîmée/.test(e.message) && e.message.includes(fichier) && /netcarto restaurer/.test(e.message) && e.message.includes(s.nom));
  // Un fichier quelconque à la place de la base
  fs.writeFileSync(fichier, 'ceci n\'est pas une base de données, mais un fichier de plus de cent octets pour passer le contrôle de taille. '.repeat(3));
  assert.throws(() => ouvrirBase({ fichier }), e => /n'est pas une base|abîmée/.test(e.message) && e.message.includes(fichier) && /netcarto restaurer/.test(e.message));
  // La base saine, elle, s'ouvre
  fs.writeFileSync(fichier, sain);
  const ok = ouvrirBase({ fichier }); assert.strictEqual(ok.estVide(), false); ok.fermer();
});

test('Sauvegarde : une copie ratée ne laisse aucun fichier listé ; les restes d\'un arrêt brutal sont balayés au démarrage', async t => {
  const d = dossierTemporaire(t), dossier = path.join(d, 'sauvegardes'), fichier = path.join(d, 'netcarto.sqlite');
  // Disque plein au milieu de la copie : un fichier vide, puis l'erreur
  const plein = creerSauvegardes({ pilote: { sauvegarder(f) { fs.writeFileSync(f, ''); throw new Error('database or disk is full'); } }, controler, dossier, reglages: { actif: true, heure: '02:30', conserver: 14 } });
  assert.throws(() => plein.creer('manuelle'), /disk is full/);
  assert.deepStrictEqual([plein.lister(), fichiers(dossier)], [[], []], 'ni listé, ni laissé sur le disque');
  // Copie écrite mais illisible
  const illisible = creerSauvegardes({ pilote: { sauvegarder(f) { fs.writeFileSync(f, 'x'.repeat(5000)); } }, controler, dossier, reglages: { actif: true, heure: '02:30', conserver: 14 } });
  assert.throws(() => illisible.creer('auto'), /n'est pas lisible/);
  assert.deepStrictEqual(fichiers(dossier), []);
  // Pendant la copie, le fichier ne porte pas encore un nom de sauvegarde : un arrêt brutal ne laisse rien qui ressemble à une sauvegarde
  let vuPendant = null;
  const espion = creerSauvegardes({ pilote: { sauvegarder(f) { vuPendant = path.basename(f); throw new Error('arrêt'); } }, controler, dossier, reglages: { actif: true, heure: '02:30', conserver: 14 } });
  assert.throws(() => espion.creer('auto')); assert.doesNotMatch(vuPendant, /\.sqlite$/);
  // Restes laissés par un arrêt brutal : copie partielle et son journal, copies de lecture d'une restauration interrompue
  let depot = ouvrirBase({ fichier }); depot.remplacerBase(await demo()); const bonne = depot.sauvegardes.creer('manuelle'); depot.fermer();
  for (const f of ['netcarto-2026-01-10_023000-auto.sqlite.partiel', 'netcarto-2026-01-10_023000-auto.sqlite.partiel-journal']) fs.writeFileSync(path.join(dossier, f), 'reste');
  for (const f of ['lecture-0a1b2c3d4e5f.sqlite', 'lecture-0a1b2c3d4e5f.sqlite-wal', 'netcarto.sqlite.restauration']) fs.writeFileSync(path.join(d, f), 'reste');
  fs.writeFileSync(path.join(d, 'notes-de-l-exploitant.txt'), 'à garder');
  depot = ouvrirBase({ fichier }); depot.fermer();
  assert.deepStrictEqual(fichiers(dossier), [bonne.nom], 'seule la vraie sauvegarde reste');
  assert.deepStrictEqual(fichiers(d).filter(f => /lecture-|restauration/.test(f)), []);
  assert.ok(fs.existsSync(path.join(d, 'notes-de-l-exploitant.txt')), 'un fichier qui n\'est pas à NetCarto n\'est pas touché');
});

test('Planification et horloge : une avance d\'un mois puis sa correction n\'arrêtent pas les sauvegardes ; la nuit du changement d\'heure n\'en fait pas des dizaines', async t => {
  let maintenant = new Date(2027, 2, 1, 12, 0, 0).getTime();
  const d = dossierTemporaire(t), fichier = path.join(d, 'netcarto.sqlite'), reglages = { actif: true, heure: '02:30', conserver: 14 };
  const ouvrirIci = () => ouvrirBase({ fichier, sauvegardes: reglages, horloge: () => maintenant });
  let depot = ouvrirIci(); depot.remplacerBase(await demo()); t.after(() => { try { depot.fermer(); } catch { /* déjà fermée */ } });
  const autos = () => fichiers(path.join(d, 'sauvegardes')).filter(f => f.endsWith('-auto.sqlite'));
  const a = date => { maintenant = date.getTime(); return depot.sauvegardes.echeance(); };
  assert.ok(a(new Date(2027, 2, 1, 12, 0)), 'première sauvegarde');
  // L'horloge de la machine saute d'un mois en avant (pile défaillante, mauvais réglage), une sauvegarde est faite, puis l'heure est corrigée
  assert.ok(a(new Date(2027, 3, 1, 12, 0)));
  assert.strictEqual(a(new Date(2027, 2, 2, 12, 0)) !== null, true, 'après correction de l\'heure, la sauvegarde du jour est faite quand même');
  assert.strictEqual(a(new Date(2027, 2, 2, 18, 0)), null, 'une seule par jour');
  assert.ok(a(new Date(2027, 2, 3, 3, 0)), 'et le lendemain aussi');
  // Nuit du passage à l'heure d'hiver (31 octobre 2027 : 3 h redevient 2 h), avec un redémarrage toutes les dix minutes
  maintenant = new Date(2027, 9, 30, 12, 0).getTime(); depot.sauvegardes.echeance();
  const avant = autos().length, debut = new Date(2027, 9, 31, 0, 0).getTime();
  for (let m = 0; m <= 6 * 60; m++) {
    maintenant = debut + m * 60000;
    if (m % 10 === 0) { depot.fermer(); depot = ouvrirIci(); }
    depot.sauvegardes.echeance();
  }
  assert.strictEqual(autos().length - avant, 1, 'une seule sauvegarde cette nuit-là');
});

test('Base d\'un schéma plus récent que le programme : refus de démarrer, au lieu de la servir avec l\'ancien code', async t => {
  const d = dossierTemporaire(t), fichier = path.join(d, 'netcarto.sqlite');
  const depot = ouvrirBase({ fichier }); const niveau = depot.versionSchema(); depot.fermer();
  // Une version plus récente est passée par là : une migration que ce programme ne connaît pas
  const db = new DatabaseSync(fichier); db.prepare('INSERT INTO migrations (version, nom, appliquee_le) VALUES (?, ?, ?)').run(niveau + 1, 'nouveaute.sql', new Date().toISOString()); db.close();
  fs.mkdirSync(path.join(d, 'sauvegardes'), { recursive: true });
  const nom = `netcarto-2026-11-30_120000-avant-migration-${String(niveau + 1).padStart(3, '0')}.sqlite`; fs.copyFileSync(fichier, path.join(d, 'sauvegardes', nom));
  assert.throws(() => ouvrirBase({ fichier }), e => /version plus récente/.test(e.message) && e.message.includes(`niveau ${niveau + 1}`) && e.message.includes(nom) && /restaurer/.test(e.message));
});
