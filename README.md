# Le Noël des chanceux

Site Next.js de loterie de Noël, en français. Node.js **20.20.2 ou supérieur** est nécessaire. Le stockage utilise SQLite avec le pilote `better-sqlite3`, sans dépendre du module `node:sqlite` des versions récentes de Node.

## Démarrer

```powershell
npm install
npm run dev
```

Ouvrir http://localhost:8888 sur le serveur, ou `http://ADRESSE_IP_DU_SERVEUR:8888` depuis le LAN. Pour la production : `npm run build`, puis `npm start`.
Le serveur écoute sur toutes les interfaces IPv4 (`0.0.0.0`). Il n'y a pas d'authentification : réserver l'accès au LAN autorisé par le pare-feu, et ne pas exposer directement ce port sur Internet. Un reverse proxy HTTPS avec authentification reste recommandé.

## Ubuntu et PM2

### Installation

Utiliser Node.js **20.20.2 ou supérieur** et installer PM2 avec cette même version de Node. Node 20.20.2 est pris en charge sans changement de version du serveur. Les commandes suivantes sont à exécuter sur Ubuntu avec l'utilisateur qui fera fonctionner PM2, et non avec un processus applicatif lancé en root. L'exemple suppose que le projet est dans `/srv/loterie`.

```bash
cd /srv/loterie
node --version
npm ci
npm install --global pm2
sudo install -d -m 700 -o "$(id -un)" -g "$(id -gn)" /var/lib/loterie
```

`npm ci` installe le pilote SQLite pour le système et la version de Node du serveur : ne pas copier `node_modules` depuis Windows. La dépendance est limitée à la branche 12.6 du pilote, qui fournit encore des binaires précompilés pour Node 20. Si aucun binaire précompilé n'est disponible pour l'architecture du serveur et que l'installation signale un compilateur ou Python manquant, installer `build-essential` et `python3`, puis relancer `npm ci`.

Transférer **séparément et de manière sécurisée** le fichier privé local `.data/reservations.json` vers `/var/lib/loterie/reservations.json` sur Ubuntu. Il n'est pas dans Git. Ne pas transférer la base SQLite locale : elle contient les résultats des tirages déjà effectués.

```bash
chmod 600 /var/lib/loterie/reservations.json
LOTTERY_RESERVATIONS_FILE=/var/lib/loterie/reservations.json npm test
npm run build
pm2 start ecosystem.config.cjs --env essai1
pm2 save
```

Le fichier ecosystem porte l'extension `.cjs` car le projet utilise les modules ES. Il lance directement Next.js sur `0.0.0.0:8888`, donc sur l'adresse réseau du serveur, avec un répertoire de travail explicite, **une seule instance en mode fork**, sans surveillance des fichiers ni redémarrage périodique. Ne pas activer le mode cluster et ne pas augmenter le nombre d'instances.

Depuis un poste du LAN, ouvrir `http://ADRESSE_IP_DU_SERVEUR:8888`. Si UFW est actif, autoriser uniquement le sous-réseau de l'entreprise vers le port TCP 8888, pas tout Internet. `0.0.0.0` est une adresse d'écoute, pas une adresse à saisir dans le navigateur.

### Essais puis jour J

Les trois essais et le lancement final utilisent des bases indépendantes :

| Environnement PM2 | Dossier persistant |
| --- | --- |
| `essai1` (également le défaut sans `--env`) | `/var/lib/loterie/essai-1` |
| `essai2` | `/var/lib/loterie/essai-2` |
| `essai3` | `/var/lib/loterie/essai-3` |
| `production` | `/var/lib/loterie/jour-j` |

Après la fin du premier essai :

```bash
pm2 restart ecosystem.config.cjs --env essai2 --update-env
pm2 save
```

Même principe pour `--env essai3`. Avant le véritable tirage, basculer une seule fois vers la base finale, qui ne doit pas avoir servi aux essais :

```bash
pm2 restart ecosystem.config.cjs --env production --update-env
pm2 save
```

Recharger la page après chaque changement d'environnement. Aucun résultat n'est supprimé : retourner vers un environnement déjà terminé affichera toujours l'écran fermé. **Ne pas changer d'environnement, redémarrer ou déployer pendant un show.**

La configuration privée est partagée entre ces environnements, sans être recopiée dans les dossiers d'essai. Les données restent en dehors du code et survivent aux mises à jour du projet. `LOTTERY_STORAGE_ROOT` permet de changer `/var/lib/loterie` et `PORT` de changer le port ; en cas de personnalisation, conserver ces valeurs à chaque commande relisant l'ecosystem. `LOTTERY_RESERVATIONS_FILE` reste disponible pour un autre emplacement du fichier privé.

### Démarrage automatique et exploitation

```bash
pm2 startup
# Exécuter la commande sudo affichée par PM2, puis :
pm2 save
pm2 status
pm2 logs loterie --lines 50
```

Après une mise à jour de Node.js, régénérer le service `pm2 startup` pour qu'il utilise toujours la bonne version de Node. Lors d'une mise à jour de l'application, hors événement : arrêter `loterie`, exécuter `npm ci` puis `npm run build`, relancer l'ecosystem avec **le même environnement** et refaire `pm2 save`. Ne pas supprimer `/var/lib/loterie`.

### Reverse proxy HTTPS (optionnel)

L'accès direct HTTP sur le LAN est pris en charge : les identifiants de requête utilisent `crypto.getRandomValues`, disponible sans contexte HTTPS, sans recours à un aléatoire faible. HTTPS reste recommandé pour protéger les noms, résultats et jetons de téléchargement en transit. Pour utiliser le reverse proxy HTTPS de l'entreprise, ajouter par exemple cette section dans un serveur Nginx HTTPS existant et protégé :

```nginx
location / {
    proxy_pass http://127.0.0.1:8888;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
}
```

Le transfert du `Host` d'origine est important : les API vérifient l'origine des requêtes. Le proxy doit uniquement exposer le service Next.js, jamais `/var/lib/loterie` ni le fichier des réservations. Si tous les accès passent par Nginx, bloquer le port 8888 pour les autres machines avec le pare-feu.

## Listes et règles

- `joueurs.csv` et `lots.csv` : UTF-8, sans en-tête, une valeur par ligne. Les champs entourés de guillemets sont acceptés.
- Chaque ligne de lot représente un exemplaire physique, même si plusieurs lignes ont le même nom.
- Les noms de participants sont dédoublonnés sans tenir compte de la casse, des accents ni des espaces superflus. Différencier les véritables homonymes dans le CSV avant le lancement.
- Un participant est choisi au hasard avec `crypto.randomInt`, puis un lot disponible, également au hasard. Une personne ne peut recevoir qu'un seul lot.
- Les attributions réservées sont chargées depuis le fichier privé `.data/reservations.json`, exclu de Git et non servi par Next.js. Chaque entrée contient les champs `player` et `prize`. `LOTTERY_RESERVATIONS_FILE` permet de placer ce fichier hors du projet. Il doit être provisionné séparément sur le serveur et protégé par les permissions du système de fichiers ; son absence ou un contenu invalide bloque explicitement le tirage.
- Aucun nom de bénéficiaire réservé ni association nominative n'est codé en dur dans les sources. La configuration et les indicateurs de réservation ne sont jamais renvoyés dans le JSON du navigateur. Les lots restent protégés pour leur bénéficiaire, sélectionné dans le même ordre aléatoire que les autres. Le PDF affiche uniquement les noms et les lots, sans marquage de réservation.
- Si la configuration change après le début du tirage, le message public reste générique et ne détaille pas les paramètres privés.
- Les tirages sont **toujours par groupes de 10**, y compris côté serveur : il n'y a ni choix de taille, ni tirage manuel, ni attribution globale en une seule requête. S'il reste moins de 10 participants, le dernier groupe est réduit automatiquement. Chaque groupe est sauvegardé dans une transaction unique et reste affiché après rechargement.
- L'interface est dédiée à la projection : dix gagnants simultanés sur ordinateur, en cinq colonnes sur deux rangées, avec leurs lots. Aucun panneau d'inventaire, de règles ou de palmarès détaillé n'est affiché. L'export PDF est proposé uniquement à la fin du show, dans la page ayant reçu le dernier tirage, sans sauvegarde du jeton dans le navigateur. Sur mobile, la grille se réorganise.
- **Lancer le show** enchaîne automatiquement les groupes de 10 toutes les **4 secondes, animation comprise** (550 ms de suspense, puis environ 3,45 s de lecture). Pour les 130 participants actuels : 13 écrans, environ **52 secondes**, donc moins d'une minute en fonctionnement local normal. Il n'y a pas de commande de pause ou d'arrêt ; les boutons sont désactivés pendant le déroulement. Une confirmation native du navigateur avertit avant un rechargement ou une fermeture de page. Elle ne peut pas empêcher une fermeture forcée du navigateur ou une coupure de la machine.
- Le show s'arrête à la fin ou en cas d'erreur explicite ; après une erreur, le bouton de lancement permet de reprendre sans doublon. Un rechargement confirmé par l'utilisateur ne le relance pas automatiquement. Une réponse serveur anormalement lente prolonge volontairement l'écran pour préserver au moins 3 secondes de lecture, plutôt que de sauter des gagnants.
- Les lots excédentaires restent dans la hotte une fois tous les participants récompensés.

## Fermeture définitive

Dès que tous les lots nécessaires sont attribués, une nouvelle consultation ou un rechargement affiche uniquement **« Le tirage a déjà été effectué et ne peut pas être rejoué. »**. L'API ne renvoie plus les résultats et refuse tout nouveau tirage. Le navigateur encore ouvert à la fin du show peut afficher le dernier groupe et télécharger le PDF une seule fois.

Le jeton de téléchargement est aléatoire, créé dans la transaction du dernier tirage et consommé atomiquement côté serveur quand le PDF est prêt à être envoyé. Une double requête ne donne pas deux téléchargements. Un échec de génération ne consomme pas le jeton ; en revanche, une interruption réseau après sa consommation peut empêcher de récupérer le document. Le navigateur ne peut pas certifier l'enregistrement final du fichier sur le disque.

Après réception du PDF et lancement du téléchargement, cette page affiche exactement le même écran fermé. Il n'y a pas de route publique de réouverture ou de récupération du PDF. La fermeture persiste après redémarrage. Les tirages déjà terminés avant cette évolution sont également fermés, sans effacer leurs résultats stockés.

## Persistance

Les résultats sont enregistrés dans `.data/lottery.sqlite`. La variable d'environnement `LOTTERY_DATA_DIR` permet de choisir un autre dossier persistant (ou un dossier temporaire pour les tests d'interface). Ne pas supprimer ce dossier ni modifier les CSV ou les réservations pendant l'événement. Toute modification effective des listes après le premier tirage bloque les opérations pour éviter une incohérence. Les transactions SQLite, les contraintes d'unicité et les clés d'idempotence protègent contre les doubles clics, les requêtes simultanées et les nouvelles tentatives réseau.

Le passage de `node:sqlite` à `better-sqlite3` conserve le même format de fichier et le même schéma : les bases existantes restent utilisables sans conversion ni remise à zéro. Après récupération de cette mise à jour, arrêter le processus applicatif, exécuter `npm ci` puis `npm run build` avec Node 20.20.2, et relancer l'ecosystem avec le même environnement PM2.

Utiliser une seule instance du site avec un disque persistant local (pas un hébergement serverless ou un partage réseau SQLite). Pour sauvegarder à chaud, utiliser l'API de sauvegarde SQLite ; pour copier les fichiers manuellement, arrêter d'abord le serveur et conserver tout le dossier `.data`, y compris les éventuels fichiers WAL et la configuration privée. Pour une nouvelle édition, arrêter le serveur, archiver le dossier puis créer un nouveau dossier avec uniquement la configuration privée vérifiée avant de modifier les listes et de redémarrer. Il n'y a volontairement pas de bouton de remise à zéro.

## PDF et interface

« Exporter le palmarès PDF » produit un document A4 paginé, trié par nom, avec les lots, sans indication de réservation dans les lignes ni dans les pieds de page. Comme le bouton « Exporter PDF » du portail administratif (`/modules/cb`), la génération utilise **PDFKit côté serveur**. `pdf-lib` n'est pas nécessaire ici : il n'y a pas de pièces jointes à fusionner.

L'interface s'adapte aux mobiles et respecte la préférence de réduction des animations. Les polices Google Fonts sont facultatives : sans connexion, les polices système Georgia et Arial prennent le relais. Aucune donnée des participants n'est envoyée à ce service ; pour un environnement sans requête tierce, supprimer l'import de polices dans `styles/globals.css`.

## Vérifications

```powershell
npm test
npm run build
```
