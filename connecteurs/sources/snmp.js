/* Source SNMP : interroge directement les switchs (MIB standard IF-MIB, donc indépendante de la marque).
   Configuration :
   { type: "snmp", version: "2c", community: "env:SNMP_COMMUNITY", port: 161, timeoutMs: 4000,
     devices: [{ ip: "10.10.99.18", hostname: "SW-A1-ACC-01" }] }
   SNMP v3 : { version: "3", user, authProtocol: "sha", authKey: "env:…", privProtocol: "aes", privKey: "env:…" }
   Droits nécessaires : une communauté ou un utilisateur en LECTURE SEULE.

   Ce que la source remonte, par port physique : nom, état (administratif et opérationnel), débit négocié,
   trafic entrant et sortant (calculé entre deux relevés à partir des compteurs 64 bits), erreurs de trame depuis
   le relevé précédent (l'état devient « error » au-delà du seuil), et adresses MAC apprises (table de commutation).
   Seules les interfaces Ethernet sont gardées (ifType) : les unités logiques, bouclages, agrégats et interfaces
   internes qu'exposent Junos et d'autres systèmes ne polluent pas le relevé.
   Elle remonte aussi le voisin de chaque port, quand l'appareil branché s'annonce en LLDP (téléphones, bornes, switchs, certaines
   imprimantes ; rarement les postes) : son nom, son port, sa description et sa famille, déduite de ses capacités.
   Options : seuilErreurs (10 par défaut, erreurs entre deux relevés), macs (true par défaut ; false pour ne pas lire la table),
   lldp (true par défaut ; false pour ne pas lire les voisins).
   Ce que la source ne remonte pas : la puissance PoE par port et le VLAN, qui ne sont pas dans une MIB commune à toutes les marques.

   Sur Junos, la table de commutation et LLDP désignent souvent l'unité logique d'un port (« ge-0/0/0.0 ») : ce qui lui est rattaché
   est rendu à son port physique. Les interfaces internes (bme0, vlan, vme, jsrv) ne sont pas des ports.

   À VÉRIFIER SUR VOS ÉQUIPEMENTS : validé contre un agent net-snmp réel et contre des relevés de vrais Juniper rejoués
   (EX4600 en pile, QFX5100, MX, SRX ; voir installation/tests/snmp-releves.test.js), pas encore sur votre propre matériel. */
'use strict';
const { secret } = require('../lib/contrat');

const OID = {
  sysName: '1.3.6.1.2.1.1.5.0',
  ifType: '1.3.6.1.2.1.2.2.1.3', ifAdminStatus: '1.3.6.1.2.1.2.2.1.7', ifOperStatus: '1.3.6.1.2.1.2.2.1.8',
  ifInErrors: '1.3.6.1.2.1.2.2.1.14', ifOutErrors: '1.3.6.1.2.1.2.2.1.20',
  // Table de commutation : Q-BRIDGE (avec VLAN) d'abord, BRIDGE (sans VLAN) à défaut ; puis port du pont → interface
  dot1qTpFdbPort: '1.3.6.1.2.1.17.7.1.2.2.1.2', dot1dTpFdbPort: '1.3.6.1.2.1.17.4.3.1.2', dot1dBasePortIfIndex: '1.3.6.1.2.1.17.1.4.1.2',
  ifName: '1.3.6.1.2.1.31.1.1.1.1', ifHighSpeed: '1.3.6.1.2.1.31.1.1.1.15',
  ifHCInOctets: '1.3.6.1.2.1.31.1.1.1.6', ifHCOutOctets: '1.3.6.1.2.1.31.1.1.1.10',
  // LLDP (LLDP-MIB, norme IEEE 802.1AB) : ce que l'appareil branché annonce de lui-même. Voisins indexés par (horodatage, port local, rang).
  lldpLocPortId: '1.0.8802.1.1.2.1.3.7.1.3', lldpLocPortDesc: '1.0.8802.1.1.2.1.3.7.1.4',
  lldpRemPortIdSubtype: '1.0.8802.1.1.2.1.4.1.1.6', lldpRemPortDesc: '1.0.8802.1.1.2.1.4.1.1.8',
  lldpRemPortId: '1.0.8802.1.1.2.1.4.1.1.7', lldpRemSysName: '1.0.8802.1.1.2.1.4.1.1.9', lldpRemSysDesc: '1.0.8802.1.1.2.1.4.1.1.10', lldpRemSysCapEnabled: '1.0.8802.1.1.2.1.4.1.1.12',
};
const big = v => (Buffer.isBuffer(v) ? BigInt('0x' + (v.toString('hex') || '0')) : BigInt(v || 0));
const ETHERNET = new Set([6, 62, 69, 117]);   // ifType : ethernetCsmacd, fastEther, fastEtherFX, gigabitEthernet
/* Interfaces internes de Junos que le système déclare de type Ethernet sans qu'elles soient des ports : pont de gestion interne (bme0),
   interface de routage des VLAN des anciens EX (vlan), gestion virtuelle d'une pile (vme), service interne (jsrv).
   Les ports de gestion (me0, em0, fxp0) sont de vrais ports : ils restent. Relevé sur de vrais EX4600, QFX5100 et SRX. */
const INTERNES = /^(bme\d+|vlan|vme|jsrv)$/i;
/* Texte lisible d'une valeur SNMP : un identifiant binaire de six octets est une adresse MAC */
function lisible(v) {
  if (v === null || v === undefined) return '';
  if (!Buffer.isBuffer(v)) return String(v);
  const texte = v.toString('utf8');
  if (v.length === 6 && /[^\x20-\x7e]/.test(v.toString('latin1'))) return [...v].map(o => o.toString(16).padStart(2, '0')).join(':');
  return /\ufffd/.test(texte) ? [...v].map(o => o.toString(16).padStart(2, '0')).join(':') : texte;
}
/* Famille d'un voisin d'après ses capacités actives (LldpSystemCapabilitiesMap : bit de poids fort en premier —
   autre, répéteur, pont, borne Wi-Fi, routeur, téléphone, câble, poste). Un téléphone ou une borne ont souvent aussi le bit « pont ». */
function familleLldp(v) {
  let o = Buffer.isBuffer(v) && v.length ? v[0] : 0;
  // Certains agents rendent ce champ de bits en texte (« 28 00 », « 28 2 4 ») : le premier octet est alors écrit en hexadécimal
  if (Buffer.isBuffer(v) && v.length > 2) { const t = v.toString('latin1'); if (/^[0-9a-f]{2}( |$)/i.test(t)) o = parseInt(t.slice(0, 2), 16); }
  return o & 0x04 ? 'phone' : o & 0x10 ? 'ap' : o & 0x20 ? 'switch' : o & 0x08 ? 'router' : o & 0x01 ? 'poste' : '';
}
const MACS_MAX = 8;                           // au-delà, le port mène à un autre switch : on garde le nombre, pas la liste
/* Adresses MAC par interface. fdb : Map(indice → port du pont), l'indice se terminant par les six octets de l'adresse ;
   base : Map(port du pont → index d'interface). Renvoie Map(index d'interface → adresses), avec .total (nombre réel par interface). */
function macsParPort(fdb, base) {
  const out = new Map(), toutes = new Map(); out.total = new Map();
  for (const [indice, portPont] of fdb) {
    const ifIndex = base.get(String(portPont));
    if (ifIndex === undefined || ifIndex === null) continue;
    const octets = String(indice).split('.').slice(-6);
    if (octets.length !== 6) continue;
    // Une adresse apprise dans plusieurs VLAN revient plusieurs fois dans la table : elle n'est comptée qu'une fois par port
    const cle = String(ifIndex), mac = octets.map(o => (+o).toString(16).padStart(2, '0')).join(':'), vues = toutes.get(cle) || toutes.set(cle, new Set()).get(cle);
    if (vues.has(mac)) continue;
    vues.add(mac);
    const liste = out.get(cle) || out.set(cle, []).get(cle);
    out.total.set(cle, vues.size);
    if (liste.length < MACS_MAX) liste.push(mac);
  }
  return out;
}

/* Plafond de lignes lues dans une table : au-delà, la réponse n'est plus celle d'un équipement réseau */
const LIGNES_MAX = 50000;
/* Types de variable qui disent « pas de valeur » en SNMP v2c et v3 : noSuchObject, noSuchInstance, endOfMibView */
const EXCEPTIONS = new Set([128, 129, 130]);
/* Range les variables reçues pendant le parcours d'une colonne, et dit s'il faut s'arrêter (true).
   On s'arrête sur une variable en erreur (« noSuchObject » : l'agent n'a pas cette table et ne renvoie pas de fin),
   sur un identifiant qui n'avance pas, ou au plafond. Sans cela, la bibliothèque redemandait le même objet sans fin. */
function suite(oid, out, etat, vbs) {
  for (const vb of vbs) {
    if (EXCEPTIONS.has(vb.type) || vb.oid === etat.dernier || out.size >= LIGNES_MAX) return true;
    etat.dernier = vb.oid; out.set(vb.oid.slice(oid.length + 1), vb.value);
  }
  return false;
}
module.exports = function creer(cfg) {
  let snmp;
  try { snmp = require('net-snmp'); } catch { throw new Error('SNMP : le module « net-snmp » est absent. Lancez « npm install » dans le dossier connecteurs.'); }
  const precedent = new Map();   // compteurs du relevé précédent, pour calculer les débits et les erreurs
  const seuilErreurs = cfg.seuilErreurs > 0 ? +cfg.seuilErreurs : 10;
  // Un relevé sans réponse ne suffit pas à dire un équipement en panne : un paquet perdu ou un switch occupé font le même silence.
  // Il faut « echecsAvantPanne » relevés de suite sans aucune réponse (2 par défaut) ; entre-temps, son état est « inconnu ».
  const echecs = new Map(), seuilPanne = cfg.echecsAvantPanne > 0 ? +cfg.echecsAvantPanne : 2;
  // Temps accordé à UN équipement pour tout son relevé. Au-delà il est abandonné, seul : sans cette borne, un switch lent faisait
  // dépasser le délai de la source entière, et tous les autres disparaissaient avec lui.
  const budget = cfg.budgetEquipementMs > 0 ? +cfg.budgetEquipementMs : 20000;
  /* Colonne facultative : une table absente de l'équipement ne fait pas échouer le relevé */
  const facultative = (s, oid) => colonne(s, oid).catch(() => new Map());
  const session = d => {
    const opt = { port: d.port || cfg.port || 161, timeout: cfg.timeoutMs || 4000, retries: 1 };
    if (String(cfg.version) === '3') {
      const u = { name: secret(cfg.user), level: cfg.privKey ? snmp.SecurityLevel.authPriv : cfg.authKey ? snmp.SecurityLevel.authNoPriv : snmp.SecurityLevel.noAuthNoPriv };
      if (cfg.authKey) { u.authProtocol = snmp.AuthProtocols[cfg.authProtocol || 'sha']; u.authKey = secret(cfg.authKey); }
      if (cfg.privKey) { u.privProtocol = snmp.PrivProtocols[cfg.privProtocol || 'aes']; u.privKey = secret(cfg.privKey); }
      return snmp.createV3Session(d.ip, u, { ...opt, version: snmp.Version3 });
    }
    return snmp.createSession(d.ip, secret(cfg.community || 'public'), { ...opt, version: snmp.Version2c });
  };
  /* Parcourt une colonne de table : renvoie Map(index d'interface → valeur). Le parcours s'arrête dès que l'équipement
     cesse d'avancer (voir « suite ») : un agent non conforme ne peut ni le faire tourner sans fin, ni remplir la mémoire. */
  const colonne = (s, oid) => new Promise((resolve, reject) => {
    const out = new Map(), etat = { dernier: '' };
    s.subtree(oid, 40, vbs => suite(oid, out, etat, vbs), err => (err ? reject(err) : resolve(out)));
  });
  const lire = (s, oid) => new Promise((resolve, reject) => s.get([oid], (err, vbs) => (err ? reject(err) : resolve(snmp.isVarbindError(vbs[0]) ? null : vbs[0].value))));
  /* Pourquoi l'équipement ne répond pas, avec ce qu'il faut vérifier. En v2c, un agent ne répond rien à une mauvaise communauté :
     un refus ressemble donc à une panne, et le message le dit. */
  const v3 = String(cfg.version) === '3';
  function raison(e) {
    const m = String(e.message || e);
    if (/timed out|timeout/i.test(m)) return `Aucune réponse SNMP : équipement éteint ou filtré, ou ${v3 ? 'utilisateur refusé' : 'communauté refusée'}`;
    // Le libellé du refus change d'un agent à l'autre (net-snmp : « Wrong Digest » ; RouterOS : « Authentication digest … does not match »)
    if (/wrong digest|digest .*does not match|authentication fail/i.test(m)) return 'SNMP v3 : mot de passe d\'authentification refusé';
    if (/unknown user/i.test(m)) return 'SNMP v3 : utilisateur inconnu de l\'équipement';
    if (/decrypt|unsupported security|not in time window/i.test(m)) return `SNMP v3 : échange refusé (${m.slice(0, 80)}) — vérifiez le chiffrement et l'horloge`;
    return `SNMP : ${m}`.slice(0, 160);
  }
  async function un(d) {
    const s = session(d);
    // Une réponse qui ne se décode pas fait émettre « error » par la bibliothèque. Sans écouteur, Node arrêterait tout le processus,
    // donc tout le serveur. Les demandes en cours sont annulées : seul cet équipement est en erreur, et tout de suite.
    let illisible = null, tropLent = null, vivant = false;
    s.on('error', e => { if (illisible) return; illisible = new Error(`réponse illisible (${String(e && e.message || e).slice(0, 80)})`); try { s.cancelRequests(illisible); } catch { /* aucune demande en cours */ } });
    const cleEq = `${d.ip}:${d.port || cfg.port || 161}`;
    const minuteur = setTimeout(() => { tropLent = new Error('budget de temps dépassé'); try { s.cancelRequests(tropLent); } catch { /* aucune demande en cours */ } }, budget);
    try {
      const sysName = await lire(s, OID.sysName);
      vivant = true;   // il a répondu : quoi qu'il arrive ensuite, il n'est pas éteint
      const [nom, admin, oper, vitesse, entree, sortie] = await Promise.all([OID.ifName, OID.ifAdminStatus, OID.ifOperStatus, OID.ifHighSpeed, OID.ifHCInOctets, OID.ifHCOutOctets].map(o => colonne(s, o)));
      const [type, errIn, errOut] = await Promise.all([OID.ifType, OID.ifInErrors, OID.ifOutErrors].map(o => facultative(s, o)));
      // Sur Junos (et d'autres), la table de commutation et LLDP désignent souvent l'unité logique d'un port (« ge-0/0/0.0 ») et non le port
      // lui-même. L'unité n'est pas gardée comme port : ce qui lui est rattaché revient à son port physique, retrouvé par son nom.
      const parNom = new Map([...nom].map(([i, n]) => [String(n).toLowerCase(), i]));
      const physique = i => { const m = /^(.+)\.\d+$/.exec(String(nom.get(String(i)) ?? '')); return m && parNom.has(m[1].toLowerCase()) ? parNom.get(m[1].toLowerCase()) : String(i); };
      let macs = new Map(); macs.total = new Map();
      if (cfg.macs !== false) {
        const base = await facultative(s, OID.dot1dBasePortIfIndex);
        for (const [p, i] of base) base.set(p, physique(i));
        if (base.size) { let fdb = await facultative(s, OID.dot1qTpFdbPort); if (!fdb.size) fdb = await facultative(s, OID.dot1dTpFdbPort); macs = macsParPort(fdb, base); }
      }
      // Voisins annoncés (LLDP). Le numéro de port local de LLDP n'est pas toujours l'index d'interface : le port est retrouvé
      // par son nom (description ou identifiant du port local), puis par un identifiant qui serait l'index, puis par le numéro lui-même.
      const voisins = new Map();
      if (cfg.lldp !== false) {
        const [rNom, rPort, rDesc, rCap, rSous, rPortDesc] = await Promise.all([OID.lldpRemSysName, OID.lldpRemPortId, OID.lldpRemSysDesc, OID.lldpRemSysCapEnabled, OID.lldpRemPortIdSubtype, OID.lldpRemPortDesc].map(o => facultative(s, o)));
        if (rNom.size || rDesc.size) {
          const [lId, lDesc] = await Promise.all([OID.lldpLocPortId, OID.lldpLocPortDesc].map(o => facultative(s, o)));
          const interfaceDe = num => { for (const v of [lDesc.get(num), lId.get(num)]) { const t = lisible(v).toLowerCase(); if (t && parNom.has(t)) return parNom.get(t); } const id = lisible(lId.get(num)); return nom.has(id) ? id : nom.has(num) ? num : null; };
          for (const indice of new Set([...rNom.keys(), ...rDesc.keys()])) {
            const trouvee = interfaceDe(String(indice).split('.')[1]), i = trouvee === null ? null : physique(trouvee); if (i === null || voisins.has(i)) continue;
            // Port du voisin : un Juniper annonce un simple numéro (identifiant « local », sous-type 7) ; le nom du port est alors dans sa description
            const idPort = lisible(rPort.get(indice)), descPort = lisible(rPortDesc.get(indice)), portVoisin = descPort && (+rSous.get(indice) === 7 || /^\d+$/.test(idPort)) ? descPort : idPort;
            voisins.set(i, { nom: lisible(rNom.get(indice)), port: portVoisin, description: lisible(rDesc.get(indice)), famille: familleLldp(rCap.get(indice)) });
          }
        }
      }
      // Les lectures facultatives avalent leurs erreurs : une session rompue en cours de route ne doit pas passer pour un relevé complet
      if (illisible) throw illisible;
      if (tropLent) throw tropLent;
      echecs.delete(cleEq);
      const maintenant = Date.now(), cle = cleEq, avant = precedent.get(cle), courant = { t: maintenant, c: new Map() }, ports = [];
      for (const [i, n] of nom) {
        const name = String(n), a = +admin.get(i), o = +oper.get(i);
        // Ports physiques seulement : type Ethernet quand l'équipement le donne, et jamais une unité logique (« ge-0/0/0.0 »)
        if (type.size && !ETHERNET.has(+type.get(i))) continue;
        if (/\.\d+$/.test(name) || INTERNES.test(name)) continue;
        const cIn = big(entree.get(i)), cOut = big(sortie.get(i)), cErr = errIn.has(i) || errOut.has(i) ? big(errIn.get(i)) + big(errOut.get(i)) : null;
        courant.c.set(i, [cIn, cOut, cErr]);
        let inMbps = null, outMbps = null;
        const p0 = avant && avant.c.get(i), dt = avant ? (maintenant - avant.t) / 1000 : 0;
        if (p0 && dt > 0 && cIn >= p0[0] && cOut >= p0[1]) { inMbps = +(Number(cIn - p0[0]) * 8 / dt / 1e6).toFixed(3); outMbps = +(Number(cOut - p0[1]) * 8 / dt / 1e6).toFixed(3); }
        // Erreurs de trame apparues depuis le relevé précédent (compteur remis à zéro : on repart de zéro)
        const errors = p0 && cErr !== null && p0[2] !== null && p0[2] !== undefined ? (cErr >= p0[2] ? Number(cErr - p0[2]) : 0) : null;
        const status = a === 2 ? 'disabled' : o !== 1 ? 'down' : errors !== null && errors >= seuilErreurs ? 'error' : 'up';
        ports.push({ name, status, speedMbps: +vitesse.get(i) || null, inMbps, outMbps, errors, macs: macs.get(i) || [], macCount: macs.total.get(i) ?? null, voisin: voisins.get(i) || null });
      }
      // Ordre stable et lisible, quel que soit l'ordre des index de l'équipement
      ports.sort((x, y) => x.name.localeCompare(y.name, 'fr', { numeric: true }));
      precedent.set(cle, courant);
      return { ip: d.ip, hostname: d.hostname || String(sysName || ''), state: 'up', message: '', ports };
    } catch (e) {
      // Réponse illisible : l'équipement a répondu, il n'est pas forcément éteint ; son état est inconnu
      if (illisible) return { ip: d.ip, hostname: d.hostname || '', state: 'unknown', message: `SNMP : ${illisible.message} — ce port ne parle pas SNMP, ou la réponse est abîmée`.slice(0, 160), ports: [] };
      const inconnu = message => ({ ip: d.ip, hostname: d.hostname || '', state: 'unknown', message: message.slice(0, 200), ports: [] });
      // Il a répondu, puis n'a pas suivi : lent ou surchargé, pas éteint. Ses ports ne sont pas lus à ce relevé, les autres équipements le sont.
      if (vivant && tropLent) return inconnu(`Trop lent : relevé abandonné après ${Math.round(budget / 100) / 10} s. L'équipement répond ; ses ports ne sont pas lus à ce relevé`);
      if (vivant) return inconnu('Réponse incomplète : l\'équipement a répondu, puis s\'est tu (lent ou surchargé). Ses ports ne sont pas lus à ce relevé');
      // Un refus explicite (mot de passe v3, utilisateur inconnu) est une réponse : l'équipement est là, c'est le réglage qui est faux.
      // Le dire tout de suite, sans temporisation.
      if (!/timed out|timeout/i.test(String(e && e.message || e))) return { ip: d.ip, hostname: d.hostname || '', state: 'down', message: raison(e), ports: [] };
      // Aucune réponse du tout : en panne seulement si cela dure
      const n = (echecs.get(cleEq) || 0) + 1; echecs.set(cleEq, n);
      if (n < seuilPanne) return inconnu(`Pas de réponse à ce relevé (${n} sur ${seuilPanne} avant de le dire en panne) : paquet perdu, équipement occupé, ${v3 ? 'utilisateur refusé' : 'communauté refusée'}, ou début de panne`);
      return { ip: d.ip, hostname: d.hostname || '', state: 'down', message: raison(e), ports: [] };
    } finally { clearTimeout(minuteur); try { s.close(); } catch { /* session déjà fermée */ } }
  }
  return { nom: cfg.nom || 'snmp', relever: () => Promise.all((cfg.devices || []).map(un)) };
};
module.exports.OID = OID;
module.exports.LIGNES_MAX = LIGNES_MAX;
module.exports.suite = suite;
module.exports.macsParPort = macsParPort;
