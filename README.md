# Tore de Stanford

Diorama 3D explorable dans le navigateur : un habitat torique de 5 km en orbite synchrone au-dessus d'Ashar IV,
avec son ascenseur spatial, les vaisseaux au mouillage, une flotte de guerre et une colonie minière au sol.
Three.js 0.170 (chargé depuis un CDN), sans étape de compilation. Système, planète et noms sont imaginaires.

Version en ligne : https://claude.ai/artifact/96gP1RqBznWd6JoeS7R4kM

## Cloner

Les fichiers binaires (modèles 3D, textures) sont stockés en [Git LFS](https://git-lfs.com) : installer Git LFS
(`git lfs install`) avant de cloner, sinon les modèles et textures arrivent sous forme de pointeurs de quelques octets.
Un déploiement automatique qui ne récupère pas les fichiers LFS (c'est le cas de Railway depuis GitHub) servira ces
pointeurs : déployer depuis un dossier local où les fichiers sont présents.

## Lancer en local

Les modules JavaScript doivent être servis en HTTP (pas en `file://`) :

```
python -m http.server 8737
```

puis ouvrir http://localhost:8737

## Chargement

Tout se charge et se construit derrière l'écran d'attente (`chargement`, en tête d'`index.html` : étapes pondérées et barre de
progression) : station, ville, monorail, flotte, Astrée détaillée, fichiers de la colonie, puis une visite à blanc de l'anneau et du
moyeu (`repeter`) qui prépare shaders, textures et reflets. Un fichier manquant n'arrête rien : sa version de repli reste. La colonie
se construit à chaque arrivée, depuis le cache du navigateur ; un nouveau fichier de la colonie s'ajoute de lui-même à la liste
(`fichiersColonie`, `surface/surface.js`) s'il passe par ses tables de textures et de modèles. La console donne la durée des étapes.

## Organisation

| Fichier ou dossier | Rôle |
|---|---|
| `index.html` | Page principale : rendu, modes (orbite, anneau, moyeu, vol, descente), interface |
| `interface.js` | Interface, la même dans tous les modes : lieu et mesures en haut, actions en bas, menus, touches, version téléphone |
| `interior.js`, `zones.js`, `terrain.js`, `city.js`, `flora.js`, `shores.js`, `canal.js`, `life.js`, `lod.js` | Intérieur de l'anneau : six quartiers (Ville, Bas-Quartiers, Champs, Vignes, Forêt, Lac) |
| `hub.js`, `walker.js` | Moyeu central et déplacements à pied |
| `bord.js` | Prendre le monorail : quais, montée et descente (touche E), marche et places assises à bord. Les rames roulent dans `life.js` |
| `ascenseur.js`, `descente.js` | Ascenseur spatial (câble, terminal de fret, grimpeurs, contrepoids) et descente vers la planète |
| `vol.js` | Pilotage d'un chasseur dans un secteur de 30 km |
| `audio.js` | Ambiance sonore (coupée par défaut) |
| `vaisseau/` | Vaisseaux au mouillage (Astrée, Pèlerin, Martinet) et flotte de la Marine Confédérale |
| `surface/` | Colonie de Port-Ancre sur Ashar IV, chargée au bout de la descente |
| `tex/`, `vaisseau/tex/` | Textures (CC0), partagées par la station et la colonie |
| `blender/` | Modèles générés par script dans Blender : `atelier.py` (commun : rendu sur carte graphique, assemblage, export), `astree.py`, `grimpeur_passagers.py` |
| `modeles/` | Modèles produits par ces scripts : `astree.glb` + `astree-lumiere.webp`, `grimpeur-passagers.json` |

## Modèles Blender

Blender 5.2 ; la cuisson passe par la carte graphique (OptiX, sinon CUDA ; `ATELIER_DEVICE=CPU` force le processeur).

```
blender -b --factory-startup -P blender/astree.py -- . [dossier des rendus de contrôle]
blender -b --factory-startup -P blender/grimpeur_passagers.py -- . [dossier des rendus de contrôle]
blender -b --factory-startup -P blender/colonie_habitats.py -- . [dossier des rendus de contrôle]
```

Les habitats modulaires de la colonie (`surface/kit-colonie.js`) viennent de `blender/colonie_habitats.py` (outils communs : `blender/colonie_commun.py`, version lointaine de chaque pièce comprise) :
coques chanfreinées à panneaux et cerclages, hublots, portes étanches, pieds à vérin, sas et escalier, sacs de régolithe,
équipements de toit, caisses et réservoirs, en `modeles/colonie/habitats.glb`. Ils prennent les matériaux du kit de la
ville (`ville/kit.js`) et une peinture de coque procédurale (`modeles/colonie/materiaux/`) ; l'occlusion, la poussière
de régolithe et l'usure sont cuites dans les sommets. Si le modèle manque, la colonie reprend ses modules simples.

L'Astrée (`vaisseau/ship.js`) reste construite en procédural au chargement ; le modèle Blender la remplace
quand la caméra s'en approche (`vaisseau/astree-modele.js`). Le modèle garde les matériaux de `ship.js`
(textures tuilées, livrée, hublots) et y ajoute une carte cuite : occlusion, crasse des recoins, usure des arêtes.
Le `.glb` est compressé en Draco (décodeur chargé depuis le CDN de Three.js).
