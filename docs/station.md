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
