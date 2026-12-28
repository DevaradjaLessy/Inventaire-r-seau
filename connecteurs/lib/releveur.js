/* Releveur : interroge les sources configurées à intervalle régulier et garde leur dernier état.
   Utilisé par le relais autonome (serveur.js) et par le serveur NetCarto, dont il est le module de supervision. */
'use strict';
const { fusionner, uneLigne } = require('./contrat');
const { controlerSource, controlerIntervalle } = require('./reglages');

const TYPES = { simulation: '../sources/simulation', prtg: '../sources/prtg', snmp: '../sources/snmp', zabbix: '../sources/zabbix', json: '../sources/json' };
const DELAI_MS = 60000;
const EQUIPEMENTS_MAX = 20000;   // équipements admis dans la réponse d'une source ; au-delà, elle est en erreur pour ce relevé
/* La clé vient d'un fichier de réglages : « constructor » ou « toString » existent sur tout objet sans être des types de source */
const connu = (table, cle) => typeof cle === 'string' && Object.hasOwn(table, cle);
/* Vrai si la source envoie un secret (jeton, clé, compte) sur une liaison non chiffrée vers une autre machine.
   Une adresse de la machine elle-même (localhost, 127.x, ::1) ne passe pas par le réseau. */
const SECRETS = ['apiToken', 'jeton', 'token', 'passhash', 'password', 'motDePasse', 'username'];
const AVIS_CLAIR = 'liaison non chiffrée (http://) : le secret d\'accès circule en clair sur le réseau. Passez la source en https:// et donnez-lui un compte en lecture seule.';
const enClair = c => /^http:\/\//i.test(c.url || '') && !/^http:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])([:/]|$)/i.test(c.url) && SECRETS.some(k => c[k]);   // au-delà, une source qui n'a pas répondu est comptée en erreur pour ce relevé

/* configs : liste de sources ({ type, … }), dans l'ordre de priorité (la première fait foi en cas de désaccord) ;
   journal : fonction qui reçoit les messages d'erreur ; options : { delaiMs, fabriques (sources fournies par les tests) } */
function creerReleveur(configs = [], journal = () => {}, options = {}) {
  const fabriques = options.fabriques || {}, delaiMs = options.delaiMs || DELAI_MS, noms = new Map();
  const sources = configs.map((c, i) => {
    // Chaque source est contrôlée avant d'être créée : une faute de frappe arrête le démarrage, avec le nom de la clé
    const fabrique = c && connu(fabriques, c.type) ? fabriques[c.type] : null;
    if (!fabrique) controlerSource(c, i + 1);
    if (!fabrique && !connu(TYPES, c.type)) throw new Error(`Source n° ${i + 1} : type « ${String(c.type).slice(0, 40)} » inconnu.`);
    const src = fabrique ? fabrique(c) : require(TYPES[c.type])(c);
    // Deux sources du même nom se distinguent par leur rang : « snmp », « snmp (2) »
    const n = (noms.get(src.nom) || 0) + 1; noms.set(src.nom, n);
    const nom = n > 1 ? `${src.nom} (${n})` : src.nom, avertissement = enClair(c) ? AVIS_CLAIR : '';
    if (avertissement) journal(`[${nom}] Attention : ${avertissement}`);
    return { src, nom, avertissement, devices: [], ok: null, erreur: '', ts: 0 };
  });
  let enCours = null;
  let fusion = null;   // équipements fusionnés, calculés une fois par relevé (et non à chaque lecture de l'état)
  let minuterie = null;
  /* Une source qui ne répond pas dans le délai est abandonnée pour ce relevé : elle ne bloque ni les autres ni les relevés suivants */
  const borne = promesse => new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error(`aucune réponse dans le délai de ${Math.round(delaiMs / 1000)} s`)), delaiMs);
    Promise.resolve(promesse).then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); ko(e); });
  });
  function relever() {
    if (enCours) return enCours;   // un relevé à la fois : un appel pendant un relevé en attend la fin
    enCours = Promise.all(sources.map(async s => {
      try {
        const devices = await borne(s.src.relever());
        if (!Array.isArray(devices)) throw new Error('réponse inattendue (liste d\'équipements attendue)');
        if (devices.length > EQUIPEMENTS_MAX) throw new Error(`réponse démesurée : plus de 20 000 équipements dans une seule réponse (${devices.length} reçus)`);
        s.devices = devices; s.ok = true; s.erreur = '';
      } catch (e) {
        // Le message vient de la source (réponse de Zabbix, de PRTG…) : ramené à une ligne avant d'aller au journal et à l'interface
        const message = uneLigne(e && e.message ? e.message : e) || 'erreur sans message';
        s.ok = false; s.erreur = message; s.devices = []; journal(`[${s.nom}] ${message}`);
      }
      s.ts = Date.now();
    })).finally(() => { enCours = null; fusion = null; });
    return enCours;
  }
  const sante = () => sources.map(s => ({ nom: s.nom, ok: s.ok, erreur: s.erreur, avertissement: s.avertissement, equipements: s.devices.length, ts: s.ts }));
  return {
    nombre: sources.length,
    relever,
    /* Lance les relevés périodiques ; renvoie la promesse du premier relevé. Un intervalle mal écrit est refusé (voir reglages.js). */
    demarrer(intervalleSecondes = 30) { minuterie = setInterval(relever, controlerIntervalle(intervalleSecondes) * 1000); minuterie.unref?.(); return relever(); },
    arreter() { clearInterval(minuterie); },
    /* État fusionné. « sources » dit, pour chacune, si son dernier relevé a réussi : une source en erreur n'apporte plus rien,
       et l'interface doit pouvoir le dire au lieu de laisser croire que tout est à jour. */
    etat: () => { if (!fusion) { const bonnes = sources.filter(s => s.ok); fusion = fusionner(bonnes.map(s => s.devices), bonnes.map(s => s.nom)); } return { version: 1, source: sources.map(s => s.nom).join(' + ') || 'aucune', ts: Math.max(0, ...sources.map(s => s.ts)), sources: sante(), devices: fusion }; },
    sante: () => ({ sources: sante() }),
  };
}
module.exports = { creerReleveur, TYPES };
