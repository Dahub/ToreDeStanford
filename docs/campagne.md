# La campagne de l'anneau

Fermes, domaines viticoles, hameaux, serres, chalets, camps et cabanes du lac, dans les secteurs Champs, Vignes, Forêt et Lac.

| Fichier | Rôle |
|---|---|
| `zones.js` (`SITES`, `siteDe`, `sentierD`, `reserve`) | Choix des emplacements, sol aplani, gravier des cours, chemins. Hasard d'après la position. |
| `campagne.js` | `planCampagne` : positions, obstacles et arbres, tout de suite, sans les modèles. `creerCampagne` : les maillages, après le kit de la ville. |
| `blender/campagne.py` | Génère `modeles/campagne/` : pièces, versions `_loin`, textures (pierre, tuile, bardage, zinc, enduit) et palette. |

```
blender -b --factory-startup -P blender/campagne.py -- . apercu
```

## Règles

- Un site des champs occupe des parcelles entières : `field()` renvoie alors le type 10, et `brut` garde l'ancien type
  (les tirages communs du diorama en dépendent).
- Repère d'une pièce : pied au centre, façade vers −Y dans Blender. Le soubassement descend sous le sol pour les pentes.
- Couleurs unies : `pal:nom` dans le script. Toutes tiennent dans un seul matériau, `camp_palette`.
- Bâtiments : un maillage par matière, pour tous. La version lointaine perd de son index les bâtiments à moins de
  120 m, que la version détaillée remplace. Mobilier et bêtes : une InstancedMesh par pièce, remplie autour du promeneur.
- La nuit, les fenêtres viennent de l'atlas des pièces de la ville (`fenetres_c.webp`), et la couleur `phare` s'allume.

Vues de contrôle `[s, y, cap, hauteur, tangage]` : ferme `[6580, 6, 1.57, 9, -0.18]`, hameau `[5600, 87, 0.05, 2.5, 0]`,
domaine `[8372, 8, 1.57, 10, -0.2]`, pâture `[6256, 28.6, 0.5, 1.7, -0.08]`.

## Bottes de foin et ponts de bois

`c_botte` et `c_pont_bois` viennent de `blender/campagne.py`. `interior.js` ajoute les bottes à `planC.P` et ne garde des ponts
que l'âme du tablier et les obstacles. `campagne.update` est suspendu tant que `interior.gel.actif` est vrai, c'est-à-dire
pendant la prise des reflets de la ville : une pièce compilée à ce moment-là peut être refusée par WebGPU.
