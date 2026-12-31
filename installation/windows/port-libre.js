/* Essaie d'ouvrir un port, comme le fera le serveur, puis le referme aussitôt.
   Lancé par installer.ps1 avant toute modification : la liste des ports en écoute ne dit pas tout. Windows réserve des plages de ports
   (Hyper-V, conteneurs) où aucun programme n'écoute et que personne ne peut ouvrir ; seul un essai réel le montre.

   Usage : node port-libre.js <port> [adresse]
   Sortie : code 0 si le port s'ouvre ; sinon code 1 et, sur la sortie, le motif donné par Windows (EADDRINUSE : déjà utilisé ; EACCES : réservé). */
'use strict';
const net = require('net');
// Sur 127.0.0.1 par défaut : une réservation de Windows vaut pour toutes les adresses, et une écoute locale ne fait pas réagir le pare-feu
const port = Number(process.argv[2]), adresse = process.argv[3] || '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) { console.log('PORT_INVALIDE'); process.exit(2); }
const essai = net.createServer();
essai.once('error', e => { console.log(e.code || e.message); process.exit(1); });
essai.listen({ port, host: adresse, exclusive: true }, () => essai.close(() => process.exit(0)));
