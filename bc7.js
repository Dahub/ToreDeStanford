// ============================================================================
//  Encodeur BC7 sur la carte graphique (WebGPU) : une texture RGBA8 déjà envoyée devient une texture compressée quatre fois
//  plus petite (1 octet par texel), niveaux de réduction compris, sans fichier ni outil de plus : les images restent des
//  WebP et des JPEG sur le disque. Bloc de 4 × 4 texels en mode 6 (deux bouts RGBA à 7 bits + 1, 16 paliers), droite
//  principale du bloc puis affinage aux moindres carrés.
//
//  encodeurBC7(device) → null sans la fonction 'texture-compression-bc', sinon { creer(desc), encoder(source, cible) }
//      creer(desc)            → GPUTexture bc7 aux tailles, couches et niveaux du descripteur rgba8
//      encoder(source, cible) → pose le travail dans la file ; `source` peut être détruite aussitôt après
// ============================================================================
const CODE = /* wgsl */`
struct Reglage { largeur: u32, srvb: u32 };
@group(0) @binding(0) var image: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> sortie: array<vec4u>;
@group(0) @binding(2) var<uniform> R: Reglage;

const POIDS = array<f32, 16>(0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64.);

fn versSrvb(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }

struct Bout { q: vec4u, p: u32, v: vec4f };
fn quantifier(e: vec4f) -> Bout {
  var b: Bout; var mieux = 1e9;
  for (var p = 0u; p < 2u; p++) {
    let q = clamp(round((e - f32(p)) * 0.5), vec4f(0.0), vec4f(127.0)); let v = q * 2.0 + f32(p); let d = v - e; let err = dot(d, d);
    if (err <= mieux) { mieux = err; b.q = vec4u(q); b.p = p; b.v = v; }
  }
  return b;
}

var<private> px: array<vec4f, 16>;
var<private> ind: array<u32, 16>;
var<private> bits: array<u32, 4>;
fn mettre(pos: u32, n: u32, v: u32) {
  let i = pos >> 5u; let d = pos & 31u; bits[i] |= v << d;
  if (d + n > 32u) { bits[i + 1u] |= v >> (32u - d); }
}
// paliers de chaque texel entre deux bouts ; rend l'erreur du bloc
fn paliers(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let l = max(dot(d, d), 1e-6); var err = 0.0;
  for (var i = 0u; i < 16u; i++) {
    let k = u32(clamp(round(dot(px[i] - a, d) / l * 15.0), 0.0, 15.0)); ind[i] = k;
    let e = floor((a * (64.0 - POIDS[k]) + b * POIDS[k] + 32.0) / 64.0) - px[i]; err += dot(e, e);
  }
  return err;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let dim = textureDimensions(image); let nb = (dim + 3u) / 4u;
  if (id.x >= nb.x || id.y >= nb.y) { return; }
  var moy = vec4f(0.0); var lo = vec4f(255.0); var hi = vec4f(0.0);
  for (var i = 0u; i < 16u; i++) {
    var c = textureLoad(image, min(id.xy * 4u + vec2u(i & 3u, i >> 2u), dim - 1u), 0);
    if (R.srvb == 1u) { c = vec4f(versSrvb(c.rgb), c.a); }
    c = round(c * 255.0); px[i] = c; moy += c; lo = min(lo, c); hi = max(hi, c);
  }
  moy /= 16.0;
  // droite principale : itération de la puissance sur la covariance
  var cov = mat4x4f();
  for (var i = 0u; i < 16u; i++) { let d = px[i] - moy; cov += mat4x4f(d * d.x, d * d.y, d * d.z, d * d.w); }
  var axe = cov[0]; for (var k = 1; k < 4; k++) { if (dot(cov[k], cov[k]) > dot(axe, axe)) { axe = cov[k]; } }
  for (var k = 0; k < 8; k++) { let l = length(axe); if (l < 1e-5) { break; } axe = cov * (axe / l); }
  let la = length(axe); if (la > 1e-5) { axe /= la; } else { axe = vec4f(0.0); }
  var t0 = 1e9; var t1 = -1e9;
  for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - moy, axe); t0 = min(t0, t); t1 = max(t1, t); }
  var A = quantifier(moy + axe * t0); var B = quantifier(moy + axe * t1);
  var err = paliers(A.v, B.v); var garde = ind;
  for (var k = 0; k < 3 && err > 0.0; k++) {   // bouts optimaux pour ces paliers
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var xa = vec4f(0.0); var xb = vec4f(0.0);
    for (var i = 0u; i < 16u; i++) { let w = POIDS[ind[i]] / 64.0; let v = 1.0 - w; aa += v * v; ab += v * w; bb += w * w; xa += px[i] * v; xb += px[i] * w; }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-4) { break; }
    let A2 = quantifier(clamp((xa * bb - xb * ab) / det, vec4f(0.0), vec4f(255.0))); let B2 = quantifier(clamp((xb * aa - xa * ab) / det, vec4f(0.0), vec4f(255.0)));
    let e2 = paliers(A2.v, B2.v); if (e2 >= err) { break; }
    err = e2; A = A2; B = B2; garde = ind;
  }
  if (garde[0] > 7u) { let T = A; A = B; B = T; for (var i = 0u; i < 16u; i++) { garde[i] = 15u - garde[i]; } }
  mettre(0u, 7u, 64u);
  for (var c = 0u; c < 4u; c++) { mettre(7u + c * 14u, 7u, A.q[c]); mettre(14u + c * 14u, 7u, B.q[c]); }
  mettre(63u, 1u, A.p); mettre(64u, 1u, B.p); mettre(65u, 3u, garde[0]);
  for (var i = 1u; i < 16u; i++) { mettre(64u + i * 4u, 4u, garde[i]); }
  sortie[id.y * R.largeur + id.x] = vec4u(bits[0], bits[1], bits[2], bits[3]);
}`;

export function encodeurBC7(device) {
  if (!device?.features?.has('texture-compression-bc')) return null;
  let tuyau = null, tampon = null; const reglages = new Map();
  const pas = (w) => Math.ceil(Math.ceil(w / 4) * 16 / 256) * 256;   // octets par rangée de blocs, multiple de 256
  const reglage = (largeur, srvb) => {
    const cle = largeur * 2 + srvb; let b = reglages.get(cle);
    if (!b) { b = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, new Uint32Array([largeur, srvb, 0, 0])); reglages.set(cle, b); }
    return b;
  };
  return {
    creer(d) {
      return device.createTexture({ label: d.label, size: { width: d.size.width, height: d.size.height, depthOrArrayLayers: d.size.depthOrArrayLayers ?? 1 }, mipLevelCount: d.mipLevelCount,
        format: /srgb/.test(d.format) ? 'bc7-rgba-unorm-srgb' : 'bc7-rgba-unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    },
    encoder(source, cible) {
      tuyau ??= device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: CODE }), entryPoint: 'main' } });
      const taille = pas(source.width) * Math.ceil(source.height / 4);
      if (!tampon || tampon.size < taille) { tampon?.destroy(); tampon = device.createBuffer({ size: taille, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }); }
      const srvb = /srgb/.test(source.format) ? 1 : 0, e = device.createCommandEncoder();
      for (let c = 0; c < source.depthOrArrayLayers; c++) for (let n = 0; n < source.mipLevelCount; n++) {
        const w = Math.max(1, source.width >> n), h = Math.max(1, source.height >> n), o = pas(w), bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
        const p = e.beginComputePass(); p.setPipeline(tuyau);
        p.setBindGroup(0, device.createBindGroup({ layout: tuyau.getBindGroupLayout(0), entries: [
          { binding: 0, resource: source.createView({ dimension: '2d', baseMipLevel: n, mipLevelCount: 1, baseArrayLayer: c, arrayLayerCount: 1 }) },
          { binding: 1, resource: { buffer: tampon } }, { binding: 2, resource: { buffer: reglage(o / 16, srvb) } }] }));
        p.dispatchWorkgroups(Math.ceil(bw / 8), Math.ceil(bh / 8)); p.end();
        e.copyBufferToTexture({ buffer: tampon, bytesPerRow: o, rowsPerImage: bh }, { texture: cible, mipLevel: n, origin: { x: 0, y: 0, z: c } }, { width: bw * 4, height: bh * 4 });
      }
      device.queue.submit([e.finish()]);
    },
  };
}
