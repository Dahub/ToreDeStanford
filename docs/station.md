# La station vue de l'espace

| Fichier | Rôle |
|---|---|
| `coque.js` | `plaquer` : multiplie la texture fine de la coque par les grandes plaques. `creerCoque` : nervures, conduites et équipements posés sur l'anneau. |
| `blender/station_coque.py` | Génère `modeles/station/` : onze pièces, leur palette et `coque_macro.webp` (1/16 de l'anneau × la section). |
| `ascenseur.js` | Gare, terminal, contrepoids. La sous-face de la dalle à conteneurs porte plaques, coffrets et conduites. |

```
blender -b --factory-startup -P blender/station_coque.py -- . apercu
```

## Règles

- Repère d'une pièce : x le long de l'anneau, y le long de la section, z vers l'espace, z = 0 sur la coque.
  Exception, `cq_cadre` : origine sur l'axe du tube.
- Placement : α = 0° à l'équateur extérieur, ±110° au bord des vitres. α = 0° (feux de navigation), ±26° (conduites) et
  ±38° (lignes lumineuses) restent libres. Hasard privé, quartiers spécialisés : énergie, stockage, accostage, communications.
- Une InstancedMesh et un matériau par pièce : 715 pièces, 11 appels, 1,1 million de triangles.
- Les équipements sont masqués depuis l'intérieur de l'anneau, et pendant la prise des reflets de la ville (`envOccupe`).
  Sans ce second cas, WebGPU refusait parfois le programme d'une pièce, qui restait alors invisible.
- Ils entrent dans la scène avant la compilation de démarrage (`coque=await coqueP`).

## Intérieur du moyeu

`hub.js` (`equiper`) pose les pièces de `modeles/station/moyeu.glb`, générées par `blender/station_moyeu.py` :

```
blender -b --factory-startup -P blender/station_moyeu.py -- . apercu
```

- Un tour = 60 modules de 6°. Un sixième est centré sur une porte : jardins sur ±21°, logements au-delà, bande médiane de
  32 m avec panneaux, salons et réserves. Coursives à ±16 m et ±58 m, nervures à ±21°.
- Ce sixième est fondu en un maillage par matériau et dessiné six fois ; la coupole et le cône à part. Pas d'ombre portée.
- Repère d'un module : −y (Blender) vers l'axe. Une face d'une surface de révolution tournée vers l'extérieur est invisible.
- `HUB_PROFILE` borne le vol devant le relief : le changer si une pièce avance de plus de 4,7 m. L'axe, le tunnel et
  les portes restent libres.
- Visible depuis l'espace par la baie, masqué dans l'anneau et pendant la prise des reflets de la ville, comme la coque.
- Le générateur `rnd` est partagé avec toute la page : garder le même nombre de tirages dans `buildHub`.
