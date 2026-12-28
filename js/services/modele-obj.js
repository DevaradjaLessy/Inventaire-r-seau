/* Fichier 3D d'une pièce, au format OBJ : lecture et contrôle.
   OBJ est un format de texte : une ligne par sommet (« v x y z ») ou par face (« f 1 2 3 »). Il ne peut contenir ni lien, ni image,
   ni code ; une IA l'écrit directement. NetCarto n'en lit qu'un sous-ensemble strict, décrit dans regle-import.js.

   Repère du fichier : le mètre ; l'origine est le coin en haut à gauche de la pièce, au sol ; X va vers la droite du plan,
   Z vers le bas du plan, Y vers le haut. Le modèle doit tenir dans la pièce : c'est ce qui le fait coïncider avec les baies
   et les prises que NetCarto pose lui-même.

   Ce module ne touche ni à la page ni au magasin. lireObj(texte, piece) → { erreur, modele }. */

const TAILLE_MAX = 512000, LIGNE_MAX = 500, SOMMETS_MAX = 60000, TRIANGLES_MAX = 120000, MARGE = 0.05;
/* Matières reconnues : un nom de « usemtl » de cette liste prend la couleur prévue par NetCarto, dans les deux thèmes.
   Un autre nom est accepté (les logiciels 3D en écrivent) et prend la couleur de « mur ». */
const MATIERES = { mur: 'Mur, cloison', sol: 'Sol', bois: 'Bois (bureau, porte, étagère)', metal: 'Métal (armoire, chemin de câbles)', verre: 'Verre (vitre, cloison vitrée)',
  tissu: 'Tissu (siège, moquette)', plastique: 'Plastique', plante: 'Plante', sombre: 'Surface sombre (écran, plinthe)', clair: 'Surface claire (tableau, plafonnier)' };
Object.setPrototypeOf(MATIERES, null);
/* Forme d'une ligne acceptée. La même expression est dans serveur/donnees/schema.js : un fichier que la page accepte, le serveur l'accepte. */
const NB = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?', REF = '-?\\d+(?:/-?\\d*){0,2}', NOM = '[\\w.\\-][\\w .\\-]{0,59}';
const LIGNE = new RegExp(`^(?:#.*|v(?:[ \\t]+${NB}){3,6}|vn(?:[ \\t]+${NB}){3}|vt(?:[ \\t]+${NB}){1,3}|f(?:[ \\t]+${REF}){3,32}|l(?:[ \\t]+${REF}){2,32}|[og][ \\t]+${NOM}|s[ \\t]+(?:off|on|\\d+)|usemtl[ \\t]+${NOM}|mtllib[ \\t]+${NOM})$`);

/* Vrai si le texte a la forme d'un fichier OBJ admis (taille, longueur et forme de chaque ligne). Contrôle de forme seul :
   la cohérence (faces qui citent un sommet existant, modèle dans la pièce) est faite par lireObj. */
function formeObj(texte) {
  if (typeof texte !== 'string' || !texte || texte.length > TAILLE_MAX) return false;
  for (const brute of texte.split('\n')) { const l = brute.trim(); if (l && (l.length > LIGNE_MAX || !LIGNE.test(l))) return false; }
  return true;
}

/* Lit un fichier OBJ. piece : { w, h, hauteur } (dimensions de la pièce, en mètres), ou null pour ne pas contrôler l'encombrement.
   modele : { groupes: [{ matiere, positions: [x, y, z, …] (trois sommets par triangle) }], sommets, triangles, boite: { min, max }, matieres, objets } */
function lireObj(texte, piece = null) {
  const refus = m => ({ erreur: m, modele: null });
  if (typeof texte !== 'string' || !texte.trim()) return refus('Fichier vide.');
  if (texte.length > TAILLE_MAX) return refus(`Fichier trop volumineux : ${Math.round(TAILLE_MAX / 1000)} Ko au plus. Simplifiez le modèle (moins de faces).`);
  const v = [], parMatiere = new Map(), objets = new Set();
  let matiere = 'mur', triangles = 0;
  const lignes = texte.split('\n');
  for (let n = 0; n < lignes.length; n++) {
    const l = lignes[n].trim(), ou = `Ligne ${n + 1}`;
    if (!l || l[0] === '#') continue;
    if (l.length > LIGNE_MAX) return refus(`${ou} : ligne trop longue (${LIGNE_MAX} caractères au plus).`);
    if (!LIGNE.test(l)) return refus(`${ou} : « ${l.slice(0, 40)} » n'est pas une ligne admise. Lignes admises : v, vn, vt, f, l, o, g, s, usemtl, mtllib, et les commentaires (#).`);
    const m = l.split(/[ \t]+/), mot = m[0];
    if (mot === 'v') {
      if (v.length / 3 >= SOMMETS_MAX) return refus(`Modèle trop détaillé : ${SOMMETS_MAX} sommets au plus.`);
      const p = [+m[1], +m[2], +m[3]];
      if (!p.every(Number.isFinite)) return refus(`${ou} : coordonnée illisible.`);
      v.push(...p);
    } else if (mot === 'usemtl') matiere = l.slice(6).trim().toLowerCase();
    else if (mot === 'o' || mot === 'g') objets.add(l.slice(1).trim());
    else if (mot === 'f') {
      const n0 = v.length / 3, idx = [];
      for (const r of m.slice(1)) {
        const i = parseInt(r, 10), k = i < 0 ? n0 + i : i - 1;   // un indice négatif compte à partir du dernier sommet lu
        if (!(k >= 0 && k < n0)) return refus(`${ou} : la face cite le sommet ${i}, qui n'existe pas (${n0} sommet${n0 > 1 ? 's' : ''} lu${n0 > 1 ? 's' : ''} jusqu'ici).`);
        idx.push(k);
      }
      triangles += idx.length - 2;
      if (triangles > TRIANGLES_MAX) return refus(`Modèle trop détaillé : ${TRIANGLES_MAX} triangles au plus.`);
      const cle = Object.hasOwn(MATIERES, matiere) ? matiere : 'mur', sortie = parMatiere.get(cle) || parMatiere.set(cle, []).get(cle);
      // Une face de plus de trois sommets est découpée en éventail à partir du premier
      for (let t = 1; t < idx.length - 1; t++) for (const k of [idx[0], idx[t], idx[t + 1]]) sortie.push(v[k * 3], v[k * 3 + 1], v[k * 3 + 2]);
    }
  }
  if (!triangles) return refus('Le fichier ne contient aucune face (lignes « f ») : il n\'y a rien à afficher.');
  // Encombrement, sur les sommets réellement utilisés par une face
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of parMatiere.values()) for (let i = 0; i < p.length; i++) { const a = i % 3; if (p[i] < min[a]) min[a] = p[i]; if (p[i] > max[a]) max[a] = p[i]; }
  if (piece) {
    const lim = [piece.w, piece.hauteur, piece.h], axe = ['X (largeur)', 'Y (hauteur)', 'Z (profondeur)'], f = x => (Math.round(x * 100) / 100).toString().replace('.', ',');
    for (let a = 0; a < 3; a++) if (min[a] < -MARGE || max[a] > lim[a] + MARGE) {
      return refus(`Le modèle dépasse de la pièce sur l'axe ${axe[a]} : il va de ${f(min[a])} à ${f(max[a])} m, la pièce de 0 à ${f(lim[a])} m. L'origine du fichier est le coin en haut à gauche de la pièce, au sol ; X va vers la droite, Z vers le bas du plan, Y vers le haut.`);
    }
  }
  return { erreur: '', modele: { groupes: [...parMatiere].map(([m, positions]) => ({ matiere: m, positions })), sommets: v.length / 3, triangles, boite: { min, max }, matieres: [...parMatiere.keys()], objets: [...objets] } };
}

/* Écrit des boîtes au format OBJ : sert à l'exemple de la règle et aux essais. boites : [{ nom, matiere, x, y, z, l, h, p }]
   (coin de départ et dimensions : largeur sur X, hauteur sur Y, profondeur sur Z) */
function boitesVersObj(boites, entete = []) {
  const out = [...entete.map(c => '# ' + c)], n = x => (Math.round(x * 1000) / 1000).toString();
  let base = 0;
  for (const b of boites) {
    out.push(`o ${b.nom}`, `usemtl ${b.matiere}`);
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]]) out.push(`v ${n(b.x + dx * b.l)} ${n(b.y + dy * b.h)} ${n(b.z + dz * b.p)}`);
    for (const f of [[1, 2, 3, 4], [8, 7, 6, 5], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]]) out.push('f ' + f.map(i => i + base).join(' '));
    base += 8;
  }
  return out.join('\n') + '\n';
}

export { boitesVersObj, formeObj, lireObj, MATIERES, TAILLE_MAX };
