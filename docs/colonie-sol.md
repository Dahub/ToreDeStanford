# Le sol d'Ashar IV

| Fichier | Rôle |
|---|---|
| `surface/site.js` | Relief (`heightAt`) : bassins, cratères, zones nivelées, et buttes à gradins autour du site (`buttes`). |
| `surface/terrain.js` | Carte du site, matériau du sol (GLSL), maillages, roches. |
| `surface/surface-tsl.js` (`solNoeuds`) | Le même matériau en TSL, pour WebGPU. |
| `blender/colonie_sol.py` | Génère `modeles/colonie/roches.glb` et les textures `materiaux/sol_*.webp`. |

```
blender -b --factory-startup -P blender/colonie_sol.py -- . [textures | pierre | roches] [apercu]
```

## Règles

- Tout changement de couleur ou de relief fin se fait deux fois : GLSL dans `terrain.js`, TSL dans `solNoeuds`.
- Routes et aires : la carte garde la distance signée au bord (±20 m), pas un masque. Le bord reste donc net de près avec
  5 m par pixel. Une piste de moins de 6 m passe par l'opacité du canal A.
- Marquages : texture à part, limitée au rectangle qui les contient (l'astroport), à moins d'un mètre par pixel.
- Couleurs : `sol_geo` est lue à 830 m, 3,6 km et 12,7 km. La troisième échelle évite la répétition vue de haut.
- `heightAt` place aussi les bâtiments. Un nouveau relief doit rester nul sur les zones bâties (`LIBRES`), dépasser 400 m de
  longueur d'onde et s'effacer avant 24 km. Le détail plus fin va dans `sol_relief`, qui ne touche que les normales.
- Roches : 7 000 en bouquets, 7 appels, 1,6 million de triangles, posées sur le maillage dessiné (`solDessine`).
  Les blocs de plus de 1,3 m arrêtent le promeneur.
- `brown_mud_rocks` est sombre (vert médian 0,056 en linéaire) : multiplier par 8 avant d'appliquer un seuil.
  `aerial_rocks` contient de la mousse : la désaturer.
- Promeneur, caméra et `S.heightAt` suivent `solDessine` (moins de 10 cm d'écart avec le maillage), pas la hauteur calculée,
  qui s'en écarte de plusieurs mètres loin du site. Dans la fosse, c'est l'inverse : le carreau fin suit `heightAt`.
- Biais d'ombre proportionnel au pixel d'ombre (`surface.js`) : une valeur fixe effaçait l'ombre des petits objets.
