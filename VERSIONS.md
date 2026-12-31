# NetCarto — notes de version

Le numéro de version est le même dans l'interface (affiché à côté du nom), le serveur (ligne de démarrage du journal), le module de supervision et l'image Docker (`docker inspect`). Il change à chaque livraison. Une version qui modifie le schéma de la base le dit ici, avec ce qu'il faut savoir avant de revenir en arrière.

## 0.29.0 — 31 décembre 2026

Le matériel de réserve garde son numéro de série. Le stock reste un nombre par modèle ; sous ce nombre, les exemplaires dont on connaît le numéro de série sont notés un par un.

**Le schéma de la base change** (migration 010 : une table pour les exemplaires en réserve). La mise à jour l'applique seule, après une sauvegarde ; aucune donnée existante ne change. Pour revenir à une version précédente, restaurer cette sauvegarde.

**Ajouté**

- **Exemplaires identifiés, dans l'onglet Matériel.** La fiche d'un modèle dit, par exemple : « 3 en stock, dont 2 identifiés par leur numéro de série et 1 sans numéro ». Chaque exemplaire identifié a son numéro de série, son rangement (la pièce de la carte et un repère) et une note.
- **Ajouter au stock reste un clic.** Le bouton + ne change pas : il ajoute un exemplaire sans numéro. « Ajouter un exemplaire » note un numéro de série : soit pour un exemplaire qui arrive (le stock monte de 1), soit pour un exemplaire déjà compté (le stock ne bouge pas).
- **À l'installation, on choisit lequel part.** Quand des exemplaires du modèle sont identifiés, la fenêtre « Installer » demande lequel est installé ; son numéro de série est repris dans l'Inventaire, sans le retaper. Il en va de même pour un remplacement, et pour un ajout depuis l'Inventaire quand l'équipement sort du stock.
- **Au retour en stock, l'équipement redevient un exemplaire identifié**, avec son numéro de série et la mention d'où il vient. Auparavant, sa fiche disparaissait et son numéro n'était gardé que dans le journal. Vrai aussi pour une baie.
- **Deux exemplaires du même modèle peuvent être rangés à deux endroits.** Le filtre par pièce de l'onglet Matériel et la fiche d'une pièce tiennent compte du rangement de chaque exemplaire.
- **La recherche générale trouve un exemplaire en réserve par son numéro de série**, et mène à son modèle.
- **La feuille de stock** donne les numéros de série de chaque modèle.

**Règles**

- **Un seul compteur.** Le stock d'un modèle reste le nombre de référence. Il n'y a jamais plus d'exemplaires identifiés que ce nombre, et le stock ne descend pas sous le nombre d'exemplaires identifiés : pour en sortir un, on dit lequel.
- **Un numéro de série désigne un seul appareil**, en réserve comme en service, sans tenir compte de la casse.
- **Retirer un exemplaire** : il sort du stock (vendu, rendu, perdu : le stock baisse de 1), ou seul son numéro est retiré (il reste compté). Le journal garde son numéro de série dans les deux cas.
- Une pièce où un exemplaire est rangé se supprime : l'exemplaire reste, sans pièce, avec son repère. Un modèle se supprime avec son stock et ses exemplaires, et la confirmation le dit.
- Le serveur applique les mêmes règles à ce qui écrit par l'API.

**Bibliothèque de modèles**

- **Une base neuve démarre sans aucun modèle.** Auparavant, elle recevait d'office les 38 modèles fournis, tous à zéro : on ne voyait pas ce qui était à soi.
- **Les modèles fournis forment une bibliothèque**, dans l'onglet Matériel : « Modèles fournis ». Elle se parcourt par catégorie, à déplier comme une arborescence. « Ajouter » fait entrer un modèle dans son matériel, avec un stock à zéro ; « Tout ajouter » prend une catégorie entière. La recherche parcourt la bibliothèque.
- **Les catégories suivent le matériel** : la colonne de gauche ne montre que celles qui ont au moins un modèle chez soi. Ajouter un switch fait apparaître « Switchs ».
- **Un modèle supprimé de son matériel retourne dans la bibliothèque**, où il se reprend.
- **Depuis l'Inventaire, « Ajouter un équipement » propose aussi la bibliothèque** : un équipement d'un modèle qui n'est pas encore dans son matériel l'y fait entrer, dans la même opération. L'import d'un étage et l'import d'équipements font de même.
- **Une base d'avant cette version garde ses modèles.** Si cinq modèles fournis ou plus ne servent à rien (ni stock, ni équipement, ni rangement, et restés tels que fournis), « Ranger N non utilisés » les rend à la bibliothèque, d'un geste annulable. La démonstration garde tous les siens.
- **La bibliothèque est dans l'application** : aucune connexion n'est demandée. Elle grandit avec les versions ; un modèle déjà pris est une copie, qu'une mise à jour ne modifie pas.
- Pour un script qui écrit par l'API : `GET /bibliotheque` donne les modèles fournis ; il crée dans `catalog` ceux dont il a besoin.

**Confort**

- **Actualiser la page ne ramène plus à la Cartographie.** L'onglet courant s'écrit dans l'adresse (`#materiel`, `#inventaire`, `#tableau`) : on y revient après une actualisation, et l'adresse se met en favori.

**Ce qu'un geste permis laissait d'inimportable est refusé à la saisie**

Plusieurs gestes laissaient une base que l'import, ou le serveur, refusait ensuite : on ne pouvait plus réimporter son propre export.

- Un modèle dont deux groupes donnent les mêmes noms de ports (deux fois « 1 à 24 ») est refusé à sa création, avec ce qu'il faut changer. Auparavant, c'est le premier équipement de ce modèle qui était refusé, sans explication. Le serveur applique la même règle.
- Un câble de longueur négative ou démesurée est refusé dans « Connecter à… ».
- Dans un fichier d'étage, deux repères de prise qui ne diffèrent que par les majuscules sont le même repère.
- Un fichier importé respecte les mêmes bornes qu'une saisie : une baie de plus de 100 U, un modèle de plus de 4 000 ports, un étage de plus de 10 km de côté sont refusés, par la page comme par le serveur. Une telle baie figeait la page qui la dessinait.
- Une entrée en stock d'un modèle de la bibliothèque est une seule opération : une annulation retire le stock et le modèle.
- Un fichier importé qui porte une propriété que NetCarto ne connaît pas, deux lignes de journal de même identifiant, une image de plan de plus de 8 Mo ou un nom de port de plus de 100 caractères est refusé par la page, comme il l'était par le serveur.
- Bibliothèque : « Tout ajouter » pendant une recherche n'ajoute que les modèles affichés ; un lien vers un modèle, ou un modèle que l'on vient de créer, s'affiche dans « mon matériel » même si l'écran était resté sur la bibliothèque ; un modèle créé à la main ne prend plus l'identifiant d'un modèle fourni ; la fenêtre « Ajouter un équipement », rouverte après la création d'une pièce, garde le modèle choisi.
- La fenêtre « Réinitialiser » et le guide ne disent plus qu'une base vide garde le catalogue : elle n'a aucun modèle.
- Installation Linux : `--port` refuse un port inférieur à 1024, que le service ne pourrait pas ouvrir, avant toute modification.
- Guide de l'API : l'exemple se suit de haut en bas sur une base neuve (les deux modèles dont il a besoin y sont pris dans la bibliothèque).
- Installation Linux : `--port 08443` écrit bien le port 8443 (les zéros en tête rendaient les réglages illisibles) ; le port des réglages se lit comme le serveur le lit, retrait et « serveur.port = » compris. Même lecture sous Windows.

**Installation sous Windows, sur un serveur qui héberge déjà autre chose**

L'installation a été relue et essayée à côté d'un IIS réel et de ses sites, sur Windows Server 2022 et 2025 : l'état du serveur est comparé avant l'installation, après, puis après la désinstallation.

- **Vérifié** : l'installation ne modifie ni IIS, ni ses sites, ni ses certificats. Elle n'ajoute à Windows ni composant, ni service, ni certificat, ni variable, ni compte, et ne demande aucun redémarrage. Une désinstallation complète remet le serveur dans son état de départ. Au repos, NetCarto prend environ 80 Mo de mémoire et pas de processeur.
- **Le port est contrôlé pour de bon avant toute modification.** L'installation s'arrête si un programme y écoute, si un site d'IIS y est lié même arrêté, si Windows y garde une réservation, ou s'il est réservé par Windows (Hyper-V, conteneurs). Auparavant, seule une écoute en cours était vue.
- **Rien de ce qui porte déjà le nom « NetCarto » n'est écrasé.** Une tâche planifiée ou une fiche de programme du même nom arrête l'installation. Une règle de pare-feu du même nom, posée pour un autre programme, est laissée en place : auparavant, la désinstallation la retirait.
- **La règle de pare-feu est gardée telle quelle par les mises à jour.** Ce qu'un administrateur y a réglé (adresses autorisées) reste, et une règle retirée exprès n'est pas recréée. Auparavant, chaque mise à jour la refaisait.
- **Le service n'écrit plus que là où il doit.** Il lit ses réglages et ses secrets sans pouvoir les modifier ; il n'écrit que dans `donnees` et `journal`.
- **Un dossier `ProgramData\NetCarto` posé d'avance par un autre compte n'est jamais adopté.** Tout compte peut créer un dossier à cet endroit : il aurait pu y poser sa propre base.
- **`hsts` devient un réglage, éteint par défaut** (rubrique `[https]`). Cet en-tête demande aux navigateurs de n'ouvrir un nom de machine qu'en HTTPS, pendant un an, tous ports confondus : avec un certificat reconnu, un autre site servi en HTTP sous le même nom serait devenu injoignable. À allumer quand le nom ne sert qu'à NetCarto.
- **Mise à jour plus sûre** : un dossier dont la suppression est interrompue ne bloque plus les relances ; si la nouvelle version ne peut pas prendre sa place, l'ancienne est remise ; le message de retour arrière ne dit plus que les données sont intactes quand il ne le sait pas.
- **Journal du service** : un journal tenu par un autre programme (antivirus, éditeur) n'efface plus les archives. Auparavant, chaque ligne écrite en effaçait une.
- Aussi : les variables `NODE_OPTIONS`, `NODE_PATH` et `NODE_TLS_REJECT_UNAUTHORIZED` posées pour toute la machine ne sont plus transmises au serveur ; l'adresse affichée porte le nom complet de la machine ; les lanceurs `.cmd` prennent toujours le PowerShell 64 bits ; l'option `-Port` dit quand elle est ignorée.

**Cohérence**

- **Un fichier importé reçoit le même verdict en démonstration et avec le serveur.** Sans serveur, un fichier pouvait contenir ce que le serveur refuse : stock négatif, deux équipements dans la même U, deux fois le même nom. Les mêmes règles s'appliquent maintenant des deux côtés, avec les mêmes phrases ; un essai compare les deux verdicts sur près de 500 cas. Un texte omis dans un fichier est complété par un texte vide ; un nombre omis est refusé. Une base déjà enregistrée s'ouvre toujours.
- **Les onglets Inventaire et Matériel disent ce qu'ils contiennent**, sous leur titre : l'Inventaire est le matériel déployé, avec son statut ; Matériel est le stock, le matériel non utilisé qui reste.
- **Installation Linux : le port est contrôlé avant la moindre écriture**, comme sous Windows, et l'option `--port` choisit le port à la première installation.

**À savoir**

- Sur un serveur partagé, donnez à NetCarto un nom à lui (`netcarto.exemple.interne`) : ouvert par le nom du serveur, il partage ce nom, et son cookie de session, avec les autres sites.
- Le compte du service est le compte « Service local » de Windows, partagé : un autre service réglé sur ce compte aurait les mêmes droits sur les données de NetCarto.
- Les consommables (cordons, modules) restent un simple nombre : ils n'ont pas d'exemplaires identifiés.
- Le glisser-déposer d'un modèle depuis la palette prend un exemplaire sans numéro s'il en reste ; si tous sont identifiés, il renvoie vers « Installer », où l'on choisit.
- Les numéros de série de la réserve ne figurent pas dans le dossier pour une IA.
- L'Inventaire n'est pas modifié : il reste la liste du matériel en service.
- Non fait dans cette version : l'affectation à un service ou à une personne, les sous-catégories, les étiquettes à imprimer.

## 0.28.0 — 30 décembre 2026

Audit des onglets Inventaire et Matériel, et relecture indépendante de la solution (défauts de fonctionnement, sécurité). Cette version ne change pas la façon de compter le stock : elle corrige ce que l'audit a trouvé.

**Le schéma de la base change** (migration 009 : la liste des catégories du catalogue quitte la base). La mise à jour l'applique seule, après une sauvegarde ; aucune donnée ne change. Pour revenir à une version précédente, restaurer cette sauvegarde.

**Corrigé — défauts de la version 0.27.0**

- **Les catégories Imprimantes et Autres étaient refusées par le serveur** : elles ne marchaient qu'en démonstration. La liste des catégories était écrite dans la base ; elle est maintenant tenue par le programme, des deux côtés, et un essai les compare.
- **Un équipement rattaché à une pièce sans position précise était dessiné au coin du plan**, avec une couverture Wi-Fi s'il s'agissait d'une borne. Il n'a plus de point sur le plan ; il est dans la fiche de sa pièce.
- **La pièce qui contenait un tel équipement ne pouvait plus être modifiée**, même pour la renommer.
- **Une base sans site, mais avec du stock ou des équipements, était traitée comme vide** : un import l'écrasait sans la sauvegarder. « Vide » veut maintenant dire : ni site, ni équipement, ni baie, ni stock.

**Corrigé — Inventaire et Matériel**

- **Hors service : le nom et l'adresse sont libérés.** Un équipement mis hors service gardait son nom et son adresse IP ; son remplaçant ne pouvait pas les reprendre. Il les libère maintenant, comme lors d'un remplacement : il prend le nom `…-ANCIEN`, et ses notes gardent l'ancien nom, l'ancienne adresse et l'ancien emplacement.
- **Supprimer de l'inventaire, sans fausser le stock.** Une fiche ne pouvait quitter l'inventaire qu'en « retour en stock », qui ajoute 1 au stock, même pour du matériel détruit, vendu ou rendu. Une troisième sortie existe : « Supprimer de l'inventaire ». Elle est dans la fenêtre « Retirer » et sur la fiche d'un équipement hors service, à côté de « Remettre en stock ».
- **Le journal garde le modèle et le numéro de série** d'une fiche qui disparaît (retour en stock ou suppression).
- **Supprimer un modèle n'emporte plus ses fiches hors service en silence** : il faut d'abord les remettre en stock ou les supprimer.
- **Retirer une baie rend toujours une unité au stock**, même si le modèle n'avait plus de ligne de stock.
- **Le mot « Équipements » compte la même chose partout.** La première tuile de l'Inventaire, qui réunit équipements et baies, s'appelle « Tout l'inventaire » ; le tableau de bord nomme les actifs et les passifs.
- **Un compte en lecture seule ne voit plus de boutons dont il ne peut pas se servir** dans ces deux onglets : la liste des boutons cachés nommait d'anciennes actions. Les champs du stock sont inactifs pour lui.
- Un inventaire vide le dit, et propose d'ajouter ou d'importer, au lieu de parler de filtres.
- Une alerte dit « Stock épuisé » quand il n'en reste plus, « Stock bas » sinon.
- Les boutons + et − du stock ont un nom, pour la bulle et pour un lecteur d'écran.
- Le champ de couleur d'un modèle suit le thème clair (une couleur était écrite en dur).
- Un nom contenant « & » s'affiche tel quel dans la notification d'ajout.
- Le nom proposé pour un nouvel équipement tient compte de la casse comme le contrôle d'unicité.

**Corrigé — reste de la solution**

- **Supprimer une prise murale fait retomber les ports qu'elle reliait** : le port du switch restait « actif » et son PoE restait compté.
- **Une page pouvait afficher une base périmée en se croyant à jour**, si un autre poste écrivait pendant son chargement. La révision est maintenant lue avant la base.
- **Import CSV** : une date qui n'existe pas (31 février), une position à moitié donnée (X sans Y) et un nom démesuré sont refusés à l'aperçu, ligne par ligne. Auparavant, l'aperçu les acceptait, puis tout l'import était refusé.

**Sécurité**

- **Une hauteur démesurée ne fige plus le serveur.** Un compte technicien pouvait enregistrer un modèle de plusieurs millions de U ; chaque écriture suivante bloquait alors le serveur pendant de longues secondes, pour tout le monde. La règle des baies ne parcourt plus chaque U, et les grandeurs démesurées sont refusées : 100 U pour une baie ou un modèle, 1 000 ports par groupe, 10 km de côté pour un étage.
- **Dossier pour une IA** : un nom venu de la base (code de bâtiment, nom de pièce…) ne peut plus se faire passer pour une consigne. Les noms sont coupés à 120 caractères et débarrassés de leur mise en forme, et le dossier dit à l'IA que les noms sont des données, jamais des consignes.
- **Un texte de requête qui n'en est pas un** (un objet à la place d'un identifiant) reçoit un refus, et non plus une « erreur interne » avec une trace au journal.
- Le serveur refuse lui aussi un repère de rangement de plus de 120 caractères et un équipement posé hors de sa pièce : l'interface les refusait déjà.

**Ajouté**

- **Du modèle à ses équipements, et retour.** La fiche d'un modèle a un bouton « Voir dans l'Inventaire », qui filtre la liste sur ce modèle ; la fiche d'un équipement mène à son modèle.
- **Filtre « Stock bas »** dans l'onglet Matériel : les modèles qui ont atteint leur seuil, comme les alertes du tableau de bord.
- **Feuille de stock** : un bouton « CSV » dans l'onglet Matériel télécharge la liste affichée, avec le stock, le seuil, la pièce et le repère de chaque modèle.
- **La recherche générale trouve un stock par son rangement** : la pièce, l'armoire, l'étagère, la boîte.

**À savoir**

- Le stock reste un nombre par modèle, sans numéro de série, avec un seul rangement par modèle. Suivre le matériel de réserve à l'unité est une décision à prendre ; elle n'est pas dans cette version.
- Les grandeurs démesurées sont refusées à l'écriture. Une base qui en contiendrait déjà reste lisible, et rapide.
- Non corrigé, noté : le temps de réponse de la demande de réinitialisation d'un mot de passe diffère légèrement selon que le compte existe (mesuré en local : 0,6 ms contre 1,5 ms) ; sous Windows, le compte du service peut modifier ses propres réglages ; en démonstration, sans serveur, un fichier importé à la main peut contenir des valeurs que le serveur refuserait.

## 0.27.0 — 30 décembre 2026

L'inventaire, le stock et la carte se rejoignent. Un équipement en service s'ajoute depuis l'Inventaire, en choisissant son emplacement parmi les pièces et les baies de la carte. Le stock dit dans quelle pièce il est rangé, et à quel repère. Le catalogue reçoit deux catégories. Sous Windows, NetCarto se trouve dans le menu Démarrer.

**Le schéma de la base change** (migration 008 : la pièce de rangement d'une ligne de stock). La mise à jour l'applique seule, après une sauvegarde. Pour revenir à la version 0.26.0, il faut restaurer cette sauvegarde : une base passée en 0.27.0 ne s'ouvre pas avec une version plus ancienne.

Pour s'y retrouver : **l'Inventaire, c'est le matériel en service**, équipement par équipement ; **l'onglet Matériel, c'est le catalogue et le stock**, compté par modèle.

**Ajouté**

- **« Ajouter un équipement » dans l'Inventaire.** On choisit le modèle, puis l'emplacement. Auparavant, il fallait passer par l'onglet Matériel ou par un import de fichier.
- **Trois emplacements possibles**, selon le modèle : dans une baie (avec son unité) ; dans une pièce ; sans emplacement. Les pièces et les baies proposées sont celles de la carte : on ne peut pas inventer un lieu.
- **Pièce seule.** Dans une pièce, la position précise sur le plan devient facultative : l'équipement est rattaché à la pièce, sans point sur le plan. Utile pour du matériel rangé. Un switch peut aussi être posé dans une pièce, hors baie.
- **La pièce n'existe pas encore ?** Un raccourci ouvre sa création sur la carte, puis la saisie reprend avec la pièce neuve, sans rien retaper.
- **Sans emplacement, après un avertissement.** Choisir « Sans emplacement » affiche l'avertissement avant la validation, avec ses deux choix : « Renseigner l'emplacement », qui revient au choix d'un lieu, ou « Continuer sans emplacement ».
- **Les équipements sans emplacement se voient et se rattrapent** : un compteur « Sans emplacement » dans l'Inventaire, qui filtre la liste d'un clic ; la mention dans la colonne Emplacement ; une alerte au tableau de bord ; et, sur la fiche de l'équipement, le bouton « Donner un emplacement ».
- **Déjà en place ou sorti du stock.** Un équipement ajouté depuis l'Inventaire est, par défaut, un équipement déjà en place : le stock ne bouge pas. Une case à cocher le fait sortir du stock. L'onglet Matériel, lui, installe toujours depuis le stock, comme avant.
- **Numéro de série** à la saisie, facultatif.
- **Rangement du stock, dans l'onglet Matériel.** Chaque ligne de stock peut dire dans quelle pièce de la carte elle est rangée (les pièces de type Stockage sont proposées en premier) et à quel repère : `Armoire 1 › Étagère 2 › Boîte 3`. Le repère est un texte libre ; ceux déjà utilisés dans la pièce sont proposés à la saisie, et « > » sépare les niveaux. Les deux sont facultatifs : ajouter au stock reste un geste d'un clic, sans fenêtre.
- **Retrouver le stock par son rangement.** La colonne de gauche de l'onglet Matériel liste les pièces qui contiennent du stock, et « Non rangé » ; dans une pièce, les modèles se regroupent par repère. La recherche trouve un modèle par sa pièce ou son repère. Chaque carte de modèle dit où il est rangé.
- **La fiche d'une pièce liste le stock qui y est rangé**, par repère ; un clic ouvre le modèle dans l'onglet Matériel.
- **Créer la pièce de rangement depuis la fiche d'un modèle.** La fenêtre s'ouvre avec le type Stockage et une place libre de l'étage : il ne reste que le nom à donner. Seuls les étages où il reste de la place sont proposés.
- **Catégories Imprimantes et Autres** dans le catalogue, avec trois formes 3D : imprimante multifonction au sol, imprimante de bureau, boîtier simple pour tout autre matériel. Un modèle s'y crée par « Nouveau modèle », garde ses ports réseau, et reçoit un nom proposé (`IMP-…`).
- **Windows : NetCarto dans le menu Démarrer.** NetCarto est un service, sans fenêtre : la recherche de Windows ne trouvait que le fichier d'installation. L'installation pose un raccourci « NetCarto », avec son icône, qui ouvre l'adresse du service dans le navigateur. Il suit le port après `netcarto.cmd redemarrer` et part à la désinstallation. L'icône apparaît aussi dans « Programmes et fonctionnalités ».

**Modifié**

- « Déplacer » propose les mêmes emplacements, y compris « Sans emplacement », avec le même avertissement.
- Une base sans aucun étage n'empêche plus d'enregistrer un équipement : il est ajouté sans emplacement, et l'écran dit comment créer le lieu.
- Le champ « Lieu de stockage » de l'onglet Matériel devient « Repère » : ce qui y était saisi est gardé tel quel.
- Supprimer une pièce où du stock est rangé ne supprime pas ce stock : il redevient « non rangé » et garde son repère. L'annulation remet tout.
- Le remplacement d'un équipement dit où se trouve le matériel de rechange.
- Le raccourci « La pièce n'existe pas encore ? » de l'ajout d'un équipement propose lui aussi une place libre.

**Corrigé**

- **Vue 360 : le regard dérivait après un glissement.** Les contrôles gardaient un élan pendant quelques images ; un clic sur le sol ou une flèche juste après partait d'un regard qui bougeait encore, et menait à côté du point visé (1,36 m au lieu de 1,80 m dans la mesure). C'était plus marqué sur une machine qui affiche peu d'images par seconde : les essais de GitHub l'ont vu, pas ceux du poste de travail. L'élan est maintenant soldé avant tout déplacement décidé par le programme.

**À savoir**

- Le serveur accepte ces mêmes cas par l'API et par l'import : c'était déjà vrai, un essai le garantit maintenant.
- Une baie ou une prise murale garde une pièce et une position obligatoires : elles sont dessinées sur le plan.
- Un équipement hors service n'a plus d'emplacement : il n'est pas compté parmi les « sans emplacement ».
- **Un modèle, un rangement** : le stock d'un modèle a une seule pièce et un seul repère. Deux exemplaires du même modèle rangés à deux endroits ne se notent pas séparément.
- **Le stock reste un nombre par modèle** : il n'a pas de numéro de série. Le matériel de réserve va au stock, pas dans l'Inventaire ; l'avertissement « sans emplacement » le rappelle.
- Par l'API, une pièce où du stock est rangé ne se supprime pas seule : le même lot doit dire où va ce stock. L'interface le fait.
- Les étages de la démonstration sont entièrement occupés : pour y essayer la création d'une pièce, agrandir d'abord un étage.
- Les essais de GitHub tournent maintenant aussi sur les branches de travail, et `NETCARTO_TEST_RALENTI=250` rejoue ici une machine lente.
- Le raccourci Windows a été essayé sur Windows Server 2022 et 2025 (machines de GitHub).

## 0.26.0 — 30 décembre 2026

Une nouvelle façon de voir une pièce : de l'intérieur. La vue Pièce 3D existante ne change pas. Le schéma de la base ne change pas.

**Ajouté**

- **Vue 360 d'une pièce.** Dans la vue « Pièce 3D », le bouton « Vue 360 » place au milieu de la pièce, à hauteur d'yeux (1,60 m). On regarde tout autour en glissant la souris ou le doigt, comme dans une photo panoramique ; un clic sur le sol y mène ; un clic sur un mur ou un meuble en rapproche, sans le traverser. On ne sort jamais de la pièce. Un clic sur une prise, une baie ou un équipement ouvre sa fiche, comme dans la vue d'ensemble.
  - Clavier : flèches gauche et droite pour tourner, haut et bas pour avancer et reculer, « + » et « - » pour resserrer ou élargir le champ. La molette fait de même.
  - « Recentrer » ramène au milieu. Un nouveau clic sur « Vue 360 » ressort : on retrouve la vue d'ensemble, avec sa coupe comme on l'avait laissée.
  - La fiche d'une pièce porte aussi un bouton « Vue 360 », qui y mène directement.
  - De l'intérieur, la pièce a un plafond et une lumière douce suit le regard : une pièce fermée n'est pas sombre.
- Elle montre le modèle de NetCarto (les murs, le fichier 3D de la pièce s'il y en a un, les prises et les équipements à leur place). Ce n'est pas une photo : il n'y a rien à photographier, et elle existe pour toutes les pièces.

**Corrigé**

- **Changer de thème ne ramène plus la caméra au départ** dans la vue Pièce 3D : elle reste où on l'avait mise.

**À savoir**

- Le déplacement se fait en ligne droite vers le point choisi : on peut passer « à travers » un meuble bas pour atteindre un point du sol que l'on voit derrière lui.
- Essayée dans Chromium, à la souris, au clavier et au doigt simulé ; pas encore sur un vrai téléphone.

## 0.25.1 — 30 décembre 2026

L'onglet Inventaire tient dans l'écran et montre deux fois plus d'équipements. Mise en forme seulement : ni les données, ni l'export, ni le schéma de la base ne changent.

**Corrigé**

- **Le tableau de l'inventaire ne déborde plus.** Il demandait 1 779 px de large : sur un écran de 1 440 px, la colonne Statut et les boutons Modifier et Retirer étaient hors de l'écran. Les colonnes ont maintenant une largeur fixée, le statut suit le nom, et les boutons sont toujours visibles. Quand la place manque, les colonnes les moins utiles se retirent, dans cet ordre : date d'installation, type, firmware, numéro de série, marque. Un texte coupé garde sa bulle, qui le donne en entier.
- **Lignes resserrées** : 37 px au lieu de 55. On voit 15 équipements au lieu de 9 sur un écran de 1 440 × 860, et 12 au lieu de 5 dans une fenêtre de 1 024 × 768.
- **Barre des filtres sur une ligne.** L'import et les exports passent sur la ligne du titre : ils concernent toute la liste, pas les filtres. Les sept compteurs restent sur une ligne dans une fenêtre étroite.
- **Sur téléphone** : une fiche courte par équipement (nom et statut, modèle et adresse, emplacement), sans défilement horizontal. Les filtres et le tri se déplient par un bouton « Filtres », qui compte les filtres actifs. Un toucher ouvre l'équipement, où se trouvent Modifier et Retirer.
- **Tri** : un équipement sans adresse IP, sans numéro de série ou sans date va en fin de liste, dans un sens comme dans l'autre. Auparavant, un tri croissant par adresse commençait par les lignes vides.
- **Installation sous Windows** : dans la fenêtre de fin, la ligne « Exploitation » dépassait la largeur et se coupait au milieu d'un mot. Elle tient maintenant sur des lignes courtes, et cite `redemarrer` et `aide`.

**À savoir**

- Le double-clic sur `NetCarto-windows-<version>.exe` a été déroulé par une personne sous Windows 11 : extraction, demande de droits, installation, création du compte. Sous Windows Server 2019, l'installateur `.exe` n'a pas encore été essayé ; l'archive et `Installer.cmd`, si.
- L'adresse MAC reste cherchable et exportée, sans colonne à l'écran.

## 0.25.0 — 30 décembre 2026

Corrections issues d'un essai complet sous Windows 11 et dans une machine virtuelle Windows Server 2019, et un installateur en un seul fichier. L'essai n'a trouvé aucun blocage : NetCarto s'y installe, s'y exploite, s'y met à jour et s'y désinstalle, et revient seul après un redémarrage du serveur. Le schéma de la base ne change pas.

**Ajouté**

- **Installateur `.exe` pour Windows** : `NetCarto-windows-<version>.exe`, à côté de l'archive. Un double-clic : il s'extrait dans un dossier temporaire, lance la même installation que `Installer.cmd`, puis le dossier temporaire est nettoyé. Relancé sur une installation existante, il la met à jour. Il est fabriqué avec IExpress, fourni avec Windows : aucun outil n'est ajouté au projet. GitHub le fabrique et l'essaie sur Windows Server 2022 et 2025, puis le publie avec l'archive. Comme elle, il n'est pas signé.
- **`netcarto.cmd etat`** dit aussi ce que le pare-feu laisse entrer.

**Corrigé**

- **Le pare-feu suit le port.** Après un changement de `port` dans `netcarto.toml`, `netcarto.cmd redemarrer` déplace la règle « NetCarto » sur le nouveau port, et le dit. Auparavant, la règle restait sur l'ancien : NetCarto répondait sur le serveur, plus depuis les postes.
- **Retour plus rapide après un arrêt brutal ou un redémarrage de Windows.** Le serveur attendait seize secondes pour s'assurer qu'aucun autre serveur ne tenait la base. Il reprend maintenant sans attendre quand il peut prouver que le serveur précédent est arrêté : celui-ci tournait sur le même système, et son processus a disparu. Entre deux conteneurs Docker, où cette preuve n'existe pas, l'attente reste la même. La commande `restaurer` profite de la même preuve.
- **Messages de `netcarto.cmd` sous Windows** : une commande inconnue rappelle les commandes de Windows (`etat`, `demarrer`, `arreter`, `redemarrer`, `journal`…) au lieu de renvoyer vers `node netcarto.js` ; l'aide cite l'option `--role`.
- **Dossier pour une IA** : le catalogue dit pour chaque modèle s'il fournit ou consomme du PoE, et la nature de ses ports (cuivre ou optique). La consigne dit quand l'IA choisit elle-même (« fais au mieux », technicien absent), propose une convention de noms pour un bâtiment vide, et dit quoi faire quand on demande les trois fichiers d'un coup.
- **Règles des fichiers** : la position d'une prise ou d'une baie se donne dans le repère de l'étage, c'est écrit sans ambiguïté ; une zone de l'étage peut rester sans pièce ; les colonnes `batiment` et `etage` du fichier d'équipements sont conseillées hors baie ; la longueur d'un câble dans le mur se donne ou s'estime, au lieu de rester à 2 m.
- **Guide de l'API** : un équipement est en baie ou dans une pièce, jamais les deux, avec un exemple en baie ; la liste des types de pièce ; comment passer du catalogue aux noms des ports.
- **Fenêtre étroite sur ordinateur** (1024 px) : la barre du plan recouvrait le haut de la fiche de droite. Elle reste dans sa colonne et passe sur deux lignes ; les onglets de vue ne gardent que le nom de la vue ouverte.

**À savoir**

- Essayé par une personne, puis par un agent autonome : Windows 11 et Windows Server 2019. Essayé par GitHub à chaque envoi : Windows Server 2022 et 2025. Windows 10 et Windows Server 2016 ne l'ont pas été.
- Le double-clic sur un lanceur, avec la demande de droits d'administrateur de Windows, ne s'essaie pas automatiquement.

## 0.24.0 — 29 décembre 2026

Faire décrire un étage complet par l'IA d'un collègue : pièces, prises, baies, équipements et câblage. L'IA n'accède pas à NetCarto : elle écrit des fichiers, le technicien les importe, et chaque import montre un aperçu avant d'écrire. Le schéma de la base ne change pas.

**Ajouté**

- **« Dossier pour une IA »**, sur la fiche d'un bâtiment ou d'un étage. Un seul fichier Markdown à remettre à son IA (Cowork, Claude Code…) :
  - la consigne : l'ordre des fichiers, où les importer, et les questions à poser au technicien avant d'écrire, au lieu de deviner ;
  - l'état du bâtiment : étages, pièces, baies et emplacements libres, équipements, ports libres, prises et leur liaison, VLAN, modèles du catalogue ;
  - les règles des quatre fichiers, avec leurs exemples.
  Les adresses IP, les adresses MAC et les numéros de série n'y figurent que si l'on coche la case : sans elle, on les complète ensuite à la main.
- **Le fichier d'étage crée les baies.** Une baie absente de NetCarto est créée quand le fichier donne son modèle (`"modele"`, un modèle de baie du catalogue) ; une baie existante est placée, comme avant. *Télécharger l'étage* donne maintenant le modèle de chaque baie : ce fichier recrée l'étage, baies comprises, sur une autre base.
- **Câblage par fichier** : *Importer un câblage*, sur la fiche d'un bâtiment ou d'un étage. Le fichier décrit des liaisons entre prises murales et ports d'équipement. Mêmes règles que la fenêtre « Connecter » : un câble par port actif, un de chaque côté pour une prise ou un port de panneau, pas de cuivre vers la fibre, type de câble adapté. Aperçu avant import, refus qui nomme la liaison, une seule opération annulable. *Télécharger le câblage* donne le câblage en place au même format.
- **Règle du fichier d'équipements** : l'import CSV de l'onglet Inventaire a maintenant sa règle écrite, affichée dans la fenêtre et téléchargeable, comme l'étage et le fichier 3D.
- **Les exemples des règles se suivent** : l'étage (avec sa baie), puis les équipements de cette baie, puis leur câblage. Un essai les importe l'un après l'autre, dans le navigateur comme sur le serveur.

**Modifié**

- Un fichier donné dans la mauvaise fenêtre est reconnu : un câblage proposé à « Importer un étage » (ou l'inverse) dit par où l'importer, au lieu d'être refusé pour une clé inconnue.
- La fiche d'un bâtiment et celle d'un étage portent deux boutons de plus : *Importer un câblage* et *Dossier pour une IA*.

**À savoir**

- L'ordre des imports est toujours : l'étage, puis les équipements, puis le câblage. Chaque fichier s'appuie sur le précédent.
- Un import n'efface rien : ni pièce, ni baie, ni câble. Pour déplacer un cordon, on le débranche d'abord dans NetCarto.
- Le réglage des ports (VLAN, PoE) ne passe par aucun fichier : il reste sur la fiche du port.

## 0.23.0 — 29 décembre 2026

NetCarto s'installe sous Windows, sans Docker. Le logiciel lui-même ne change pas, ni le schéma de la base : c'est une troisième façon de l'installer, à côté de Docker et du script Debian et Ubuntu, qui restent tels quels.

**Ajouté**

- **Archive d'installation pour Windows 10, 11 et Server (64 bits)** : `NetCarto-windows-<version>.zip`. Elle contient le programme, ses composants et son propre Node.js : aucun accès à Internet n'est nécessaire sur la machine, et rien d'autre n'y est installé. Guide : `installation/README.md`, section « Sous Windows, sans Docker » ; mode d'emploi `LISEZ-MOI.txt` dans l'archive.
- **`Essayer.cmd`** : NetCarto sans rien installer et sans droits d'administrateur. Il tourne dans une fenêtre, n'écoute que sur le poste, et range tout dans un dossier `essai` qu'il suffit de supprimer.
- **`Installer.cmd`** : contrôle de l'archive par ses sommes, programme dans `Program Files\NetCarto`, données dans `ProgramData\NetCarto` fermées aux utilisateurs ordinaires, lancement à chaque démarrage de Windows sous le compte de service local, port ouvert aux réseaux de domaine et privés seulement, inscription dans « Programmes et fonctionnalités ».
- **`Mettre-a-jour.cmd`** : sauvegarde, remplacement du programme, données et réglages gardés ; si la nouvelle version ne démarre pas, l'ancienne est remise en service.
- **`Desinstaller.cmd`** : garde les données ; `-Tout` les supprime après confirmation. Chaque suppression de dossier passe par un garde-fou, comme sous Linux.
- **Commande `netcarto.cmd`** : `etat`, `demarrer`, `arreter`, `redemarrer`, `journal`, et les commandes du serveur (`compte`, `sauvegarde`, `sauvegardes`, `restaurer`, `sante`).
- **Journal sous Windows** : `ProgramData\NetCarto\journal\netcarto.log`, chaque ligne datée ; il tourne à 5 Mo, cinq anciens fichiers gardés. Un serveur qui tombe est relancé ; l'arrêt est propre (la base est fermée, le témoin « serveur en marche » est rendu).
- **Fabrication et essai par GitHub** (`.github/workflows/windows.yml`) : sur Windows Server 2022 et 2025, les suites du serveur et de la supervision, puis l'installation réelle avec l'archive fabriquée — service, droits, pare-feu, commandes, mise à jour, retour arrière, désinstallation, extraction par l'Explorateur. L'archive est gardée avec chaque passage, et publiée sur la page des versions du dépôt quand l'étiquette de version est posée.

**Corrigé**

- **Essais du serveur sous Windows** : ils tournent maintenant sous Windows comme sous Linux. Deux particularités de Windows étaient en cause dans les essais, pas dans le logiciel : un dossier ne s'y supprime pas tant qu'un fichier y est ouvert, et il n'y existe pas de signal d'arrêt.

**À savoir**

- **Ce que les essais ne couvrent pas.** GitHub ne propose que Windows Server 2022 et 2025. Windows 10, Windows 11 et Windows Server 2016 et 2019 utilisent les mêmes outils (PowerShell 5.1, Planificateur de tâches, pare-feu), mais l'installation n'y a pas été déroulée par ces essais. La demande de droits d'administrateur au double-clic ne peut pas non plus être essayée automatiquement. Commencez par `Essayer.cmd`.
- **Fichiers non signés.** Windows peut avertir au premier lancement ; un antivirus d'entreprise peut refuser. Un installateur `.exe` signé n'est pas fourni.
- **Mises à jour.** Rien n'est automatique : NetCarto ne va chercher aucune version sur Internet.

## 0.22.2 — 29 décembre 2026

Suite et fin des corrections de l'audit par l'usage : confort d'usage et documentation. Le schéma de la base ne change pas.

**À savoir avant de mettre à jour**

- **Une base neuve n'a plus de sous-réseaux préremplis.** Les huit VLAN usuels sont toujours proposés, avec leur numéro, leur nom et leur couleur ; leurs sous-réseaux, qui étaient ceux de la démonstration (`10.10.x`), restent vides. Une base déjà en service n'est pas touchée.

**Corrigé**

- **Depuis une prise ou un terminal, l'onglet « Baie 3D » propose la baie où arrive sa liaison** : un bouton y mène, port du switch choisi. Auparavant, il ne montrait que l'objet seul et une liste de toutes les baies.
- **Conflit entre deux personnes** : le message « modifié », affiché une seconde avant le refus, restait à l'écran. Il est retiré, et le refus commence par « Votre modification n'a pas été enregistrée ».
- **Plan** : les repères de prises voisines se recouvraient. Chaque repère se place à droite de sa prise, sinon dessous, sinon dessus ; s'il n'y a pas de place, il n'est pas écrit, et l'infobulle le donne toujours.
- **Topologie** : « 1 serveurs », « 1 bornes » s'accordent.
- **Téléphone et tablette** : les légendes des vues 3D parlent de doigts, plus de molette ni de survol.
- **Messages du serveur** : une adresse IP ou MAC déjà prise nomme l'équipement qui la tient ; supprimer un élément dont d'autres dépendent dit lequel, au lieu de « référence invalide ».
- **Lien de mot de passe déjà utilisé ou expiré** : il est annoncé dès l'ouverture, sur l'écran de connexion, au lieu d'afficher un formulaire voué au refus. Le jeton quitte la barre d'adresse.

**Ajouté**

- **Alerte « adresses hors de tout sous-réseau »** au tableau de bord, quand au moins un VLAN a un sous-réseau. Elle n'apparaissait que dans la carte du plan d'adressage.
- **Guide de l'API** : l'exemple crée aussi une prise murale et un câble, et un essai l'envoie tel quel ; il est dit que l'API ne touche pas au stock.
- **Guide d'installation** : comment vérifier que chaque poste garde son adresse derrière Docker, pour la limite d'échecs de connexion.
- **Guide de la supervision** : l'état de validation de chaque source est à jour.

## 0.22.1 — 29 décembre 2026

Corrections issues d'un audit par l'usage : NetCarto installé avec Docker, une société inventée saisie par la page, par fichiers et par l'API, dix-huit situations d'administrateur. Aucun défaut bloquant ; cette version corrige le plus sérieux et les plus simples.

**À savoir avant de mettre à jour**

- **L'API refuse maintenant ce que la page refusait déjà.** Un script qui crée un équipement sans tous les ports de son modèle, un câble cuivre vers un port optique, deux pièces qui se recouvrent, une prise hors de sa pièce ou un port sur un VLAN inexistant reçoit une réponse 422, avec la raison. Seul ce que le lot crée ou change est jugé : une base qui contient déjà un tel écart reste modifiable.
- **L'essai sur un poste (`docker-compose.essai.yml`) n'est plus ouvert qu'au poste lui-même.** Pour l'ouvrir aux autres machines, utilisez `docker-compose.yml`.
- **Le conteneur est borné** : 2 Go de mémoire, 256 processus, cinq fichiers de journal de 10 Mo. Relancez-le par `docker compose up -d` pour que ces bornes s'appliquent.
- Le schéma de la base ne change pas.

**Corrigé**

- **Serveur : cinq règles de saisie manquaient à l'API.** Elles n'étaient appliquées que par la page. Le serveur les applique désormais à chaque lot : le cuivre ne se relie pas à l'optique et le type de câble suit ses extrémités ; deux pièces d'un même étage ne se recouvrent pas (5 cm de tolérance) ; une prise reste dans sa pièce ; le VLAN d'un port existe, et un VLAN encore affecté ne se supprime pas ; un équipement se crée avec tous les ports de son modèle. L'exemple du guide de l'API créait un switch avec un seul port : il crée maintenant une borne Wi-Fi, avec son port.
- **VLAN : un sous-réseau impossible (`10.42.300.0/24`) était accepté**, puis ignoré sans un mot par le plan d'adressage. Il est refusé, dans la page comme au serveur.
- **Supervision : une source déclarée au serveur ne s'affichait chez personne** tant que chacun n'avait pas choisi « Relais NetCarto » dans la fenêtre des sources. Elle s'affiche maintenant d'elle-même chez tous ceux qui n'ont rien choisi, sous le nom « Supervision du serveur ». Choisir « Aucune » reste respecté.
- **Docker : le fichier d'essai publiait le port 8443 sur toutes les interfaces.** Il ne le publie plus que sur `127.0.0.1`.
- **Certificat auto-signé expiré** : il n'était jamais refait. NetCarto le refait au démarrage et le dit dans le journal. Un certificat fourni par l'administrateur n'est jamais touché.

**Ajouté**

- **Guide d'installation** : la marche à suivre complète derrière un proxy d'entreprise qui inspecte le HTTPS ; le message `pull access denied` du premier lancement, qui est normal ; `docker compose logs -t` pour dater le journal.
- **Les deux règles d'import** (étage, fichier 3D d'une pièce) répondent aux doutes qu'elles laissaient à une IA qui ne connaît qu'elles : tolérance de 5 cm entre deux pièces, prise admise sur un mur, position d'une baie par son centre, pièce existante reconnue sans tenir compte des majuscules, étage à décrire avant le fichier 3D, refus au-delà de 5 cm de dépassement, noms d'objets sans accent, matière qui dure jusqu'à la suivante, sol à ne pas dessiner. Chaque phrase ajoutée est vérifiée par un essai.

**Non retenu.** L'audit proposait de limiter les caractères d'un nom d'hôte. Ce n'est pas fait : NetCarto accepte n'importe quel texte et le neutralise à l'affichage, et les essais de sécurité reposent sur ce choix.

## 0.22.0 — 28 décembre 2026

Une pièce se voit en 3D, et un fichier 3D peut l'habiller. **Le schéma de la base passe au niveau 7.**

**À savoir avant de mettre à jour**

- La base est modifiée : une colonne s'ajoute aux pièces (leur fichier 3D, facultatif). Une sauvegarde « avant-migration » est faite automatiquement. Pour revenir à la version 0.21.0, il faut remettre cette sauvegarde : ce qui a été saisi depuis est perdu (`installation/README.md`, « Revenir à la version précédente »).
- Un fichier 3D fait 512 Ko au plus. Il est enregistré dans la base, comme un fond de plan : beaucoup de fichiers 3D alourdissent le chargement de la page.

**Ajouté**

- **Vue « Pièce 3D »** (Cartographie, à côté de « Baie 3D ») : la pièce en volume, avec ses baies, ses prises murales et ses équipements à leur place réelle. Chaque objet se survole et se choisit. La vue est en coupe à 1,20 m, pour voir dans la pièce ; un bouton l'affiche en entier. Sans fichier 3D, la pièce a des murs simples à ses dimensions.
- **Fichier 3D d'une pièce** (fiche de la pièce, ou barre de la vue 3D) : un fichier au format OBJ habille la pièce — cloisons, mobilier fixe. Il s'écrit à la main, sort d'un logiciel 3D, ou se fait écrire par une IA. Le fichier est contrôlé ligne par ligne ; il doit tenir dans la pièce, ce qui le fait coïncider avec les baies et les prises. Il se télécharge, se remplace et se retire.
- **La règle du fichier 3D**, affichée dans la fenêtre d'import et téléchargeable en Markdown, avec un exemple et une consigne à donner à une IA. Comme celle du fichier d'étage, elle est produite par le code et vérifiée par un essai.

**Choix du format.** OBJ est un format de texte : il ne peut contenir ni lien, ni image, ni code, et une IA l'écrit directement. Les couleurs viennent de noms de matière d'une liste (mur, bois, métal, verre…), que NetCarto rend dans ses deux thèmes. Les fichiers de matières, les textures et le format glTF ne sont pas lus.

## 0.21.0 — 28 décembre 2026

Un étage se décrit dans un fichier et s'importe. **Le schéma de la base passe au niveau 6.**

**À savoir avant de mettre à jour**

- La base est modifiée : une colonne s'ajoute aux étages (la hauteur sous plafond, facultative). Une sauvegarde « avant-migration » est faite automatiquement. Pour revenir à la version 0.20.3, il faut remettre cette sauvegarde : ce qui a été saisi depuis est perdu (`installation/README.md`, « Revenir à la version précédente »).

**Ajouté**

- **Importer un étage** (fiche d'un bâtiment ou d'un étage, dans la Cartographie) : un fichier JSON décrit l'étage, ses pièces, ses prises et la place de ses baies. Il s'écrit à la main, ou se fait écrire par une IA à partir d'un plan. Tout le fichier est contrôlé avant l'import, un aperçu dit ce qui sera créé et modifié, et l'import est une seule opération, annulable. Un étage déjà présent est mis à jour ; l'import ne supprime jamais rien.
- **La règle du fichier**, affichée dans la fenêtre d'import et téléchargeable en Markdown, avec un exemple et une consigne à donner à une IA. Elle est produite par le code : un essai importe l'exemple qu'elle contient.
- **Télécharger l'étage** (fiche d'un étage) : le même fichier, pour un étage existant, à modifier puis à réimporter.
- Hauteur sous plafond d'un étage, facultative : dans le fichier d'étage et dans la fiche de l'étage.

## 0.20.3 — 28 décembre 2026

Sept défauts relevés par la maintenance hebdomadaire du 27 décembre, chacun avec l'essai qui le rejoue. Aucune fonction ne change. Le schéma de la base ne change pas. Détail : `SECURITE.md`, section 13.

**À savoir avant de mettre à jour**

- Un nombre de l'inventaire tient désormais dans la plage des entiers exacts (2^53, environ neuf millions de milliards). Aucune grandeur réelle n'en approche. Une valeur plus grande est refusée à l'écriture et à l'import.
- Une source de supervision qui renvoie plus de 20 000 équipements dans une seule réponse est mise en erreur pour ce relevé.

**Corrigé**

- Un nombre entier démesuré, accepté à l'écriture, rendait ensuite toute la table illisible : la page ne chargeait plus la base, pour personne.
- Supervision : les analyses de texte (débit et message de PRTG, nom d'interface de PRTG et de Zabbix, contrôle d'une adresse IP) se font en un seul passage. La version précédente coupait chaque texte, mais une réponse en contient des milliers. La fusion des sources est calculée une fois par relevé, et non à chaque lecture de l'état.
- Un type de source au nom réservé du langage (`constructor`…) passait le contrôle des réglages.
- Comptes : deux demandes simultanées pouvaient retirer les deux derniers administrateurs. Chaque opération de compte (mot de passe, sessions, ligne d'audit) est maintenant faite entière ou pas du tout.
- Une requête coupée en cours d'envoi écrivait « Erreur interne » au journal.
- Interface : trois tables de libellés et un attribut alignés sur les règles du projet.

## 0.20.2 — 24 décembre 2026

Durcissement : tous les défauts relevés par les maintenances hebdomadaires des 6, 13 et 20 décembre, et les mises à jour de composants qu'elles signalaient. Aucune fonction ne change. Le schéma de la base ne change pas. Détail : `SECURITE.md`, section 13.

**À savoir avant de mettre à jour**

- **Node.js 26.15.0 ou plus récent** est exigé : c'est la version de sécurité du 7 décembre 2026. L'image Docker apporte la 26.15.1 ; `mettre-a-jour.sh` télécharge la dernière version de la branche 26. Sans accès à Internet, apportez une archive `node-v26.15.0` ou plus récente : avec une archive plus ancienne, la mise à jour s'arrête avant de toucher à l'installation en service.
- Une couleur s'écrit `#rrggbb` ou `#rgb`, et le type d'un câble est l'un des cinq types connus. Rien ne change pour ce qui est saisi dans la page. Une base qui contiendrait une autre forme, écrite par l'API sous une version précédente, s'ouvre toujours ; la valeur est à corriger à la prochaine modification de l'objet.
- Un compte verrouillé ne peut plus changer son mot de passe tant que le verrou tient (15 minutes par défaut), même avec le bon mot de passe actuel.
- La page servie par le relais de supervision autonome (`connecteurs/`, option `webRoot`) porte désormais la même politique de sécurité du contenu que celle du serveur : elle n'appelle que l'adresse du relais lui-même.

**Corrigé**

- Relais de supervision autonome : une adresse mal formée, envoyée sans jeton, arrêtait le processus ; un octet nul dans un nom de fichier aussi.
- Un texte démesuré venu de PRTG ou de Zabbix pouvait occuper le serveur pendant des secondes, sans qu'il réponde à personne. Chaque texte reçu est coupé avant d'être analysé.
- Verrou de compte : un essai raté de changement de mot de passe levait le verrou ; la connexion et le changement de mot de passe, envoyés ensemble, ne comptaient que pour un échec.
- Journal : un message d'erreur venu d'une source de supervision ou d'un serveur d'envoi pouvait y écrire une fausse ligne.
- Un secret mal écrit dans les réglages de la supervision était recopié dans l'erreur de démarrage, donc au journal.
- Une source qui répond au compte-gouttes gardait sa liaison ouverte sans fin. Chaque échange a maintenant une durée totale (quatre fois `timeoutMs`).
- « Erreur interne » au lieu d'un refus propre pour une collection au nom réservé du langage (`constructor`…) ou un identifiant mal codé dans l'adresse.
- Limite par adresse : au-delà de 20 000 adresses suivies, tous les blocages étaient levés.
- Interface : réglages de supervision relus du navigateur sans contrôle ; valeur réservée du langage prise pour un type connu ; type de câble libre qui cassait la vue 3D en démonstration ; compteur d'identifiants non contrôlé à l'import.

**Composants**

- Image Docker : `node:26-bookworm-slim` au condensat du 24 décembre 2026 (Node.js 26.15.1).
- Tests lancés par GitHub : `actions/setup-node` 7.2.0.
- Scénarios d'interface : Playwright 1.66.1. La version 1.66.0 échouait sur un scénario de la vue 3D, dont l'attente (8 s) était trop courte pour les machines de GitHub ; les cinq attentes de ce genre passent à 20 s et s'arrêtent dès que le résultat est là.

## 0.20.1 — 1er décembre 2026

Supervision SNMP confrontée à des relevés pris sur de vrais Juniper (EX4600 en pile, QFX5100, MX, SRX), rejoués localement. Le schéma de la base ne change pas.

**Corrigé**

- Voisins LLDP et adresses MAC perdus quand le switch les rattache à l'unité logique d'un port (`ge-0/0/0.0`) : ils reviennent au port physique.
- Port du voisin affiché comme un numéro (« 612 ») entre deux Juniper : c'est maintenant son nom (`ge-0/1/2`), lu dans la description du port.
- Interfaces internes de Junos (`bme0`, `vlan`, `vme`, `jsrv`) comptées comme des ports du switch.
- Famille du voisin mal déduite quand l'agent rend ses capacités en texte.

**Ajouté**

- Un rejoueur de relevés SNMP (`connecteurs/tests/rejoueur-snmprec.js`) et un essai qui passe la source SNMP contre un dossier de relevés réels (`installation/tests/snmp-releves.test.js`).

## 0.20.0 — 1er décembre 2026

Première version numérotée de façon suivie. Elle réunit les corrections des deux audits du 30 novembre 2026 (`SECURITE.md`, sections 11 et 12).

**À savoir avant de mettre à jour**

- **Node.js 26.13.1 ou plus récent** est exigé (la branche 22 n'est plus maintenue après le 30 avril 2027). L'installation par script télécharge la bonne version ; l'image Docker l'apporte. Sans accès à Internet, apportez une archive `node-v26.x.y` et le paquet système `libatomic1`, dont Node.js 26 a besoin (voir `installation/README.md`).
- Le schéma de la base ne change pas : revenir à la version précédente ne demande aucune restauration.
- Les réglages de la supervision sont contrôlés au démarrage. Une clé mal écrite, tolérée jusqu'ici, arrête maintenant le serveur avec un message qui la nomme.
- Par l'API, un nouvel identifiant doit porter le préfixe de sa famille (`site-`, `dev-`, `p-`…). Les objets existants ne sont pas concernés.

**Corrigé**

- Travail en équipe : passé 400 modifications, les saisies de plusieurs postes se refusaient entre elles.
- Une réponse SNMP illisible arrêtait tout le serveur ; un parcours SNMP pouvait ne jamais finir.
- Une restauration pouvait remplacer la base sous un serveur en marche.
- L'annulation d'une opération qui crée et supprime à la fois était incomplète.
- Une fenêtre ouverte pendant qu'un collègue modifiait la base pouvait agir sur un autre objet que celui affiché.
- Zabbix : avec plusieurs hôtes, aucun problème n'était rattaché ; une valeur ancienne s'affichait comme actuelle.
- Le contrôle de santé répondait « ok » pendant une panne du disque.
- Des saisies confirmées pouvaient se perdre sur une coupure de courant.
- Une sauvegarde interrompue restait listée comme bonne ; un saut d'horloge arrêtait les sauvegardes.
- Un switch lent ou un paquet perdu levait une alerte « injoignable » ; un switch lent vidait toute la source SNMP.

**Ajouté**

- Numéro de version affiché dans la page ; avis « rechargez la page » quand le serveur est mis à jour sous une page ouverte.
- Le serveur refuse de démarrer sur une base absente (alors que des sauvegardes existent), abîmée, ou d'un schéma plus récent, et dit quoi faire.
- Un seul serveur par dossier de données.
- Contrôle de chaque saisie : une valeur que la base refuserait n'est jamais écrite.
- Détection de l'appareil branché au bout d'une prise (LLDP et adresses MAC).
- Fichier d'essai Docker (`docker-compose.essai.yml`).
