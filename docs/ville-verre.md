# La ville du tore en métal et en verre : cahier des charges commun

Ce document est la référence des sessions qui étendent le pilote « ville de métal et de verre » (branche
`pilote-ville-verre`). Il remplace la direction artistique de `docs/ville-cyberpunk.md` § 1. Les § 2 à 6 de ce
document restent valables : géographie, zones réservées, repère, kit modulaire, formats.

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
  `C:\Users\David\Documents\sources\repos\ToreDeStanford\blender\_cuisson\references\reference-bas-quartiers.webp`.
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
  - la lumière du jour est réglée par `AMB` : soleil 3,0, ciel 1,1, environnement 1,0, exposition 0,9.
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
- **Murs** (`interior.js`) : habillage de panneaux métalliques sous la coque à la place du gazon. Les terrasses
  murales du secteur Ville sont en façades de verre provisoires.
- **Lisière** (`zones.js` `cityPark`, `city.js`) : les parcs gagnent sur les 420 derniers mètres de la ville, et
  les hauteurs baissent sur 600 m.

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

| Vue | Paramètres | ms avant le pilote (WebGPU, jour) |
|---|---|---|
| `rue_longue` | `[1100, 40, 0, 0, 0.08]` | 32,3 |
| `rue_travers` | `[1033.4, 10, 1.5708, 0, 0.08]` | 28,3 |
| `place_rayon` | `[1229.5, 0.6, 0, 0, 0.05]` | 48,6 |
| `survol_ville` | `[900, 0, 3.1416, 90, -0.25]` | 27,5 |
| `lisiere_champs` | `[5300, 0, 3.1416, 160, -0.3]` | 25,4 |
| `lisiere_foret` | `[15000, 0, 0, 160, -0.3]` | 24,1 |
| `bas_quartiers` | `[3764, 0.6, 0, 0, 0.05]` | 48,2 |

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
| **Murs en terrasses** | `interior.js`, sections « city: residential terraces on the walls » et le dessin des terrasses (`terraceHomes`, `terraceProps`, `city.facadeMesh(terraceHomes)`), ainsi que l'habillage sous la coque ; nouveau `blender/ville_terrasses.py`, `modeles/ville/terrasses/**` |
| **Sol, rues et lisières** | `zones.js` (`cityPark`, couche de pavage de `sample`), `terrain.js` (sol de la ville seulement), dans `city.js` : `cityGround` et la section « street lamps along the main axes » ; nouveau `blender/ville_rue.py`, `modeles/ville/rue/**` |
| **Pilotage** (pas une session de lot) | `index.html`, `ville/kit.js`, `ville/kit-tsl.js`, `rendu.js`, `docs/`, `README.md` |
