// ============================================================================
//  Textures sur la carte graphique (voie WebGPU) : une seule copie par image.
//  WebGPURenderer (three r187) range ses textures par objet Texture : chaque texture.clone() (autre répétition, autre
//  réglage de bord) et chaque nouveau chargement du même fichier envoyait sa propre copie de l'image à la carte. Ici, les
//  textures de même image et de même format se partagent une GPUTexture ; répétition et échantillonneur restent propres à
//  chacune, donc les matériaux n'ont rien à changer.
//
//  partagerTextures(renderer)  → à appeler une fois, juste après renderer.init() ; sans effet hors du vrai moteur WebGPU
//  etat                        → { partagees, evitees, octets, compressees, gagnes } (octets non envoyés grâce au partage,
//                                octets gagnés par la compression)
//
//  Compression : une image de couleur (sRVB), fichier ou canevas, est convertie en BC7 par la carte juste après son envoi
//  (bc7.js), quatre fois moins de mémoire ; un canevas redessiné est réencodé dans la même texture. Les cartes de relief et de rugosité restent en RGBA8 : le mode employé les
//  abîme (33 à 35 dB pour les pires, contre 40 à 55 pour les couleurs). ?bc7=0 la coupe, pour comparer.
//
//  Image d'un fichier : reconnue à son adresse et envoyée une fois. Canevas et ImageBitmap : reconnus à leur Source, et
//  renvoyés à chaque needsUpdate. Cibles de rendu, profondeur, DataTexture et tableaux gardent leur propre texture.
//  Une GPUTexture n'est détruite que lorsque la dernière Texture qui s'en sert est libérée (dispose()).
// ============================================================================
import { encodeurBC7 } from './bc7.js';

export const etat = { partagees: 0, evitees: 0, octets: 0, compressees: 0, gagnes: 0 };

export function partagerTextures(renderer) {
  const B = renderer.backend;
  if (!B?.isWebGPUBackend || B.__partage) return;
  B.__partage = true;
  const creer = B.createTexture, envoyer = B.updateTexture, reduire = B.generateMipmaps, detruire = B.destroyTexture;
  const parCle = new Map(), entrees = new WeakMap();   // parCle ne retient rien : une texture oubliée sans dispose() est ramassée

  const bc7 = new URLSearchParams(location.search).get('bc7') === '0' ? null : encodeurBC7(B.device);
  // appelée dans la foulée de l'envoi, avant que la texture ne serve : aucun groupe de liaison ne tient encore l'originale
  function compresser(t, e) {
    const s = e.texture; if (!bc7 || s.format !== 'rgba8unorm-srgb' || s.width % 4 || s.height % 4 || s.mipLevelCount < 2) return;
    const c = bc7.creer({ label: s.label, size: { width: s.width, height: s.height }, mipLevelCount: s.mipLevelCount, format: s.format });
    bc7.encoder(s, c); s.destroy();
    e.rgba = { label: s.label, size: { width: s.width, height: s.height }, mipLevelCount: s.mipLevelCount, format: s.format, usage: s.usage };
    e.texture = c; e.format = c.format; e.descripteur = { ...e.descripteur, format: c.format };
    Object.assign(B.get(t), { texture: c, format: c.format, textureDescriptorGPU: e.descripteur });
    etat.compressees++; etat.gagnes += s.width * s.height * 4;   // 5,33 octets par texel → 1,33
  }

  const cleDe = (t, o) => {
    if (t.isDataTexture || t.isRenderTargetTexture || t.isDepthTexture || t.isFramebufferTexture || t.isArrayTexture || t.isDataArrayTexture || t.isData3DTexture
      || t.isCubeTexture || t.isCompressedTexture || t.isVideoTexture || t.isStorageTexture || t.isExternalTexture || t.isHTMLTexture || t.images || t.mipmaps?.length) return null;
    const i = t.image; let src;
    if (i instanceof HTMLImageElement) src = i.currentSrc || i.src;
    else if (i instanceof HTMLCanvasElement || i instanceof OffscreenCanvas || i instanceof ImageBitmap) src = t.source.uuid;
    if (!src) return null;
    return [src, o.width, o.height, o.levels ?? 1, t.colorSpace, t.format, t.type, t.internalFormat, t.flipY, t.premultiplyAlpha].join('|');
  };

  B.createTexture = function (t, o) {
    const cle = cleDe(t, o ?? {}); let e = cle && parCle.get(cle)?.deref();
    if (e) {
      Object.assign(B.get(t), { texture: e.texture, format: e.format, textureDescriptorGPU: e.descripteur, initialized: true });
      e.usagers++; entrees.set(t, e); etat.evitees++; etat.octets += o.width * o.height * 4 * (o.levels > 1 ? 4 / 3 : 1);
      return;
    }
    creer.call(this, t, o);
    if (!cle) return;
    const d = B.get(t); if (!d.initialized) return;   // format refusé : three a mis sa texture par défaut
    e = { cle, texture: d.texture, format: d.format, descripteur: d.textureDescriptorGPU, fichier: t.image instanceof HTMLImageElement, envoyee: false, reduite: false, usagers: 1 };
    parCle.set(cle, new WeakRef(e)); entrees.set(t, e); etat.partagees++;
  };
  B.updateTexture = function (t, o) {
    const e = entrees.get(t);
    if (!e) return envoyer.call(this, t, o);
    if (e.envoyee && (e.fichier || e.version === t.source.version)) return;
    if (e.rgba) B.get(t).texture = e.relais = B.device.createTexture(e.rgba);   // canevas redessiné : RGBA8 de passage
    envoyer.call(this, t, o); e.envoyee = true; e.version = t.source.version; e.reduite = false;
  };
  B.generateMipmaps = function (t) {
    const e = entrees.get(t);
    if (e?.reduite) return;
    reduire.call(this, t); if (!e) return;
    e.reduite = true;
    if (e.relais) { bc7.encoder(e.relais, e.texture); e.relais.destroy(); e.relais = null; B.get(t).texture = e.texture; }
    else compresser(t, e);
  };
  B.destroyTexture = function (t, defaut) {
    const e = entrees.get(t);
    if (e && !defaut) {
      entrees.delete(t);
      if (--e.usagers) { B.delete(t); return; }
      parCle.delete(e.cle);
    }
    return detruire.call(this, t, defaut);
  };
}
