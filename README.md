# Tore de Stanford

Diorama 3D explorable dans le navigateur : un habitat torique de 5 km en orbite synchrone au-dessus d'Ashar IV,
avec son ascenseur spatial, les vaisseaux au mouillage, une flotte de guerre et une colonie minière au sol.
Three.js 0.187 (chargé depuis un CDN), sans étape de compilation. Système, planète et noms sont imaginaires.

Version en ligne : https://tore.dahub.dev

## Cloner

Les fichiers binaires (modèles 3D, textures) sont stockés en [Git LFS](https://git-lfs.com) : installer Git LFS
(`git lfs install`) avant de cloner, sinon les modèles et textures arrivent sous forme de pointeurs de quelques octets.
Un déploiement automatique qui ne récupère pas les fichiers LFS (c'est le cas de Railway depuis GitHub) servira ces
pointeurs : le déploiement se fait donc depuis un PC (voir « Mettre en ligne »).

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

## Mettre en ligne

Le site part sur Railway (site statique, gratuit) depuis un PC, et uniquement avec le contenu commité de `main` :
le script exporte `main` dans un dossier temporaire, quelle que soit la branche ouverte. Il s'arrête si `main` diffère
de GitHub, si un fichier LFS manque ou si une limite de Railway est dépassée (25 Mio par fichier, 1 Gio au total).

```
.\deploiement\deployer.ps1            # essai : exporte et contrôle, n'envoie rien
.\deploiement\deployer.ps1 -Publier   # envoie sur Railway
```

Il faut la CLI Railway 5.91 ou plus (`railway login`). Le projet Railway `tore-de-stanford` contient un seul service,
`tore`, rattaché à `tore.dahub.dev` (enregistrements CNAME et TXT chez name.com). Après un envoi, une partie des
fichiers peut répondre 404 pendant une à deux minutes, le temps que la nouvelle version atteigne tous les serveurs.

`_headers` garde les textures un jour en cache. Les modèles et le code sont revérifiés à chaque visite, pour ne jamais
mélanger un nouveau script et un ancien modèle.

## Organisation

| Fichier ou dossier | Rôle |
|---|---|
| `index.html` | Page principale : rendu, modes (orbite, anneau, moyeu, vol, descente), interface |
| `interface.js` | Interface, la même dans tous les modes : lieu et mesures en haut, actions en bas, menus, touches, version téléphone |
| `interior.js`, `zones.js`, `terrain.js`, `city.js`, `flora.js`, `shores.js`, `canal.js`, `life.js`, `lod.js` | Intérieur de l'anneau : six quartiers (Ville, Bas-Quartiers, Champs, Vignes, Forêt, Lac) |
| `hub.js`, `walker.js` | Moyeu central et déplacements à pied |
| `bord.js` | Prendre le monorail : quais, montée et descente (touche E), marche et places assises à bord. Les rames roulent dans `life.js` |
| `rame.js`, `voyageurs.js` | Plan d'une rame (portes, sièges, poignées) et voyageurs : attente à quai, descente puis montée, trajet, escaliers. Dessinés par `passants.js` |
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
