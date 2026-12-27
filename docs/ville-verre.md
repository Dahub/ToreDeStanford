# La ville du tore en métal et en verre : cahier des charges commun

Ce document est la référence des sessions qui étendent le pilote « ville de métal et de verre » (branche
`pilote-ville-verre`). Il remplace la direction artistique de `docs/ville-cyberpunk.md` § 1. Les § 2 à 6 de ce
document restent valables : géographie, zones réservées, repère, kit modulaire, formats.

> Pilote et lots terminés : tout est dans `main`, et la branche `pilote-ville-verre` citée ici est abandonnée.

Une session ne modifie ni ce fichier ni le `README.md`. Elle signale dans son rapport ce qu'il faudrait y changer.

## 1. Direction artistique

David aime l'extérieur du tore et les vaisseaux, pas l'intérieur. Ses griefs : le brouillard, une ville qui ne
fait pas réelle, des coupures nettes entre la ville et la campagne, le vert étrange sur les bords, des maisons
des murs qui ne vont pas avec la ville.

- **Réalisme d'abord.** Proportions vraies, matériaux physiques, arêtes chanfreinées qui accrochent la lumière,
  pas d'aplats ni de boîtes nues.
- **Secteur Ville : métal et verre, cyberpunk.** Murs-rideaux à couche réfléchissante, aluminium brossé clair et
  graphite, exosquelettes, verre émaillé, socles de granit. La nuit : filets de LED, enseignes géantes, bureaux
  allumés. Il n'y a plus de béton sale ni de brique.
- **Bas-Quartiers : la rue d'Asie de l'Est, la nuit.** Photo de référence de David :
  `blender/_cuisson/references/reference-bas-quartiers.webp`.
  Elle n'est pas dans git : la lire à ce chemin absolu, ne pas la copier dans le dépôt.
  - immeubles de 4 à 8 étages, façades en petit carrelage gris ou beige (mosaïque de 5 cm), dalles en saillie ;
  - devant presque chaque fenêtre, une cage à barreaux d'inox en saillie (« iron window »), avec un auvent de tôle,
    des climatiseurs, des plantes, du linge ;
  - caissons lumineux verticaux (rose, blanc, rouge) accrochés en drapeau, enseignes noires à lettres dorées ;
  - rez-de-chaussée de boutiques éclairées, auvents de toile festonnés, rideaux de fer, lanternes rouges ;
  - câbles en grappes le long des façades, scooters garés serrés sur le trottoir.
- **Les deux quartiers se répondent** : la Ville domine en tours de verre, et les Bas-Quartiers sont bas, denses et
  habités. Les monorails et les gares restent nets et clairs.
- Tout est original : pas de marques, logos ou lieux réels. Les textes des enseignes sont inventés.

## 2. Ce que le pilote a déjà posé (ne pas refaire)

- **Lumière et environnement** (`index.html`, pilotage) :
  - l'environnement de l'anneau est capturé dans la ville une fois le kit assemblé (`capturerEnvVille`) ;
  - la brume de la ville est allégée ;
  - la lumière est réglée par `AMB` (soleil, hémisphère, reflets de la ville et de la nature, exposition) ;
  - le jour, une nappe de ciel (`ciel`) derrière la verrière cache l'espace noir et remplit les reflets ; elle s'efface
    la nuit ;
  - l'environnement a deux prises : une de jour à 140 m (deux rebonds), une de nuit dans la rue, faite à la première nuit ;
  - la nuit, `lueur.js` dépose la couleur de chaque enseigne et vitrine dans une carte vue de dessus, que relisent
    le sol, la végétation, le mobilier et le kit (sauf ses fenêtres et ses néons) (WebGPU seulement ; ni ombre ni direction ; rien sur les murs en terrasses).
- **Matériaux** (`blender/ville_materiaux.py`, job `verre`) :
  - `ville_alu` et `ville_alu_sombre` (aluminium brossé teintable) ;
  - `ville_allege` (verre émaillé), `ville_granit` ;
  - `ville_fenetre_rideau` : mur-rideau réfléchissant, option `reflet` de `ville/kit.js` et `ville/kit-tsl.js`.
    Chaque vitre a sa teinte et une légère inclinaison ; les pièces derrière s'allument la nuit (40 %).
- **Styles** (`blender/ville_batiments.py`, section « pilote ville de métal et de verre ») : `verre` (mur-rideau),
  `exo` (treillis en losanges, modules de 8,4 m), `lames` (bardage d'aluminium). Chanfrein des arêtes par
  `chanfrein=` dans le `@style`. Aides : `mur_rideau`, `barre`, `coin_led`, `hall_vitre`, `etage_technique`,
  `couronne_verre`.
- **Plan** (`city.js`) :
  - `AFF_VILLE` donne la Ville aux nouveaux styles ;
  - `NOUVEAUX` les tient hors des Bas-Quartiers ;
  - les tours repères de la Ville sont des tours de verre.
- **Murs** (`interior.js`) : habillage de panneaux métalliques sous la coque à la place du gazon.
- **Végétation** (`feuillage.js`, `flora.js`, `terrain.js`, `anneau-tsl.js`) :
  - les feuillages sont des planches dessinées par `blender/feuillages.py` (Python seul, sans Blender) dans `tex/v/` :
    couleur en haut, découpe en bas ; `feuillage.js` calcule les réductions pour que les arbres ne se dégarnissent
    pas au loin. Tout feuillage nouveau passe par `textureFeuillage` et `SEUIL` ;
  - l'herbe pousse en touffes de 6 brins, en deux nappes (26 m dense, 100 m plus large) autour du visiteur. Les formules
    existent en double : `terrain.js` (GLSL) et `herbeNoeuds` (TSL) ;
  - le lierre (`ruban`, `voile` dans `interior.js`) couvre les bouts des murs en terrasses, les crêtes cultivées et le
    joint entre la roche et l'habillage de métal ; des arbres cachent le pied des bouts (`boutsPlantes`).
- **Lisière** (`zones.js` `cityPark`, `city.js`) : les parcs gagnent sur les 420 derniers mètres de la ville, et
  les hauteurs baissent sur 600 m.

### Après les quatre lots (fusionnés dans `pilote-ville-verre`)

- **Ville · bâtiments** : plus aucun ancien style dans la Ville. Quatre styles de plus : `podium` (socle commerçant
  à écrans), `halle` (halle technique), `resille` (parking-silo à résille d'aluminium), `temple` (tour-temple de
  néon). Rez-de-chaussée `vitrines_alu`, passerelles en métal et verre, matériaux `granit`, `resille`,
  `ville_tole_alu`, option `usure=` (couleur d'usure par matériau). `NOUVEAUX` liste sept styles.
- **Bas-Quartiers** : styles `bq_cages`, `bq_balcons`, `bq_haut` (mosaïque, cages d'inox dessinées dans les
  modules) ; rajouts `enseigne_caisson`, `enseigne_doree`, `enseigne_lanterne`, `bq_cables`, `bq_scooters`,
  `bq_plantes`, `bq_linge` ; matériaux mosaïque, inox, toile. `AFF` vaut `AFF_BQ` quand le catalogue a ces
  styles, sinon `AFF_ANCIENNE` ; `kitPour` tient les styles `bq_*` hors de la Ville.
- **Murs en terrasses** : modules Blender (`terrasses.js`, `modeles/ville/terrasses/`), immeubles de 2 à 4
  niveaux, 40 immeubles-tours, fin en gradins sur 350 m, toits-jardins, couples de coque. `?terrasses=0` rend
  l'état d'avant.
- **Sol, rues et lisières** : chaussées, bordures de granit, trottoirs, marquages (`planRues`), mobilier Blender
  (`modeles/ville/rue/`), flaques de lumière la nuit, ceinture de jardins et bosquets aux deux bouts.
- **Pilotage** : option `ombre: false` d'un matériau (`materiaux.json`), lue par le kit et les lots de pièces :
  l'inox des cages ne projette pas d'ombre.

### Rues continues, véhicules et bords fondus dans la ville

- **Rues** (`city.js` `planRues`, `zones.js`) : aucune rue ne finit dans le vide. Les transversales débouchent sur la
  rue de ceinture, au pied des murs (|y| = 136 m) ; une route de campagne prolonge la ville dans les champs ; une rue qui
  bute sur un parvis de gare s'arrête sur une rangée de bornes. Un escalier de passerelle qui gênait une chaussée est
  retourné, sinon retiré (`surRue`, 49 retirés).
- **Bords** (`city.js` `coupesCeinture`, `bordsVille`) : l'allée uniforme entre les immeubles et les murs n'existe plus.
  - La ceinture n'est gardée qu'un intervalle sur deux entre transversales, en décalant les deux côtés : chaque
    transversale tourne toujours vers un voisin.
  - Ailleurs, des volumes adossés avancent du mur jusqu'aux immeubles (`plan.bords.V` : côté, abscisses, profondeur,
    niveaux). Leur toit prolonge la terrasse du niveau et reçoit bacs, parasols, pergolas et lames de bois.
  - Au-dessus de la ceinture gardée, des immeubles-ponts sur piliers. Entre les volumes, des placettes et des
    cours-jardins (`plan.bords.P`), toujours au pied des escaliers des murs.
  - Le mur lui-même varie : failles plantées, immeubles-tours plus fréquents, immeubles récents dans les Bas-Quartiers.
  - Tirages privés : la suite de `r()` et de `rnd()` ne change pas (1 756 liens tirés, 1 707 gardés). Les volumes se posent avec les modules
    de `terrasses.js` ; sans `terrasses.glb`, des volumes simples les remplacent.
- **Véhicules** (`vehicules.js`, `blender/ville_vehicules.py`) : flotte autonome de deux types, sans poste de conduite.
  Environ 450 roulent sur le réseau de `planRues`, 970 sont garés (880 voitures, 90 camions).
  - `voiture` : un galet à bulle de verre continue. `camion` : une proue aveugle et deux modules de fret sur un châssis plat ;
    il évite les ruelles des Bas-Quartiers et traverse seul un carrefour quand il tourne (plus de 6 m).
  - Quelques voitures de l'avenue sont des navettes (`navette`) : elles s'arrêtent aux abris.
  - Entre deux ruelles à sens unique, un morceau de ceinture ne sert que dans un sens. Dans un virage, `virage` prend l'arc
    le plus ample qui ne touche ni borne ni trottoir occupé. La nuit, `corps` assombrit les carrosseries, qui satureraient
    l'image sous les lampadaires.
  - Croisements : plusieurs véhicules traversent ensemble si leurs trajectoires ne se coupent pas. Un véhicule ne s'engage
    que si la sortie est libre. Contrôle : simuler 120 s, compter les contacts (0 attendu) et les arrêts (environ 10 %).
  - `aTeinte.a` = 0 pour un véhicule garé (feux éteints), −1 sous une ombrière (éclairé par ses réglettes la nuit).
  - L'export glTF retourne v : `charger` rétablit métal et lueur (1 − v). Sans cela, toute la tôle luit comme un feu arrière.
- **Recharge** (même fichier, pièces du même `.glb`) : une `borne` par place de voiture le long de l'avenue (les camions garés n'en ont pas), et des stations derrière les
  trottoirs : travées `station` de deux places sous une aile solaire, borne double au pied du mât, câbles `*_cable*` pour
  les voitures branchées. `bon` n'accepte qu'un sol plat et libre, hors allées, parvis, canal, pieds de tours, cultures et plantes basses (`flora.basse`) ;
  `terrain.tondre` retire l'herbe sous la dalle. Les pièces immobiles (`FIXES`, avec les 16 471 scooters garés du mobilier
  et des prises `bq_scooters`) ne sont reprises que si le promeneur a bougé de 1,5 m.
- **Passants** (`passants.js`, `blender/ville_passants.py`) : dix silhouettes en tenue d'habitat spatial (tunique, manteau
  en biais, robe, capuche, technicien à exosquelette, combinaison, sport, ancien, cape, parka), 4 700 personnes sur 60 km
  de trottoirs. Elles marchent, traversent aux passages, attendent la navette, s'assoient, discutent. Les poids de la marche
  sont dans les UV des sommets. Bandes et galons se posent sur le profil du buste (`bande`, `galon`) : pas d'ellipse au jugé,
  elle traverserait le vêtement. Une teinte de 1,25 désigne un liseré lumineux (`lisere`, sous le seuil du bloom).
  Elles testent la trajectoire réelle des véhicules (`devant`), qui leur cèdent le passage. Contrôle : simuler 120 s au
  moins, compter les contacts (0 attendu). `world.indexSol(h)` donne les mêmes réponses que `blocked`, bien plus vite.
- **Toits** (`toitures.js`, `blender/ville_toits.py`) : 2 177 toits reçoivent un usage (jardin, détente, machines, solaire,
  potager, linge) tiré selon le quartier. La place libre vient de la géométrie réelle du toit, des prises et des immeubles
  empilés. Un toit dont la dalle couvre moins de 45 % de l'emprise reste nu. Les sols ont leurs propres textures
  (`modeles/ville/toits/`) : celles du kit, très abîmées, faisaient des taches.
- **Intérieurs** (`blender/ville_interieurs.py`) : boutiques, logements et bureaux modélisés puis rendus par Cycles dans
  `vitrines_c.webp` et `fenetres_c.webp` (4 × 4 pièces, alpha = lumière). `ville_materiaux.py` ne les produit plus.
- **Clés de `materiaux.json`** : `jour` (lumière des vitrines en plein jour), `sale` (dose de salissure ; à pleine dose, les
  coulures rayent les métaux), `intensite` (0,42 pour le néon blanc, qui éblouit à puissance égale).
- **Lumière** : jour `AMB` 5,5 / 0,35 / 2,1 (soleil, ciel, environnement) ; fenêtres de nuit `fenNuit` 0,55.
- **Obstacles en hauteur** : un arbre posé sur un toit (`flora.add` avec `lift`) ne bloque que son niveau. Sans cela, il
  barrait la rue en dessous.

## 3. Pipeline, budgets, outils

- Blender 5.2 : `"/c/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P blender/<script>.py -- . [styles]`.
  - Cuisson d'essai par défaut (`VILLE_Q` 0,25).
  - Cuisson finale `VILLE_Q=1`, une seule fois, en fin de lot.
  - Bâtiments : `blender/ville_batiments.py -- . style1,style2` régénère ces styles et leur entrée de
    `modeles/ville/catalogue.json`.
  - Matériaux : `VILLE_MAT_SEUL=<job>` ne refait que ce job et réécrit `materiaux.json`.
- Budgets :
  - un module proche fait de 2 000 à 8 000 triangles ;
  - un bâtiment complet proche fait au plus 60 000 triangles (120 000 pour un repère) ;
  - les versions lointaines (`_loin`) pèsent 10 à 20 % des proches ;
  - au plus 3 à 5 matériaux par module : c'est le nombre d'appels de dessin qui coûte, pas les triangles.
- Les modèles et les textures sont en Git LFS. Dans un worktree neuf, lancer `git lfs checkout`, sinon les `.glb`
  ne sont que des pointeurs.
- **Une seule carte graphique (RTX 3060, 12 Go) pour toutes les sessions.**
  - Itérer en basse qualité.
  - Le panneau du navigateur caché ralentit la page : un temps d'image ne vaut que mesuré panneau visible, à
    1280 × 760, et comparé à une référence prise dans les mêmes conditions.
- **WebGPU (three r187), ce qui coûte au processeur** : le nombre d'objets dessinés, à chaque passe (≈ 13 µs l'un),
  presque pas le nombre d'appels : 11 000 appels de moins sur 12 700 (render bundles) n'ont rien fait gagner. Une
  `BatchedMesh` regroupe ses instances consécutives de même géométrie. Pièces fixes : `fusionner()` de `fusion.js`.
- **WebGPU, textures** : une texture déjà envoyée à la carte graphique n'est jamais redimensionnée. Une texture d'attente
  se crée à la taille et aux réglages définitifs (`tableauVide`), sinon le sol reste blanc un chargement sur plusieurs.
- **WebGPU, mémoire des textures** (`textures-gpu.js`, `bc7.js`) : Three.js envoie une copie de l'image par objet
  `Texture`, `clone()` compris. Les textures de même image et de même format partagent donc une seule texture sur la
  carte, et les couleurs (sRVB) y sont compressées en BC7 à l'envoi. Les cartes de relief et de rugosité ne le sont
  pas : la perte s'y voit. `?bc7=0` coupe la compression, pour comparer. Mesuré en rue : 2 519 → 1 236 Mo.
- **WebGPU, environnement** : ne pas écrire `scene.environment` seul dans `index.html`, passer par `poserEnv()`. Une
  nouvelle texture d'environnement faisait reconstruire tous les matériaux (2,5 s d'image figée à chaque capture).
  L'environnement choisi est copié dans une texture fixe ; tous doivent sortir d'un cube de 256 px (même taille). Les voies WebGL gardent
  l'échange simple.
- **Tronçons proches à la demande** (`city.js`, option `differe` du kit) : le plan de toute la ville est posé à
  l'entrée, mais les bâtiments détaillés d'un tronçon ne sont bâtis qu'à moins de 520 m du marcheur, quelques
  millisecondes par image, puis gardés (les libérer figeait l'image 0,5 à 0,8 s au retour). La version lointaine reste affichée en attendant. Qui a besoin
  de tout le détail (capture de lumière) attend `interior.prochesPrets(s)`.
- **WebGPU, instances** : des `InstancedMesh` qui
  partagent un matériau partagent aussi son tampon d'instances. Une `InstancedMesh` par pièce, et en WebGPU un
  clone de matériau par maillage (voir `terrasses.js`).
- Serveur : `python -m http.server <port>` à la racine du worktree. Prendre un port libre (8740 et plus), ne pas
  modifier `.claude/launch.json` de façon durable.

## 4. Vérifier

Dans la page, après le chargement :

```js
window.__tore.end?.(); window.__tore.ring();
window.__vue = async (s, y, yaw, h, pitch) => { const T = window.__tore; T.enterRing(s, y, yaw); T.walker.enter(s, y, yaw, h);
  if (h > 2 && !T.walker.fly) T.walker.toggleFly(); T.walker.setView(yaw, pitch); await new Promise(r => setTimeout(r, 4000)); };
window.__tore.night(0);   // 1 pour la nuit
```

Vues de référence `[s, y, yaw, h, pitch]` :

Temps d'image médians, panneau visible, 1280 × 760, de jour. « Avant » : `main` avant le pilote (WebGPU) ;
« après » : les quatre lots fusionnés (`pilote-ville-verre`).

| Vue | Paramètres | WebGPU avant | WebGPU après | WebGL après |
|---|---|---|---|---|
| `rue_longue` | `[1100, 40, 0, 0, 0.08]` | 32,3 | 35,4 | 43,9 |
| `rue_travers` | `[1033.4, 10, 1.5708, 0, 0.08]` | 28,3 | 22,4 | |
| `place_rayon` | `[1229.5, 0.6, 0, 0, 0.05]` | 48,6 | 43,5 | |
| `survol_ville` | `[900, 0, 3.1416, 90, -0.25]` | 27,5 | 22,2 | 31,6 |
| `lisiere_champs` | `[5300, 0, 3.1416, 160, -0.3]` | 25,4 | 25,2 | |
| `lisiere_foret` | `[15000, 0, 0, 160, -0.3]` | 24,1 | 21,0 | |
| `bas_quartiers` | `[3764, 0.6, 0, 0, 0.05]` | 48,2 | 44,9 | 64,2 |

En WebGL, les Bas-Quartiers sont plus lents qu'avant les lots (`28d6c8c`, mêmes conditions) : `bas_quartiers`
44,5 → 64,2 ms, `bq_facade` 37,0 → 59,1 ms. La Ville ne bouge pas (`rue_longue` 45,9 → 43,9, `survol_ville`
31,8 → 31,6). Les ombres de l'inox ne sont pas en cause (les retirer ne change rien).

Vues des lots :

| Vue | Paramètres | Lot |
|---|---|---|
| `sol_podium` | `[1060, 44, 1.5708, 0, 0.2]` | Ville |
| `sol_resille` | `[1099, -45, 1.5708, 0, 0.25]` | Ville |
| `sol_temple` | `[1128, -40, -1.5708, 0, 0.45]` | Ville |
| `sol_lames` | `[1088, -2, -0.9, 0, 0.12]` | Ville |
| `vol_centre` | `[1100, -130, 1.5708, 60, -0.25]` | Ville |
| `vol_bas` | `[1150, -40, 2.6, 25, -0.15]` | Ville |
| `bq_facade` | `[3359.5, -92, 1.5708, 0, 0.38]` | Bas-Quartiers (cadrée comme la photo) |
| `bq_carrefour` | `[3052.8, -37.2, -1.336, 0, 0.2]` | Bas-Quartiers |
| `bq_rue` | `[3366, 32, -1.5708, 0, 0.3]` | Bas-Quartiers |
| `bq_rue_longue` | `[3366, 32, 0, 0, 0.1]` | Bas-Quartiers |
| `bq_survol` | `[3900, 0, 3.1416, 70, -0.3]` | Bas-Quartiers |
| `sol_ville` | `[877.2, -20, 1.784, 0, 0.04]` | Sol |
| `sol_bas` | `[3303.6, -60, 1.738, 0, 0.04]` | Sol |
| `rue_bas` | `[3290.1, 20, 1.738, 0, 0.04]` | Sol |
| `sol_champs` | `[5120, 12, 3.1416, 0, 0.03]` | Sol |
| `sol_foret` | `[15120, 12, 0, 0, 0.03]` | Sol |

Chaque lot ajoute ses propres vues, au sol et en survol. Il livre des captures avant/après de jour et de nuit, en
WebGPU et en `?rendu=webgl`, et une console sans erreur nouvelle. Le repli doit marcher : sans les nouveaux
modèles, la page garde l'état d'avant.

## 5. Qui possède quoi

Chaque lot travaille sur sa branche, partie de `pilote-ville-verre`, et **ne touche qu'à ses fichiers**. Pour un
changement ailleurs, il le décrit dans son rapport. La session de pilotage vérifie chaque branche et la fusionne
dans `pilote-ville-verre`. Les conflits sur `modeles/ville/catalogue.json` et `materiaux.json`, deux fichiers
générés, se règlent à la fusion.

| Lot | Fichiers et parties de fichiers |
|---|---|
| **Ville · bâtiments** | `blender/ville_batiments.py`, section « pilote ville de métal et de verre » (styles `verre`, `exo`, `lames` et nouveaux styles du secteur Ville, ajoutés dans cette section) ; ses `.glb` dans `modeles/ville/batiments/` ; dans `blender/ville_materiaux.py`, le bloc `# pilote « ville de métal et de verre »` et le job `verre` ; dans `city.js`, `AFF_VILLE`, `NOUVEAUX` et la ligne des styles de la Ville (`style=H>70?…`, branche `b.q===0`) ; `blender/ville_passerelles.py` et `modeles/ville/passerelles/**` |
| **Bas-Quartiers** | nouvelle section `# ==== Bas-Quartiers (photo de référence)` dans `blender/ville_batiments.py`, juste avant `# ==== STYLES DE LA VAGUE 2` ; ses `.glb` ; `blender/ville_rajouts.py` et `modeles/ville/batiments/rajouts.glb` (cages, caissons, auvents, climatiseurs) ; dans `blender/ville_materiaux.py`, un bloc `# Bas-Quartiers` placé juste avant `if __name__` et un job à lui ; dans `city.js`, `AFF` (affinités hors Ville) et la ligne des styles des Bas-Quartiers (branche `else` de `b.q===0`) |
| **Murs en terrasses** | `interior.js`, sections « city: residential terraces on the walls » et le dessin des terrasses (`terraceHomes`, `terraceProps`, `city.facadeMesh(terraceHomes)`), ainsi que l'habillage sous la coque ; nouveau `blender/ville_terrasses.py`, `modeles/ville/terrasses/**`, `terrasses.js` |
| **Sol, rues et lisières** | `zones.js` (`cityPark`, couche de pavage de `sample`), `terrain.js` (sol de la ville seulement), dans `city.js` : `cityGround` et la section « street lamps along the main axes », les fonctions placées après `cityGround` (`planRues`, `rues`, `mobilierRues`, `lisiereArbres`, `batcherRue`, `poserMobilier`) ; nouveau `blender/ville_rue.py`, `modeles/ville/rue/**` |
| **Pilotage** (pas une session de lot) | `index.html`, `ville/kit.js`, `ville/kit-tsl.js`, `rendu.js`, `docs/`, `README.md` |

## Places au pied des rayons et passerelles piétonnes

Pièces de `blender/ville_rue.py` (dans `modeles/ville/rue/rue.glb`), posées dans `MOB` par `city.js` :

- `placesRayons` meuble les places des deux rayons de la ville, en polaire autour du rayon : calepinage (`place_dalle`,
  24 secteurs de 15°), bacs plantés à assise (`place_bac`), mâts, kiosques, tables à parasol, maquette de l'anneau.
  Les axes ±y (entrées du hall) et −s (arrivée par le menu) sont dégagés ; la maquette marque ce dernier. Tout tient à moins de 30 m : les voies passent au-delà.
- `sieges` d'une pièce : places assises `[dx, dy, rotation]` que `passants.js` occupe en partie.
- `tour_fut` : travées de 14 m qui habillent le fût des six rayons (`ly` ajuste la hauteur). Le cylindre d'`interior.js`
  reste dessous et sert de version très lointaine.
- La nuit, les halos des mâts, des kiosques et du hall sont dans la liste `flaques`.
- `pont` : travée de 2 m des passerelles du canal ; `interior.js` garde le tablier et les obstacles.
