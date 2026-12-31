/* Modèle de départ d'une base neuve : les VLAN usuels, et aucun modèle de matériel.
   Les modèles fournis avec NetCarto forment une bibliothèque, dans la page : on y prend ce dont on a besoin (js/services/bibliotheque.js).
   Les VLAN viennent du module de l'interface, pour n'avoir qu'une seule définition. */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');

async function charger(racineWeb, fichier) { return import(pathToFileURL(path.join(racineWeb, 'js', fichier)).href); }
async function modeleDeDepart(racineWeb) {
  const { VLANS_DEF } = await charger(racineWeb, 'config.js');
  // Les VLAN usuels sont proposés par leur numéro, leur nom et leur couleur. Leurs sous-réseaux sont ceux de la démonstration, pas ceux de l'entreprise : ils restent vides.
  return JSON.parse(JSON.stringify({ vlans: VLANS_DEF.map(v => ({ ...v, subnet: '' })), catalog: [] }));
}
/* Jeu de démonstration fictif (le même que celui de la page publique) */
async function jeuDeDemonstration(racineWeb) { return JSON.parse(JSON.stringify((await charger(racineWeb, 'demo.js')).buildDemo())); }
/* Les modèles fournis avec NetCarto (la bibliothèque), pour les essais et les outils qui veulent partir d'un matériel garni */
async function bibliotheque(racineWeb) { return JSON.parse(JSON.stringify((await charger(racineWeb, 'catalogue.js')).defaultCatalog())); }
module.exports = { modeleDeDepart, jeuDeDemonstration, bibliotheque };
