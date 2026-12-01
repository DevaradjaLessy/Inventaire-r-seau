/* Essai de la source SNMP contre des relevés pris sur de VRAIS équipements, rejoués localement (aucun paquet ne sort de la machine).
   Ignoré sans relevés : donner leur dossier par NETCARTO_TEST_RELEVES=/chemin/vers/dossier.

   Un relevé est un fichier « .snmprec » (format du simulateur snmpsim : OID|type|valeur). Les projets de supervision libres en publient
   des centaines, capturés sur du matériel réel ; ils ne sont pas recopiés dans ce dépôt, qui n'en a pas les droits. Exemple :
   le dossier tests/snmpsim du dépôt librenms/librenms (fichiers junos_*.snmprec pour Juniper).
   Vous pouvez aussi rejouer le relevé de votre propre switch, s'il est enregistré dans ce format.

   Chaque relevé qui contient une table d'interfaces est rejoué, et ce que rend NetCarto est comparé à ce que le relevé contient. */
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { rejouer } = require('../../connecteurs/tests/rejoueur-snmprec');
const creer = require('../../connecteurs/sources/snmp');

const DOSSIER = process.env.NETCARTO_TEST_RELEVES;
const IFNAME = '1.3.6.1.2.1.31.1.1.1.1.', IFTYPE = '1.3.6.1.2.1.2.2.1.3.', VOISIN = '1.0.8802.1.1.2.1.4.1.1.9.', FDB = ['1.3.6.1.2.1.17.7.1.2.2.1.2.', '1.3.6.1.2.1.17.4.3.1.2.'];
const corps = l => { const b = l.ber, n = b[1] & 0x80 ? 2 + (b[1] & 0x7f) : 2; return b.subarray(n); };
const nombre = l => { let v = 0; for (const o of corps(l)) v = v * 256 + o; return v; };

test('SNMP contre des relevés de vrais équipements : ports physiques seulement, aucun doublon, voisins et adresses rattachés à un port rendu', { skip: !DOSSIER && 'aucun dossier de relevés indiqué (NETCARTO_TEST_RELEVES)', timeout: 600000 }, async t => {
  const fichiers = fs.readdirSync(DOSSIER).filter(f => f.endsWith('.snmprec')).sort();
  let rejoues = 0;
  for (const f of fichiers) {
    const r = await rejouer(path.join(DOSSIER, f));
    try {
      const noms = new Map(), types = new Map();
      for (const l of r.lignes) { if (l.oid.startsWith(IFNAME)) noms.set(l.oid.slice(IFNAME.length), corps(l).toString('latin1')); else if (l.oid.startsWith(IFTYPE)) types.set(l.oid.slice(IFTYPE.length), nombre(l)); }
      if (noms.size < 2) continue;   // relevé partiel, sans table d'interfaces : rien à comparer
      rejoues++;
      await t.test(`${f} (${noms.size} interfaces)`, async () => {
        const src = creer({ type: 'snmp', community: 'public', timeoutMs: 3000, budgetEquipementMs: 120000, devices: [{ ip: '127.0.0.1', port: r.port }] });
        const [d] = await src.relever();
        assert.strictEqual(d.state, 'up', d.message);
        const rendus = d.ports.map(p => p.name), ethernet = new Set([...noms].filter(([i]) => !types.size || [6, 62, 69, 117].includes(types.get(i))).map(([, n]) => n));
        assert.ok(rendus.length > 0, 'au moins un port');
        assert.strictEqual(new Set(rendus).size, rendus.length, 'aucun port en double');
        assert.deepStrictEqual(rendus.filter(n => /\.\d+$/.test(n)), [], 'aucune unité logique rendue comme un port');
        assert.deepStrictEqual(rendus.filter(n => !ethernet.has(n)), [], 'chaque port rendu est une interface Ethernet du relevé');
        for (const p of d.ports) { assert.ok(['up', 'down', 'disabled', 'error'].includes(p.status), `${p.name} : état ${p.status}`); assert.ok(p.macs.length <= 8 && (p.macCount === null || p.macCount >= p.macs.length), `${p.name} : adresses`); }
        // Voisins : si le relevé en contient, NetCarto en rattache au moins un à un port rendu, avec un nom ou une description, et un port distant lisible
        const annonces = r.lignes.filter(l => l.oid.startsWith(VOISIN)).length, voisins = d.ports.filter(p => p.voisin);
        if (annonces) assert.ok(voisins.length > 0, `${annonces} voisin(s) LLDP dans le relevé, aucun rendu`);
        assert.ok(voisins.length <= annonces, 'pas plus de voisins que le relevé n\'en contient');
        for (const p of voisins) assert.ok((p.voisin.nom || p.voisin.description) && typeof p.voisin.port === 'string', `${p.name} : voisin incomplet`);
        // Adresses MAC : jamais plus que la table du relevé n'en contient
        const table = r.lignes.filter(l => FDB.some(b => l.oid.startsWith(b))).length;
        assert.ok(d.ports.reduce((n, p) => n + (p.macCount || 0), 0) <= table, 'pas plus d\'adresses que la table du relevé');
        // Second relevé : les débits se calculent, sans valeur négative
        const [d2] = await src.relever();
        assert.strictEqual(d2.ports.length, d.ports.length);
        for (const p of d2.ports) assert.ok(p.inMbps === null || p.inMbps >= 0, `${p.name} : débit ${p.inMbps}`);
      });
    } finally { await r.fermer(); }
  }
  assert.ok(rejoues > 0, `aucun relevé avec une table d'interfaces dans ${DOSSIER}`);
});
