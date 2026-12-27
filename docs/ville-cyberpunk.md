# La ville du tore : refonte cyberpunk (cahier des charges commun)

Document de référence pour toutes les sessions qui retravaillent la ville. Une session **ne modifie pas** ce
fichier ni le `README.md` : elle signale dans son rapport final ce qu'il faudrait y changer, la session de
pilotage s'en charge à la fusion.

## 1. Direction artistique

- **Cyberpunk, vécu, désordonné.** Densité, entassement, rajouts au fil des années : étages ajoutés, cages de
  balcon, climatiseurs, câbles tendus entre façades, tuyaux, citernes, antennes, enseignes et néons, réclames,
  bâches, tôles rapiécées, coulures, crasse. Rien d'aligné au cordeau, des hauteurs très contrastées.
- **Chaque bâtiment a un style reconnaissable** (voir § 4) ; deux voisins ne se ressemblent pas.
- **Ponts et passerelles relient le tout**, à plusieurs hauteurs : passerelles couvertes, tubes vitrés,
  ponts métalliques, escaliers extérieurs, passerelles de fortune.
- **Seuls le monorail et ses gares sont organisés et propres** : lignes nettes, matériaux clairs et entretenus,
  éclairage franc. Ils tranchent volontairement avec le reste.
- **De jour comme de nuit.** Le tore a un cycle jour/nuit (`uNight`, bloom). Le jour, la ville est grise,
  sale, encombrée ; la nuit, elle vit par ses néons et ses fenêtres. Les surfaces lumineuses sont des matériaux
  émissifs nommés (§ 5).
- Tout est original : pas de reprise de marques, logos ou lieux existants. Les textes des enseignes sont
  inventés (français, et une écriture inventée ou des sigles pour l'exotisme).

## 2. Géographie

Valeurs de `zones.js` (mètres) :

| Grandeur | Valeur |
|---|---|
| Circonférence du plancher `C` | ≈ 15 210 m, en 6 secteurs `SEC` ≈ 2 535 m, chacun centré sur son rayon `spokeS(k)` |
| Largeur du plancher | `±FLOOR_W` = ±160 m (axe `y`) ; au-delà, les murs remontent en terrasses (`TER_C`) |
| Emprise bâtie de la ville | `s` de `CT0` = 55 à `CT1` = 2·SEC − 55 (≈ 5 km), `|y|` ≤ 128 m |
| Hauteur libre sous la coque | ≈ 322 m au centre, ≈ 276 m à `|y|` = 128 m |
| Hauteur des bâtiments | 8 à 150 m ; quelques repères jusqu'à 190 m au centre ; jamais plus de 70 % de la hauteur libre locale |

Répartition des tiers, inchangée : **ville** `s ∈ [0, 2·SEC]` (secteurs 0 et 1), **cultures** `[2, 4·SEC]`,
**forêt sauvage** `[4, 6·SEC]`. Le secteur 1, aujourd'hui « Village » (maisons à toits de tuiles), devient un
second quartier de la ville : **« Bas-Quartiers »**, plus bas, plus serré, marchés et habitat empilé ; le
secteur 0 reste « Ville » : tours, mégastructures, enseignes géantes.

### Repère et placement

- Côté station, un objet se pose avec `mtx(s, y, lift, sx, sy, sz, rot)` (`interior.js`) : repère local
  **X le long de l'anneau (+s), Y vers l'axe (« haut »), Z axial (+y)** ; `rot` tourne autour du haut.
- Côté Blender (export glTF `export_yup`) : **+X Blender → +s, +Z Blender → haut, +Y Blender → +y** (à `rot` = 0, le +Z local de `mtx` pointe vers −y ;
  vérifié par le calcul et dans le navigateur).
  Unité : le mètre. L'origine d'un module est **au centre de son emprise, à sa base**.
- Le plancher est courbe (rayon 2 421 m) : sur 100 m, l'écart est de 0,5 m ; on l'ignore à l'échelle d'un
  bâtiment ou d'une passerelle.

## 3. Zones réservées (ni bâtiment, ni passerelle)

| Zone | Règle |
|---|---|
| **Monorail** | Voie à `y = MONO_Y` ≈ −47 m, poutre à 26 m, rames vers 26–31 m. Bâtiments à plus de 10 m de l'axe de la voie. Une passerelle ne croise la voie qu'en dessous de 20 m ou au-dessus de 38 m. |
| **Gares de la ville** | Une par secteur : `spokeS(0) + 0,13·SEC` et `spokeS(1) + 0,13·SEC` (positions de `life.js`). Esplanade dégagée et propre sur ±60 m le long de l'anneau, et de y − MONO_Y = −40 m à +7,3 m en travers (emprise des modèles de `modeles/ville/monorail/gare_ville.glb`). |
| **Pieds des rayons** | `towerD(s, y)` < 40 m : dégagé. |
| **Canal** | `riverY(s) ± (riverHalf + 4)` : pas de bâtiment ; ponts piétons et passerelles autorisés au-dessus. Les escaliers du canal (`canalStairs`) restent. |
| **Terrasses murales** | Au-delà de `|y|` = 128 m : hors du périmètre de cette refonte. |

## 4. Bâtiments : un kit modulaire, pas des centaines de modèles

« Chaque bâtiment a un style » se réalise par **combinaison** : Blender produit, par style, des modules ;
le code JavaScript empile et assemble chaque bâtiment différemment (nombre d'étages, rajouts, enseignes,
teintes), à partir d'une graine. C'est ce qui garde la mémoire graphique raisonnable (instanciation).

- **8 à 12 styles** au départ, par exemple : tour corporative vitrée à enseignes géantes ; mégabloc de béton
  brutaliste ; habitat empilé en conteneurs ; immeuble ancien rapiécé ; capsules d'habitat ; halle de marché
  couverte ; atelier industriel à cheminées et tuyauteries ; tour d'antennes et relais ; pagode-néon (temple ou
  hôtel) ; parking-silo. La liste peut évoluer.
- **Modules par style** : rez-de-chaussée (boutiques, grilles, auvents), étage courant (répété), étage de
  transition, toit (édicules, citernes, antennes) ; emprises multiples de **4 m** (par exemple 12×12, 16×12,
  20×16, 24×20) ; hauteur d'étage propre au style (3,2 à 4,5 m), fixée dans le catalogue.
- **Rajouts communs** (tous styles) : climatiseurs, cages de balcon, excroissances, câbles, tuyaux, citernes,
  antennes, échelles, bâches, enseignes et néons de plusieurs tailles.
- **Points d'attache des passerelles** : des objets vides nommés `ancre_<n>` dans le module, placés sur la
  façade (normale sortante = axe −Y local de l'ancre), exportés dans le glTF. Le plan s'en sert pour accrocher
  ponts et passerelles.
- **Niveaux de détail** : chaque module existe en version proche et lointaine (mêmes noms, suffixe `_loin`),
  basculées par `lod.js`. Budget indicatif : 2 000 à 8 000 triangles par module proche, 10 à 20 % de cela au
  loin ; un bâtiment complet proche ≤ 60 000 triangles.

## 5. Matériaux et textures

Leçon du pilote de l'Astrée : sur de grandes surfaces, une texture cuite unique est plus floue qu'une texture
qui se répète. Donc :

- **Une bibliothèque de matériaux partagée** par tous les modules : textures qui se répètent et feuille de
  bandes (« trim sheet ») pour les détails, 1024 ou 2048, en WebP. Matériaux nommés `ville_<nom>` (par exemple
  `ville_beton_sale`, `ville_tole_rouillee`, `ville_vitre`, `ville_neon_rose`). Le code remplace les matériaux
  par ceux de la bibliothèque d'après leur nom.
- **Usure et crasse** : ombre des recoins et coulures cuites dans les **couleurs de sommets** ou une petite
  carte par style, pas de cuisson 2048 propre à chaque bâtiment.
- **Lumières** : tout matériau émissif s'appelle `ville_neon_<couleur>` ou `ville_fenetre_<variante>`, pour
  que le code règle leur intensité selon `uNight` et le bloom.
- Textures photo : CC0 uniquement (Poly Haven, comme `tex/`), source notée dans le script.

## 6. Formats et outillage

- Scripts Blender dans `blender/` (Blender 5.2, `blender -b --factory-startup -P <script> -- . [rendus]`),
  modèles dans `modeles/ville/` : `.glb` compressé en Draco (décodeur pris sur le CDN de Three.js) et textures
  WebP. KTX2 n'est pas disponible.
- `blender/atelier.py` porte le commun (rendu sur carte graphique, assemblage, export). Seule la session
  « Kit de bâtiments » le modifie ; les autres l'importent tel quel et mettent leurs aides dans leur propre script.
- **Une seule carte graphique (RTX 3060, 12 Go) pour toutes les sessions** : itérer en basse résolution (une
  variable d'environnement de qualité, comme `GRIMPEUR_TEX`), ne lancer les cuissons complètes qu'en fin de travail.
- **Git LFS** suit `modeles/**` et les images (voir `.gitattributes`) : ne committer que des modèles
  finalisés, pas chaque essai.
- Vérifier dans le navigateur (`python -m http.server`, config `tore` de `.claude/launch.json`), console sans
  erreur, captures avant/après dans le rapport final.

## 7. Qui possède quoi

Chaque session travaille sur sa propre branche et **ne touche qu'à ses fichiers** ; si elle a besoin d'un
changement ailleurs, elle le décrit dans son rapport.

| Session | Fichiers |
|---|---|
| **Urbanisme** | `zones.js`, `city.js`, `canal.js`, les appels à la ville dans `interior.js`, les noms de secteurs (`SECTORS`, `index.html`, `hub.js`) |
| **Kit de bâtiments** | `blender/atelier.py`, `blender/ville_*.py` (sauf monorail), `modeles/ville/batiments/**`, `modeles/ville/materiaux/**`, `modeles/ville/catalogue.json`, `ville/kit.js`, `ville/apercu.html` |
| **Monorail et gares** | `life.js`, `blender/monorail.py`, `modeles/ville/monorail/**` |
| **Vague 2 · Assemblage** | `city.js`, `zones.js`, `canal.js`, les appels à la ville dans `interior.js` et `index.html` (nuit, brume, bloom de l'anneau), `blender/ville_passerelles.py`, `modeles/ville/passerelles/**` |
| **Vague 2 · Kit, suite** | comme le kit de la vague 1 (sauf `ville_passerelles.py`) ; l'API de `ville/kit.js` ne change que par ajouts |

### Interfaces entre sessions

- **Plan de la ville** (urbanisme → assemblage) : `planCity()` renvoie, en plus de ce qu'il renvoie déjà,
  `plan.batiments` = `[{ s, y, rot, style, emprise: [ls, ly], etages, graine, quartier }]` et
  `plan.liens` = `[{ a: { s, y, h }, b: { s, y, h }, type, largeur }]` (passerelles et ponts), `type` parmi
  `passerelle`, `tube`, `pont`, `fortune`, `escalier`. En vague 1, l'urbanisme affiche des volumes provisoires.
- **Catalogue du kit** (kit → urbanisme et assemblage) : `modeles/ville/catalogue.json` décrit chaque style :
  `id`, `nom`, `quartier` préféré, `etage` (hauteur), `emprises` possibles, `etages_min`/`etages_max`, fichiers
  et noms des modules, ancres. `ville/kit.js` charge le catalogue et les modèles et expose de quoi poser un
  bâtiment à partir d'un élément de `plan.batiments`.
- **Depuis la vague 2** : `planCity()` lit `catalogue.json` avant de tracer le plan (styles, étages, emprises du
  kit) ; un style que le catalogue ajoute est pris sans changer `city.js`. Les liaisons basses s'écartent des
  pylônes du monorail par `PILES` dans `city.js`, copie de la règle de `life.js` (pas de C/316) : à tenir à jour si
  le monorail bouge. Les esplanades des gares sont codées dans `ESPLANADE` (`city.js`).
