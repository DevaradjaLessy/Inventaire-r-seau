/* Rejoueur de relevés SNMP : répond en SNMP v2c, sur 127.0.0.1, avec le contenu d'un fichier « .snmprec »
   (une ligne par valeur : OID|type|valeur, format du simulateur snmpsim), comme le ferait l'équipement sur lequel le relevé a été pris.

   Pourquoi : la source SNMP n'était essayée que contre des agents simulés écrits pour elle, donc qui pensent comme elle.
   Un relevé pris sur un vrai switch apporte ses vraies tables : noms d'interface, unités logiques, agrégats, table de commutation, voisins LLDP.

   Ce fichier n'utilise pas la bibliothèque net-snmp : le codage des messages est écrit ici, à la main. Un rejoueur bâti sur la même
   bibliothèque que le client cacherait les défauts de protocole.

   Les relevés eux-mêmes ne sont pas dans ce dépôt : ils appartiennent à d'autres projets. Voir tests/snmp-releves.test.js. */
'use strict';
const dgram = require('dgram'), fs = require('fs');

/* --- Codage BER, limité à ce qu'il faut pour SNMP v2c --- */
const longueur = n => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x82, n >> 8, n & 255]) : Buffer.from([0x83, n >> 16, (n >> 8) & 255, n & 255]));
const tlv = (etiquette, corps) => Buffer.concat([Buffer.from([etiquette]), longueur(corps.length), corps]);
/* Entier signé (complément à deux, forme la plus courte) */
function entier(n) {
  let v = BigInt(n); const octets = [];
  do { octets.unshift(Number(v & 0xffn)); v >>= 8n; } while (!((v === 0n && !(octets[0] & 0x80)) || (v === -1n && (octets[0] & 0x80))));
  return Buffer.from(octets);
}
/* Entier non signé (compteurs, jauges) : un octet nul devant si le bit de poids fort est posé */
function naturel(n) {
  let v = BigInt(n); if (v < 0n) v = 0n; const octets = [];
  do { octets.unshift(Number(v & 0xffn)); v >>= 8n; } while (v > 0n);
  if (octets[0] & 0x80) octets.unshift(0);
  return Buffer.from(octets);
}
function oidVersOctets(oid) {
  const p = oid.split('.').map(Number), octets = [p[0] * 40 + (p[1] || 0)];
  for (const n of p.slice(2)) { const m = [n & 0x7f]; let r = Math.floor(n / 128); while (r > 0) { m.unshift((r & 0x7f) | 0x80); r = Math.floor(r / 128); } octets.push(...m); }
  return Buffer.from(octets);
}
/* Lecture d'un élément : { etiquette, corps, suite } */
function lire(b, i) {
  const etiquette = b[i]; let n = b[i + 1], j = i + 2;
  if (n & 0x80) { const k = n & 0x7f; n = 0; for (let x = 0; x < k; x++) n = n * 256 + b[j++]; }
  return { etiquette, corps: b.subarray(j, j + n), suite: j + n };
}
const versEntier = c => { let v = 0; for (const o of c) v = v * 256 + o; return v; };
function octetsVersOid(c) {
  const p = [Math.floor(c[0] / 40), c[0] % 40]; let n = 0;
  for (const o of c.subarray(1)) { n = n * 128 + (o & 0x7f); if (!(o & 0x80)) { p.push(n); n = 0; } }
  return p.join('.');
}

/* --- Le relevé --- */
/* Valeur d'une ligne du relevé → élément BER. Types du format snmprec : 2 entier, 4 texte, 6 OID, 64 adresse IP, 65 compteur 32 bits,
   66 jauge, 67 durée, 70 compteur 64 bits ; un « x » après le type : valeur écrite en hexadécimal. */
function valeur(type, texte) {
  const hexa = type.endsWith('x'), t = parseInt(type, 10), brut = hexa ? Buffer.from(texte, 'hex') : null;
  switch (t) {
    case 2: return tlv(0x02, entier(hexa ? versEntier(brut) : texte));
    case 4: return tlv(0x04, hexa ? brut : Buffer.from(texte, 'latin1'));
    case 5: return tlv(0x05, Buffer.alloc(0));
    case 6: return tlv(0x06, oidVersOctets(texte));
    case 64: return tlv(0x40, hexa ? brut : Buffer.from(texte.split('.').map(Number)));
    case 65: return tlv(0x41, naturel(texte));
    case 66: return tlv(0x42, naturel(texte));
    case 67: return tlv(0x43, naturel(texte));
    case 70: return tlv(0x46, naturel(texte));
    default: return tlv(0x04, Buffer.from(texte, 'latin1'));   // type inconnu : rendu comme un texte, sans arrêter le rejoueur
  }
}
const comparer = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
/* Charge un fichier .snmprec : liste triée de { oid, cle (suite de nombres), ber } */
function charger(fichier) {
  const lignes = [];
  for (const l of fs.readFileSync(fichier, 'latin1').split('\n')) {
    const i = l.indexOf('|'), j = l.indexOf('|', i + 1);
    if (i < 1 || j < 0 || !/^[0-9.]+$/.test(l.slice(0, i)) || !/^\d+x?$/.test(l.slice(i + 1, j))) continue;   // ligne vide ou hors format : ignorée
    const oid = l.slice(0, i);
    lignes.push({ oid, cle: oid.split('.').map(Number), ber: valeur(l.slice(i + 1, j), l.slice(j + 1).replace(/\r$/, '')) });
  }
  return lignes.sort((a, b) => comparer(a.cle, b.cle));
}

/* Démarre un rejoueur. options : { port (0 : au choix du système), communaute (acceptée ; par défaut toutes), retardMs, perte (0 à 1) }
   Renvoie { port, requetes (compteur), lignes, fermer() }. */
async function rejouer(fichier, { port = 0, communaute = null, retardMs = 0, perte = 0 } = {}) {
  const lignes = charger(fichier), parOid = new Map(lignes.map((l, i) => [l.oid, i])), etat = { requetes: 0, valeurs: 0 };
  /* Rang de la première ligne strictement après l'OID donné (recherche par moitiés) */
  const suivant = oid => {
    const cle = oid.split('.').map(Number); let a = 0, b = lignes.length;
    while (a < b) { const m = (a + b) >> 1; if (comparer(lignes[m].cle, cle) <= 0) a = m + 1; else b = m; }
    return a;
  };
  const liaison = (oid, ber) => tlv(0x30, Buffer.concat([tlv(0x06, oidVersOctets(oid)), ber]));
  const prise = dgram.createSocket('udp4');
  prise.on('message', (m, de) => {
    let reponse;
    try {
      const msg = lire(m, 0), version = lire(msg.corps, 0), com = lire(msg.corps, version.suite), pdu = lire(msg.corps, com.suite);
      if (versEntier(version.corps) !== 1) return;                                                  // v2c seulement
      if (communaute !== null && com.corps.toString('latin1') !== communaute) return;               // mauvaise communauté : silence, comme un vrai agent
      const id = lire(pdu.corps, 0), a = lire(pdu.corps, id.suite), b = lire(pdu.corps, a.suite), liste = lire(pdu.corps, b.suite);
      const demandes = []; for (let i = 0; i < liste.corps.length;) { const vb = lire(liste.corps, i); demandes.push(octetsVersOid(lire(vb.corps, 0).corps)); i = vb.suite; }
      etat.requetes++;
      const rendues = [];
      const apres = oid => { const i = suivant(oid); return i < lignes.length ? [lignes[i].oid, lignes[i].ber] : [oid, tlv(0x82, Buffer.alloc(0))]; };   // 0x82 : fin de la vue
      if (pdu.etiquette === 0xa0) for (const oid of demandes) rendues.push(parOid.has(oid) ? [oid, lignes[parOid.get(oid)].ber] : [oid, tlv(0x81, Buffer.alloc(0))]);   // 0x81 : pas d'instance
      else if (pdu.etiquette === 0xa1) for (const oid of demandes) rendues.push(apres(oid));
      else if (pdu.etiquette === 0xa5) {
        // GetBulk : « a » premières variables lues une fois, les autres répétées « b » fois. Borné, comme sur un vrai agent, par la taille d'un datagramme.
        const sansRepetition = versEntier(a.corps), repetitions = Math.min(versEntier(b.corps), 60);
        demandes.slice(0, sansRepetition).forEach(oid => rendues.push(apres(oid)));
        const courants = demandes.slice(sansRepetition);
        for (let r = 0; r < repetitions && rendues.length < 400; r++) for (let k = 0; k < courants.length; k++) { const s = apres(courants[k]); rendues.push(s); courants[k] = s[0]; }
      } else return;
      etat.valeurs += rendues.length;
      const corps = Buffer.concat([tlv(0x02, id.corps), tlv(0x02, Buffer.from([0])), tlv(0x02, Buffer.from([0])), tlv(0x30, Buffer.concat(rendues.map(([oid, ber]) => liaison(oid, ber))))]);
      reponse = tlv(0x30, Buffer.concat([tlv(0x02, Buffer.from([1])), tlv(0x04, com.corps), tlv(0xa2, corps)]));
    } catch { return; }   // message qui n'est pas du SNMP : ignoré
    if (perte && Math.random() < perte) return;
    const envoyer = () => prise.send(reponse, de.port, de.address, () => {});
    if (retardMs) setTimeout(envoyer, retardMs); else envoyer();
  });
  await new Promise((ok, ko) => { prise.once('error', ko); prise.bind(port, '127.0.0.1', ok); });
  return { port: prise.address().port, etat, lignes, fermer: () => new Promise(ok => prise.close(ok)) };
}
module.exports = { rejouer, charger };
