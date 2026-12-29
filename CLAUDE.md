# Consignes pour Claude — projet NetCarto

Ce dépôt contient **NetCarto** : un outil web de cartographie, d'inventaire et de gestion du matériel réseau physique. NetCarto est un logiciel serveur (dossier `serveur/` : serveur Node.js, API, base SQLite) dont l'interface (`index.html`, `css/`, `js/`) fonctionne aussi seule, en démonstration hors ligne.

Ce dépôt est **public** et ne contient que la solution. La branche de référence est `main`.

## Où est le suivi du projet

Le suivi n'est pas dans ce dépôt. Il est dans le dépôt **privé** `DevaradjaLessy/suivie_projet_general`, dossier `NetCarto` :

- `00 - Mémoire/MEMOIRE.md` : la mémoire de travail (consignes permanentes de l'utilisateur, façons de faire, tâches planifiées) ;
- `01 - Suivi/SUIVI.md` : la référence du projet (cahier des charges, décisions de conception, plan par lots, rappels, journal des demandes) ;
- `01 - Suivi/Journal des mises à jour.md` : chaque mise à jour, tirée de l'historique de ce dépôt ;
- `02 - Audits/` : l'audit d'usage ;
- `03 - Bible de connaissance/Bible NetCarto.html` : le guide complet de la solution.

Les sections de `SUIVI.md` citées plus bas (3.1, 3.14, 3.28…) sont celles de ce fichier.

## À faire au début de chaque session

1. Rattache le dépôt de suivi à la session, puis lis `NetCarto/00 - Mémoire/MEMOIRE.md` et `NetCarto/01 - Suivi/SUIVI.md` en entier.
2. Suis les « Instructions pour une nouvelle session Claude » (section 1 de `SUIVI.md`) : prends le prochain lot à faire, réalise-le, teste-le, puis mets `SUIVI.md` à jour.
3. Si l'utilisateur fait une nouvelle demande, ajoute-la au journal des demandes de `SUIVI.md`.
4. Quand une fonction change, mets à jour la partie concernée de la bible de connaissance.
5. Une consigne durable de l'utilisateur, ou une information utile à une prochaine session, s'écrit dans `MEMOIRE.md` : le dépôt de suivi sert de mémoire.

## Règles permanentes

- Données **uniquement fictives** dans ce dépôt : il est public. Aucun mot de passe ni secret, seulement des fichiers d'exemple.
- **Rien du dépôt de suivi ne vient dans ce dépôt** : ni plan, ni photo, ni relevé, ni nom ou adresse d'équipement réel. Le dépôt de suivi contient des informations sensibles.
- Suivre l'ordre des lots de la section 4 de `SUIVI.md` et les décisions de la section 3.14. Écrire les tests avant le code.
- Interface : modules JavaScript natifs (section 3.1 de `SUIVI.md`), sans outil de build. Un fichier = un rôle ; les imports et exports sont explicites. Elle doit continuer de fonctionner sans serveur (mode démonstration).
- Serveur : tout accès à la base passe par `serveur/donnees/` ; pas de SQL ailleurs. Le code reste portable (Linux, Windows, macOS) : aucun chemin ni commande propre à un système, les dossiers viennent de la configuration. Toute opération en plusieurs étapes est une transaction.
- Tout ce qui est propre à un système vit dans `installation/`, jamais dans `serveur/` ni dans `js/` : Linux dans `installation/docker/` et `installation/linux/` (image Docker, scripts Debian et Ubuntu, service systemd), Windows dans `installation/windows/` (archive, scripts PowerShell, lanceur du service). Une suppression de dossier dans un script passe par `supprimer_dossier` (`installation/linux/commun.sh`). Après une modification de `installation/`, lancer `node --test --test-concurrency=1 "installation/tests/*.test.js"` sur une machine où Docker est disponible. Les essais contre de vrais logiciels (`snmp-reel`, `zabbix-reel`, `smtp-reel`) sont ignorés sans serveur d'essai ; chacun dit en tête les variables à donner. `snmp-releves` rejoue des relevés SNMP de vrais équipements (dossier donné par `NETCARTO_TEST_RELEVES`) ; ces relevés appartiennent à d'autres projets et n'entrent pas dans ce dépôt.
- Installation Windows (`installation/windows/`) : les scripts visent le PowerShell 5.1 de Windows, portent la marque UTF-8 en tête (sans elle, les accents sont abîmés) et désignent les comptes par leur identifiant (`S-1-5-19`), jamais par un nom qui dépend de la langue. Une suppression de dossier passe par `Supprimer-DossierNetCarto` (`commun.ps1`). Les réglages `installation/windows/netcarto.toml` gardent les mêmes clés que `installation/netcarto.toml`. Ce qui peut s'écrire en Node.js s'écrit en Node.js (`service.js`, `essai.js`, `fabriquer.js`) : cela s'essaie partout. L'installation réelle ne s'essaie que sur les machines Windows de GitHub (`.github/workflows/windows.yml`) : après une modification de `installation/windows/`, pousser sur la branche de travail et lire ce contrôle avant de livrer. Aucune machine de l'entreprise de l'utilisateur ne sert aux essais.
- Three.js `0.160.0`, copie locale dans `js/vendor/three/` (ne pas modifier ces fichiers) ; aucune autre bibliothèque sans décision notée dans `SUIVI.md`. La page ne doit appeler aucune adresse extérieure : le serveur pose une politique de sécurité du contenu qui l'interdit.
- Le dossier `connecteurs/` contient le module de supervision (PRTG, SNMP, Zabbix, JSON, simulation), utilisé par le serveur. Il reste en lecture seule et se teste contre des simulateurs.
- Interface et commentaires du code en français. Palette « Ardoise et vert », en deux thèmes au choix de l'utilisateur : sombre (par défaut) et clair. Toute couleur d'interface passe par une variable CSS de `css/style.css`, jamais par une valeur en dur.
- L'interface doit rester utilisable sur téléphone (règles regroupées à la fin de `css/style.css`, seuil 900 px). Vérifier aussi en largeur 390 px.
- Node.js 26 (minimum : `NODE_MINIMUM` dans `installation/linux/commun.sh`). Si la machine de travail a une version plus ancienne, prendre l'archive officielle de la branche 26 sur nodejs.org, vérifier sa somme, et lancer les suites avec elle. Les lanceurs ne portent plus `--disable-warning` : un avertissement de Node.js doit se voir.
- Le numéro de version est dans `js/config.js` (`APP.version`) ; `serveur/package.json`, `connecteurs/package.json`, `tests/package.json`, leurs fichiers de verrouillage, l'étiquette du `Dockerfile` et `VERSIONS.md` portent le même (`serveur/tests/exploitation.test.js` le vérifie). Le relever à chaque livraison, avec une entrée dans `VERSIONS.md`.
- Lancer les trois suites avant chaque commit : `npm test` dans `tests/` (interface, Chromium via Playwright), dans `serveur/` et dans `connecteurs/`. Ne pas lancer deux suites de navigateur en même temps : elles se font échouer l'une l'autre par manque de processeur. Ajouter un scénario pour chaque nouvelle fonction. Voir la note technique 3.9 de `SUIVI.md`.
- Tout fichier importé est contrôlé par `Store.validate` : chaque champ a son type dans `js/forme.js`, pendant de `serveur/donnees/schema.js`. Une nouvelle donnée s'ajoute aux deux ; `serveur/tests/forme.test.js` échoue si le serveur accepte une valeur que l'interface refuse. Chaque scénario d'interface se termine par ce contrôle sur la base qu'il laisse. Un fichier que l'utilisateur prépare hors de NetCarto (étage, fichier 3D d'une pièce) a sa règle dans `js/services/regle-import.js` : le texte est produit par le code, affiché dans la fenêtre d'import et téléchargeable ; un essai importe l'exemple qu'il contient. Changer ce que l'import accepte, c'est changer la règle dans le même enregistrement. Une règle de saisie que l'interface applique (câble, pièce, prise, VLAN, ports d'un équipement) s'applique aussi au serveur, dans `serveur/donnees/regles.js`, avec son essai dans `serveur/tests/regles-lot.test.js` : un script qui écrit par l'API ne passe pas par l'interface. Ces règles ne jugent que ce qu'un lot crée ou change, pour qu'une base ancienne reste modifiable.
- Sécurité (`SECURITE.md`, section 3.28 de `SUIVI.md`) : tout texte venu de la base passe par `esc()` avant d'entrer dans la page ; une valeur insérée dans un style ou une image a une forme imposée, dans `Store.validate` et dans `serveur/donnees/schema.js` ; un export CSV passe par `csvCell` ; une route sans session passe par la limite par adresse. Le scénario « aucun texte saisi n'est interprété comme du code » doit rester vert. Une table de constantes dont la clé peut venir de la base, d'un fichier ou d'une supervision passe par `sansHeritage` (`js/config.js`) ; côté serveur, la clé se contrôle par `Object.hasOwn`. Un texte reçu d'une supervision est coupé par `borne` avant toute expression régulière, et ramené à une ligne par `uneLigne` avant d'aller au journal (`connecteurs/lib/contrat.js`).
