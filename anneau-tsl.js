// ============================================================================
//  Shaders de l'intérieur de l'anneau en TSL (voie WebGPU) : terrain (mélange de 10 matériaux PBR), eau (profondeur,
//  écume, reflet), herbe et cultures (brins posés sur le GPU), feuillage (balancement). Portage des onBeforeCompile de
//  terrain.js et flora.js, qui restent la voie WebGL. Chargé seulement en WebGPU.
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, varying, vec2, vec3, vec4, float, floor, fract, sin, cos, dot, mix, smoothstep, clamp, max, abs, pow,
  length, normalize, cross, select, texture, dFdx, dFdy, If, uv, normalMap, positionGeometry, positionLocal, positionWorld,
  positionView, normalLocal, normalView, modelWorldMatrix, materialEmissive, diffuseColor, instancedBufferAttribute, atan, mod,
  textureLevel, normalViewGeometry, positionViewDirection, property, varyingProperty,
} from 'three/tsl';
import { partage } from './rendu.js';
import { lueurNoeud } from './lueur.js';

const un = float(1.0);

// ---------- terrain : SPLAT_HEAD / SPLAT de terrain.js ----------
// o : { SC (10 échelles), M1, P1, M2, P2, CS, CC, W1, W2 } (les valeurs que terrain.js écrit dans le GLSL)
const th = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const thp = (i, P) => th(vec2(mod(i.x, P), i.y));
const tn = Fn(([p, P]) => {
  const i = floor(p).toVar(), f0 = fract(p), f = f0.mul(f0).mul(float(3.0).sub(f0.mul(2.0))).toVar();
  return mix(mix(thp(i, P), thp(i.add(vec2(1.0, 0.0)), P), f.x), mix(thp(i.add(vec2(0.0, 1.0)), P), thp(i.add(vec2(1.0, 1.0)), P), f.x), f.y);
}).setLayout({ name: 'terrainTn', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 'P', type: 'float' }] });
const RG = [0.93, 0.95, 0.8, 0.9, 0.96, 0.72, 0.45, 0.94, 0.68, 0.74];
const TN = [[0.52, 0.88, 0.56], [0.52, 0.56, 0.48], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [0.95, 0.95, 0.95], [0.80, 1.42, 0.92], [1.12, 1.12, 1.12], [1, 1, 1]];

const terrainN = property('vec3', 'terrainN');   // normale de détail mélangée, posée par le calcul de la couleur
export function terrainNoeuds(mat, U, fillU, o) {
  // les tableaux de textures arrivent après coup : terrain.js (loadTextures) les recopie dans ces mêmes textures
  const tAlb = texture(U.tAlb.value), tNor = texture(U.tNor.value);
  const vW = varying(attribute('aW', 'vec4')), vW2 = varying(attribute('aW2', 'vec4')), vW3 = varying(attribute('aW3', 'vec2')), vCrop = varying(attribute('aCrop', 'vec3'));
  const vM = varying(uv(), 'vM');
  const calc = Fn(() => {
    const wt = [vW.x, vW.y, vW.z, vW.w, vW2.x, vW2.y, vW2.z, vW2.w, vW3.x, vW3.y];
    const gx = dFdx(vM).toVar(), gy = dFdy(vM).toVar();
    const mac = tn(vM.div(o.M1), o.P1).toVar(), mac2 = tn(vM.div(o.M2).add(vec2(0.0, 5.3)), o.P2).toVar();
    const albAcc = vec3(0.0).toVar(), norAcc = vec3(0.0).toVar(), tot = float(0.0).toVar(), rAcc = float(0.0).toVar();
    for (let i = 0; i < 10; i++) {
      const w = wt[i];
      If(w.greaterThanEqual(0.004), () => {
        const sc = o.SC[i], sc2 = o.CC / Math.floor(o.CC / (sc * 3.0) + 0.5);
        const u1 = vM.div(sc), u2 = vM.div(sc2).add(vec2(0.37, 0.11));
        const a1 = tAlb.sample(u1).depth(i).grad(gx.div(sc), gy.div(sc)).rgb;
        const a2 = tAlb.sample(u2).depth(i).grad(gx.div(sc2), gy.div(sc2)).rgb;
        const a = mix(a1, a2, mac.mul(0.35).add(0.2)).mul(vec3(...TN[i])).toVar();
        const hgt = dot(a, vec3(0.3, 0.5, 0.2));
        const b = w.mul(hgt.mul(1.4).add(0.3));
        const bw = b.mul(b).mul(b).add(1e-6).toVar();
        const n = tNor.sample(u1).depth(i).grad(gx.div(sc), gy.div(sc)).xyz.mul(2.0).sub(1.0);
        albAcc.addAssign(a.mul(bw)); norAcc.addAssign(n.mul(bw)); rAcc.addAssign(bw.mul(RG[i])); tot.addAssign(bw);
      });
    }
    const alb = albAcc.div(tot).toVar(), trough = rAcc.div(tot).toVar();
    terrainN.assign(normalize(norAcc.div(tot).add(vec3(0.0, 0.0, 0.001))));
    alb.mulAssign(mac2.mul(0.24).add(0.88));
    // herbe : grandes nuances, de l'herbe sèche au trèfle
    alb.mulAssign(mix(vec3(1.0), mix(vec3(1.34, 1.08, 0.92), vec3(0.80, 0.90, 0.68), smoothstep(0.22, 0.78, mac.mul(0.6).add(mac2.mul(0.4)))), clamp(vW.x.add(vW2.w).mul(1.2), 0.0, 1.0)));
    const wet = un.sub(smoothstep(o.W1, o.W2, vCrop.z));
    alb.mulAssign(mix(1.0, 0.56, wet)); trough.assign(mix(trough, 0.28, wet.mul(0.85)));
    If(vCrop.y.greaterThan(0.01), () => {
      const ct = floor(vCrop.x.add(0.5)), cs = o.CS;
      const det = tAlb.sample(vM.div(cs)).depth(7).grad(gx.div(cs), gy.div(cs)).rgb, dl = dot(det, vec3(0.33)).mul(2.3);
      const q4 = vM.mul(7.0), c4 = floor(q4), d4 = length(fract(q4).sub(0.5).sub(vec2(th(c4.add(7.0)).sub(0.5), th(c4.add(13.0)).sub(0.5)).mul(0.5)));
      // fleurs des prés : pastilles d'une dizaine de centimètres, effacées avant de passer sous le pixel
      const f4 = select(th(c4).greaterThanEqual(0.86), 1.0, 0.0).mul(un.sub(smoothstep(0.1, 0.24, d4))).mul(un.sub(smoothstep(0.02, 0.09, length(gx).add(length(gy)))));
      const cc = select(ct.equal(1), vec3(0.80, 0.62, 0.30).mul(dl), select(ct.equal(2), vec3(0.15, 0.29, 0.09).mul(dl), select(ct.equal(3), vec3(0.88, 0.78, 0.16).mul(dl),
        select(ct.equal(4), mix(alb, select(th(c4.add(3.0)).greaterThanEqual(0.6), vec3(0.62, 0.33, 0.5), vec3(0.75, 0.63, 0.22)), f4.mul(0.8)), alb))));
      const pat = select(ct.equal(2), smoothstep(0.12, 0.3, abs(fract(vM.y.div(0.9)).sub(0.5))), 1.0);
      alb.assign(mix(alb, cc, vCrop.y.mul(pat)));
    });
    return vec4(alb, trough);
  });
  const res = calc().toVar('terrainRes');
  mat.colorNode = vec4(res.rgb, 1.0);
  mat.roughnessNode = res.a;
  // normale mélangée (calculée avec la couleur, voir terrainN) : repère tangent d'après les dérivées des UV, comme getTangentFrame
  mat.normalNode = normalMap(terrainN.mul(0.5).add(0.5));
  mat.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(lueurNoeud().add(partage(fillU))));
  return mat;
}

// ---------- eau : profondeur lue dans la texture du terrain, écume, reflet de la caméra miroir ----------
// wU : { uData, uWT, tRefl, uTexMat, uReflOn } ({ value }) ; o : { FLOOR, C, NS, NY, HALF, WATER }
export function eauNoeuds(mat, wU, o) {
  const uWT = partage(wU.uWT), uReflOn = partage(wU.uReflOn), uTexMat = uniform(wU.uTexMat.value);
  // la cible du miroir est créée ici (terrain.js, voie WebGPU) et réutilisée par index.html : la texture ne change jamais
  // (changer la valeur d'un TextureNode après coup n'atteint pas ses clones .sample())
  const tRefl = texture(wU.tRefl.value);
  const vSY = varying(Fn(() => {
    const p = positionGeometry, wphi = atan(p.z, p.x).toVar();
    If(wphi.lessThan(0.0), () => { wphi.addAssign(6.2831853); });
    return vec2(wphi.mul(o.FLOOR), p.y);
  })(), 'vSY');
  const vRC = varying(uTexMat.mul(modelWorldMatrix.mul(vec4(positionGeometry, 1.0))), 'vRC');
  const hb = textureLevel(wU.uData.value, vec2(vSY.x.div(o.C).add(0.5 / o.NS), vSY.y.add(o.HALF + 0.5).div(o.NY)), 0).x;
  const dep = float(o.WATER).sub(hb).toVar('eauDep');
  const shd = smoothstep(0.0, 1.7, dep);
  const base = mix(vec3(0.045, 0.055, 0.03), vec3(0.006, 0.02, 0.024), shd);
  const foam = un.sub(smoothstep(0.0, 0.06, dep)).mul(sin(vSY.x.mul(1.3).add(vSY.y.mul(1.1)).add(uWT.mul(1.1))).mul(0.4).add(0.6));
  mat.colorNode = vec4(mix(base, vec3(0.5, 0.53, 0.5), foam.mul(0.12)), mix(0.18, 0.94, smoothstep(0.0, 0.95, dep)));
  // reflet : la caméra miroir (index.html) rend la rivière ; Fresnel de Schlick, ajouté à l'émission
  mat.emissiveNode = Fn(() => {
    const e = materialEmissive.toVar();
    If(uReflOn.greaterThan(0.01), () => {
      const ndv = clamp(dot(normalView, positionViewDirection), 0.0, 1.0);
      const fr = float(0.02).add(pow(un.sub(ndv), 5.0).mul(0.98));
      // coordonnées projetées à la convention WebGL (v vers le haut) ; les UV d'une texture de cible, en TSL, ont l'origine
      // en haut (three retourne lui-même en WebGL2) : v retourné
      const r = clamp(vRC.xy.div(vRC.w).add(normalView.xy.mul(0.025)), 0.001, 0.999);
      const rc = tRefl.sample(vec2(r.x, float(1.0).sub(r.y))).rgb;
      e.addAssign(rc.mul(mix(0.35, 1.0, fr)).mul(uReflOn).mul(1.15));
    });
    return e;
  })();
  return mat;
}

// ---------- herbe et cultures : brins posés au sommet d'après la texture du terrain ----------
// Une instance est une touffe de six brins (aB : pied du brin dans la touffe, direction, hasard) ; mêmes formules que le GLSL
// de terrain.js. GU : { uData, uCenter, uTime, uC, uFloor, uP, uNS } ({ value }) ; o : { HALF, NY, eauHerbe, eauJonc (seuils
// d'eau), wd0 (largeur d'un brin, m), wdD (élargissement par mètre de distance) }
export function herbeNoeuds(mat, GU, o) {
  const uData = GU.uData.value, uCenter = uniform(GU.uCenter.value), uTime = partage(GU.uTime);
  const uC = GU.uC.value, uFloor = GU.uFloor.value, uP = GU.uP.value, uNS = GU.uNS.value;
  const aOff = attribute('aOff', 'vec2'), aRnd = attribute('aRnd', 'vec4'), aB = attribute('aB', 'vec4');
  const vGCol = varyingProperty('vec3', 'vGCol');
  mat.positionNode = Fn(() => {
    const gS = aOff.x.add(floor(uCenter.x.sub(aOff.x).div(uP).add(0.5)).mul(uP)).toVar();
    const gY = aOff.y.add(floor(uCenter.y.sub(aOff.y).div(uP).add(0.5)).mul(uP)).toVar();
    const dat = textureLevel(uData, vec2(gS.div(uC).add(0.5 / uNS), gY.add(o.HALF + 0.5).div(o.NY)), 0).toVar();
    const gh = dat.x, dens = dat.y, cov = dat.w;
    // le type de culture se lit au point le plus proche : 5 (joncs) à côté de 1 (blé) ne doit pas donner 3 (colza)
    const ct = textureLevel(uData, floor(vec2(gS.div(uC).mul(uNS).add(0.5), gY.add(o.HALF + 0.5))).add(0.5).div(vec2(uNS, o.NY)), 0).z.toVar();
    const dist = length(vec2(gS, gY).sub(uCenter)).toVar(), fade = un.sub(smoothstep(uP * 0.3, uP * 0.48, dist)).toVar();
    const tache = sin(gS.mul(0.21).add(gY.mul(0.13))).mul(0.25).add(sin(gY.mul(0.29).sub(gS.mul(0.09)).add(1.7)).mul(0.25)).add(0.5).toVar();
    const ht = float(0.0).toVar(), wd = float(o.wd0).toVar(), keep = dens.toVar(), pli = float(0.55).toVar();
    const cB = vec3(0.05, 0.075, 0.02).toVar(), cT = mix(vec3(0.115, 0.225, 0.052), vec3(0.215, 0.29, 0.085), tache.mul(0.7).add(aB.w.mul(0.3))).toVar();
    const pose = (k, h, w, p, b, t) => { keep.assign(k); ht.assign(h); wd.mulAssign(w); pli.assign(p); cB.assign(vec3(...b)); cT.assign(Array.isArray(t) ? vec3(...t) : t); };
    If(ct.greaterThan(0.5).and(ct.lessThan(1.5)), () => pose(cov.mul(0.55), 0.95, 0.75, 0.16, [0.16, 0.12, 0.04], mix(vec3(0.42, 0.32, 0.13), vec3(0.62, 0.48, 0.22), aRnd.y)))
      .ElseIf(ct.greaterThan(1.5).and(ct.lessThan(2.5)), () => pose(cov.mul(select(abs(fract(gY.div(0.9)).sub(0.5)).mul(2.0).greaterThanEqual(0.42), 1.0, 0.0)), 0.30, 4.5, 0.8, [0.04, 0.09, 0.025], [0.17, 0.30, 0.09]))
      .ElseIf(ct.greaterThan(2.5).and(ct.lessThan(3.5)), () => pose(cov.mul(0.7), 1.05, 1.5, 0.2, [0.05, 0.10, 0.025], mix(vec3(0.17, 0.27, 0.07), vec3(0.66, 0.55, 0.08), smoothstep(0.3, 0.65, aB.w))))
      .ElseIf(ct.greaterThan(4.5).and(ct.lessThan(5.5)), () => pose(cov.mul(0.5), 1.75, 1.6, 0.25, [0.12, 0.15, 0.055], [0.46, 0.42, 0.24]))
      .Else(() => {
        ht.assign(mix(0.16, 0.4, aRnd.y.mul(0.6).add(tache.mul(0.4))));
        If(ct.greaterThan(3.5).and(aRnd.x.greaterThan(0.95)).and(aB.w.greaterThan(0.7)), () => {
          cT.assign(select(aRnd.z.greaterThanEqual(0.5), vec3(0.75, 0.36, 0.6), vec3(0.9, 0.78, 0.25))); ht.addAssign(0.08); wd.mulAssign(1.6);
        });
      });
    const seuil = select(ct.greaterThan(4.5).and(ct.lessThan(5.5)), o.eauJonc, o.eauHerbe);
    const alive = select(aRnd.w.lessThanEqual(keep.mul(fade)), 1.0, 0.0).mul(select(gh.greaterThanEqual(seuil), 1.0, 0.0)).toVar();
    ht.mulAssign(aB.w.mul(0.6).add(0.6).mul(alive).mul(fade.mul(0.45).add(0.55)));
    wd.mulAssign(dist.mul(o.wdD).add(1.0).mul(alive));
    const phi = gS.div(uFloor), radial = vec3(cos(phi), 0.0, sin(phi)).toVar(), Uu = radial.negate(), Tt = vec3(sin(phi).negate(), 0.0, cos(phi)).toVar(), Aa = vec3(0.0, 1.0, 0.0);
    const ang = aRnd.x.mul(6.2831).add(aB.z).toVar(), side = Tt.mul(cos(ang)).add(Aa.mul(sin(ang))), face = Aa.mul(cos(ang)).sub(Tt.mul(sin(ang))).toVar();
    const t = positionGeometry.y;
    const wind = vec2(sin(uTime.mul(1.7).add(gS.mul(0.33)).add(gY.mul(0.21))), cos(uTime.mul(1.3).add(gS.mul(0.19)).sub(gY.mul(0.27)))).mul(0.13).toVar();
    const az = aRnd.z.mul(6.2831), ca = cos(az).toVar(), sa = sin(az).toVar(), px = ca.mul(aB.x).sub(sa.mul(aB.y)), py = sa.mul(aB.x).add(ca.mul(aB.y));
    const gpos = radial.mul(float(uFloor).sub(gh)).add(Aa.mul(gY.add(py))).add(Tt.mul(px)).add(side.mul(positionGeometry.x).mul(wd))
      .add(Uu.mul(t.mul(ht).mul(un.sub(pli.mul(t).mul(0.3)))))
      .add(face.mul(pli).mul(aB.w.add(0.5)).mul(0.8).add(Tt.mul(wind.x)).add(Aa.mul(wind.y)).mul(t).mul(t).mul(ht));
    normalLocal.assign(normalize(Uu.add(face.mul(0.25))));   // la normale du brin, pour l'éclairage et le biais des ombres
    const c = mix(cB, cT, smoothstep(0.0, 0.85, t)).mul(aB.w.mul(0.5).add(0.75));
    // au loin, la couleur du sol : le bord de l'herbe ne se voit pas
    const loin = smoothstep(uP * 0.12, uP * 0.4, dist).mul(uP > 50 ? 0.75 : 0).mul(select(ct.lessThan(0.5).or(ct.greaterThan(3.5).and(ct.lessThan(4.5))), 1.0, 0.0));
    vGCol.assign(mix(c, vec3(0.135, 0.2, 0.058), loin));
    return gpos;
  })();
  mat.colorNode = vec4(vGCol, 1.0);   // couleur blanche × couleur du brin (color_fragment puis *= vGCol)
  mat.normalNode = normalViewGeometry;   // les deux faces d'un brin s'éclairent pareil (normalView se retourne au dos)
  mat.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(lueurNoeud()));
  return mat;
}

// ---------- feuillage : balancement au vent, lumière propre (émission += diffuse × (0,08 + lueur des enseignes)) ----------
// En GLSL le balancement se calcule dans le repère du modèle (transformed) avec la position de l'instance comme phase.
// En WebGPU, positionNode s'applique après l'instanciation et la matrice d'instance n'est pas exposée : lue par objet,
// elle se mélange entre InstancedMesh qui partagent un matériau (tampon du premier objet, erreur de validation). On prend
// donc la position après instanciation pour la phase et pour le déplacement (même amplitude, phase variant un peu dans
// la couronne) : invisible à l'arrêt, le mouvement reste un léger balancement.
export function feuilleNoeuds(mat, uT) {
  const t = partage(uT);
  const p = positionGeometry, ip = positionLocal;
  const sway = sin(t.mul(1.3).add(ip.x.mul(0.05)).add(ip.z.mul(0.07))).mul(0.06).add(sin(t.mul(3.1).add(p.x.mul(1.7)).add(p.z.mul(1.3))).mul(0.035));
  const k = max(0.0, p.y.sub(1.0)).mul(0.25);
  // expression simple, sans Fn : un positionNode Fn(...)() garde la position instanciée du premier InstancedMesh qui partage
  // le matériau (tampon de matrices d'un autre maillage, erreur de validation WebGPU)
  mat.positionNode = positionLocal.add(vec3(sway.mul(k), 0.0, sway.mul(0.7).mul(k)));
  mat.normalNode = normalViewGeometry;   // normales de la couronne, sans retournement au dos des cartes (sinon taches claires et sombres)
  mat.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(lueurNoeud().add(0.08)));
  return mat;
}
