/* Durcissement : défauts de robustesse relevés par les maintenances hebdomadaires de décembre 2026 (6, 13 et 20 décembre).
   Aucun ne donnait accès aux données ; chacun permettait de faire tomber une réponse en « erreur interne », de remplir ou de fausser
   le journal, ou d'affaiblir une limite. Chaque essai rejoue le cas signalé. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), net = require('net'), path = require('path');
const { pathToFileURL } = require('url');
const { versLigne, COLLECTIONS, GROUPE } = require('../donnees/schema');
const { ouvrirBase, ErreurMetier } = require('../donnees');
const { creerSecurite } = require('../securite');
const { creerLimiteur } = require('../securite/limiteur');
const { creerCourrier } = require('../courrier');
const { RACINE, MDP, demo, requete, serveurDeTest, dossierTemporaire } = require('./aide');

const interface_ = f => import(pathToFileURL(path.join(RACINE, 'js', f)).href);
const CONTROLE = /[\u0000-\u001f\u007f\u2028\u2029]/;

test('Une collection au nom hérité du langage (constructor, toString, __proto__) est refusée proprement, sans erreur interne', async t => {
  const lignes = [], s = await serveurDeTest(t, { config: { demo: true }, options: { journal: l => lignes.push(l) } });
  for (const collection of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    for (const op of ['creer', 'modifier', 'supprimer']) {
      const r = await requete('POST', s.api + '/lots', { changements: [{ collection, op, cle: 'x-1', avant: { id: 'x-1' }, apres: { id: 'x-1' } }] }, s.tech);
      assert.strictEqual(r.code, 400, `${collection}, ${op} : ${r.texte}`);
      assert.match(r.json.erreur, /Collection inconnue/);
    }
    // En lecture : une adresse inconnue, comme les autres
    const lu = await requete('GET', `${s.api}/${collection}`, undefined, s.lecteur);
    assert.strictEqual(lu.code, 404, `GET /${collection} : ${lu.texte}`);
    assert.ok(!/native code|function/.test(lu.texte), 'la réponse ne cite pas le code du moteur');
  }
  assert.deepStrictEqual(lignes.filter(l => /Erreur interne/.test(l)), [], 'rien n\'est écrit au journal comme une panne');
  // Rien n'a été écrit, et l'API fonctionne toujours
  assert.strictEqual((await requete('GET', s.api + '/sites', undefined, s.lecteur)).code, 200);
});

test('Un identifiant mal codé dans l\'adresse donne « introuvable », pas une erreur interne', async t => {
  const lignes = [], s = await serveurDeTest(t, { config: { demo: true }, options: { journal: l => lignes.push(l) } });
  for (const adresse of ['/sites/%zz', '/equipements/%E0%A4%A', '/cables/%', '/ports/%c3%28']) {
    const r = await requete('GET', s.api + adresse, undefined, s.lecteur);
    assert.strictEqual(r.code, 404, `${adresse} : ${r.code} ${r.texte}`);
  }
  assert.deepStrictEqual(lignes.filter(l => /Erreur interne/.test(l)), []);
  const site = (await requete('GET', s.api + '/sites', undefined, s.lecteur)).json[0];
  assert.strictEqual((await requete('GET', `${s.api}/sites/${encodeURIComponent(site.id)}`, undefined, s.lecteur)).json.id, site.id, 'une adresse bien codée marche toujours');
});

test('Mot de passe : la connexion et le changement de mot de passe d\'un même compte comptent leurs échecs ensemble', async t => {
  // Avec une session volée, les deux opérations envoyées en même temps lisaient le même compteur : dix essais par verrouillage au lieu de cinq
  const s = await serveurDeTest(t, { config: { securite: { echecsMax: 5, tentativesParAdresse: 1000 } } });
  const paire = () => Promise.all([
    requete('POST', s.api + '/session', { identifiant: 'tech', motDePasse: 'mauvais-mot-de-passe-1' }),
    requete('PUT', s.api + '/session/mot-de-passe', { actuel: 'mauvais-mot-de-passe-2', nouveau: 'Nouveau-mot-de-passe-2' }, s.tech)]);
  // Trois paires, soit six essais ratés : le compte doit être verrouillé (cinquième échec)
  for (let i = 0; i < 3; i++) { const [a, b] = await paire(); assert.ok([401, 429].includes(a.code), `connexion : ${a.code}`); assert.ok([401, 403, 429].includes(b.code), `changement : ${b.code}`); }
  const apres = await requete('POST', s.api + '/session', { identifiant: 'tech', motDePasse: MDP });
  assert.strictEqual(apres.code, 401, 'après six essais ratés, même le bon mot de passe est refusé : le compte est verrouillé');
});

test('Mot de passe : un essai raté de changement de mot de passe ne lève pas le verrou d\'un compte', async t => {
  // Trouvé en écrivant l'essai précédent : le changement de mot de passe ne regardait pas le verrou, et un essai raté le remettait à zéro.
  // Avec une session ouverte (volée, par exemple), on levait donc le verrou à volonté : il ne limitait plus rien.
  const lignes = [], s = await serveurDeTest(t, { config: { securite: { echecsMax: 5, tentativesParAdresse: 1000 } }, options: { journal: l => lignes.push(l) } });
  const connexion = motDePasse => requete('POST', s.api + '/session', { identifiant: 'tech', motDePasse });
  const changement = (actuel, entetes = s.tech) => requete('PUT', s.api + '/session/mot-de-passe', { actuel, nouveau: 'Nouveau-mot-de-passe-2' }, entetes);
  for (let i = 0; i < 5; i++) assert.strictEqual((await connexion('mauvais-mot-de-passe')).code, 401);
  assert.ok(lignes.some(l => /SECURITE compte_verrouille compte=tech/.test(l)), 'le compte est verrouillé par cinq connexions ratées');
  // La session ouverte avant le verrouillage existe encore : elle ne doit permettre ni de lever le verrou, ni de continuer les essais
  assert.strictEqual((await changement('mauvais-mot-de-passe')).code, 403);
  assert.strictEqual((await connexion(MDP)).code, 401, 'le verrou tient après un essai raté de changement de mot de passe');
  assert.strictEqual((await changement(MDP)).code, 403, 'pendant le verrou, même le bon mot de passe actuel est refusé : sinon les essais continueraient');
  assert.strictEqual((await connexion(MDP)).code, 401);
  assert.ok(lignes.some(l => /SECURITE echec_mot_de_passe_actuel compte=tech .*motif=verrouille/.test(l)), 'l\'essai fait pendant le verrou est signalé au journal');
});

test('Limite par adresse : une adresse bloquée le reste, même si des milliers d\'autres adresses se présentent', () => {
  // Au-delà de 20 000 adresses suivies, tous les compteurs étaient remis à zéro : de quoi lever son propre blocage
  let maintenant = 1e12;
  const l = creerLimiteur({ max: 3, fenetreMs: 600000, horloge: () => maintenant });
  for (let i = 0; i < 3; i++) l.entrer('198.51.100.7');
  assert.ok(l.attente('198.51.100.7') > 0, 'adresse bloquée');
  for (let i = 0; i < 25000; i++) l.entrer(`10.${i >> 16 & 255}.${i >> 8 & 255}.${i & 255}`);
  assert.ok(l.attente('198.51.100.7') > 0, 'toujours bloquée après 25 000 autres adresses');
  // La fenêtre passée, elle est libérée comme avant
  maintenant += 600001;
  assert.strictEqual(l.attente('198.51.100.7'), 0);
});

test('Journal : la réponse d\'un serveur d\'envoi ne peut pas y écrire une fausse ligne', async t => {
  // Faux serveur d'envoi : refuse le destinataire avec un retour à la ligne nu au milieu de sa réponse
  const srv = net.createServer(sock => {
    sock.write('220 simulateur\r\n'); sock.on('error', () => {});
    sock.on('data', d => { for (const ligne of d.toString('utf8').split('\r\n').filter(Boolean)) sock.write(/^RCPT/i.test(ligne) ? '550 refus\nSECURITE compte_verrouille compte=admin adresse=192.0.2.9 minutes=15\r\n' : '250 ok\r\n'); });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); t.after(() => srv.close());
  const lignes = [], c = creerCourrier({ hote: '127.0.0.1', port: srv.address().port, securite: 'aucune', expediteur: 'NetCarto <netcarto@exemple.test>' }, l => lignes.push(l));
  await assert.rejects(c.envoyer({ a: 'personne@exemple.test', sujet: 'Essai', texte: 'Essai' }), e => { assert.ok(!CONTROLE.test(e.message), 'message d\'erreur sur une ligne'); return /refus du serveur d'envoi/.test(e.message); });
  assert.strictEqual(lignes.length, 1);
  assert.ok(!CONTROLE.test(lignes[0]), `ligne du journal sans caractère de contrôle : ${JSON.stringify(lignes[0])}`);
  assert.match(lignes[0], /^Courriel non envoyé/);
});

test('Formes : couleur au format #rgb ou #rrggbb seulement, type de câble dans la liste, caractéristiques bornées — des deux côtés', async () => {
  const { defautSaisie } = await interface_('forme.js'), d = await demo(), existe = () => true;
  const serveur = (c, o) => { try { versLigne(c, o); return ''; } catch (e) { return e.message; } }, page = (c, o) => defautSaisie(c, o, existe, false);
  const vlan = d.vlans[0], cable = d.cables[0], modele = d.catalog[0];
  for (const bonne of ['#abc', '#AbC', '#aabbcc', '#A1B2C3', '']) for (const [qui, f] of [['serveur', serveur], ['interface', page]]) assert.strictEqual(f('vlans', { ...vlan, color: bonne }), '', `${qui} : « ${bonne} » est une couleur`);
  for (const mauvaise of ['#12345', '#1234567', '#abcd', '#aabbccdd', '#12', 'red', '#ggg']) for (const [qui, f] of [['serveur', serveur], ['interface', page]]) assert.ok(f('vlans', { ...vlan, color: mauvaise }), `${qui} : « ${mauvaise} » n'est pas une couleur`);
  // Type de câble : la liste était tenue par la base seule ; l'interface, hors serveur, acceptait n'importe quel texte et la vue 3D cassait
  for (const type of ['cat6a', 'patch', 'om3', 'os2', 'dac']) for (const [qui, f] of [['serveur', serveur], ['interface', page]]) assert.strictEqual(f('cables', { ...cable, type }), '', `${qui} : câble « ${type} »`);
  for (const type of ['x', 'constructor', 'toString', '', 'CAT6A']) for (const [qui, f] of [['serveur', serveur], ['interface', page]]) assert.ok(f('cables', { ...cable, type }), `${qui} : câble « ${type} » refusé`);
  // Caractéristiques d'un modèle : un objet, de taille bornée
  assert.strictEqual(serveur('catalog', { ...modele, specs: { Portée: '10 km', Norme: 'IEEE 802.3ae' } }), '');
  assert.match(serveur('catalog', { ...modele, specs: { a: 'x'.repeat(30000) } }), /caractéristiques|specs|trop/i);
});

/* --- Maintenance du 27 décembre 2026 --- */

test('Nombres : aucune valeur acceptée à l\'écriture ne rend ensuite la base illisible', async t => {
  // Un entier au-delà de 2^53 était accepté (« nombre entier »), rangé par la base, puis toute lecture de la table levait une erreur :
  // GET /base répondait 500 à tout le monde, et la ligne ne se corrigeait plus par l'API.
  const base = await demo(), GROS = [2 ** 60, -(2 ** 60), 2 ** 53, Number.MAX_SAFE_INTEGER + 2, 1e308];
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 'n.sqlite') }); t.after(() => depot.fermer());
  const poser = (o, chemin, v) => { const ks = chemin.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = x[k] || (x[k] = {}); x[ks.at(-1)] = v; };
  let essais = 0, refuses = 0;
  for (const [c, spec] of Object.entries(COLLECTIONS)) {
    const champs = [...spec.champs.map(([prop, , type]) => [prop, type]), ...(spec.enfants ? GROUPE.map(([prop, , type]) => [`${spec.enfants}.0.${prop}`, type]) : [])].filter(([, type]) => /^(int|num)/.test(type));
    for (const [prop] of champs) for (const v of GROS) {
      const doc = JSON.parse(JSON.stringify(base));
      if (!doc[c].length || (prop.includes('.0.') && !doc[c][0][prop.split('.')[0]]?.length)) continue;
      poser(doc[c][0], prop, v); essais++;
      try { depot.remplacerBase(doc); } catch (e) { assert.ok(e instanceof ErreurMetier, `${c}.${prop} = ${v} : refus attendu en clair, reçu ${e.message}`); refuses++; continue; }
      // Accepté : alors tout doit se relire
      assert.doesNotThrow(() => depot.lireBase(), `${c}.${prop} = ${v} a été accepté, puis la base ne se lit plus`);
      assert.doesNotThrow(() => depot.lister(c), `${c}.${prop} = ${v} : liste illisible`);
    }
  }
  assert.ok(essais > 100 && refuses > 20, `${essais} essais, ${refuses} refus`);
  // Le cas signalé, par l'API : un technicien n'empêche plus personne de lire la base
  const s = await serveurDeTest(t, { config: { demo: true } });
  const inter = { id: 'int-essai', ref: '', title: 'Essai', note: '', date: '2026-12-28', assignee: '', status: 'planned', createdBy: 'tech', createdAt: 2 ** 60, doneAt: 0 };
  const r = await requete('POST', s.api + '/lots', { changements: [{ collection: 'interventions', op: 'creer', cle: inter.id, apres: inter }] }, s.tech);
  assert.strictEqual(r.code, 400, r.texte); assert.match(r.json.erreur, /nombre/);
  assert.strictEqual((await requete('GET', s.api + '/base', undefined, s.lecteur)).code, 200);
  // Un numéro de VLAN démesuré en clé d'un lot : refusé de la même façon
  const v = await requete('POST', s.api + '/lots', { changements: [{ collection: 'vlans', op: 'supprimer', cle: 2 ** 60, avant: { id: 2 ** 60 } }] }, s.tech);
  assert.ok([400, 404, 409].includes(v.code), v.texte);
});

/* Module de sécurité sur une base jetable, avec deux administrateurs */
async function securiteDeTest(t) {
  const depot = ouvrirBase({ fichier: path.join(dossierTemporaire(t), 's.sqlite') }); t.after(() => depot.fermer());
  const securite = creerSecurite({ depot, config: { coutMotDePasse: 14 } });
  const a = await securite.creerUtilisateur({ identifiant: 'alice', role: 'administrateur', motDePasse: MDP }), b = await securite.creerUtilisateur({ identifiant: 'bruno', role: 'administrateur', motDePasse: MDP });
  return { depot, securite, a, b };
}

test('Comptes : deux demandes simultanées ne peuvent pas retirer les deux derniers administrateurs', async t => {
  // Le contrôle « dernier administrateur » précédait le calcul de l'empreinte du mot de passe : deux demandes lancées ensemble passaient toutes les deux
  for (const changement of [{ role: 'technicien' }, { actif: false }]) {
    const { depot, securite, a, b } = await securiteDeTest(t);
    const r = await Promise.allSettled([securite.modifierUtilisateur(a.id, { ...changement, motDePasse: 'Nouveau-mot-de-passe-2' }, null), securite.modifierUtilisateur(b.id, { ...changement, motDePasse: 'Nouveau-mot-de-passe-3' }, null)]);
    assert.strictEqual(depot.comptes.nombreAdministrateurs(), 1, `${JSON.stringify(changement)} : il reste un administrateur actif`);
    assert.deepStrictEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
    assert.match(r.find(x => x.status === 'rejected').reason.message, /dernier administrateur/);
  }
});

test('Comptes : une opération en plusieurs écritures est faite entière ou pas du tout', async t => {
  // Mot de passe changé, sessions fermées et ligne d'audit étaient trois écritures séparées : une panne entre deux en laissait une partie
  const { depot, securite, a, b } = await securiteDeTest(t), NOUVEAU = 'Nouveau-mot-de-passe-2';
  const vraiAudit = depot.comptes.ajouterAudit; let panne = false;
  depot.comptes.ajouterAudit = ligne => { if (panne) throw new Error('panne simulée pendant l\'écriture de l\'audit'); return vraiAudit(ligne); };
  const ouvert = await securite.connecter('bruno', MDP), compte = () => depot.comptes.parId(b.id);
  const marche = async mdp => { try { await securite.connecter('bruno', mdp); return true; } catch { return false; } };
  panne = true;
  // 1. Un administrateur réinitialise le mot de passe d'un compte
  await assert.rejects(securite.modifierUtilisateur(b.id, { motDePasse: NOUVEAU, nom: 'Bruno' }, a), /panne simulée/);
  panne = false;
  assert.strictEqual(compte().nom, '', 'le nom n\'a pas changé');
  assert.ok(securite.session(ouvert.jeton), 'la session ouverte n\'a pas été fermée');
  assert.deepStrictEqual([await marche(MDP), await marche(NOUVEAU)], [true, false], 'l\'ancien mot de passe vaut toujours, pas le nouveau');
  // 2. Le titulaire change son mot de passe
  const session = await securite.connecter('bruno', MDP); panne = true;
  await assert.rejects(securite.changerMotDePasse(securite.session(session.jeton), session.jeton, MDP, NOUVEAU), /panne simulée/);
  panne = false;
  assert.deepStrictEqual([await marche(MDP), await marche(NOUVEAU)], [true, false]);
  // 3. Suppression d'un compte
  panne = true;
  assert.throws(() => securite.supprimerUtilisateur(b.id, a), /panne simulée/);
  panne = false;
  assert.ok(compte(), 'le compte existe toujours');
  // 4. Création d'un compte
  panne = true;
  await assert.rejects(securite.creerUtilisateur({ identifiant: 'carla', role: 'lecture', motDePasse: MDP }, a), /panne simulée/);
  panne = false;
  assert.ok(!depot.comptes.parIdentifiant('carla'), 'le compte n\'a pas été créé sans sa ligne d\'audit');
  // Sans panne, tout passe, et l'audit garde la trace
  await securite.modifierUtilisateur(b.id, { motDePasse: NOUVEAU }, a);
  assert.deepStrictEqual([await marche(MDP), await marche(NOUVEAU)], [false, true]);
  assert.ok(depot.comptes.listerAudit({}).lignes?.length || depot.comptes.listerAudit({}).length, 'des lignes d\'audit existent');
});

test('Une requête coupée en cours d\'envoi ne laisse pas « Erreur interne » au journal', async t => {
  const lignes = [], s = await serveurDeTest(t, { options: { journal: l => lignes.push(l) } });
  const couper = chemin => new Promise(ok => {
    const sock = net.connect(s.app.port, '127.0.0.1', () => {
      sock.write(`POST /api/v1${chemin} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{"identifiant":"x"`);
      setTimeout(() => { sock.destroy(); setTimeout(ok, 150); }, 80);
    });
    sock.on('error', () => {});
  });
  for (let i = 0; i < 5; i++) await couper('/session');
  await couper('/recuperation'); await couper('/initialisation');
  assert.deepStrictEqual(lignes.filter(l => /Erreur interne/.test(l)), [], 'aucune fausse panne au journal');
  assert.strictEqual((await requete('GET', s.api + '/sante')).code, 200, 'le serveur répond toujours');
});
