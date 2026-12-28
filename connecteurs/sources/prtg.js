/* Source PRTG Network Monitor (API HTTP « table.json »).
   Configuration :
   { type: "prtg", url: "https://prtg.exemple.interne", apiToken: "env:PRTG_TOKEN",
     insecureTls: false, timeoutMs: 15000 }
   Authentification : clé d'API (paramètre apitoken), ou à défaut username + passhash.
   Droits nécessaires : un compte PRTG en lecture seule suffit.

   Ce que la source remonte :
   - l'état de chaque équipement PRTG (reconnu dans NetCarto par son adresse « host ») ;
   - l'état des ports, à partir des capteurs de trafic dont le nom contient l'interface,
     par exemple « (001) GigabitEthernet1/0/1 Traffic ».

   À VÉRIFIER SUR VOTRE PRTG : les codes d'état et le format de « lastvalue » peuvent
   varier selon la version et la langue. Ce connecteur a été validé contre un simulateur. */
'use strict';
const { getJson } = require('../lib/http');
const { secret, borne } = require('../lib/contrat');

/* Code d'état PRTG (status_raw) → état du contrat */
const ETAT = { 3: 'up', 4: 'warning', 5: 'down', 10: 'warning', 11: 'warning', 13: 'down', 14: 'warning' };
const PAUSE = [7, 8, 9, 12];
/* « 1 234 kbit/s », « 12.5 Mbit/s » → Mb/s.
   Chaque analyse de ce fichier se fait en un seul passage sur le texte. Une expression qui revient en arrière (un nombre « fait de chiffres
   et d'espaces », suivi « d'espaces ») met un temps démesuré sur un texte choisi pour cela : couper le texte ne suffit pas, car une réponse
   en contient des dizaines de milliers. D'où la recherche de l'unité d'abord, puis la lecture du nombre à reculons. */
const UNITE = /(kbit|mbit|gbit|bit)\/s/i, DU_NOMBRE = /[\d\s.,]/;
function debit(texte) {
  const t = borne(texte, 64), m = UNITE.exec(t);
  if (!m) return null;
  let debut = m.index;
  while (debut > 0 && DU_NOMBRE.test(t[debut - 1])) debut--;
  let brut = t.slice(debut, m.index).replace(/\s/g, '');
  // Séparateur décimal : le dernier point ou la dernière virgule, s'il est suivi de 1 ou 2 chiffres
  const dec = /[.,](\d{1,2})$/.exec(brut);
  brut = dec ? brut.slice(0, dec.index).replace(/[.,]/g, '') + '.' + dec[1] : brut.replace(/[.,]/g, '');
  const v = parseFloat(brut);
  if (!Number.isFinite(v)) return null;
  return +(v * { bit: 1e-6, kbit: 1e-3, mbit: 1, gbit: 1e3 }[m[1].toLowerCase()]).toFixed(3);
}
/* Nom d'interface extrait du nom d'un capteur de trafic (« (001) GigabitEthernet1/0/1 Traffic »), ou null si ce n'en est pas un */
function interfaceDe(capteur) {
  const nom = borne(capteur.sensor || capteur.name, 200), type = borne(capteur.type, 100);
  const sansRang = s => s.replace(/^\(\d+\)\s*/, '').trim();
  const bas = nom.toLowerCase(), fin = ['traffic', 'trafic'].find(s => bas.endsWith(s));
  if (fin) { const avant = nom.slice(0, nom.length - fin.length); if (/\s$/.test(avant) && sansRang(avant)) return sansRang(avant); }
  return /traffic|trafic/i.test(type) ? sansRang(nom) : null;
}
module.exports = function creer(cfg) {
  const base = String(cfg.url || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error('PRTG : « url » doit commencer par http:// ou https://');
  const auth = () => (cfg.apiToken ? `apitoken=${encodeURIComponent(secret(cfg.apiToken))}` : `username=${encodeURIComponent(secret(cfg.username))}&passhash=${encodeURIComponent(secret(cfg.passhash))}`);
  const table = (content, columns) => getJson(`${base}/api/table.json?content=${content}&columns=${columns}&count=50000&${auth()}`, { insecureTls: cfg.insecureTls, timeoutMs: cfg.timeoutMs });
  return {
    nom: cfg.nom || 'prtg',
    async relever() {
      const [d, s] = await Promise.all([table('devices', 'objid,device,host,status,message'), table('sensors', 'objid,parentid,sensor,status,lastvalue,type')]);
      const parId = new Map();
      for (const x of d.devices || []) {
        const code = +x.status_raw;
        parId.set(+x.objid, { ip: borne(x.host, 255), hostname: borne(x.device, 255), state: ETAT[code] || 'unknown', message: PAUSE.includes(code) ? 'En pause dans PRTG' : borne(x.message_raw || x.message, 2000).replace(/<[^<>]*>/g, '').slice(0, 200), ports: [] });
      }
      for (const c of s.sensors || []) {
        const dev = parId.get(+c.parentid), nom = interfaceDe(c);
        if (!dev || !nom) continue;
        const code = +c.status_raw;
        dev.ports.push({ name: nom, status: code === 3 ? 'up' : code === 5 || code === 13 ? 'down' : PAUSE.includes(code) ? 'disabled' : ETAT[code] === 'warning' ? 'error' : null, totalMbps: debit(c.lastvalue) });
      }
      return [...parId.values()];
    },
  };
};
module.exports.debit = debit;
module.exports.interfaceDe = interfaceDe;
