/* La règle des fichiers que NetCarto importe pour décrire un étage, écrite pour être lue par une personne et donnée à une IA.
   Elle est affichée dans la fenêtre d'import et se télécharge en Markdown.

   Le texte est produit ici, à partir des listes du code (types de pièce, usages de prise) : il ne peut pas annoncer une valeur que
   NetCarto refuserait. Un essai (serveur/tests/etage-fichier.test.js) importe l'exemple qu'il contient. Toutes les valeurs sont inventées. */
import { OUTLET_USAGE, ROOM_TYPES } from '../config.js';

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
- La position d'une prise ou d'une baie se donne dans le repère de l'étage, pas dans celui de sa pièce.

## 2. Un exemple complet

Toutes les valeurs sont inventées.

\`\`\`json
${texteExemple()}
\`\`\`

## 3. Les champs

Le fichier commence toujours par \`"format": "netcarto-etage"\` et \`"version": 1\`.

Une clé que NetCarto ne connaît pas fait refuser le fichier : une faute de frappe se voit tout de suite. Pour laisser une note, commencez la clé par un tiret bas (\`"_note": "relevé sur le plan du 12 mars"\`) : elle est ignorée.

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
| \`x\`, \`y\` | oui | Position, à l'intérieur de sa pièce |
| \`usage\` | oui | L'un des usages ci-dessous |

| \`usage\` | Signifie |
|---|---|
${usages}

### Une baie (facultatif)

Le fichier **place** une baie qui existe déjà dans NetCarto ; il n'en crée pas. Une baie s'ajoute dans l'onglet Matériel, avec son modèle.

| Champ | Obligatoire | Valeur |
|---|---|---|
| \`nom\` | oui | Nom exact d'une baie déjà installée à cet étage |
| \`piece\` | oui | Nom d'une pièce de l'étage |
| \`x\`, \`y\` | oui | Position, à l'intérieur de sa pièce |

Elles s'écrivent dans une liste \`"baies"\`, à la suite de \`"prises"\`, par exemple : \`{ "nom": "BAIE-A3-01", "piece": "Local technique", "x": 21, "y": 1.5 }\`.

## 4. Les règles

1. Une pièce est un **rectangle**, aux côtés parallèles à ceux de l'étage. Une pièce en L se décrit par deux rectangles (« Open space nord », « Open space sud »).
2. Une pièce **ne dépasse pas** de l'étage.
3. Deux pièces **ne se chevauchent pas**. Elles peuvent se toucher.
4. Un couloir est une pièce, de type \`hall\`.
5. Deux pièces du même étage n'ont pas le même nom.
6. Une prise ou une baie est posée **dans** la pièce qu'elle nomme.
7. Le fichier ne contient **ni identifiant technique, ni adresse IP, ni mot de passe**. L'inventaire des équipements s'importe à part, par le fichier CSV de l'onglet Inventaire.
8. Le fond de plan (une image) ne va pas dans ce fichier : il s'ajoute sur la fiche de l'étage.

## 5. Ce que fait l'import

- **L'étage n'existe pas encore** dans ce bâtiment : il est créé, avec ses pièces et ses prises.
- **L'étage existe déjà** (même bâtiment, même niveau) : il est mis à jour. Une pièce est reconnue par son nom, une prise par son repère.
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
- Le mobilier.
`;
}

export { exempleEtage, regleImport, texteExemple };
