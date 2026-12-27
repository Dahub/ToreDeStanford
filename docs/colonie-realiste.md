# La colonie d'Ashar IV : rendu réaliste (cahier des charges commun)

Document de référence pour toutes les sessions qui passent la colonie de Port-Ancre en modèles Blender. Une
session **ne modifie pas** ce fichier ni le `README.md` : elle signale dans son rapport final ce qu'il faudrait y
changer, la session de pilotage s'en charge à la fusion.

> Chantier terminé : tout est dans `main`, et la branche `pilote-colonie-habitats` citée ici n'existe plus.

Point de départ : la branche `pilote-colonie-habitats`. Les habitats modulaires y sont déjà faits : c'est
**la référence visuelle et technique** (`blender/colonie_habitats.py`, section « habitats modulaires » de
`surface/colonie.js`, lieu « Habitats modulaires » du menu Colonie).

## 1. Direction artistique

- **Colonie minière réaliste, pas de science-fiction de vitrine.** Tout est fonctionnel, robuste, réparé,
  poussiéreux : on doit croire que des gens y vivent et y travaillent depuis des années. Rien de cyberpunk (c'est la
  ville du tore), rien de lisse ni de jouet.
- **Matériaux** : tôle peinte (blanc cassé, gris, quelques teintes de signalisation : orange, ocre, bleu-gris),
  acier nu, béton et régolithe frittés, sacs et talus de régolithe, verre épais, caoutchouc, caillebotis.
- **Atmosphère sèche de CO₂ (0,3 bar, −41 °C)** : pas de rouille sauf pièces précises (vérins, boulons), mais
  la poussière de régolithe est partout : au pied des ouvrages, sur ce qui regarde le ciel, dans les recoins. Les
  éclats de peinture montrent l'acier gris.
- **Lisible à 2 m comme à 2 km.** De près : biseaux, joints de panneaux, brides et boulons, rampes, escaliers,
  passerelles, câbles, tuyaux, signalétique peinte (bandes de sécurité, numéros). De loin : des silhouettes riches
  et des volumes francs, pas des boîtes.
- **La nuit**, la colonie vit par ses hublots, lampes et balises (matériaux `col_hublot`, `col_lampe`,
  `col_rouge`…) et par les halos (`lampPts`) ; les quartiers ne doivent pas s'éteindre.
- Tout est original : pas de marques, logos ou lieux réels.

## 2. Chaîne de fabrication (déjà en place)

- **Blender** : un script par lot, `blender/colonie_<lot>.py`, qui s'appuie sur `blender/colonie_commun.py` :
  `C.init()`, `Piece(nom)` (primitives `boite`, `cyl`, `tube`, `sphere`, `anneau`, `prisme` ; `finir()` produit la
  version proche, biseautée et densifiée, et la version lointaine `<nom>__loin`, sans biseau ni détail de moins de
  35 cm), `C.cuire_piece(nom, contexte, z_sol)` (occlusion, poussière, usure dans `COLOR_0`, obligatoire),
  `C.exporter_kit(noms, C.sortie('<lot>.glb'))`, `C.controle(...)` (rendu Cycles de contrôle). Exemple complet :
  `blender/colonie_habitats.py`.
  `blender -b --factory-startup -P blender/colonie_<lot>.py -- . [dossier des rendus de contrôle]`
- **Noms de pièces préfixés par le lot** (`dome_…`, `voute_…`, `urb_…`, `ind_…`, `port_…`, `engin_…`) : toutes
  les pièces de la colonie partagent une même table.
- **Matériaux** (le nom du matériau Blender est la clé) :
  - `hab_peinture` (tôle peinte claire, teintée par instance) et `hab_sombre` (cadres, structures) ;
  - `ville_*` : matériaux de la ville (`modeles/ville/materiaux/materiaux.json`), la crasse y devient poussière ;
  - `col_*` : matériaux de la colonie `M[…]` de `surface/materiaux.js` (`col_hublot`, `col_lampe`, `col_lampeB`,
    `col_rouge`, `col_vert`, `col_vitre`…), pour les surfaces lumineuses surtout ;
  - un matériau nouveau : une ligne dans `EXTRA` de `surface/kit-colonie.js`, préfixée par le lot, au format de
    `materiaux.json` ; ses textures procédurales dans `modeles/colonie/materiaux/<lot>_*.webp` (voir
    `colonie_commun.peinture`, couleur + rugosité en alpha, normales OpenGL).
- **Page** : `surface/surface.js` charge déjà tous les fichiers de lot (`KIT_COLONIE`) ; un fichier absent est
  sauté et la section garde ses formes simples. Dans `surface/colonie.js`, une section passée au kit :
  - teste `kit?.a('<une de ses pièces>')` et, si oui, pose ses pièces au lieu de ses formes simples ; sinon, le
    code d'origine reste le repli et doit continuer de marcher ;
  - pose chaque pièce par `kitPoses.push({ groupe, piece, matrice, teinte })` : `groupe` = un ensemble de 50 à
    300 m de rayon (bascule proche/lointain par groupe), `matrice` = `THREE.Matrix4`,
    `teinte` = `THREE.Color` ou `null`. `instancier` (`surface/kit-colonie.js`) fait une seule InstancedMesh par
    pièce, version et matériau pour toute la colonie, et réécrit ses instances quand un groupe bascule : ce qui
    coûte, c'est le nombre de maillages dessinés, pas les triangles. Les versions lointaines ne portent pas d'ombre ;
  - garde le plan cohérent avec ce qu'elle pose : obstacles pour la marche (`circle`, `capsule`), aires et marques
    au sol (`plan.pads`, `plan.disturb`, `plan.tracks`, `plan.marks`), lumière au sol (`light`), halos de nuit
    (`lampPts`), piétons (`people`).
- **Repère** : Blender Z vers le haut, export glTF Y-up : (x, y, z) Blender → (x, z, −y) dans la page. Une
  rotation `ry` autour de Y envoie le +X local vers (cos ry, 0, −sin ry). Hauteur du sol : `H(x, z)`, `footY`.
- **Hasard** : chaque section commence par `section(graine)` ; ne pas changer la graine des autres sections, ni
  appeler `rnd()` hors de la sienne. Pour une disposition nouvelle, un hasard propre (`mulberry32(graine)`).

## 3. Budget

- Pièce proche ≤ 30 000 triangles (un grand ouvrage unique jusqu'à 150 000) ; la version lointaine doit en avoir
  6 à 15 fois moins (régler `C.SEUIL_LOIN` ou les primitives si besoin).
- Mesurer `window.__surface.S.state.tris` avant et après, sur la vue d'ensemble de son lot et sur une vue au sol,
  et le dire dans le rapport. Repère : la colonie entière sans kit ≈ 2,9 M ; vue d'ensemble de la ville avec les
  habitats ≈ 3,6 M.
- Pas d'ombre portée pour ce qui est lourd et bas (sacs, grilles) : voir `instancier` dans `kit-colonie.js`.
- Textures : réutiliser d'abord ; une nouvelle texture fait 1024 px (2048 pour une très grande surface), en WebP.

## 4. Vérification

- Serveur : configuration `tore` de `.claude/launch.json`. Ouvrir la colonie par le menu Colonie (lieu de son
  lot), puis `S = window.__surface.S; S.setTimeScale(0); S.setHour(1.55)` (jour ; 3.6 pour la nuit) et
  `S.setView(new THREE.Vector3(...), new THREE.Vector3(...))` (`S.camera.position.constructor`) pour des vues
  fixes. Avant de recharger, vider le cache des fichiers changés : `fetch('/surface/colonie.js', { cache: 'reload' })`.
- Captures avant/après à la même vue, de jour et de nuit, en WebGPU et en `?rendu=webgl` ; console sans erreur.
- Bug connu, hors lot : rentrer une seconde fois dans la colonie sur la même page, en WebGPU, donne un écran noir
  (corrigé dans une session à part). Recharger la page entre deux essais.
- **Une seule carte graphique pour toutes les sessions** : la cuisson se fait sur le processeur ; itérer avec
  `COLONIE_Q=0.25`, cuisson finale avec `COLONIE_Q=1` ; rendus de contrôle petits.
- **Git LFS** suit `modeles/**` et les images : ne committer que des modèles finis.

## 5. Qui possède quoi

Chaque session travaille sur sa propre branche, ne pousse rien, et **ne touche qu'à ses fichiers et à ses
sections de `surface/colonie.js`** (repérées par leur commentaire de tête et leur `section(graine)`). Un
changement ailleurs se décrit dans le rapport final.

| Lot | Sections de `surface/colonie.js` | Fichiers |
|---|---|---|
| **Dômes** | la ville : dômes (1003), couloirs pressurisés (1004), arbres des dômes | `blender/colonie_domes.py`, `modeles/colonie/domes.glb`, `modeles/colonie/materiaux/dome_*` |
| **Voûtes et serres** | quartiers semi-enterrés (1005), serres (1006), nervures des serres | `blender/colonie_voutes.py`, `modeles/colonie/voutes.glb`, `modeles/colonie/materiaux/voute_*` |
| **Urbain** | antennes et mât (1008), tissu urbain (1009), réverbères et piétons (1010), conduites (1011) | `blender/colonie_urbain.py`, `modeles/colonie/urbain.glb`, `modeles/colonie/materiaux/urb_*` |
| **Industrie** | convoyeurs (1001), usine de concassage (1002), centrale et radiateurs (1014) | `blender/colonie_industrie.py`, `modeles/colonie/industrie.glb`, `modeles/colonie/materiaux/ind_*` |
| **Astroport** | astroport (1017), navettes (1018) | `blender/colonie_astroport.py`, `modeles/colonie/astroport.glb`, `modeles/colonie/materiaux/port_*` |
| **Engins** | mine : engins dans la fosse (1015), véhicules (1020) | `blender/colonie_engins.py`, `modeles/colonie/engins.glb`, `modeles/colonie/materiaux/engin_*` |
| **Pilotage** | habitats (1007), le reste de `colonie.js` | `blender/colonie_commun.py`, `blender/colonie_habitats.py`, `surface/kit-colonie.js`, `surface/surface.js`, `ville/kit*.js`, `docs/`, `README.md` |

- `blender/colonie_commun.py` : ajouts seulement (une aide de plus, un paramètre facultatif), sans changer ce qui
  existe ; à signaler dans le rapport.
- `EXTRA` de `surface/kit-colonie.js` : une ligne par matériau nouveau, préfixée par le lot.
- Hors de ce chantier : la tour d'ancrage et l'ascenseur (`surface/ancrage.js`), le relief, le ciel.

### Rapport final d'une session

Branche et commits ; captures avant/après (jour, nuit, vue d'ensemble, vue au sol) ; triangles mesurés ;
changements demandés aux fichiers partagés ; ce qui reste à faire.
