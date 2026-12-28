/* Tests du relais, sans équipement réel : PRTG et SNMP sont remplacés par des simulateurs locaux.
   Lancer avec : npm test */
'use strict';
const assert = require('assert'), http = require('http');
const { demarrer } = require('../serveur');
const { fusionner } = require('../lib/contrat');
const prtg = require('../sources/prtg');

const get = (url, headers = {}) => new Promise((ok, ko) => http.get(url, { headers }, r => { let b = ''; r.on('data', c => { b += c; }); r.on('end', () => ok({ code: r.statusCode, headers: r.headers, json: b ? JSON.parse(b) : null })); }).on('error', ko));
const tests = [];
const test = (nom, fn) => tests.push([nom, fn]);

/* --- Simulateur PRTG : répond comme /api/table.json --- */
function fauxPrtg(port) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.get('apitoken') !== 'cle-de-test') { res.writeHead(401); return res.end('Unauthorized'); }
    const data = u.searchParams.get('content') === 'devices'
      ? { devices: [{ objid: 2001, device: 'SW-TEST-01', host: '192.0.2.10', status: 'Up', status_raw: 3, message: 'OK', message_raw: 'OK' }, { objid: 2002, device: 'SW-TEST-02', host: '192.0.2.11', status: 'Down', status_raw: 5, message_raw: 'Request timed out' }, { objid: 2003, device: 'AP-TEST', host: '192.0.2.12', status: 'Paused', status_raw: 7, message_raw: '' }] }
      : { sensors: [{ objid: 3001, parentid: 2001, sensor: '(001) GigabitEthernet1/0/1 Traffic', status_raw: 3, lastvalue: '1 234 kbit/s', type: 'SNMP Traffic' }, { objid: 3002, parentid: 2001, sensor: '(002) GigabitEthernet1/0/2 Traffic', status_raw: 5, lastvalue: '0 kbit/s', type: 'SNMP Traffic' },
        { objid: 3003, parentid: 2001, sensor: 'Ping', status_raw: 3, lastvalue: '2 msec', type: 'Ping' }, { objid: 3004, parentid: 2001, sensor: '(049) TenGigabitEthernet1/1/1 Traffic', status_raw: 3, lastvalue: '2,5 Gbit/s', type: 'SNMP Traffic' }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
  });
  return new Promise(ok => srv.listen(port, '127.0.0.1', () => ok(srv)));
}
test('PRTG : conversion des débits', () => {
  assert.strictEqual(prtg.debit('1 234 kbit/s'), 1.234); assert.strictEqual(prtg.debit('2,5 Gbit/s'), 2500); assert.strictEqual(prtg.debit('12.5 Mbit/s'), 12.5);
  assert.strictEqual(prtg.debit('1,234 kbit/s'), 1.234); assert.strictEqual(prtg.debit('2 msec'), null);
});
test('PRTG : nom d\'interface extrait du capteur', () => {
  assert.strictEqual(prtg.interfaceDe({ sensor: '(001) GigabitEthernet1/0/1 Traffic' }), 'GigabitEthernet1/0/1');
  assert.strictEqual(prtg.interfaceDe({ sensor: 'Ping', type: 'Ping' }), null);
});
test('PRTG : relevé complet contre le simulateur', async () => {
  const srv = await fauxPrtg(18901);
  try {
    const devs = await prtg({ type: 'prtg', url: 'http://127.0.0.1:18901', apiToken: 'cle-de-test' }).relever();
    assert.strictEqual(devs.length, 3);
    const [a, b, c] = devs;
    assert.deepStrictEqual([a.ip, a.hostname, a.state], ['192.0.2.10', 'SW-TEST-01', 'up']);
    assert.deepStrictEqual([b.state, b.message], ['down', 'Request timed out']);
    assert.deepStrictEqual([c.state, c.message], ['unknown', 'En pause dans PRTG']);
    assert.deepStrictEqual(a.ports.map(p => [p.name, p.status, p.totalMbps]), [['GigabitEthernet1/0/1', 'up', 1.234], ['GigabitEthernet1/0/2', 'down', 0], ['TenGigabitEthernet1/1/1', 'up', 2500]]);
    await assert.rejects(prtg({ type: 'prtg', url: 'http://127.0.0.1:18901', apiToken: 'mauvaise' }).relever(), /Accès refusé/);
  } finally { srv.close(); }
});

/* --- Simulateur SNMP : agent local qui expose sysName, ifTable et ifXTable --- */
test('SNMP : relevé contre un agent simulé, puis calcul des débits', async () => {
  const snmp = require('net-snmp'), T = snmp.ObjectType, RO = snmp.MaxAccess['read-only'];
  const agent = snmp.createAgent({ port: 18961, disableAuthorization: true, address: '127.0.0.1' }, () => {});
  try {
    const mib = agent.getMib();
    mib.registerProvider({ name: 'sysName', type: snmp.MibProviderType.Scalar, oid: '1.3.6.1.2.1.1.5', scalarType: T.OctetString, maxAccess: RO });
    mib.setScalarValue('sysName', 'SW-SNMP-01');
    mib.registerProvider({ name: 'ifEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.2.2.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifIndex' }],
      tableColumns: [{ number: 1, name: 'ifIndex', type: T.Integer, maxAccess: RO }, { number: 7, name: 'ifAdminStatus', type: T.Integer, maxAccess: RO }, { number: 8, name: 'ifOperStatus', type: T.Integer, maxAccess: RO }] });
    mib.registerProvider({ name: 'ifXEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.31.1.1.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifXIndex' }],
      tableColumns: [{ number: 99, name: 'ifXIndex', type: T.Integer, maxAccess: RO }, { number: 1, name: 'ifName', type: T.OctetString, maxAccess: RO }, { number: 6, name: 'ifHCInOctets', type: T.Counter64, maxAccess: RO }, { number: 10, name: 'ifHCOutOctets', type: T.Counter64, maxAccess: RO }, { number: 15, name: 'ifHighSpeed', type: T.Gauge, maxAccess: RO }] });
    const c64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };   // compteur 64 bits
    const rows = [[1, 'Gi1/0/1', 1, 1, 1000], [2, 'Gi1/0/2', 1, 2, 1000], [3, 'Gi1/0/3', 2, 2, 1000]];
    for (const [i, name, admin, oper, speed] of rows) { mib.addTableRow('ifEntry', [i, admin, oper]); mib.addTableRow('ifXEntry', [i, name, c64(1000000), c64(500000), speed]); }
    const src = require('../sources/snmp')({ type: 'snmp', version: '2c', community: 'public', port: 18961, timeoutMs: 1500, devices: [{ ip: '127.0.0.1' }] });
    const [d] = await src.relever();
    assert.strictEqual(d.state, 'up', d.message); assert.strictEqual(d.hostname, 'SW-SNMP-01');
    assert.deepStrictEqual(d.ports.map(p => [p.name, p.status, p.speedMbps, p.inMbps]), [['Gi1/0/1', 'up', 1000, null], ['Gi1/0/2', 'down', 1000, null], ['Gi1/0/3', 'disabled', 1000, null]]);
    // Deuxième relevé : le compteur du port 1 a avancé de 1,25 Mo → débit non nul
    mib.setTableSingleCell('ifXEntry', 6, [1], c64(1000000 + 1250000));
    await new Promise(r => setTimeout(r, 1000));
    const [d2] = await src.relever();
    const p1 = d2.ports[0];
    assert.ok(p1.inMbps > 5 && p1.inMbps < 12, `débit entrant attendu vers 10 Mb/s, obtenu ${p1.inMbps}`); assert.strictEqual(p1.outMbps, 0);
    // Équipement muet : état « down », sans faire échouer le relevé
    const muet = require('../sources/snmp')({ type: 'snmp', version: '2c', community: 'public', port: 18999, timeoutMs: 300, devices: [{ ip: '127.0.0.1', hostname: 'ABSENT' }] });
    const [m] = await muet.relever();
    assert.deepStrictEqual([m.state, m.hostname, m.ports.length], ['unknown', 'ABSENT', 0], 'un seul relevé sans réponse ne suffit pas à dire « en panne »');
    assert.deepStrictEqual((await muet.relever()).map(x => x.state), ['down'], 'deux de suite : en panne');
  } finally { agent.close(); }
});

test('Fusion : même équipement vu par deux sources, les valeurs se complètent', () => {
  const r = fusionner([[{ ip: '10.0.0.1', hostname: 'SW', state: 'up', ports: [{ name: 'Gi1/0/1', status: 'up', totalMbps: 3 }] }], [{ ip: '10.0.0.1', state: 'warning', message: 'CPU', ports: [{ name: 'gi1/0/1', speedMbps: 1000, inMbps: 2 }, { name: 'Gi1/0/2', status: 'down' }] }]], ['prtg', 'snmp']);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].ports.length, 2);
  assert.deepStrictEqual([r[0].ports[0].status, r[0].ports[0].totalMbps, r[0].ports[0].speedMbps, r[0].ports[0].inMbps], ['up', 3, 1000, 2]);
  assert.deepStrictEqual(r[0].sources, ['prtg', 'snmp']);
});
test('Fusion : pas de doublon quand une source donne un nom DNS et l\'autre une adresse, ni quand les noms d\'interface diffèrent de forme', () => {
  // PRTG : le champ « host » porte un nom DNS, et le capteur le nom long de l'interface. SNMP : adresse IP et nom court.
  const r = fusionner([
    [{ ip: 'sw-a1.exemple.interne', hostname: 'SW-A1', state: 'up', ports: [{ name: 'GigabitEthernet1/0/1', status: 'up', totalMbps: 3 }, { name: 'TenGigabitEthernet1/1/1', status: 'up', totalMbps: 900 }] }],
    [{ ip: '10.0.0.1', hostname: 'sw-a1', state: 'up', ports: [{ name: 'Gi1/0/1', status: 'up', speedMbps: 1000, inMbps: 2 }, { name: 'Te1/1/1', status: 'up', speedMbps: 10000 }] }]], ['prtg', 'snmp']);
  assert.strictEqual(r.length, 1, 'un seul équipement');
  assert.deepStrictEqual([r[0].ip, r[0].hostname, r[0].ports.length], ['10.0.0.1', 'SW-A1', 2]);
  assert.deepStrictEqual(r[0].ports.map(p => [p.status, p.totalMbps, p.speedMbps]), [['up', 3, 1000], ['up', 900, 10000]]);
  // Interfaces Junos : le nom est déjà court, et la casse ne compte pas
  const j = fusionner([[{ ip: '10.0.0.2', ports: [{ name: 'ge-0/0/5', status: 'up' }] }], [{ ip: '10.0.0.2', ports: [{ name: 'GE-0/0/5', speedMbps: 1000 }] }]]);
  assert.deepStrictEqual([j[0].ports.length, j[0].ports[0].speedMbps], [1, 1000]);
});
test('Fusion : deux équipements d\'adresses différentes restent distincts, même s\'ils portent le même nom', () => {
  const r = fusionner([[{ ip: '10.0.0.1', hostname: 'switch', state: 'up' }], [{ ip: '10.0.0.2', hostname: 'switch', state: 'down' }]]);
  assert.deepStrictEqual(r.map(d => [d.ip, d.state]), [['10.0.0.1', 'up'], ['10.0.0.2', 'down']]);
  // Sans adresse ni nom : ignoré
  assert.strictEqual(fusionner([[{ state: 'up' }, { ip: '', hostname: ' ' }]]).length, 0);
});
test('Fusion : en cas de désaccord, la première source de la configuration fait foi et l\'écart est signalé', () => {
  const a = [{ ip: '10.0.0.1', hostname: 'SW', state: 'up', ports: [{ name: 'Gi1/0/1', status: 'down' }, { name: 'Gi1/0/2', status: 'up' }] }];
  const b = [{ ip: '10.0.0.1', state: 'down', message: 'Aucune réponse SNMP', ports: [{ name: 'Gi1/0/1', status: 'up' }, { name: 'Gi1/0/2', status: 'up' }] }];
  const [d] = fusionner([a, b], ['prtg', 'snmp']);
  assert.deepStrictEqual([d.state, d.ports[0].status, d.ports[1].status], ['up', 'down', 'up']);
  assert.deepStrictEqual(d.ecarts, ['état : prtg dit « up », snmp dit « down »', 'Gi1/0/1 : prtg dit « down », snmp dit « up »']);
  // L'ordre inversé inverse le résultat : la règle ne dépend que de la configuration
  const [e] = fusionner([b, a], ['snmp', 'prtg']);
  assert.deepStrictEqual([e.state, e.message, e.ports[0].status], ['down', 'Aucune réponse SNMP', 'up']);
  // Une source qui ne sait pas (« unknown », valeur absente) ne masque jamais une source qui sait
  const [f] = fusionner([[{ ip: '10.0.0.3', state: 'unknown', ports: [{ name: 'Gi1/0/1' }] }], [{ ip: '10.0.0.3', state: 'down', ports: [{ name: 'Gi1/0/1', status: 'error' }] }]], ['prtg', 'snmp']);
  assert.deepStrictEqual([f.state, f.ports[0].status, f.ecarts], ['down', 'error', []]);
});
test('Releveur : une source en panne ou qui ne répond plus n\'arrête pas les autres, et l\'état dit laquelle', async () => {
  const { creerReleveur } = require('../lib/releveur');
  const fabriques = {
    bonne: () => ({ nom: 'bonne', relever: async () => [{ ip: '10.0.0.1', hostname: 'SW', state: 'up' }] }),
    cassee: () => ({ nom: 'cassee', relever: async () => { throw new Error('clé refusée'); } }),
    muette: () => ({ nom: 'muette', relever: () => new Promise(() => {}) }),
  };
  const erreurs = [], r = creerReleveur([{ type: 'bonne' }, { type: 'cassee' }, { type: 'muette' }], m => erreurs.push(m), { fabriques, delaiMs: 200 });
  const t0 = Date.now(); await r.relever();
  assert.ok(Date.now() - t0 < 2000, 'le relevé se termine malgré la source muette');
  const e = r.etat();
  assert.deepStrictEqual(e.devices.map(d => d.hostname), ['SW']);
  assert.deepStrictEqual(e.sources.map(s => [s.nom, s.ok]), [['bonne', true], ['cassee', false], ['muette', false]]);
  assert.match(e.sources[1].erreur, /clé refusée/); assert.match(e.sources[2].erreur, /délai/);
  assert.strictEqual(erreurs.length, 2);
  // Un second relevé repart, même si la source muette n'a jamais répondu
  await r.relever(); assert.strictEqual(r.etat().sources[0].ok, true);
  // Deux sources de même type : chacune garde un nom distinct
  const deux = creerReleveur([{ type: 'bonne' }, { type: 'bonne' }], () => {}, { fabriques });
  assert.deepStrictEqual(deux.etat().sources.map(s => s.nom), ['bonne', 'bonne (2)']);
});
test('Releveur : une source interrogée en http:// avec un secret est signalée, sans que le secret apparaisse', async () => {
  const { creerReleveur } = require('../lib/releveur');
  const fabriques = { x: c => ({ nom: c.nom, relever: async () => [] }) }, lignes = [];
  const r = creerReleveur([
    { type: 'x', nom: 'prtg', url: 'http://prtg.exemple.interne', apiToken: 'jeton-fictif-1234' },
    { type: 'x', nom: 'chiffree', url: 'https://prtg.exemple.interne', apiToken: 'jeton-fictif-1234' },
    { type: 'x', nom: 'locale', url: 'http://127.0.0.1:8080/etat', jeton: 'jeton-fictif-1234' },
    { type: 'x', nom: 'ouverte', url: 'http://supervision.exemple.interne/etat.json' },
    { type: 'x', nom: 'compte', url: 'HTTP://prtg2.exemple.interne', username: 'lecture', passhash: '0000' },
  ], m => lignes.push(m), { fabriques });
  await r.relever();
  const avis = Object.fromEntries(r.etat().sources.map(s => [s.nom, s.avertissement]));
  assert.match(avis.prtg, /non chiffrée/); assert.match(avis.compte, /non chiffrée/);
  assert.deepStrictEqual([avis.chiffree, avis.locale, avis.ouverte], ['', '', ''], 'https, adresse locale ou absence de secret : rien à signaler');
  assert.strictEqual(lignes.filter(l => /non chiffrée/.test(l)).length, 2, 'une ligne au journal par source concernée, une seule fois');
  assert.ok(!lignes.join('\n').includes('jeton-fictif') && !JSON.stringify(r.etat()).includes('jeton-fictif'), 'le secret ne sort ni au journal ni dans l\'état');
});
test('SNMP : le switch dit qui est branché sur chaque port (LLDP) — nom annoncé, port distant, description, famille', async () => {
  const snmp = require('net-snmp'), T = snmp.ObjectType, RO = snmp.MaxAccess['read-only'], NA = snmp.MaxAccess['not-accessible'];
  const agent = snmp.createAgent({ port: 18964, disableAuthorization: true, address: '127.0.0.1' }, () => {});
  try {
    const mib = agent.getMib();
    mib.registerProvider({ name: 'sysName', type: snmp.MibProviderType.Scalar, oid: '1.3.6.1.2.1.1.5', scalarType: T.OctetString, maxAccess: RO });
    mib.setScalarValue('sysName', 'EX4000-TEST');
    mib.registerProvider({ name: 'ifEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.2.2.1', maxAccess: NA, tableIndex: [{ columnName: 'ifIndex' }],
      tableColumns: [{ number: 1, name: 'ifIndex', type: T.Integer, maxAccess: RO }, { number: 3, name: 'ifType', type: T.Integer, maxAccess: RO }, { number: 7, name: 'ifAdminStatus', type: T.Integer, maxAccess: RO }, { number: 8, name: 'ifOperStatus', type: T.Integer, maxAccess: RO }] });
    mib.registerProvider({ name: 'ifXEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.31.1.1.1', maxAccess: NA, tableIndex: [{ columnName: 'ifXIndex' }],
      tableColumns: [{ number: 99, name: 'ifXIndex', type: T.Integer, maxAccess: RO }, { number: 1, name: 'ifName', type: T.OctetString, maxAccess: RO }, { number: 6, name: 'ifHCInOctets', type: T.Counter64, maxAccess: RO }, { number: 10, name: 'ifHCOutOctets', type: T.Counter64, maxAccess: RO }, { number: 15, name: 'ifHighSpeed', type: T.Gauge, maxAccess: RO }] });
    // Table des ports locaux de LLDP : son numéro de port n'est pas l'index d'interface ; le nom du port est dans la description ou dans l'identifiant
    mib.registerProvider({ name: 'lldpLocPortEntry', type: snmp.MibProviderType.Table, oid: '1.0.8802.1.1.2.1.3.7.1', maxAccess: NA, tableIndex: [{ columnName: 'lldpLocPortNum' }],
      tableColumns: [{ number: 1, name: 'lldpLocPortNum', type: T.Integer, maxAccess: RO }, { number: 3, name: 'lldpLocPortId', type: T.OctetString, maxAccess: RO }, { number: 4, name: 'lldpLocPortDesc', type: T.OctetString, maxAccess: RO }] });
    // Table des voisins : indexée par (horodatage, port local, rang)
    mib.registerProvider({ name: 'lldpRemEntry', type: snmp.MibProviderType.Table, oid: '1.0.8802.1.1.2.1.4.1.1', maxAccess: NA, tableIndex: [{ columnName: 'lldpRemTimeMark' }, { columnName: 'lldpRemLocalPortNum' }, { columnName: 'lldpRemIndex' }],
      tableColumns: [{ number: 1, name: 'lldpRemTimeMark', type: T.Integer, maxAccess: RO }, { number: 2, name: 'lldpRemLocalPortNum', type: T.Integer, maxAccess: RO }, { number: 3, name: 'lldpRemIndex', type: T.Integer, maxAccess: RO },
        { number: 7, name: 'lldpRemPortId', type: T.OctetString, maxAccess: RO }, { number: 9, name: 'lldpRemSysName', type: T.OctetString, maxAccess: RO }, { number: 10, name: 'lldpRemSysDesc', type: T.OctetString, maxAccess: RO }, { number: 12, name: 'lldpRemSysCapEnabled', type: T.OctetString, maxAccess: RO }] });
    const c64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
    for (const [i, name] of [[501, 'ge-0/0/0'], [503, 'ge-0/0/1'], [504, 'xe-0/1/2'], [505, 'ge-0/0/2'], [506, 'ge-0/0/3']]) { mib.addTableRow('ifEntry', [i, 6, 1, 1]); mib.addTableRow('ifXEntry', [i, name, c64(0), c64(0), 1000]); }
    mib.addTableRow('lldpLocPortEntry', [21, '521', 'ge-0/0/0']);        // nom dans la description
    mib.addTableRow('lldpLocPortEntry', [22, 'ge-0/0/1', '']);           // nom dans l'identifiant
    mib.addTableRow('lldpLocPortEntry', [23, '504', 'Montée vers la distribution']);   // l'identifiant est l'index d'interface
    // Capacités actives : un octet, bit de poids fort en premier (autre, répéteur, pont, borne Wi-Fi, routeur, téléphone, câble, poste)
    mib.addTableRow('lldpRemEntry', [0, 21, 1, Buffer.from('port 1'), 'TEL-ACCUEIL-01', 'Téléphone IP de démonstration', Buffer.from([0x24])]);   // téléphone avec pont intégré
    mib.addTableRow('lldpRemEntry', [0, 22, 1, Buffer.from('eth0'), 'AP-HALL-02', 'Borne Wi-Fi de démonstration', Buffer.from([0x30])]);
    mib.addTableRow('lldpRemEntry', [0, 23, 1, Buffer.from('xe-0/1/0'), 'SW-DIST-01', 'Switch de distribution', Buffer.from([0x28])]);            // pont et routeur : un switch
    mib.addTableRow('lldpRemEntry', [0, 505, 1, Buffer.from([0x02, 0x00, 0x00, 0x00, 0x0a, 0xff]), 'IMP-RH-01', '', Buffer.from([0x01])]);            // aucun port local décrit : le numéro est l'index d'interface
    const src = require('../sources/snmp')({ type: 'snmp', version: '2c', community: 'public', port: 18964, timeoutMs: 1500, devices: [{ ip: '127.0.0.1' }] });
    const [d] = await src.relever();
    assert.strictEqual(d.state, 'up', d.message);
    const v = Object.fromEntries(d.ports.map(p => [p.name, p.voisin]));
    assert.deepStrictEqual(v['ge-0/0/0'], { nom: 'TEL-ACCUEIL-01', port: 'port 1', description: 'Téléphone IP de démonstration', famille: 'phone' });
    assert.deepStrictEqual(v['ge-0/0/1'], { nom: 'AP-HALL-02', port: 'eth0', description: 'Borne Wi-Fi de démonstration', famille: 'ap' });
    assert.deepStrictEqual(v['xe-0/1/2'], { nom: 'SW-DIST-01', port: 'xe-0/1/0', description: 'Switch de distribution', famille: 'switch' });
    assert.deepStrictEqual(v['ge-0/0/2'], { nom: 'IMP-RH-01', port: '02:00:00:00:0a:ff', description: '', famille: 'poste' }, 'un identifiant de port binaire est rendu comme une adresse');
    assert.strictEqual(v['ge-0/0/3'], null, 'un port sans voisin annoncé');
    // Lecture coupée par le réglage : aucun voisin, le reste du relevé inchangé
    const sans = require('../sources/snmp')({ type: 'snmp', version: '2c', community: 'public', port: 18964, timeoutMs: 1500, lldp: false, devices: [{ ip: '127.0.0.1' }] });
    assert.ok((await sans.relever())[0].ports.every(p => p.voisin === null));
  } finally { agent.close(); }
});
/* --- Agents hostiles ou défaillants : audit du 30 novembre 2026 (P01, P05) --- */
/* Un datagramme qui ne se décode pas faisait émettre « error » par la bibliothèque SNMP ; sans écouteur, Node arrêtait tout le processus,
   donc tout le serveur NetCarto. Cet essai tourne dans le processus des tests : s'il retombait, la suite entière s'arrêterait ici. */
test('SNMP : une réponse illisible (texte, message tronqué, datagramme vide) met ce seul équipement en erreur, sans arrêter le processus', async () => {
  const dgram = require('dgram'), snmpSource = require('../sources/snmp');
  for (const [cas, reponse] of [['texte', Buffer.from('ceci n\'est pas du SNMP')], ['message tronqué', Buffer.from([0x30, 0x03, 0x02, 0x01, 0x01])], ['datagramme vide', Buffer.alloc(0)]]) {
    const faux = dgram.createSocket('udp4');
    faux.on('message', (m, de) => faux.send(reponse, de.port, de.address));
    await new Promise(ok => faux.bind(0, '127.0.0.1', ok));
    try {
      const src = snmpSource({ type: 'snmp', community: 'essai', timeoutMs: 400, devices: [{ ip: '127.0.0.1', port: faux.address().port, hostname: 'SW-BAVARD' }] });
      const t0 = Date.now(), [d] = await src.relever();
      assert.notStrictEqual(d.state, 'up', `${cas} : l'équipement ne peut pas être dit joignable`);
      assert.deepStrictEqual(d.ports, [], `${cas} : aucun port inventé`);
      assert.match(d.message, /illisible|Aucune réponse/, `${cas} : le message dit ce qui se passe (${d.message})`);
      assert.ok(Date.now() - t0 < 5000, `${cas} : le relevé de cet équipement s'arrête vite`);
    } finally { faux.close(); }
  }
});
test('SNMP : un agent qui répond « objet inconnu » au lieu de finir la table n\'entraîne pas un parcours sans fin', async () => {
  const snmp = require('net-snmp'), T = snmp.ObjectType, RO = snmp.MaxAccess['read-only'];
  // Cet agent ne connaît que son nom : toute table demandée reçoit « noSuchObject », sans marque de fin
  const agent = snmp.createAgent({ port: 18966, disableAuthorization: true, address: '127.0.0.1' }, () => {});
  try {
    const mib = agent.getMib();
    mib.registerProvider({ name: 'sysName', type: snmp.MibProviderType.Scalar, oid: '1.3.6.1.2.1.1.5', scalarType: T.OctetString, maxAccess: RO });
    mib.setScalarValue('sysName', 'SW-MUET');
    const src = require('../sources/snmp')({ type: 'snmp', community: 'public', port: 18966, timeoutMs: 500, devices: [{ ip: '127.0.0.1' }] });
    const fini = await Promise.race([src.relever().then(r => r), new Promise(ok => setTimeout(() => ok(null), 6000))]);
    assert.ok(fini, 'le relevé se termine (il tournait sans fin)');
    assert.deepStrictEqual([fini[0].hostname, fini[0].ports.length], ['SW-MUET', 0]);
  } finally { agent.close(); }
});
test('SNMP : une table démesurée est coupée, au lieu de remplir la mémoire', () => {
  const { LIGNES_MAX, suite } = require('../sources/snmp');
  assert.ok(LIGNES_MAX >= 10000 && LIGNES_MAX <= 100000, 'plafond assez haut pour un châssis, assez bas pour la mémoire');
  const base = '1.3.6.1.2.1.31.1.1.1.1', out = new Map(), etat = { dernier: '' };
  const vb = (i, type = 4) => ({ oid: `${base}.${i}`, type, value: 'x' });
  assert.strictEqual(suite(base, out, etat, [vb(1), vb(2)]), false, 'des lignes qui avancent : on continue');
  assert.strictEqual(suite(base, out, etat, [vb(2)]), true, 'un identifiant qui n\'avance pas : on s\'arrête');
  assert.strictEqual(suite(base, out, etat, [vb(3, 128)]), true, 'une variable en erreur (noSuchObject) : on s\'arrête');
  assert.deepStrictEqual([...out.keys()], ['1', '2']);
  const plein = new Map(Array.from({ length: LIGNES_MAX }, (_, i) => [String(i), 0]));
  assert.strictEqual(suite(base, plein, { dernier: '' }, [vb(LIGNES_MAX + 1)]), true, 'plafond atteint : on s\'arrête');
});

test('Contrat : le voisin annoncé d\'un port a une forme fermée ; à la fusion, la première source qui le connaît fait foi', () => {
  const [d] = fusionner([
    [{ ip: '10.0.0.1', ports: [{ name: 'Gi1/0/1', status: 'up' }, { name: 'Gi1/0/2', voisin: { nom: 'TEL-01', port: 'p1', description: 'x'.repeat(400), famille: 'phone', autre: 1 } }, { name: 'Gi1/0/3', voisin: 'un texte' }, { name: 'Gi1/0/4', voisin: { nom: 12, famille: '<img>' } }] }],
    [{ ip: '10.0.0.1', ports: [{ name: 'GigabitEthernet1/0/1', voisin: { nom: 'AP-01', famille: 'ap' } }, { name: 'Gi1/0/2', voisin: { nom: 'AUTRE', famille: 'ap' } }] }],
  ], ['prtg', 'snmp']);
  const v = Object.fromEntries(d.ports.map(p => [p.name, p.voisin]));
  assert.deepStrictEqual(v['Gi1/0/1'], { nom: 'AP-01', port: '', description: '', famille: 'ap' }, 'la seconde source complète ce que la première ignore');
  assert.deepStrictEqual([v['Gi1/0/2'].nom, v['Gi1/0/2'].famille, v['Gi1/0/2'].description.length, Object.keys(v['Gi1/0/2']).sort().join()], ['TEL-01', 'phone', 160, 'description,famille,nom,port']);
  assert.strictEqual(v['Gi1/0/3'], null); assert.strictEqual(v['Gi1/0/4'], null, 'ni nom ni description : pas de voisin');
});
test('SNMP : sur un switch Juniper, seuls les ports physiques sont remontés ; les erreurs de trame donnent l\'état « error »', async () => {
  const snmp = require('net-snmp'), T = snmp.ObjectType, RO = snmp.MaxAccess['read-only'];
  const agent = snmp.createAgent({ port: 18962, disableAuthorization: true, address: '127.0.0.1' }, () => {});
  try {
    const mib = agent.getMib();
    mib.registerProvider({ name: 'sysName', type: snmp.MibProviderType.Scalar, oid: '1.3.6.1.2.1.1.5', scalarType: T.OctetString, maxAccess: RO });
    mib.setScalarValue('sysName', 'EX3400-TEST');
    mib.registerProvider({ name: 'ifEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.2.2.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifIndex' }],
      tableColumns: [{ number: 1, name: 'ifIndex', type: T.Integer, maxAccess: RO }, { number: 3, name: 'ifType', type: T.Integer, maxAccess: RO }, { number: 7, name: 'ifAdminStatus', type: T.Integer, maxAccess: RO }, { number: 8, name: 'ifOperStatus', type: T.Integer, maxAccess: RO },
        { number: 14, name: 'ifInErrors', type: T.Counter, maxAccess: RO }, { number: 20, name: 'ifOutErrors', type: T.Counter, maxAccess: RO }] });
    mib.registerProvider({ name: 'ifXEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.31.1.1.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifXIndex' }],
      tableColumns: [{ number: 99, name: 'ifXIndex', type: T.Integer, maxAccess: RO }, { number: 1, name: 'ifName', type: T.OctetString, maxAccess: RO }, { number: 6, name: 'ifHCInOctets', type: T.Counter64, maxAccess: RO }, { number: 10, name: 'ifHCOutOctets', type: T.Counter64, maxAccess: RO }, { number: 15, name: 'ifHighSpeed', type: T.Gauge, maxAccess: RO }] });
    const c64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
    // Ce que Junos expose : ports physiques (type 6), unités logiques, bouclage, agrégat, interfaces internes
    const rows = [[501, 'ge-0/0/0', 6, 1, 1, 1000], [502, 'ge-0/0/0.0', 53, 1, 1, 1000], [503, 'ge-0/0/1', 6, 1, 2, 1000], [504, 'xe-0/2/0', 6, 1, 1, 10000], [6, 'lo0', 24, 1, 1, 0], [7, 'ae0', 161, 1, 1, 20000], [8, 'pfe-0/0/0', 1, 1, 1, 800], [9, 'irb', 53, 1, 1, 0], [505, 'ge-0/0/2', 6, 2, 2, 1000]];
    for (const [i, name, type, admin, oper, speed] of rows) { mib.addTableRow('ifEntry', [i, type, admin, oper, 4, 0]); mib.addTableRow('ifXEntry', [i, name, c64(0), c64(0), speed]); }
    const src = require('../sources/snmp')({ type: 'snmp', version: '2c', community: 'public', port: 18962, timeoutMs: 1500, devices: [{ ip: '127.0.0.1' }] });
    const [d] = await src.relever();
    assert.strictEqual(d.state, 'up', d.message);
    assert.deepStrictEqual(d.ports.map(p => [p.name, p.status, p.speedMbps]), [['ge-0/0/0', 'up', 1000], ['ge-0/0/1', 'down', 1000], ['ge-0/0/2', 'disabled', 1000], ['xe-0/2/0', 'up', 10000]]);
    assert.ok(d.ports.every(p => p.errors === null), 'premier relevé : pas encore de variation mesurée');
    // Quelques erreurs isolées ne changent rien ; une série d'erreurs depuis le relevé précédent signale le port
    mib.setTableSingleCell('ifEntry', 14, [501], 4 + 3); mib.setTableSingleCell('ifEntry', 14, [504], 4 + 250);
    const [d2] = await src.relever();
    assert.deepStrictEqual(d2.ports.map(p => [p.name, p.status, p.errors]), [['ge-0/0/0', 'up', 3], ['ge-0/0/1', 'down', 0], ['ge-0/0/2', 'disabled', 0], ['xe-0/2/0', 'error', 250]]);
    // Les erreurs cessent : le port revient à son état normal
    const [d3] = await src.relever();
    assert.deepStrictEqual([d3.ports[3].status, d3.ports[3].errors], ['up', 0]);
  } finally { agent.close(); }
});
test('SNMP : adresses MAC apprises par port, à partir de la table de commutation', () => {
  const { macsParPort } = require('../sources/snmp');
  // Table Q-BRIDGE : indice « vlan.o1.o2.o3.o4.o5.o6 » → port du pont ; table de correspondance port du pont → interface
  const fdb = new Map([['10.0.17.34.51.68.85', 3], ['10.0.17.34.51.68.86', 3], ['20.170.187.204.221.238.255', 7], ['10.2.0.0.0.0.1', 99], ['10.2.0.0.0.0.2', 0]]);
  const r = macsParPort(fdb, new Map([['3', 501], ['7', 504]]));
  assert.deepStrictEqual(r.get('501'), ['00:11:22:33:44:55', '00:11:22:33:44:56']); assert.deepStrictEqual(r.get('504'), ['aa:bb:cc:dd:ee:ff']);
  assert.strictEqual(r.size, 2, 'port de pont inconnu ou nul : ignoré');
  // La même adresse apprise dans plusieurs VLAN (constaté sur RouterOS) n'est comptée qu'une fois
  const multi = macsParPort(new Map([['0.82.84.0.18.52.88', 2], ['1.82.84.0.18.52.88', 2], ['20.82.84.0.18.52.88', 2], ['20.82.84.0.18.52.89', 2]]), new Map([['2', 3]]));
  assert.deepStrictEqual([multi.get('3'), multi.total.get('3')], [['52:54:00:12:34:58', '52:54:00:12:34:59'], 2]);
  // Table BRIDGE (sans VLAN dans l'indice) : six octets seulement
  assert.deepStrictEqual(macsParPort(new Map([['0.17.34.51.68.85', 3]]), new Map([['3', 501]])).get('501'), ['00:11:22:33:44:55']);
  // Un port qui voit beaucoup d'adresses est un lien vers un autre switch : on garde le nombre, pas la liste
  const tronc = new Map(Array.from({ length: 40 }, (_, i) => [`10.0.0.0.0.1.${i}`, 9]));
  const t = macsParPort(tronc, new Map([['9', 600]]));
  assert.strictEqual(t.get('600').length, 8); assert.strictEqual(t.total.get('600'), 40);
});
test('Source JSON : n\'importe quel outil de supervision peut publier son état au format du contrat', async () => {
  const json = require('../sources/json');
  let vu = null;
  const srv = http.createServer((req, res) => {
    vu = req.headers.authorization;
    if (req.url === '/etat') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ version: 1, devices: [{ ip: '10.0.0.9', hostname: 'SW-ZBX', state: 'warning', message: 'Température', ports: [{ name: 'ge-0/0/1', status: 'up' }] }] })); }
    if (req.url === '/liste') { res.writeHead(200); return res.end(JSON.stringify([{ ip: '10.0.0.9', state: 'up' }])); }
    res.writeHead(200); res.end(JSON.stringify({ autre: 'chose' }));
  });
  await new Promise(ok => srv.listen(18903, '127.0.0.1', ok));
  try {
    process.env.NETCARTO_TEST_JETON = 'jeton-de-test';
    const s = json({ type: 'json', nom: 'zabbix', url: 'http://127.0.0.1:18903/etat', jeton: 'env:NETCARTO_TEST_JETON' });
    const d = await s.relever();
    assert.strictEqual(s.nom, 'zabbix'); assert.strictEqual(vu, 'Bearer jeton-de-test');
    assert.deepStrictEqual([d.length, d[0].hostname, d[0].state, d[0].ports[0].name], [1, 'SW-ZBX', 'warning', 'ge-0/0/1']);
    assert.strictEqual((await json({ type: 'json', url: 'http://127.0.0.1:18903/liste' }).relever()).length, 1, 'une simple liste d\'équipements est acceptée');
    await assert.rejects(json({ type: 'json', url: 'http://127.0.0.1:18903/autre' }).relever(), /format/);
    assert.throws(() => json({ type: 'json', url: 'ftp://exemple.invalid' }), /http/);
  } finally { srv.close(); delete process.env.NETCARTO_TEST_JETON; }
});
/* --- Simulateur Zabbix : répond à l'API JSON-RPC avec de vraies réponses enregistrées sur un Zabbix 7.0 --- */
function fauxZabbix(port, modifs = {}) {
  const lire = f => JSON.parse(JSON.stringify(require(`./zabbix/${f}.json`).result)), appels = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      const q = JSON.parse(b), rep = r => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: q.id, ...r })); };
      appels.push({ methode: q.method, params: q.params, type: req.headers['content-type'] });
      if (req.headers.authorization !== 'Bearer jeton-de-test') return rep({ error: { code: -32602, message: 'Invalid params.', data: 'Not authorized.' } });
      if (q.method === 'hostgroup.get') return rep({ result: (q.params.filter?.name || []).includes('Essai NetCarto') ? [{ groupid: '22', name: 'Essai NetCarto' }] : [] });
      if (q.method === 'host.get') { const h = lire('host.get'); (modifs.hote || (() => {}))(h[0]); for (const x of modifs.autres || []) h.push({ ...JSON.parse(JSON.stringify(h[0])), ...x }); return rep({ result: h }); }
      // Les valeurs enregistrées datent du jour de la capture : elles sont ramenées à l'instant présent (la plus récente il y a 30 s),
      // ou vieillies de « modifs.age » secondes pour simuler un proxy Zabbix arrêté
      if (q.method === 'item.get') { const items = lire('item.get'), recent = Math.max(...items.map(i => +i.lastclock || 0)), decalage = Math.floor(Date.now() / 1000) - 30 - (modifs.age || 0) - recent; for (const i of items) if (+i.lastclock) i.lastclock = String(+i.lastclock + decalage); return rep({ result: items }); }
      if (q.method === 'problem.get') return rep({ result: modifs.sansProbleme ? [] : [...lire('problem.get').filter(p => p.r_eventid === '0'), ...(modifs.problemes || [])] });
      // Comme le vrai Zabbix : problem.get ne dit pas l'hôte ; c'est trigger.get qui relie un déclencheur à son hôte
      if (q.method === 'trigger.get') { if (modifs.sansDeclencheurs) return rep({ error: { code: -32500, message: 'Application error.', data: 'No permissions to referred object or it does not exist!' } }); const de = { 25250: '10683', ...(modifs.declencheurs || {}) }; return rep({ result: (q.params.triggerids || []).filter(t => de[t]).map(t => ({ triggerid: String(t), hosts: [{ hostid: de[t] }] })) }); }
      rep({ error: { code: -32601, message: 'Method not found.', data: q.method } });
    });
  });
  return new Promise(ok => srv.listen(port, '127.0.0.1', () => ok({ srv, appels })));
}
test('Zabbix : état des hôtes, problèmes en cours et ports, à partir de vraies réponses de l\'API', async () => {
  const zabbix = require('../sources/zabbix');
  const { srv, appels } = await fauxZabbix(18904);
  try {
    const src = zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18904', apiToken: 'jeton-de-test' });
    const devs = await src.relever();
    assert.strictEqual(src.nom, 'zabbix'); assert.strictEqual(devs.length, 1);
    const [d] = devs;
    // Un problème en cours (gravité moyenne) : l'hôte répond, mais il est signalé « dégradé », avec le libellé du problème
    assert.deepStrictEqual([d.ip, d.hostname, d.state, d.message], ['127.0.0.1', 'SW-REEL-01', 'warning', 'Essai NetCarto : interface ifb0 opérationnellement coupée']);
    assert.deepStrictEqual(d.ports.map(p => [p.name, p.status]), [['eth0', 'up'], ['ifb0', 'down'], ['ifb1', 'down']]);
    const eth = d.ports[0];
    assert.ok(eth.inMbps > 0 && eth.outMbps >= 0, `débits de eth0 : ${eth.inMbps} / ${eth.outMbps} Mb/s`);
    assert.strictEqual(eth.speedMbps, null, 'un débit nominal de 0 n\'est pas une information');
    // Les appels : tous en JSON-RPC, et la recherche des éléments vise les interfaces
    assert.deepStrictEqual(appels.map(a => a.methode).sort(), ['host.get', 'item.get', 'problem.get', 'trigger.get']);
    assert.ok(appels.every(a => /json/.test(a.type)));
    // Limiter à des groupes d'hôtes : leurs identifiants sont cherchés d'abord
    appels.length = 0;
    await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18904/', apiToken: 'jeton-de-test', groupes: ['Essai NetCarto'] }).relever();
    assert.deepStrictEqual([appels[0].methode, appels[1].methode, appels[1].params.groupids], ['hostgroup.get', 'host.get', ['22']]);
    await assert.rejects(zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18904', apiToken: 'jeton-de-test', groupes: ['Inconnu'] }).relever(), /groupe.*Inconnu/i);
    // Jeton refusé : message clair, sans le jeton
    await assert.rejects(zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18904', apiToken: 'mauvais-jeton' }).relever(), e => /Zabbix.*Not authorized/.test(e.message) && !/mauvais-jeton/.test(e.message));
    assert.throws(() => zabbix({ type: 'zabbix', url: 'zabbix.exemple.interne', apiToken: 'x' }), /http/);
  } finally { srv.close(); }
});
test('Zabbix : hôte injoignable, hôte sans problème, hôte en maintenance', async () => {
  const zabbix = require('../sources/zabbix');
  const cas = async (port, modifs) => { const { srv } = await fauxZabbix(port, modifs); try { return (await zabbix({ type: 'zabbix', url: `http://127.0.0.1:${port}`, apiToken: 'jeton-de-test' }).relever())[0]; } finally { srv.close(); } };
  // L'interface SNMP de l'hôte ne répond plus à Zabbix : injoignable, avec l'erreur que donne Zabbix
  const hs = await cas(18905, { hote: h => Object.assign(h.interfaces[0], { available: '2', error: 'Timeout while connecting to "127.0.0.1:1161".' }) });
  assert.deepStrictEqual([hs.state, hs.message], ['down', 'Timeout while connecting to "127.0.0.1:1161".']);
  const ok = await cas(18906, { sansProbleme: true });
  assert.deepStrictEqual([ok.state, ok.message], ['up', '']);
  const maint = await cas(18907, { sansProbleme: true, hote: h => { h.maintenance_status = '1'; } });
  assert.deepStrictEqual([maint.state, maint.message], ['up', 'En maintenance dans Zabbix']);
  // Aucune interface n'a encore été interrogée : on ne sait pas
  const inconnu = await cas(18908, { sansProbleme: true, hote: h => { h.interfaces[0].available = '0'; } });
  assert.strictEqual(inconnu.state, 'unknown');
});
/* Audit du 30 novembre 2026 (P06) : avec un seul hôte, tout problème lui était attribué par défaut ; dès deux hôtes, plus aucun ne l'était,
   parce que problem.get ne dit pas à quel hôte appartient un problème. L'essai réel n'avait qu'un hôte. */
test('Zabbix : avec plusieurs hôtes, chaque problème va à son hôte, et à lui seul', async () => {
  const zabbix = require('../sources/zabbix');
  const autres = [{ hostid: '10700', host: 'SW-AUTRE-02', name: 'SW-AUTRE-02' }, { hostid: '10701', host: 'SW-SAIN-03', name: 'SW-SAIN-03' }];
  const problemes = [{ eventid: '41', objectid: '25300', r_eventid: '0', name: 'Température élevée', severity: '4' }, { eventid: '42', objectid: '25301', r_eventid: '0', name: 'Ventilateur arrêté', severity: '2' }];
  const { srv, appels } = await fauxZabbix(18909, { autres, problemes, declencheurs: { 25300: '10700', 25301: '10700' } });
  try {
    const devs = await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18909', apiToken: 'jeton-de-test' }).relever();
    assert.deepStrictEqual(devs.map(d => [d.hostname, d.state, d.message]), [
      ['SW-REEL-01', 'warning', 'Essai NetCarto : interface ifb0 opérationnellement coupée'],
      ['SW-AUTRE-02', 'warning', 'Température élevée (+ 1 autre)'],
      ['SW-SAIN-03', 'up', '']]);
    // Une seule demande pour tous les déclencheurs, et seulement ceux des problèmes en cours
    const t = appels.filter(a => a.methode === 'trigger.get');
    assert.strictEqual(t.length, 1); assert.deepStrictEqual([...t[0].params.triggerids].sort(), ['25250', '25300', '25301']);
  } finally { srv.close(); }
  // Sans problème en cours, aucune demande supplémentaire
  const calme = await fauxZabbix(18910, { autres, sansProbleme: true });
  try {
    await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18910', apiToken: 'jeton-de-test' }).relever();
    assert.ok(!calme.appels.some(a => a.methode === 'trigger.get'));
  } finally { calme.srv.close(); }
  // Si Zabbix refuse de dire à qui appartiennent les problèmes, la source le dit au lieu d'afficher un état rassurant
  const muet = await fauxZabbix(18911, { autres, sansDeclencheurs: true });
  try { await assert.rejects(zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18911', apiToken: 'jeton-de-test' }).relever(), /trigger\.get/); } finally { muet.srv.close(); }
});
test('Fusion : une réponse mal formée d\'une source est ignorée, elle ne fait pas tomber toute la supervision', () => {
  const bon = { ip: '10.0.0.1', hostname: 'SW', state: 'up', ports: [{ name: 'Gi1/0/1', status: 'up' }] };
  const r = fusionner([[null, 'texte', 42, { ip: '10.0.0.2', ports: 'abc' }, { ip: '10.0.0.3', ports: [null, 'x', { name: 'Gi1/0/1', status: 'up', errors: '<img>', macs: 'pas une liste' }] }, bon], 'pas une liste', null], ['a', 'b', 'c']);
  assert.deepStrictEqual(r.map(d => [d.ip, d.ports.length]), [['10.0.0.2', 0], ['10.0.0.3', 1], ['10.0.0.1', 1]]);
  assert.deepStrictEqual([r[1].ports[0].errors, r[1].ports[0].macs], [null, []], 'une valeur du mauvais type devient une valeur absente');
});
test('Source HTTP : une réponse démesurée est coupée, au lieu de remplir la mémoire', async () => {
  const { getJson } = require('../lib/http');
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); const bloc = 'x'.repeat(1024 * 1024); let n = 0; const envoi = () => { if (n++ > 64 || res.destroyed) return res.end(); res.write(bloc, envoi); }; envoi(); });
  await new Promise(ok => srv.listen(18909, '127.0.0.1', ok));
  try { await assert.rejects(getJson('http://127.0.0.1:18909/', { timeoutMs: 5000 }), /trop volumineuse/); } finally { srv.close(); }
});
test('Fusion : « inactif » et « désactivé » ne se contredisent pas, la valeur la plus précise est gardée', () => {
  // Zabbix ne connaît que l'état opérationnel (port inactif) ; le SNMP sait que le port est désactivé par l'administrateur
  const z = [{ ip: '10.0.0.1', state: 'up', ports: [{ name: 'ge-0/0/1', status: 'down' }, { name: 'ge-0/0/2', status: 'down' }] }];
  const s = [{ ip: '10.0.0.1', state: 'up', ports: [{ name: 'ge-0/0/1', status: 'disabled' }, { name: 'ge-0/0/2', status: 'up' }] }];
  const [d] = fusionner([z, s], ['zabbix', 'snmp']);
  assert.deepStrictEqual(d.ports.map(p => p.status), ['disabled', 'down']);
  assert.deepStrictEqual(d.ecarts, ['ge-0/0/2 : zabbix dit « down », snmp dit « up »']);
  const [e] = fusionner([s, z], ['snmp', 'zabbix']);
  assert.deepStrictEqual([e.ports[0].status, e.ecarts.length], ['disabled', 1]);
  // De même pour l'équipement : « joignable » (il répond au SNMP) et « dégradé » (Zabbix lui connaît un problème) vont ensemble.
  // Le problème est gardé avec son message, dans un ordre comme dans l'autre. Seul « injoignable » contredit les deux.
  const up = [{ ip: '10.0.0.5', state: 'up' }], pb = [{ ip: '10.0.0.5', state: 'warning', message: 'Ventilateur en défaut' }], hs = [{ ip: '10.0.0.5', state: 'down', message: 'Aucune réponse' }];
  for (const ordre of [[up, pb], [pb, up]]) { const [x] = fusionner(ordre, ['a', 'b']); assert.deepStrictEqual([x.state, x.message, x.ecarts], ['warning', 'Ventilateur en défaut', []]); }
  const [y] = fusionner([pb, hs], ['zabbix', 'snmp']);
  assert.deepStrictEqual([y.state, y.ecarts], ['warning', ['état : zabbix dit « warning », snmp dit « down »']]);
});
test('Noms d\'interface : le relais et l\'interface de NetCarto les ramènent à la même forme', () => {
  const { nomInterface } = require('../lib/contrat');
  for (const [nom, attendu] of require('./noms-interfaces.json').cas) assert.strictEqual(nomInterface(nom), attendu, nom);
});
/* Agent SNMP simulé minimal : un nom et trois ports */
function agentSimple(port, nom) {
  const snmp = require('net-snmp'), T = snmp.ObjectType, RO = snmp.MaxAccess['read-only'];
  const agent = snmp.createAgent({ port, disableAuthorization: true, address: '127.0.0.1' }, () => {}), mib = agent.getMib();
  mib.registerProvider({ name: 'sysName', type: snmp.MibProviderType.Scalar, oid: '1.3.6.1.2.1.1.5', scalarType: T.OctetString, maxAccess: RO }); mib.setScalarValue('sysName', nom);
  mib.registerProvider({ name: 'ifEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.2.2.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifIndex' }],
    tableColumns: [{ number: 1, name: 'ifIndex', type: T.Integer, maxAccess: RO }, { number: 7, name: 'ifAdminStatus', type: T.Integer, maxAccess: RO }, { number: 8, name: 'ifOperStatus', type: T.Integer, maxAccess: RO }] });
  mib.registerProvider({ name: 'ifXEntry', type: snmp.MibProviderType.Table, oid: '1.3.6.1.2.1.31.1.1.1', maxAccess: snmp.MaxAccess['not-accessible'], tableIndex: [{ columnName: 'ifXIndex' }],
    tableColumns: [{ number: 99, name: 'ifXIndex', type: T.Integer, maxAccess: RO }, { number: 1, name: 'ifName', type: T.OctetString, maxAccess: RO }, { number: 6, name: 'ifHCInOctets', type: T.Counter64, maxAccess: RO }, { number: 10, name: 'ifHCOutOctets', type: T.Counter64, maxAccess: RO }, { number: 15, name: 'ifHighSpeed', type: T.Gauge, maxAccess: RO }] });
  const c64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
  for (const i of [1, 2, 3]) { mib.addTableRow('ifEntry', [i, 1, 1]); mib.addTableRow('ifXEntry', [i, 'Gi1/0/' + i, c64(1000), c64(500), 1000]); }
  return agent;
}
/* Liaison lente vers un agent : chaque demande et chaque réponse attendent « retard » millisecondes. Renvoie { port, fermer, coupe }. */
async function liaisonLente(portAgent, retard) {
  const dgram = require('dgram'), devant = dgram.createSocket('udp4'), derriere = dgram.createSocket('udp4'), etat = { coupe: false };
  let client = null;
  // Un envoi retardé peut arriver après la fermeture de la liaison : il est alors abandonné, sans erreur
  const envoyer = (prise, ...args) => { if (!etat.fermee) { try { prise.send(...args, () => {}); } catch { /* liaison fermée entre-temps */ } } };
  devant.on('message', (m, de) => { client = de; if (!etat.coupe) setTimeout(() => envoyer(derriere, m, portAgent, '127.0.0.1'), retard); });
  derriere.on('message', m => { if (client && !etat.coupe) envoyer(devant, m, client.port, client.address); });
  await new Promise(ok => devant.bind(0, '127.0.0.1', ok)); await new Promise(ok => derriere.bind(0, '127.0.0.1', ok));
  return { port: devant.address().port, etat, fermer() { etat.fermee = true; devant.close(); derriere.close(); } };
}
test('SNMP : un relevé sans réponse ne suffit pas à déclarer un switch en panne ; deux de suite, oui ; dès qu\'il répond, le compte repart', async () => {
  // Audit d'exploitation (S01) : 3 % de paquets perdus suffisaient à faire clignoter des alertes « Injoignable » sur des switchs sains
  const agent = agentSimple(18971, 'SW-STABLE'), liaison = await liaisonLente(18971, 0);
  try {
    const src = require('../sources/snmp')({ type: 'snmp', community: 'public', timeoutMs: 250, devices: [{ ip: '127.0.0.1', port: liaison.port, hostname: 'SW-STABLE' }] });
    const etat = async () => { const [d] = await src.relever(); return [d.state, d.ports.length]; };
    assert.deepStrictEqual(await etat(), ['up', 3]);
    liaison.etat.coupe = true;
    const [d1] = await src.relever();
    assert.deepStrictEqual([d1.state, d1.ports.length], ['unknown', 0]); assert.match(d1.message, /pas de réponse à ce relevé/i);
    liaison.etat.coupe = false;
    assert.deepStrictEqual(await etat(), ['up', 3], 'un paquet perdu, puis tout va bien : jamais « en panne »');
    liaison.etat.coupe = true;
    assert.strictEqual((await etat())[0], 'unknown');
    const [d2] = await src.relever();
    assert.strictEqual(d2.state, 'down'); assert.match(d2.message, /Aucune réponse SNMP/);
    assert.strictEqual((await etat())[0], 'down', 'et il le reste tant qu\'il se tait');
    // Réglage : echecsAvantPanne = 1 redonne l'ancien comportement à qui le veut
    const strict = require('../sources/snmp')({ type: 'snmp', community: 'public', timeoutMs: 250, echecsAvantPanne: 1, devices: [{ ip: '127.0.0.1', port: liaison.port }] });
    assert.strictEqual((await strict.relever())[0].state, 'down');
  } finally { liaison.fermer(); agent.close(); }
});
test('SNMP : un switch trop lent est abandonné seul, dans son budget de temps ; les autres sont relevés et la source ne tombe pas', async () => {
  // Audit (P07, S03) : un seul switch lent sur 200 faisait dépasser le délai de la source ; les 199 autres disparaissaient
  const agent = agentSimple(18972, 'SW-LENT'), sain = agentSimple(18973, 'SW-SAIN'), liaison = await liaisonLente(18972, 350);
  try {
    const src = require('../sources/snmp')({ type: 'snmp', community: 'public', timeoutMs: 2000, budgetEquipementMs: 1500, devices: [{ ip: '127.0.0.1', port: liaison.port, hostname: 'SW-LENT' }, { ip: '127.0.0.1', port: 18973, hostname: 'SW-SAIN' }] });
    const t0 = Date.now(), [lent, bon] = await src.relever(), duree = Date.now() - t0;
    assert.deepStrictEqual([bon.state, bon.ports.length], ['up', 3], 'le switch sain est relevé');
    assert.strictEqual(lent.state, 'unknown', 'il répond : il n\'est pas « en panne », son état est inconnu'); assert.match(lent.message, /trop lent/i); assert.deepStrictEqual(lent.ports, []);
    assert.ok(duree >= 1400 && duree < 3000, `relevé rendu dans le budget (${duree} ms)`);
    // Les demandes en cours vers le switch lent sont annulées : rien ne continue de tourner derrière
    await new Promise(r => setTimeout(r, 900));
    const [lent2] = await src.relever();
    assert.strictEqual(lent2.state, 'unknown', 'lent une deuxième fois : toujours « inconnu », jamais « en panne » puisqu\'il répond');
  } finally { liaison.fermer(); agent.close(); sain.close(); }
});
test('Zabbix : une valeur que Zabbix ne rafraîchit plus n\'est pas rendue comme actuelle', async () => {
  // Audit (S02) : proxy Zabbix arrêté, valeurs vieilles de trois heures → ports « actifs » et trafic affichés sans âge
  const zabbix = require('../sources/zabbix');
  const frais = await fauxZabbix(18905), fige = await fauxZabbix(18906, { age: 3 * 3600 });
  try {
    const [a] = await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18905', apiToken: 'jeton-de-test' }).relever();
    assert.ok(a.ports.length === 3 && a.ports[0].status === 'up' && a.ports[0].inMbps > 0, 'valeurs fraîches : ports et trafic rendus');
    const [b] = await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18906', apiToken: 'jeton-de-test' }).relever();
    assert.deepStrictEqual(b.ports, [], 'valeurs vieilles de trois heures : aucun port n\'est annoncé');
    assert.match(b.message, /plus rafraîchies|périmées/); assert.notStrictEqual(b.state, 'up', 'l\'hôte n\'est pas dit joignable sur la foi de valeurs anciennes');
    // Seuil réglable : avec quatre heures de tolérance, les mêmes valeurs sont acceptées
    const [c] = await zabbix({ type: 'zabbix', url: 'http://127.0.0.1:18906', apiToken: 'jeton-de-test', ageMaxMinutes: 240 }).relever();
    assert.strictEqual(c.ports.length, 3);
  } finally { frais.srv.close(); fige.srv.close(); }
});
test('Réglages : une faute dans la configuration de la supervision est refusée au démarrage, avec le nom de la clé et ce qui est attendu', () => {
  // Audit (S04, S11) : « intervalle = "30s" » lançait des relevés sans pause (14 000 requêtes par switch en dix secondes)
  const { creerReleveur } = require('../lib/releveur'), ok = { type: 'snmp', community: 'public', devices: [{ ip: '192.0.2.10' }] };
  const refuse = (sources, motif, intervalle = 30) => assert.throws(() => creerReleveur(sources, () => {}).demarrer(intervalle), e => { assert.match(e.message, motif); return true; });
  for (const mauvais of ['30s', '30', NaN, 0, -5, 2, 1.5, null, 100000]) refuse([ok], /intervalle.*entier.*entre 5 et 86400/i, mauvais);
  refuse([{ ...ok, devices: 'sw1,sw2' }], /« devices ».*liste/);
  refuse([{ ...ok, devices: [{ hostname: 'SANS-ADRESSE' }] }], /« ip »/);
  refuse([{ ...ok, communaute: 'public' }], /« communaute ».*inconnue.*community/s);
  refuse([{ ...ok, version: 3, user: 'u', authKey: 'cle-de-test', authProtocol: 'sha-256' }], /« authProtocol ».*md5.*sha/s);
  refuse([{ ...ok, version: '1' }], /« version »/);
  refuse([{ ...ok, timeoutMs: '4s' }], /« timeoutMs »/);
  refuse([{ type: 'zabbix', url: 'https://zabbix.exemple.interne' }], /« apiToken »/);
  refuse([{ type: 'prtg', url: 'https://prtg.exemple.interne', apiToken: 'x', intervale: 10 }], /« intervale ».*inconnue/s);
  refuse(['snmp'], /source n° 1/i);
  // Une configuration juste passe, commentaires compris (clés qui commencent par « _ »)
  const r = creerReleveur([{ ...ok, _note: 'switchs du bâtiment A', lldp: false, macs: false, seuilErreurs: 5, echecsAvantPanne: 3, budgetEquipementMs: 10000 }, { type: 'zabbix', url: 'https://zabbix.exemple.interne', apiToken: 'env:ZBX', groupes: ['Switchs'], ageMaxMinutes: 30 }, { type: 'prtg', url: 'https://prtg.exemple.interne', username: 'lecteur', passhash: 'env:PRTG' }, { type: 'json', url: 'https://outil.exemple.interne/etat', jeton: 'env:J' }, { type: 'simulation', devices: [] }], () => {});
  assert.strictEqual(r.nombre, 5);
});
test('SNMP : relevé rejoué d\'un switch de la famille Junos — unités logiques, interfaces internes, agrégat, voisins et adresses rattachés au port physique', async () => {
  // Les relevés SNMP de vrais Juniper (EX4600, QFX5100, SRX) ont montré trois défauts que les agents simulés ne pouvaient pas révéler :
  // voisins et adresses rattachés par le switch à l'unité logique (« ge-0/0/0.0 ») et donc perdus ; port du voisin annoncé par un numéro,
  // son nom étant dans la description ; interfaces internes (« bme0 », « vlan ») comptées comme des ports. Ce relevé-ci est fictif, de même structure.
  const { rejouer } = require('./rejoueur-snmprec');
  const r = await rejouer(require('path').join(__dirname, 'releves', 'junos-fictif.snmprec'), { communaute: 'essai' });
  try {
    const src = require('../sources/snmp')({ type: 'snmp', community: 'essai', timeoutMs: 1500, devices: [{ ip: '127.0.0.1', port: r.port }] });
    const [d] = await src.relever();
    assert.deepStrictEqual([d.state, d.hostname, d.message], ['up', 'SW-JUNOS-EXEMPLE', '']);
    // Ports physiques seulement : ni unité logique, ni agrégat (ae0), ni bouclage, ni interface interne de Junos (bme0, vlan). Le port de gestion me0 est un vrai port.
    assert.deepStrictEqual(d.ports.map(p => [p.name, p.status, p.speedMbps]), [['ge-0/0/0', 'up', 1000], ['ge-0/0/1', 'up', 1000], ['ge-0/0/2', 'down', 1000], ['ge-0/0/3', 'disabled', 1000], ['ge-1/0/0', 'up', 1000], ['me0', 'up', 1000], ['xe-0/1/0', 'up', 10000]]);
    const port = n => d.ports.find(p => p.name === n);
    // Adresses MAC : le port du pont désigne l'unité logique ; l'adresse revient au port physique. Celles de l'agrégat et du port « 0 » ne sont attribuées à personne.
    assert.deepStrictEqual([port('ge-0/0/0').macs, port('ge-0/0/1').macs, port('ge-1/0/0').macs, port('ge-1/0/0').macCount], [['02:00:00:00:00:01'], ['02:00:00:00:00:02'], ['02:00:00:00:00:09'], 1]);
    assert.strictEqual(d.ports.reduce((n, p) => n + (p.macCount || 0), 0), 3);
    // Voisins : rattachés au port physique ; le port distant est son nom quand le voisin ne donne qu'un numéro ; la famille vient des capacités
    assert.deepStrictEqual(port('ge-0/0/0').voisin, { nom: 'TEL-EXEMPLE-01', port: 'Port 1', description: 'Telephone IP fictif', famille: 'phone' });
    assert.deepStrictEqual(port('xe-0/1/0').voisin, { nom: 'SW-COEUR-EXEMPLE', port: 'ge-0/1/2', description: 'Commutateur de coeur fictif', famille: 'switch' });
    assert.strictEqual(d.ports.filter(p => p.voisin).length, 2);
    // Le rejoueur répond comme un agent : mauvaise communauté, silence
    const refuse = require('../sources/snmp')({ type: 'snmp', community: 'autre', timeoutMs: 200, echecsAvantPanne: 1, devices: [{ ip: '127.0.0.1', port: r.port }] });
    assert.strictEqual((await refuse.relever())[0].state, 'down');
  } finally { await r.fermer(); }
});
/* --- Durcissement (maintenances de décembre 2026) --- */
/* Requête écrite à la main : le client HTTP de Node refuse d'envoyer certaines adresses mal formées, un attaquant non */
const brut = (port, cible) => new Promise((ok, ko) => { const s = require('net').connect(port, '127.0.0.1', () => s.write(`GET ${cible} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); let b = ''; s.setEncoding('latin1'); s.on('data', c => { b += c; }); s.on('close', () => ok(b)); s.on('error', ko); });
const duree = async fn => { const t = Date.now(); await fn(); return Date.now() - t; };
test('Relais : une adresse mal formée ou piégée reçoit un refus, sans arrêter le relais ; la page servie porte les en-têtes de sécurité', async () => {
  const r = demarrer({ port: 18788, webRoot: require('path').join(__dirname, '..', '..'), token: 'secret-test', sources: [{ type: 'simulation', devices: [{ ip: '10.10.99.18', hostname: 'SW-A1-ACC-01', ports: ['Gi1/0/1'] }] }] }, () => {});
  await r.pret;
  try {
    const base = 'http://127.0.0.1:18788';
    // Adresses que « new URL » refuse : sans jeton, elles arrêtaient le processus (exception avant le contrôle du jeton)
    for (const cible of ['//', '//[', '/\\\\[']) assert.match(await brut(18788, cible), /^HTTP\/1\.1 4\d\d /, `« ${cible} » doit recevoir un refus`);
    // Octet nul et antislash dans un nom de fichier : refusés avant la lecture du disque
    for (const cible of ['/js/main.js%00.html', '/js%5cmain.js', '/js/..%5cconnecteurs%5cserveur.js', '/index.html%00']) assert.match(await brut(18788, cible), /^HTTP\/1\.1 40[34] /, `« ${cible} » doit être refusé`);
    assert.strictEqual((await get(base + '/api/etat', { Authorization: 'Bearer secret-test' })).code, 200, 'le relais répond toujours');
    // La page servie par le relais a la même protection que celle du serveur : rien d'extérieur, pas de script ajouté
    const entetes = url => new Promise(ok2 => http.get(url, x => { x.resume(); x.on('end', () => ok2(x.headers)); }));
    const page = await entetes(base + '/');
    for (const regle of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "script-src 'self' 'sha256-"]) assert.ok(String(page['content-security-policy']).includes(regle), `politique de contenu : ${regle}`);
    assert.deepStrictEqual([page['x-content-type-options'], page['x-frame-options'], page['referrer-policy']], ['nosniff', 'DENY', 'no-referrer']);
    assert.strictEqual((await entetes(base + '/js/main.js'))['x-content-type-options'], 'nosniff');
    assert.strictEqual((await get(base + '/api/etat', { Authorization: 'Bearer secret-test' })).headers['x-content-type-options'], 'nosniff');
  } finally { await r.arreter(); }
});
test('Sources : un texte démesuré venu d\'une supervision ne fige pas le relevé (PRTG, Zabbix)', async () => {
  // Maintenance du 6 décembre : la lecture d'un débit mettait 7,5 s sur 4 000 espaces ; le calcul est synchrone, il bloquait tout le serveur
  const zabbix = require('../sources/zabbix'), long = 100000;
  const rapide = async (quoi, fn) => { const ms = await duree(fn); assert.ok(ms < 1500, `${quoi} : ${ms} ms`); };
  await rapide('débit, espaces', () => assert.strictEqual(prtg.debit(' '.repeat(long)), null));
  await rapide('débit, chiffres sans unité', () => assert.strictEqual(prtg.debit('1 '.repeat(long / 2)), null));
  await rapide('nom de capteur', () => prtg.interfaceDe({ sensor: 'x' + ' '.repeat(long) + 'y' }));
  await rapide('nom d\'élément Zabbix', () => zabbix.interfaceDe({ name: 'Interface ' + 'a('.repeat(long / 2) }));
  // Les valeurs normales passent toujours
  assert.strictEqual(prtg.debit('1 234 kbit/s'), 1.234); assert.strictEqual(prtg.interfaceDe({ sensor: '(001) GigabitEthernet1/0/1 Traffic' }), 'GigabitEthernet1/0/1');
  assert.strictEqual(zabbix.interfaceDe({ name: 'Interface ge-0/0/1(uplink): Bits received' }), 'ge-0/0/1');
  // Relevé complet contre un PRTG qui renvoie des textes démesurés partout
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), gros = '<'.repeat(long);
    const data = u.searchParams.get('content') === 'devices' ? { devices: [{ objid: 1, device: 'SW-GROS', host: '192.0.2.50', status_raw: 5, message_raw: gros }] }
      : { sensors: [{ objid: 2, parentid: 1, sensor: '(001) Gi1/0/1' + ' '.repeat(long) + 'Traffic', status_raw: 3, lastvalue: ' '.repeat(long), type: 'SNMP Traffic' }, { objid: 3, parentid: 1, sensor: '(002) Gi1/0/2 Traffic', status_raw: 3, lastvalue: '5 Mbit/s', type: 'SNMP Traffic' }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
  });
  await new Promise(ok => srv.listen(18912, '127.0.0.1', ok));
  try {
    let devs;
    await rapide('relevé PRTG', async () => { devs = await prtg({ type: 'prtg', url: 'http://127.0.0.1:18912', apiToken: 'cle-de-test' }).relever(); });
    assert.deepStrictEqual([devs[0].state, devs[0].message.length <= 200], ['down', true]);
    assert.deepStrictEqual(devs[0].ports.filter(p => p.name === 'Gi1/0/2').map(p => p.totalMbps), [5]);
    assert.ok(devs[0].ports.every(p => p.name.length <= 120), 'nom de port borné');
  } finally { srv.close(); }
});
test('Journal : le message d\'erreur d\'une source ne peut pas y écrire une fausse ligne', async () => {
  const { creerReleveur } = require('../lib/releveur'), lignes = [];
  const piege = 'refus\nSECURITE compte_verrouille compte=admin adresse=192.0.2.9 minutes=15\r\nautre\u2028ligne';
  const r = creerReleveur([{ type: 'piegee' }], l => lignes.push(l), { fabriques: { piegee: () => ({ nom: 'piegee', relever: async () => { throw new Error(piege); } }) } });
  await r.relever();
  assert.strictEqual(lignes.length, 1);
  assert.ok(!/[\u0000-\u001f\u007f\u2028\u2029]/.test(lignes[0]), 'aucun caractère de contrôle dans la ligne du journal');
  assert.match(lignes[0], /^\[piegee\] refus SECURITE/, 'le texte reste lisible, sur une seule ligne');
  assert.ok(!/[\u0000-\u001f\u007f\u2028\u2029]/.test(r.sante().sources[0].erreur), 'ni dans l\'état rendu à l\'interface');
  // Le même message, venu d'un vrai refus de Zabbix
  const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params.', data: piege }, id: 1 })); }); });
  await new Promise(ok => srv.listen(18913, '127.0.0.1', ok));
  try {
    const lignes2 = [], z = creerReleveur([{ type: 'zabbix', url: 'http://127.0.0.1:18913', apiToken: 'jeton-de-test' }], l => lignes2.push(l));
    await z.relever();
    const erreurs = lignes2.filter(l => l.includes('Zabbix a refusé'));
    assert.strictEqual(erreurs.length, 1); assert.ok(!/[\u0000-\u001f\u007f\u2028\u2029]/.test(erreurs[0]));
  } finally { srv.close(); }
});
test('Source HTTP : une source qui répond au compte-gouttes est abandonnée au bout d\'une durée totale, et sa liaison est fermée', async () => {
  // Le délai ne comptait que l'inactivité : un octet de temps en temps gardait la liaison ouverte sans fin, et elles s'accumulaient
  const { getJson } = require('../lib/http');
  let fermees = 0;
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); const t = setInterval(() => res.write(' '), 40); res.on('close', () => { clearInterval(t); fermees++; }); });
  await new Promise(ok => srv.listen(18914, '127.0.0.1', ok));
  try {
    const ms = await duree(() => assert.rejects(getJson('http://127.0.0.1:18914/', { timeoutMs: 400, dureeMaxMs: 700 }), /trop lentement/));
    assert.ok(ms < 2500, `abandon en ${ms} ms`);
    await new Promise(ok => setTimeout(ok, 150));
    assert.strictEqual(fermees, 1, 'la liaison est fermée côté NetCarto');
  } finally { srv.closeAllConnections?.(); srv.close(); }
});
test('Réglages : un secret mal écrit n\'est jamais recopié dans le message d\'erreur', () => {
  // Un passhash PRTG est numérique : écrit sans guillemets, il était cité dans l'erreur de démarrage, donc au journal
  const { creerReleveur } = require('../lib/releveur');
  const message = source => { try { creerReleveur([source], () => {}); } catch (e) { return e.message; } return ''; };
  for (const [source, cle, secret] of [
    [{ type: 'prtg', url: 'https://prtg.exemple.interne', username: 'lecteur', passhash: 1234567890 }, 'passhash', '1234567890'],
    [{ type: 'snmp', community: 20262027, devices: [{ ip: '192.0.2.10' }] }, 'community', '20262027'],
    [{ type: 'snmp', version: 3, user: 'u', authKey: 987654321, devices: [{ ip: '192.0.2.10' }] }, 'authKey', '987654321'],
    [{ type: 'zabbix', url: 'https://zabbix.exemple.interne', apiToken: ['jeton-en-liste'] }, 'apiToken', 'jeton-en-liste'],
    [{ type: 'json', url: 'https://outil.exemple.interne/etat.json', jeton: 55554444 }, 'jeton', '55554444']]) {
    const m = message(source);
    assert.match(m, new RegExp(`« ${cle} »`), `la clé « ${cle} » est nommée`);
    assert.ok(!m.includes(secret), `la valeur de « ${cle} » n'est pas citée : ${m}`);
    assert.match(m, /non affichée/);
  }
  // Une valeur qui n'est pas un secret reste citée : c'est elle qui aide à corriger la faute
  assert.match(message({ type: 'snmp', community: 'public', timeoutMs: '4s', devices: [{ ip: '192.0.2.10' }] }), /« timeoutMs » \("4s"\)/);
});
/* --- Maintenance du 27 décembre 2026 : le durcissement précédent bornait chaque texte, pas leur nombre --- */
test('Sources : des milliers de textes piégés dans une seule réponse ne figent pas le relevé', async () => {
  const zabbix = require('../sources/zabbix'), N = 20000;
  const rapide = async (quoi, limite, fn) => { const ms = await duree(fn); assert.ok(ms < limite, `${quoi} : ${ms} ms (limite ${limite})`); };
  // Chaque analyse doit rester proportionnelle à la longueur du texte : sinon 64 ou 200 caractères, répétés par milliers, suffisent
  await rapide('20 000 débits', 600, () => { for (let i = 0; i < N; i++) prtg.debit(' '.repeat(64)); });
  await rapide('20 000 débits, chiffres', 600, () => { for (let i = 0; i < N; i++) prtg.debit('1 '.repeat(32)); });
  await rapide('20 000 noms de capteur', 600, () => { for (let i = 0; i < N; i++) prtg.interfaceDe({ sensor: 'x' + ' '.repeat(198) + 'y' }); });
  await rapide('20 000 noms d\'élément Zabbix', 600, () => { for (let i = 0; i < N; i++) zabbix.interfaceDe({ name: 'Interface ' + 'a('.repeat(145) }); });
  // Mêmes résultats qu'avant sur des valeurs réelles
  for (const [texte, attendu] of [['1 234 kbit/s', 1.234], ['2,5 Gbit/s', 2500], ['12.5 Mbit/s', 12.5], ['1,234 kbit/s', 1.234], ['0 kbit/s', 0], ['987 bit/s', 0.001], ['Débit : 3 Mbit/s', 3], ['2 msec', null], ['kbit/s', null], ['', null], [null, null]]) assert.strictEqual(prtg.debit(texte), attendu, `débit « ${texte} »`);
  for (const [nom, attendu] of [['(001) GigabitEthernet1/0/1 Traffic', 'GigabitEthernet1/0/1'], ['ge-0/0/1 Trafic', 'ge-0/0/1'], ['(12)  Port 3   TRAFFIC', 'Port 3'], ['Traffic', null], ['Ping', null], ['(001) Traffic', null]]) assert.strictEqual(prtg.interfaceDe({ sensor: nom, type: 'x' }), attendu, `capteur « ${nom} »`);
  assert.strictEqual(prtg.interfaceDe({ sensor: '(003) Gi1/0/3', type: 'SNMP Traffic' }), 'Gi1/0/3');
  for (const [nom, attendu] of [['Interface ge-0/0/1(uplink): Bits received', 'ge-0/0/1'], ['Interface eth0(): Speed', 'eth0'], ['Interface Vlan(1)(desc): x', 'Vlan'], ['Interface eth0: Speed', null], ['Interface (x): y', null], ['Autre chose', null]]) assert.strictEqual(zabbix.interfaceDe({ name: nom }), attendu, `élément « ${nom} »`);
  // Relevé complet : 5 000 équipements dont le message est fait de 2 000 débuts de balise (1,4 ms chacun auparavant, soit 7 s)
  const corps = { devices: JSON.stringify({ devices: Array.from({ length: 5000 }, (_, i) => ({ objid: i + 1, device: 'SW-' + i, host: '192.0.2.1', status_raw: 5, message_raw: '<'.repeat(2000) })) }), sensors: JSON.stringify({ sensors: [] }) };
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(corps[new URL(req.url, 'http://x').searchParams.get('content')]); });
  await new Promise(ok => srv.listen(18915, '127.0.0.1', ok));
  try { let devs; await rapide('relevé PRTG de 5 000 messages piégés', 2500, async () => { devs = await prtg({ type: 'prtg', url: 'http://127.0.0.1:18915', apiToken: 'cle-de-test' }).relever(); }); assert.strictEqual(devs.length, 5000); }
  finally { srv.close(); }
  assert.strictEqual((await (async () => { const s2 = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(new URL(req.url, 'http://x').searchParams.get('content') === 'devices' ? { devices: [{ objid: 1, device: 'SW', host: '192.0.2.2', status_raw: 5, message_raw: 'Erreur <b>grave</b> sur <a href="x">le lien</a>, 3 < 5' }] } : { sensors: [] })); }); await new Promise(ok => s2.listen(18916, '127.0.0.1', ok)); try { return (await prtg({ type: 'prtg', url: 'http://127.0.0.1:18916', apiToken: 'c' }).relever())[0].message; } finally { s2.close(); } })()), 'Erreur grave sur le lien, 3 < 5', 'les balises sont retirées comme avant');
});
test('Fusion : une adresse piégée ne coûte pas plus cher qu\'un nom ordinaire, et l\'état n\'est calculé qu\'une fois par relevé', async () => {
  // Le contrôle « est-ce une adresse IP ? » mettait un temps démesuré sur 255 caractères choisis, et la fusion était refaite à chaque lecture de l'état
  const N = 30000, liste = ip => Array.from({ length: N }, (_, i) => ({ ip: ip(i), hostname: 'h' + i, state: 'up', ports: [] }));
  const temoin = await duree(() => fusionner([liste(i => 'nom-ordinaire-' + i + '.exemple.interne' + 'x'.repeat(200))], ['a']));
  const piege = await duree(() => fusionner([liste(i => ':'.repeat(250) + 'g' + i)], ['a']));
  assert.ok(piege < 4 * temoin + 200, `adresses piégées : ${piege} ms, noms ordinaires : ${temoin} ms`);
  // Les vraies adresses sont toujours reconnues, les noms DNS toujours pris comme noms
  const f = fusionner([[{ ip: '192.0.2.7', hostname: 'a' }, { ip: '2001:db8::1', hostname: 'b' }, { ip: 'fe80::1%eth0', hostname: 'c' }, { ip: 'sw-d.exemple.interne', hostname: '' }]], ['s']);
  assert.deepStrictEqual(f.map(d => [d.ip, d.hostname]), [['192.0.2.7', 'a'], ['2001:db8::1', 'b'], ['', 'c'], ['', 'sw-d.exemple.interne']]);
  // L'état fusionné : le même objet tant qu'aucun relevé n'a eu lieu, un nouveau après
  const { creerReleveur } = require('../lib/releveur');
  let n = 0;
  const r = creerReleveur([{ type: 'essai' }], () => {}, { fabriques: { essai: () => ({ nom: 'essai', relever: async () => [{ ip: '10.0.0.' + (++n), hostname: 'SW', state: 'up', ports: [] }] }) } });
  await r.relever();
  const e1 = r.etat(), e1bis = r.etat();
  assert.strictEqual(e1.devices, e1bis.devices, 'pas de second calcul entre deux relevés');
  assert.strictEqual(e1.devices[0].ip, '10.0.0.1');
  await r.relever();
  const e2 = r.etat();
  assert.notStrictEqual(e2.devices, e1.devices); assert.strictEqual(e2.devices[0].ip, '10.0.0.2'); assert.ok(e2.ts >= e1.ts);
});
test('Releveur : un type de source au nom réservé du langage est refusé ; une réponse de plus de 20 000 équipements aussi', async () => {
  const { creerReleveur } = require('../lib/releveur');
  for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.throws(() => creerReleveur([{ type }], () => {}), e => { assert.match(e.message, /Source n° 1 : type « .* » inconnu/); return true; }, `type « ${type} »`);
    assert.throws(() => creerReleveur([{ type }], () => {}, { fabriques: { essai: () => ({ nom: 'essai', relever: async () => [] }) } }), /inconnu/, `type « ${type} », avec des sources d'essai`);
  }
  // Une source qui renvoie une liste démesurée est mise en erreur pour ce relevé, sans emporter les autres
  const lignes = [], r = creerReleveur([{ type: 'enorme' }, { type: 'normale' }], l => lignes.push(l), { fabriques: {
    enorme: () => ({ nom: 'enorme', relever: async () => Array.from({ length: 20001 }, (_, i) => ({ ip: '10.1.' + (i >> 8) + '.' + (i & 255), hostname: 'x' + i, state: 'up', ports: [] })) }),
    normale: () => ({ nom: 'normale', relever: async () => [{ ip: '10.9.9.9', hostname: 'SW', state: 'up', ports: [] }] }) } });
  await r.relever();
  const etat = r.etat();
  assert.deepStrictEqual(etat.sources.map(s => [s.nom, s.ok]), [['enorme', false], ['normale', true]]);
  assert.match(etat.sources[0].erreur, /20 ?000 équipements/); assert.strictEqual(etat.devices.length, 1);
});
test('Relais : API en lecture seule, jeton et CORS', async () => {
  const r = demarrer({ port: 18787, webRoot: require('path').join(__dirname, '..', '..'), token: 'secret-test', corsOrigins: ['http://netcarto.test'], sources: [{ type: 'simulation', devices: [{ ip: '10.10.99.18', hostname: 'SW-A1-ACC-01', ports: ['Gi1/0/1', 'Gi1/0/2'] }] }] }, () => {});
  await r.pret;
  try {
    const base = 'http://127.0.0.1:18787';
    assert.strictEqual((await get(base + '/api/etat')).code, 401);
    const ok = await get(base + '/api/etat', { Authorization: 'Bearer secret-test', Origin: 'http://netcarto.test' });
    assert.strictEqual(ok.code, 200); assert.strictEqual(ok.headers['access-control-allow-origin'], 'http://netcarto.test');
    assert.deepStrictEqual([ok.json.version, ok.json.devices.length, ok.json.devices[0].ports.length], [1, 1, 2]);
    const autre = await get(base + '/api/etat', { Authorization: 'Bearer secret-test', Origin: 'http://ailleurs.test' });
    assert.strictEqual(autre.headers['access-control-allow-origin'], undefined);
    assert.strictEqual((await get(base + '/api/sante', { Authorization: 'Bearer secret-test' })).json.sources[0].ok, true);
    const post = await new Promise(ok2 => { const q = http.request(base + '/api/etat', { method: 'POST', headers: { Authorization: 'Bearer secret-test' } }, x => { x.resume(); ok2(x.statusCode); }); q.end(); });
    assert.strictEqual(post, 405);
    // Fichiers de NetCarto servis par le relais (webRoot), sans exposer le dossier du relais
    const txt = url => new Promise(ok3 => http.get(url, x => { let b = ''; x.on('data', c => { b += c; }); x.on('end', () => ok3([x.statusCode, b])); }));
    const [c1, page] = await txt(base + '/'); assert.strictEqual(c1, 200); assert.ok(page.includes('NetCarto'));
    assert.strictEqual((await txt(base + '/js/main.js'))[0], 200);
    for (const interdit of ['/connecteurs/config.exemple.json', '/connecteurs/serveur.js', '/.git/config', '/SUIVI.md', '/js/%2e%2e/connecteurs/serveur.js']) assert.notStrictEqual((await txt(base + interdit))[0], 200, interdit);
  } finally { await r.arreter(); }
});

(async () => {
  let echecs = 0;
  for (const [nom, fn] of tests) {
    try { await fn(); console.log('  ok   ' + nom); }
    catch (e) { echecs++; console.log('  ÉCHEC ' + nom + '\n        ' + String(e.message).split('\n')[0]); }
  }
  console.log(echecs ? `\n${echecs} test(s) en échec` : `\n${tests.length} tests réussis`);
  process.exit(echecs ? 1 : 0);
})();
