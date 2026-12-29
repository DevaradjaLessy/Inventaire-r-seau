/* Chargé dans le processus du serveur par le lanceur du service (service.js).
   Windows n'a pas de signal d'arrêt : le lanceur envoie le message « arret » par le canal qui le relie au serveur,
   et ce fichier le transforme en demande d'arrêt ordinaire. Le serveur ferme alors sa base et rend son témoin, comme sous Linux. */
'use strict';
process.on('message', m => {
  if (m !== 'arret') return;
  try { process.disconnect(); } catch { /* canal déjà fermé */ }
  // Le serveur n'a pas encore posé son gestionnaire d'arrêt (il démarre à peine) : il n'y a rien à fermer
  if (!process.emit('SIGTERM')) process.exit(0);
});
