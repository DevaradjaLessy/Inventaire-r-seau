/* La règle des fichiers que NetCarto importe pour décrire un étage, écrite pour être lue par une personne et donnée à une IA.
   Elle est affichée dans la fenêtre d'import et se télécharge en Markdown.

   Le texte est produit ici, à partir des listes du code (types de pièce, usages de prise) : il ne peut pas annoncer une valeur que
   NetCarto refuserait. Un essai (serveur/tests/etage-fichier.test.js) importe l'exemple qu'il contient. Toutes les valeurs sont inventées. */
import { OUTLET_USAGE, ROOM_TYPES } from '../config.js';
import { boitesVersObj, MATIERES } from './modele-obj.js';

/* L'exemple de la règle : un étage complet, que le bouton « Télécharger un exemple » donne aussi */
const exempleEtage = () => ({
  format: 'netcarto-etage', version: 1,
  etage: { batiment: 'A', niveau: 3, nom: '3e étage', largeur: 24, profondeur: 12, hauteur: 2.7 },
  pieces: [
    { nom: 'Bureau 301', type: 'office', x: 0, y: 0, largeur: 6, profondeur: 5 },
    { nom: 'Bureau 302', type: 'office', x: 6, y: 0, largeur: 6, profondeur: 5 },
    { nom: 'Salle de réunion', type: 'meeting', x: 12, y: 0, largeur: 8, profondeur: 5 },
    { nom: 'Local technique', type: 'tech', x: 20, y: 0, largeur: 4, profondeur: 5 },
    { nom: 'Couloir', type: 'hall', x: 0, y: 5, largeur: 24, profondeur: 2 },
    { nom: 'Open space', type: 'open', x: 0, y: 7, largeur: 24, profondeur: 5 },
  ],
  prises: [
    { repere: 'A3-001', piece: 'Bureau 301', x: 0.3, y: 2.5, usage: 'data' },
    { repere: 'A3-002', piece: 'Bureau 301', x: 3, y: 0.3, usage: 'voice' },
    { repere: 'A3-010', piece: 'Salle de réunion', x: 16, y: 2.5, usage: 'ap' },
  ],
});
/* Le fichier d'exemple, mis en forme : une pièce ou une prise par ligne */
function texteExemple() {
  const e = exempleEtage(), ligne = o => '    ' + JSON.stringify(o).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
  return ['{', `  "format": ${JSON.stringify(e.format)},`, `  "version": ${e.version},`, '  "etage": {', ...Object.entries(e.etage).map(([k, v], i, a) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}${i < a.length - 1 ? ',' : ''}`), '  },',
    '  "pieces": [', e.pieces.map(ligne).join(',\n'), '  ],', '  "prises": [', e.prises.map(ligne).join(',\n'), '  ]', '}'].join('\n');
}

function regleImport() {
  const types = Object.entries(ROOM_TYPES).map(([k, v]) => `| \`${k}\` | ${v.label} |`).join('\n');
  const usages = Object.entries(OUTLET_USAGE).map(([k, v]) => `| \`${k}\` | ${v} |`).join('\n');
  return `# NetCarto — décrire un étage dans un fichier

Ce fichier décrit un étage : ses pièces, ses prises murales et la place de ses baies. NetCarto l'importe, le contrôle, puis affiche l'étage.

Il s'écrit à la main, ou se fait écrire par une IA à partir d'un plan fourni ou dessiné. Cette règle dit exactement ce que NetCarto accepte : la suivre à la lettre, c'est être sûr que le fichier s'importe.

## 1. Le repère

- **Unité : le mètre.** Deux décimales suffisent (\`4.25\`).
- **Vue de dessus.** L'origine \`x = 0, y = 0\` est le coin en haut à gauche de l'étage.
- **\`x\` va vers la droite, \`y\` va vers le bas.**
- La position d'une pièce est celle de son coin en haut à gauche.
- La position d'une prise ou d'une baie se donne dans le repère de l'étage, pas dans celui de sa pièce. Pour une baie, c'est celle de son **centre** ; le fichier ne dit pas dans quel sens elle est tournée.
- Le fichier est un texte en UTF-8, sans marque en tête : les accents des noms (« Salle de réunion ») s'écrivent tels quels.

## 2. Un exemple complet

Toutes les valeurs sont inventées.

\`\`\`json
${texteExemple()}
\`\`\`

## 3. Les champs

Le fichier commence toujours par \`"format": "netcarto-etage"\` et \`"version": 1\`.

Une clé que NetCarto ne connaît pas fait refuser le fichier : une faute de frappe se voit tout de suite. Pour laisser une note, commencez la clé par un tiret bas (\`"_note": "relevé sur le plan du 12 mars"\`) : elle est ignorée, à la racine du fichier comme dans une pièce, une prise ou une baie.

### L'étage

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`batiment\` | oui | Code d'un bâtiment qui existe déjà dans NetCarto (\`A\`, \`B\`…) |
| \`site\` | non | Code ou nom du site, seulement si deux sites ont un bâtiment du même code |
| \`niveau\` | oui | Nombre entier, de -10 à 200 : \`0\` pour le rez-de-chaussée, \`-1\` pour un sous-sol |
| \`nom\` | oui | Nom affiché (« 3e étage ») |
| \`largeur\` | oui | Dimension de gauche à droite, de 2 à 1000 m |
| \`profondeur\` | oui | Dimension de haut en bas, de 2 à 1000 m |
| \`hauteur\` | non | Hauteur sous plafond, de 2 à 20 m |

### Une pièce

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`nom\` | oui | Unique dans l'étage, 100 caractères au plus |
| \`type\` | oui | L'un des types ci-dessous |
| \`x\`, \`y\` | oui | Coin en haut à gauche |
| \`largeur\`, \`profondeur\` | oui | 1 m au moins chacune |

| \`type\` | Signifie |
|---|---|
${types}

### Une prise murale (facultatif)

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`repere\` | oui | Repère de la prise, unique dans toute la base (« A3-001 ») |
| \`piece\` | oui | Nom d'une pièce de l'étage |
| \`x\`, \`y\` | oui | Position dans sa pièce, bords compris : une prise murale peut être exactement sur un mur |
| \`usage\` | oui | L'un des usages ci-dessous |

| \`usage\` | Signifie |
|---|---|
${usages}

### Une baie (facultatif)

Le fichier **place** une baie qui existe déjà dans NetCarto ; il n'en crée pas. Une baie s'ajoute dans l'onglet Matériel, avec son modèle.

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`nom\` | oui | Nom exact d'une baie déjà installée à cet étage. Une baie d'un autre étage, ou inconnue, fait refuser le fichier |
| \`piece\` | oui | Nom d'une pièce de l'étage |
| \`x\`, \`y\` | oui | Position du centre de la baie, dans sa pièce |

Elles s'écrivent dans une liste \`"baies"\`, à la suite de \`"prises"\`, par exemple : \`{ "nom": "BAIE-A3-01", "piece": "Local technique", "x": 21, "y": 1.5 }\`.

## 4. Les règles

1. Une pièce est un **rectangle**, aux côtés parallèles à ceux de l'étage. Une pièce en L se décrit par deux rectangles (« Open space nord », « Open space sud »).
2. Une pièce **ne dépasse pas** de l'étage.
3. Deux pièces **ne se chevauchent pas**. Elles peuvent se toucher. Un écart de moins de 5 cm n'est pas un chevauchement : un arrondi de calcul (16,8 + 4,4) ne fait pas refuser le fichier.
4. Un couloir est une pièce, de type \`hall\`.
5. Deux pièces du même étage n'ont pas le même nom.
6. Une prise ou une baie est posée **dans** la pièce qu'elle nomme.
7. Le fichier ne contient **ni identifiant technique, ni adresse IP, ni mot de passe**. L'inventaire des équipements s'importe à part, par le fichier CSV de l'onglet Inventaire.
8. Le fond de plan (une image) ne va pas dans ce fichier : il s'ajoute sur la fiche de l'étage.

## 5. Ce que fait l'import

- **L'étage n'existe pas encore** dans ce bâtiment : il est créé, avec ses pièces et ses prises.
- **L'étage existe déjà** (même bâtiment, même niveau) : il est mis à jour. Son nom et ses dimensions prennent les valeurs du fichier ; sa hauteur aussi, si le fichier en donne une.
- Une pièce est reconnue par son nom, sans tenir compte des majuscules, une prise par son repère. Une pièce reconnue prend **toutes** les valeurs du fichier : type, position, dimensions. Si vous ne connaissez pas celles d'une pièce existante, téléchargez d'abord l'étage.
- **L'import ne supprime jamais rien.** Une pièce ou une prise absente du fichier reste où elle est.
- Quand une pièce est déplacée, ce qu'elle contient la suit, sauf ce que le fichier place lui-même.
- Avant d'importer, NetCarto montre ce qui va être créé et modifié. L'import est une seule opération : Ctrl+Z l'annule.
- Un fichier refusé n'est jamais importé à moitié. NetCarto dit quel élément pose problème, et pourquoi.

Pour **améliorer un étage existant**, téléchargez-le depuis sa fiche (« Télécharger l'étage ») : le fichier obtenu suit cette règle. Modifiez-le, ou faites-le modifier, puis réimportez-le.

## 6. Consigne à donner à une IA

À copier, avec cette règle entière et le plan en pièce jointe.

> Tu décris un étage de bâtiment pour le logiciel NetCarto. Je te donne un plan vu de dessus, ses dimensions réelles, et la règle du fichier.
>
> Écris un fichier JSON, et rien d'autre, qui respecte exactement cette règle.
>
> - Mesure tout en mètres, à partir du coin en haut à gauche du plan : \`x\` vers la droite, \`y\` vers le bas.
> - Chaque pièce est un rectangle. Découpe une pièce de forme irrégulière en plusieurs rectangles, nommés clairement.
> - Les pièces ne se chevauchent pas et ne dépassent pas de l'étage.
> - Reprends les noms de pièces écrits sur le plan. S'il n'y en a pas, numérote-les.
> - Si une dimension n'est pas lisible sur le plan, ne l'invente pas : arrête-toi et demande-la-moi.
> - N'ajoute des prises ou des baies que là où je te l'indique.
> - N'ajoute aucune clé qui n'est pas dans la règle.
>
> Avant de répondre, vérifie toi-même les règles de la section 4, et dis-moi en une ligne ce que tu as supposé.

## 7. Ce que cette version ne décrit pas

- Les pièces aux contours libres (murs en biais, arrondis).
- Les portes et les fenêtres.
- Le mobilier et les cloisons intérieures : ils se décrivent à part, dans le fichier 3D d'une pièce, qui s'importe depuis la fiche de la pièce et a sa propre règle.
`;
}

/* --- Le fichier 3D d'une pièce --- */
/* L'exemple de la règle : une pièce de 6 m sur 5, deux cloisons, un bureau, une armoire */
function exempleModele() {
  const piece = { w: 6, h: 5, hauteur: 2.7 };
  const texte = boitesVersObj([
    { nom: 'Cloison nord', matiere: 'mur', x: 0, y: 0, z: 0, l: 6, h: 2.7, p: 0.1 },
    { nom: 'Cloison ouest', matiere: 'mur', x: 0, y: 0, z: 0.1, l: 0.1, h: 2.7, p: 4.9 },
    { nom: 'Plateau du bureau', matiere: 'bois', x: 1.2, y: 0.72, z: 1.5, l: 1.6, h: 0.04, p: 0.8 },
    { nom: 'Armoire', matiere: 'metal', x: 4.9, y: 0, z: 0.15, l: 1, h: 1.9, p: 0.45 },
  ], ['Bureau 301 : exemple de fichier 3D pour NetCarto', `Piece de ${piece.w} m de large (X), ${piece.h} m de profondeur (Z), ${piece.hauteur} m sous plafond (Y)`]);
  return { piece, texte };
}

function regleModele() {
  const ex = exempleModele(), matieres = Object.entries(MATIERES).map(([k, v]) => `| \`${k}\` | ${v} |`).join('\n');
  return `# NetCarto — le fichier 3D d'une pièce

Ce fichier habille la vue 3D d'une pièce : ses cloisons, son mobilier fixe, tout ce qui aide à s'y repérer. NetCarto y pose ensuite lui-même les baies, les prises et les équipements, à la place qu'il leur connaît.

Il s'écrit à la main, sort d'un logiciel de dessin 3D, ou se fait écrire par une IA à partir d'un plan ou d'une description. Cette règle dit exactement ce que NetCarto accepte.

## 1. Le format

- **OBJ**, en texte : une ligne par sommet, une ligne par face. Extension \`.obj\`.
- 512 Ko au plus, 60 000 sommets et 120 000 triangles au plus.
- **Aucun autre fichier** : ni fichier de matières (\`.mtl\`), ni texture, ni image. Les couleurs viennent des noms de matière de la section 4.

## 2. Le repère

- **Unité : le mètre.**
- **L'origine est le coin en haut à gauche de la pièce, au sol**, la pièce étant vue de dessus comme sur le plan.
- **X** va vers la droite du plan, **Z** vers le bas du plan, **Y** vers le haut.
- Un point du plan situé à \`x\` mètres du bord gauche et \`y\` mètres du bord haut de la pièce, à la hauteur \`h\`, s'écrit donc \`v x h y\`.
- **Le modèle tient dans la pièce** : X de 0 à sa largeur, Z de 0 à sa profondeur, Y de 0 à la hauteur sous plafond de l'étage (2,7 m si l'étage n'en a pas). Cinq centimètres de dépassement sont tolérés, pour chaque sommet et dans chaque sens, sous le sol compris ; **au-delà, le fichier est refusé**. C'est ce qui fait coïncider le modèle avec les baies et les prises.
- **Décrivez l'étage d'abord**, avec sa hauteur sous plafond : c'est elle qui borne le modèle. La fenêtre d'import rappelle les dimensions retenues pour la pièce.

## 3. Les lignes admises

| Ligne | Rôle |
|---|---|
| \`v x y z\` | Un sommet. Le point décimal, jamais la virgule |
| \`f a b c\` | Une face, par les numéros de ses sommets (le premier sommet du fichier porte le numéro 1). De 3 à 32 sommets, dans l'ordre du contour ; une face de plus de trois sommets doit être plane et convexe |
| \`o nom\` ou \`g nom\` | Le nom de l'objet qui suit : lettres **sans accent**, chiffres, espaces, points, tirets, 60 caractères au plus. Facultatif ; deux objets peuvent porter le même nom |
| \`usemtl nom\` | La matière des faces qui suivent, jusqu'à la ligne \`usemtl\` suivante, même si un nouvel objet commence entre-temps |
| \`# texte\` | Un commentaire ; les accents y sont admis |

Les lignes \`vn\`, \`vt\`, \`s\`, \`l\` et \`mtllib\`, que les logiciels de dessin écrivent, sont acceptées et ignorées ; les faces écrites \`f 1/1/1 2/2/2 3/3/3\` aussi, seul le premier nombre de chaque groupe compte. Les lignes vides sont ignorées. **Toute autre ligne fait refuser le fichier.**

## 4. Les matières

| \`usemtl\` | Signifie |
|---|---|
${matieres}

NetCarto choisit la couleur de chaque matière, dans le thème clair comme dans le thème sombre. Un autre nom est accepté et prend la couleur de \`mur\`.

## 5. Ce qu'il faut dessiner, et ce qu'il ne faut pas

1. **Pas de plafond**, pas de toit : ils cacheraient la pièce. **Pas de sol** non plus : NetCarto le dessine.
2. **Les cloisons sont facultatives.** Sans fichier 3D, NetCarto dessine des murs simples aux dimensions de la pièce ; avec un fichier, il affiche ce que le fichier contient.
3. **Pas de baie, de prise ni d'équipement réseau** : NetCarto les pose lui-même, à leur place réelle.
4. Des formes simples : une boîte pour un bureau, une armoire, un poteau. C'est un conseil, pas une obligation : toute forme faite de faces est acceptée. Le détail n'apporte rien à cette échelle.
5. Les faces regardent vers l'extérieur de l'objet. En cas d'erreur, NetCarto affiche quand même les deux côtés.

La vue 3D coupe le modèle à 1,20 m par défaut, pour voir dans la pièce ; un bouton l'affiche en entier.

## 6. Un exemple complet

Une pièce de ${ex.piece.w} m de large sur ${ex.piece.h} m de profondeur, ${String(ex.piece.hauteur).replace('.', ',')} m sous plafond : deux cloisons, un plateau de bureau, une armoire. Chaque objet est une boîte : huit sommets, six faces.

\`\`\`
${ex.texte.trimEnd()}
\`\`\`

## 7. Consigne à donner à une IA

À copier, avec cette règle entière, les dimensions de la pièce, et le plan ou la description.

> Tu dessines l'intérieur d'une pièce pour le logiciel NetCarto, au format OBJ. Je te donne la règle du fichier, les dimensions de la pièce (largeur, profondeur, hauteur sous plafond) et ce qu'elle contient.
>
> Écris le contenu du fichier \`.obj\`, et rien d'autre, en respectant exactement cette règle.
>
> - Tout est en mètres. L'origine est le coin en haut à gauche de la pièce, au sol : X vers la droite du plan, Z vers le bas du plan, Y vers le haut.
> - Rien ne dépasse de la pièce.
> - Chaque objet est une boîte, nommée par une ligne \`o\`, avec sa matière (\`usemtl\`) prise dans la liste de la règle.
> - N'écris que des lignes \`v\`, \`f\`, \`o\`, \`usemtl\` et des commentaires. Pas de fichier de matières, pas de texture.
> - Ne dessine ni plafond, ni baie, ni prise, ni équipement réseau.
> - Si une dimension ou une position me manque, ne l'invente pas : demande-la-moi.
>
> Avant de répondre, vérifie que chaque face cite des sommets qui existent et que tout tient dans la pièce, et dis-moi en une ligne ce que tu as supposé.
`;
}

export { exempleEtage, exempleModele, regleImport, regleModele, texteExemple };
