/* Durcissement : défauts de robustesse relevés par les maintenances hebdomadaires de décembre 2026 (6, 13 et 20 décembre).
   Aucun ne donnait accès aux données ; chacun permettait de faire tomber une réponse en « erreur interne », de remplir ou de fausser
   le journal, ou d'affaiblir une limite. Chaque essai rejoue le cas signalé. */
'use strict';
const test = require('node:test'), assert = require('node:assert'), net = require('net'), path = require('path');
const { pathToFileURL } = require('url');
const { versLigne } = require('../donnees/schema');
const { creerLimiteur } = require('../securite/limiteur');
const { creerCourrier } = require('../courrier');
const { RACINE, MDP, demo, requete, serveurDeTest } = require('./aide');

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
