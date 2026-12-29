/* Les règles des fichiers que NetCarto importe : l'étage, les équipements, le câblage, le fichier 3D d'une pièce.
   Chacune est écrite pour être lue par une personne et donnée à une IA, s'affiche dans sa fenêtre d'import et se télécharge en Markdown.
   Les exemples des trois premières se suivent : l'étage (avec sa baie), puis les équipements de cette baie, puis leur câblage.
   Un essai les importe l'un après l'autre : le « dossier pour une IA » (dossier-ia.js), qui les réunit, ne peut donc pas se contredire.

   Le texte est produit ici, à partir des listes du code (types de pièce, usages de prise) : il ne peut pas annoncer une valeur que
   NetCarto refuserait. Un essai (serveur/tests/etage-fichier.test.js) importe l'exemple qu'il contient. Toutes les valeurs sont inventées. */
import { CABLE_TYPES, DEVICE_STATUS, OUTLET_USAGE, ROOM_TYPES } from '../config.js';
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
  baies: [
    { nom: 'BAIE-A3-01', modele: 'NetShelter SX 42U 750×1070', piece: 'Local technique', x: 22, y: 2.5 },
  ],
});
/* Le fichier d'exemple, mis en forme : une pièce ou une prise par ligne */
function texteExemple() {
  const e = exempleEtage(), ligne = o => '    ' + JSON.stringify(o).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
  return ['{', `  "format": ${JSON.stringify(e.format)},`, `  "version": ${e.version},`, '  "etage": {', ...Object.entries(e.etage).map(([k, v], i, a) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}${i < a.length - 1 ? ',' : ''}`), '  },',
    '  "pieces": [', e.pieces.map(ligne).join(',\n'), '  ],', '  "prises": [', e.prises.map(ligne).join(',\n'), '  ],', '  "baies": [', e.baies.map(ligne).join(',\n'), '  ]', '}'].join('\n');
}

function regleImport() {
  const types = Object.entries(ROOM_TYPES).map(([k, v]) => `| \`${k}\` | ${v.label} |`).join('\n');
  const usages = Object.entries(OUTLET_USAGE).map(([k, v]) => `| \`${k}\` | ${v} |`).join('\n');
  return `# NetCarto — décrire un étage dans un fichier

Ce fichier décrit un étage : ses pièces, ses prises murales et ses baies. NetCarto l'importe, le contrôle, puis affiche l'étage.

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
| \`x\`, \`y\` | oui | Position dans le repère de l'étage, pas dans celui de la pièce. Le point doit tomber dans la pièce nommée, bords compris : une prise murale peut être exactement sur un mur |
| \`usage\` | oui | L'un des usages ci-dessous |

| \`usage\` | Signifie |
|---|---|
${usages}

### Une baie (facultatif)

Le fichier **crée** une baie qui n'existe pas encore dans NetCarto, et **place** une baie qui existe déjà à cet étage.

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`nom\` | oui | Nom de la baie, unique dans toute la base, 100 caractères au plus (« BAIE-A3-01 ») |
| \`modele\` | pour créer | Nom d'un modèle de baie du catalogue de NetCarto (onglet Matériel), avec ou sans la marque : « NetShelter SX 42U 750×1070 », « APC NetShelter SX 42U 750x1070 ». Les majuscules ne comptent pas, et \`x\` vaut \`×\`. C'est le modèle qui donne la hauteur de la baie, en U |
| \`piece\` | oui | Nom d'une pièce de l'étage |
| \`x\`, \`y\` | oui | Position du centre de la baie, dans le repère de l'étage. Le point doit tomber dans la pièce nommée |

- **La baie n'existe pas** : elle est créée, avec ce modèle. Sans \`modele\`, ou avec un modèle absent du catalogue, le fichier est refusé, et le message donne les modèles de baie du catalogue.
- **La baie existe à cet étage** : elle est placée. \`modele\` est alors facultatif ; s'il est donné, il doit être le sien : le fichier ne change pas le modèle d'une baie.
- **La baie existe à un autre étage** : le fichier est refusé. Une baie ne change pas d'étage par un fichier.

Elles s'écrivent dans une liste \`"baies"\`, à la suite de \`"prises"\`, comme dans l'exemple. Une baie créée est vide : ses équipements s'importent ensuite, par le fichier CSV de l'onglet Inventaire.

## 4. Les règles

1. Une pièce est un **rectangle**, aux côtés parallèles à ceux de l'étage. Une pièce en L se décrit par deux rectangles (« Open space nord », « Open space sud »).
2. Une pièce **ne dépasse pas** de l'étage.
3. Deux pièces **ne se chevauchent pas**. Elles peuvent se toucher. Un écart de moins de 5 cm n'est pas un chevauchement : un arrondi de calcul (16,8 + 4,4) ne fait pas refuser le fichier.
4. Un couloir est une pièce, de type \`hall\`. Les pièces n'ont pas à couvrir tout l'étage : une zone sans pièce est admise.
5. Deux pièces du même étage n'ont pas le même nom.
6. Une prise ou une baie est posée **dans** la pièce qu'elle nomme.
7. Le fichier ne contient **ni identifiant technique, ni adresse IP, ni mot de passe**. Les équipements s'importent à part, par le fichier CSV de l'onglet Inventaire ; le câblage aussi, par son propre fichier (« Importer un câblage »). L'ordre est toujours : l'étage, puis les équipements, puis le câblage.
8. Le fond de plan (une image) ne va pas dans ce fichier : il s'ajoute sur la fiche de l'étage.

## 5. Ce que fait l'import

- **L'étage n'existe pas encore** dans ce bâtiment : il est créé, avec ses pièces, ses prises et ses baies.
- **L'étage existe déjà** (même bâtiment, même niveau) : il est mis à jour. Son nom et ses dimensions prennent les valeurs du fichier ; sa hauteur aussi, si le fichier en donne une.
- Une pièce est reconnue par son nom, sans tenir compte des majuscules, une prise par son repère. Une pièce reconnue prend **toutes** les valeurs du fichier : type, position, dimensions. Si vous ne connaissez pas celles d'une pièce existante, téléchargez d'abord l'étage.
- **L'import ne supprime jamais rien.** Une pièce, une prise ou une baie absente du fichier reste où elle est. Il ne modifie pas le stock : une baie créée décrit du matériel déjà en place.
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
> - Si une dimension n'est pas lisible sur le plan, ne l'invente pas : arrête-toi et demande-la-moi. Si je t'ai dit de faire au mieux, choisis, et dis-moi ce que tu as choisi.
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
> - Si une dimension ou une position me manque, ne l'invente pas : demande-la-moi. Si je t'ai dit de faire au mieux, choisis, et dis-moi ce que tu as choisi.
>
> Avant de répondre, vérifie que chaque face cite des sommets qui existent et que tout tient dans la pièce, et dis-moi en une ligne ce que tu as supposé.
`;
}

/* --- Les équipements : le fichier CSV de l'onglet Inventaire --- */
/* L'exemple de la règle : le panneau et le switch de la baie créée par l'exemple de l'étage, et une borne dans la salle de réunion */
const exempleEquipements = () => [
  'nom;modele;batiment;etage;piece;baie;u;x;y;ip;mac;numero_serie;firmware;date_installation;statut;notes',
  'PP-A3-01;Panneau de brassage 24 ports Cat6A 1U;;;;BAIE-A3-01;42;;;;;;;;;Panneau en haut de baie',
  'SW-A3-01;Catalyst 9200L-24P-4G;;;;BAIE-A3-01;41;;;;;;;;;Switch de l\'étage, sous le panneau',
  'AP-A3-01;U6-Pro;A;3e étage;Salle de réunion;;;16;2.5;;;;;;;Borne de la salle de réunion',
].join('\r\n');
function regleEquipements() {
  const statuts = Object.entries(DEVICE_STATUS).filter(([k]) => k !== 'retired').map(([, v]) => `« ${v.label} »`).join(', ');
  return `# NetCarto — décrire des équipements dans un fichier

Ce fichier ajoute des équipements à l'inventaire : switchs, panneaux de brassage, bornes, téléphones, serveurs. NetCarto l'importe depuis l'onglet **Inventaire**, bouton **Importer**, en choisissant « Équipements ».

Il s'écrit dans un tableur, à la main, ou se fait écrire par une IA. Les pièces et les baies doivent déjà exister : **importez l'étage d'abord**.

## 1. Le format

- **CSV**, en texte UTF-8 : une ligne par équipement, les colonnes séparées par un point-virgule. La virgule et la tabulation sont acceptées aussi.
- **La première ligne donne le nom des colonnes.** Leur ordre est libre. Une colonne inconnue est ignorée, et NetCarto le signale.
- Une cellule qui contient un point-virgule se met entre guillemets doubles.
- 5 000 lignes au plus par import.

## 2. Un exemple complet

Toutes les valeurs sont inventées. Cet exemple équipe la baie de l'exemple du fichier d'étage.

\`\`\`csv
${exempleEquipements().replace(/\r\n/g, '\n')}
\`\`\`

## 3. Les colonnes

| Colonne | Obligatoire | Valeur |
|---|---|---|
| \`nom\` | oui | Nom de l'équipement, unique dans toute la base (« SW-A3-01 ») |
| \`modele\` | oui | Nom d'un modèle du catalogue de NetCarto (onglet Matériel), avec ou sans la marque : « Catalyst 9200L-24P-4G », « Cisco Catalyst 9200L-24P-4G » |
| \`baie\` | pour un modèle qui se monte en baie | Nom d'une baie qui existe déjà |
| \`u\` | non | Emplacement dans la baie : le U le plus bas occupé par l'équipement, compté à partir de 1 en bas de la baie (« 41 » ou « U41 »). Vide : le plus haut emplacement libre |
| \`piece\` | pour un modèle hors baie | Nom de la pièce où il est posé (borne, téléphone, caméra) |
| \`batiment\`, \`etage\` | non | Code ou nom du bâtiment, nom ou niveau de l'étage. Facultatifs, mais conseillés pour un équipement hors baie, comme dans l'exemple : ils disent de quelle pièce il s'agit quand deux pièces portent le même nom |
| \`x\`, \`y\` | non | Position dans le repère de l'étage, en mètres, pour un équipement hors baie. Vides : le centre de la pièce |
| \`ip\` | non | Adresse IP, unique dans toute la base |
| \`mac\` | non | Adresse MAC, unique dans toute la base |
| \`numero_serie\`, \`firmware\`, \`notes\` | non | Textes libres |
| \`date_installation\` | non | \`AAAA-MM-JJ\` ou \`JJ/MM/AAAA\`. Vide : la date du jour |
| \`statut\` | non | ${statuts}. Vide : « ${DEVICE_STATUS.active.label} » |

## 4. Les règles

1. **Le modèle décide de l'emplacement.** Un switch, un panneau, un serveur se montent en baie : la colonne \`baie\` est obligatoire, \`piece\` reste vide. Une borne, un téléphone, une caméra se posent dans une pièce : \`piece\` est obligatoire, \`baie\` reste vide.
2. **Un équipement tient dans sa baie.** Un modèle de 2 U demande deux emplacements libres qui se suivent. Deux équipements ne se superposent pas.
3. **Les ports ne s'écrivent pas.** NetCarto les crée d'après le modèle, avec leurs noms (« Gi1/0/1 », « 1 », « Eth0 »). Ce sont ces noms que le fichier de câblage utilise.
4. **Un nom, une adresse IP, une adresse MAC ne servent qu'une fois**, dans la base comme dans le fichier.
5. **Une baie ou une prise murale n'est pas un équipement** : elles se décrivent dans le fichier d'étage.
6. Si vous ne connaissez pas une adresse IP, une adresse MAC ou un numéro de série, **laissez la cellule vide**. Elles se complètent ensuite sur la fiche de l'équipement.

## 5. Ce que fait l'import

- **Chaque ligne est jugée à part.** Avant d'importer, NetCarto montre les lignes acceptées et les lignes refusées, avec la raison de chaque refus.
- Les lignes acceptées sont importées en une seule opération : Ctrl+Z l'annule. Les lignes refusées sont laissées de côté : corrigez-les, puis réimportez-les seules.
- L'import **ajoute** des équipements. Il ne modifie pas un équipement existant : une ligne dont le nom est déjà pris est refusée.
- Le stock n'est pas modifié : le fichier décrit du matériel déjà en place.

## 6. Consigne à donner à une IA

À copier, avec cette règle entière, la liste des modèles du catalogue et celle des baies et des pièces.

> Tu écris la liste des équipements réseau d'un étage pour le logiciel NetCarto, au format CSV. Je te donne la règle du fichier, les modèles du catalogue, les baies et les pièces qui existent, et ce que je veux installer.
>
> Écris le contenu du fichier CSV, et rien d'autre, en respectant exactement cette règle.
>
> - Reprends les noms de modèle du catalogue tels qu'ils sont écrits. N'invente pas de modèle : s'il en manque un, dis-le-moi.
> - Place chaque équipement de baie à un emplacement libre, sans chevauchement ; mets les panneaux de brassage près des switchs qu'ils desservent.
> - N'invente ni adresse IP, ni adresse MAC, ni numéro de série : laisse ces cellules vides si je ne te les ai pas données.
> - S'il te manque une information (le modèle, la baie, le nombre de switchs), ne la devine pas : demande-la-moi. Si je t'ai dit de faire au mieux, choisis, et dis-moi ce que tu as choisi.
>
> Avant de répondre, vérifie que chaque ligne respecte les règles de la section 4, et dis-moi en une ligne ce que tu as supposé.
`;
}

/* --- Le câblage --- */
/* L'exemple de la règle : deux prises de l'exemple de l'étage, brassées sur le panneau et le switch de l'exemple des équipements, et la borne branchée sur sa prise */
const exempleCablage = () => ({
  format: 'netcarto-cablage', version: 1,
  liaisons: [
    { de: { prise: 'A3-001' }, vers: { equipement: 'PP-A3-01', port: '1' }, type: 'cat6a', longueur: 28 },
    { de: { equipement: 'PP-A3-01', port: '1' }, vers: { equipement: 'SW-A3-01', port: 'Gi1/0/1' }, type: 'patch', longueur: 1 },
    { de: { prise: 'A3-010' }, vers: { equipement: 'PP-A3-01', port: '2' }, type: 'cat6a', longueur: 19 },
    { de: { equipement: 'PP-A3-01', port: '2' }, vers: { equipement: 'SW-A3-01', port: 'Gi1/0/2' }, type: 'patch', longueur: 1 },
    { de: { equipement: 'AP-A3-01', port: 'Eth0' }, vers: { prise: 'A3-010' }, type: 'patch', longueur: 3 },
  ],
});
/* Le fichier d'exemple, mis en forme : une liaison par ligne */
function texteExempleCablage() {
  const e = exempleCablage(), ligne = o => '    ' + JSON.stringify(o).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/\{"/g, '{ "').replace(/([^ ])\}/g, '$1 }');
  return ['{', `  "format": ${JSON.stringify(e.format)},`, `  "version": ${e.version},`, '  "liaisons": [', e.liaisons.map(ligne).join(',\n'), '  ]', '}'].join('\n');
}
function regleCablage() {
  const types = Object.entries(CABLE_TYPES).map(([k, v]) => `| \`${k}\` | ${v.label} | ${v.fiber ? 'ports optiques (SFP, SFP+, LC)' : 'ports RJ45 et prises murales'} |`).join('\n');
  return `# NetCarto — décrire un câblage dans un fichier

Ce fichier décrit des liaisons : quelle prise murale arrive sur quel port de panneau de brassage, quel cordon relie ce panneau à quel port de switch, quel appareil est branché sur quelle prise. NetCarto l'importe, le contrôle, puis trace les liaisons.

Il s'écrit à la main, ou se fait écrire par une IA. Les prises et les équipements doivent déjà exister : **importez d'abord l'étage, puis les équipements**. Cette règle dit exactement ce que NetCarto accepte.

## 1. Le principe

- **Une liaison est un câble**, entre deux extrémités.
- **Une extrémité** est une prise murale, désignée par son repère, ou un port, désigné par le nom de son équipement et son propre nom.
- Une prise murale et un port de panneau de brassage laissent passer le signal : ils ont **un câble de chaque côté**. Une liaison complète est donc une suite de câbles :

  appareil → *cordon* → prise murale → *câble dans le mur* → port du panneau → *cordon* → port du switch

- Le fichier est un texte en UTF-8, sans marque en tête.

## 2. Un exemple complet

Toutes les valeurs sont inventées. Cet exemple câble l'étage et les équipements des exemples du fichier d'étage et du fichier d'équipements.

\`\`\`json
${texteExempleCablage()}
\`\`\`

Il décrit deux prises brassées jusqu'au switch, et une borne branchée sur la seconde.

## 3. Les champs

Le fichier commence toujours par \`"format": "netcarto-cablage"\` et \`"version": 1\`, puis donne la liste \`"liaisons"\`.

Une clé que NetCarto ne connaît pas fait refuser le fichier. Pour laisser une note, commencez la clé par un tiret bas (\`"_note": "relevé du 12 mars"\`) : elle est ignorée, à la racine du fichier comme dans une liaison ou une extrémité.

### Une liaison

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`de\` | oui | Une extrémité |
| \`vers\` | oui | L'autre extrémité. L'ordre entre \`de\` et \`vers\` ne compte pas |
| \`type\` | oui | L'un des types ci-dessous |
| \`longueur\` | non | En mètres, de 0.1 à 10000. Sans valeur, NetCarto inscrit 2 m : c'est juste pour un cordon, faux pour un câble dans le mur. Pour celui-ci, donnez la longueur réelle, ou une estimation (la distance sur le plan entre la prise et la baie, plus les montées et les descentes) |

### Une extrémité

| Forme | Désigne |
|---|---|
| \`{ "prise": "A3-001" }\` | La prise murale qui porte ce repère |
| \`{ "equipement": "SW-A3-01", "port": "Gi1/0/1" }\` | Ce port de cet équipement. Le nom du port est celui que NetCarto affiche ; un port de panneau s'appelle « 1 », « 2 »… et peut s'écrire sans guillemets |

Les majuscules ne comptent pas dans un repère, un nom d'équipement ou un nom de port.

### Les types de câble

| \`type\` | Signifie | Se branche sur |
|---|---|---|
${types}

En pratique : \`cat6a\` entre une prise murale et le port du panneau où elle arrive ; \`patch\` pour tout cordon RJ45, du panneau au switch comme de l'appareil à la prise.

## 4. Les règles

Ce sont celles de la fenêtre « Connecter » de NetCarto : ce qu'elle refuse à la main, le fichier le refuse aussi.

1. Les deux extrémités **existent déjà** dans NetCarto.
2. **Un port d'équipement actif** (switch, borne, téléphone, serveur) **ne reçoit qu'un câble.**
3. **Une prise murale ou un port de panneau reçoit deux câbles au plus : un de chaque côté.** L'un va vers un autre élément passif (prise ↔ panneau : le câble dans le mur), l'autre vers un port actif (le cordon). Deux câbles du même côté sont refusés.
4. **Deux prises murales ne se relient pas directement.**
5. Un câble ne relie pas **deux ports du même équipement**, ni un élément à lui-même.
6. Un câble ne relie pas **du cuivre à de la fibre**, et son type convient à ses extrémités (tableau ci-dessus).
7. Une même liaison ne s'écrit qu'une fois dans le fichier.
8. Un équipement retiré du service ne se câble pas.
9. Le fichier ne contient **ni identifiant technique, ni adresse IP, ni mot de passe**.

## 5. Ce que fait l'import

- **La liaison n'existe pas** : elle est créée.
- **La liaison existe déjà**, entre les deux mêmes extrémités : elle est laissée telle quelle, ou mise à jour si le type ou la longueur du fichier diffèrent. Un fichier réimporté ne double rien.
- **L'import ne débranche jamais rien.** Une liaison absente du fichier reste en place. Pour déplacer un cordon, débranchez-le d'abord dans NetCarto.
- Quand une liaison relie de bout en bout deux ports actifs, NetCarto les passe « actifs », comme lors d'un branchement à la main.
- Avant d'importer, NetCarto montre ce qui va être créé et modifié. L'import est une seule opération : Ctrl+Z l'annule.
- Un fichier refusé n'est jamais importé à moitié. NetCarto dit quelle liaison pose problème, et pourquoi.

Pour **reprendre un câblage existant**, téléchargez-le depuis la fenêtre d'import (« Télécharger le câblage ») : le fichier obtenu suit cette règle.

## 6. Consigne à donner à une IA

À copier, avec cette règle entière, la liste des prises, celle des équipements avec leurs ports, et ce que vous voulez relier.

> Tu décris le câblage d'un étage pour le logiciel NetCarto. Je te donne la règle du fichier, les prises murales, les équipements avec le nom de leurs ports, et ce que je veux relier.
>
> Écris un fichier JSON, et rien d'autre, qui respecte exactement cette règle.
>
> - Reprends les repères de prise, les noms d'équipement et les noms de port tels qu'ils sont écrits. N'en invente aucun.
> - Pour brasser une prise jusqu'à un switch, écris deux liaisons : la prise vers un port du panneau (\`cat6a\`), puis ce même port du panneau vers un port du switch (\`patch\`).
> - Utilise les ports dans l'ordre, sans en employer un deux fois du même côté.
> - Si je ne t'ai pas dit sur quel panneau ou quel switch arrive une prise, ne le devine pas : demande-le-moi. Si je t'ai dit de faire au mieux, choisis, et dis-moi ce que tu as choisi.
> - Donne à chaque câble sa longueur réelle si je te l'ai dite. Sinon, estime-la d'après le plan, et dis-moi que c'est une estimation.
> - N'ajoute aucune clé qui n'est pas dans la règle.
>
> Avant de répondre, vérifie toi-même les règles de la section 4, et dis-moi en une ligne ce que tu as supposé.

## 7. Ce que cette version ne décrit pas

- Le chemin que suit un câble dans le bâtiment (chemins de câbles, goulottes).
- Le réglage des ports : VLAN, alimentation PoE, description. Ils se règlent sur la fiche du port.
- La couleur et l'étiquette d'un câble : NetCarto choisit la couleur d'après le type, ou d'après le VLAN pour un cordon.
`;
}

export { exempleCablage, exempleEquipements, exempleEtage, exempleModele, regleCablage, regleEquipements, regleImport, regleModele, texteExemple, texteExempleCablage };
