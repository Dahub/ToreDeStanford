# ============================================================================
#  Atelier commun des modèles Blender du diorama (grimpeur passagers, Astrée…)
#
#  Dans un script lancé par « blender -b --factory-startup -P blender/xxx.py -- … » :
#      sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
#      import atelier as A
#      scene, device = A.scene_vide()          # scène vide, Cycles, carte graphique si possible
#
#  · scene_vide()      : remise à zéro, unités métriques, Cycles sur la carte graphique (OptiX, sinon CUDA…, sinon processeur)
#                        ATELIER_DEVICE=CPU force le processeur
#  · lin(0xRRGGBB)     : couleur sRGB → linéaire (RGBA)
#  · merge(nom, objs)  : convertit, joint, applique les transformations, lisse (arêtes vives au-delà de 48°), soude
#  · export_glb(…)     : export glTF binaire (.glb), compression Draco en option, images en WebP ou JPEG
#  · glb_vers_json(…)  : .glb → glTF JSON à données intégrées (base64), pour les hébergements qui ne servent pas les .glb
# ============================================================================
import bpy, bmesh, math, os, time, json, struct, base64

T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f} s]', *a, flush=True)

def lin(h):  # couleur hexadécimale sRGB → linéaire
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

# ---------------------------------------------------------------- scène et périphérique de rendu
def setup_device(scene):
    """Cycles sur la carte graphique : --factory-startup remet les préférences à zéro, on les règle ici.
    Renvoie une description du périphérique retenu (« OPTIX : NVIDIA GeForce RTX 3060 » ou « CPU »)."""
    scene.render.engine = 'CYCLES'
    want = os.environ.get('ATELIER_DEVICE', '').upper()
    if want != 'CPU':
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ([want] if want else []) + ['OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL']:
            try: prefs.compute_device_type = kind
            except TypeError: continue
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
            if not devs: continue
            for d in prefs.devices: d.use = d.type == kind
            scene.cycles.device = 'GPU'
            return f'{kind} : ' + ', '.join(d.name for d in devs)
    scene.cycles.device = 'CPU'
    return 'CPU'

def scene_vide():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    device = setup_device(scene)
    log('rendu et cuisson sur', device)
    return scene, device

# ---------------------------------------------------------------- assemblage
def merge(name, objs, sharp=48, weld=0.0005, smooth=True):
    """Un seul maillage à partir de plusieurs objets (modificateurs appliqués), transformations appliquées."""
    objs = [o for o in objs if o.name in bpy.data.objects]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.convert(target='MESH')
    objs = [o for o in bpy.context.selected_objects]
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    with bpy.context.temp_override(active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = o.data
    if smooth:
        me.shade_smooth()
        try: me.set_sharp_from_angle(angle=math.radians(sharp))
        except Exception as e: log('set_sharp_from_angle indisponible :', e)
    if weld:
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld); bm.to_mesh(me); bm.free()
    return o

def triangulate(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free()

def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

# ---------------------------------------------------------------- export
def export_glb(objs, path, draco=False, image_format='JPEG', quality=88, yup=True, **extra):
    """Exporte les objets donnés en .glb. Draco : positions quantifiées finement (grands objets), UV à 16 bits."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=yup, export_tangents=False,
              export_image_format=image_format, export_image_quality=quality, export_jpeg_quality=quality,
              export_cameras=False, export_lights=False)
    if draco:
        kw.update(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                  export_draco_position_quantization=20, export_draco_normal_quantization=12,
                  export_draco_texcoord_quantization=16, export_draco_color_quantization=10)
    kw.update(extra)
    while True:
        try: bpy.ops.export_scene.gltf(**kw); break
        except TypeError as e:  # option inconnue de cette version de Blender : on la retire
            bad = next((k for k in list(kw) if k in str(e) and k != 'filepath'), None)
            if not bad: raise
            log('export : option refusée, retirée :', bad); kw.pop(bad)
    log('exporté :', path, f'{os.path.getsize(path) / 1e6:.2f} Mo')
    return path

def glb_vers_json(glb, out):
    """.glb → glTF JSON : le tampon binaire (géométrie et images) devient une donnée base64 dans le JSON."""
    with open(glb, 'rb') as f: raw = f.read()
    assert raw[:4] == b'glTF'
    off, doc, binc = 12, None, b''
    while off < len(raw):
        ln, typ = struct.unpack_from('<I4s', raw, off); chunk = raw[off + 8: off + 8 + ln]; off += 8 + ln
        if typ == b'JSON': doc = json.loads(chunk)
        elif typ == b'BIN\x00': binc = chunk
    doc['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(binc).decode('ascii')
    with open(out, 'w', encoding='utf-8') as f: json.dump(doc, f, separators=(',', ':'))
    log('exporté :', out, f'{os.path.getsize(out) / 1e6:.2f} Mo (glb : {len(raw) / 1e6:.2f} Mo)')
    return out
