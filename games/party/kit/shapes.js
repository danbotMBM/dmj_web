// Chunky rounded building blocks. Geometries are cached and shared.
import * as THREE from "three";
const geos = new Map();
const keep = (k, f) => { if (!geos.has(k)) geos.set(k, f()); return geos.get(k); };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function boxGeo(w, h, d, r = 0.08) {
  return keep(`b${w},${h},${d},${r}`, () => {
    r = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
    const X = w / 2 - r, Z = d / 2 - r, k = r * 0.9, shape = new THREE.Shape();
    shape.moveTo(-X + k, -Z); shape.lineTo(X - k, -Z); shape.quadraticCurveTo(X, -Z, X, -Z + k); shape.lineTo(X, Z - k); shape.quadraticCurveTo(X, Z, X - k, Z); shape.lineTo(-X + k, Z); shape.quadraticCurveTo(-X, Z, -X, Z - k); shape.lineTo(-X, -Z + k); shape.quadraticCurveTo(-X, -Z, -X + k, -Z);
    const g = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * r, bevelThickness: r, bevelSize: r, bevelSegments: 3, curveSegments: 4 });
    g.rotateX(Math.PI / 2); g.translate(0, h / 2 - r, 0); g.computeVertexNormals();
    return g;
  });
}
export const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
export const box = (w, h, d, mat, x, y, z, r) => mesh(boxGeo(w, h, d, r), mat, x, y, z);
export const ball = (r, mat, x, y, z, seg = 24) => mesh(keep(`s${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7))), mat, x, y, z);
export const cyl = (a, b, h, mat, x, y, z, seg = 28) => mesh(keep(`y${a},${b},${h},${seg}`, () => new THREE.CylinderGeometry(a, b, h, seg)), mat, x, y, z);
export const ring = (R, r, mat, x, y, z, arc = Math.PI * 2) => { const m = mesh(keep(`t${R},${r},${arc}`, () => new THREE.TorusGeometry(R, r, 12, 40, arc)), mat, x, y, z); m.rotation.x = Math.PI / 2; return m; };
/** Turned on a lathe: pts are [radius, height] pairs, in either direction. */
export const turned = (pts, mat, x, y, z) => { if (pts[0][1] > pts[pts.length - 1][1]) pts = [...pts].reverse(); return mesh(keep("L" + pts.join(), () => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 32)), mat, x, y, z); };
export const group = (...kids) => { const g = new THREE.Group(); for (const k of kids) if (k) g.add(k); return g; };
export const cut = (pts, depth, mat, x, y, z) => mesh(keep(`c${pts.join()},${depth}`, () => { const s = new THREE.Shape(); pts.forEach(([a, b], i) => (i ? s.lineTo(a, b) : s.moveTo(a, b))); const g = new THREE.ExtrudeGeometry(s, { depth, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }); g.translate(0, 0, -depth / 2); return g; }), mat, x, y, z);
