import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// The parts of the build that are not in hardware/Right_Hand_Parts.
//
// The photographs of the finished arm show three things the print files do not
// contain: a cylindrical wrist housing between the palm and the forearm shells,
// a two-tier servo bed with a printed spool on every horn, and the braided
// tendons running from those spools up through the wrist. They are modelled
// here from the photos and from the MG996R datasheet, in the same frame as the
// rest of the assembly:
//
//   +Y toward the fingertips, +Z out of the BACK of the hand, -Z out of the
//   palm, millimetres. The forearm opens on the palm side, which is the side
//   the servo shafts face.
//
// Anything printed is left on a placeholder material and picks up the scene's
// PLA at runtime. Anything bought (servo cases, horns, screws, line, wire) is
// flagged keepMat and keeps the material it is given here.

/* -------------------------------------------------------------- materials */

const std = (o) => new THREE.MeshStandardMaterial(o);
export const MAT = {
  servoCase: std({ color: 0x141518, roughness: 0.46, metalness: 0.04 }),
  servoTop: std({ color: 0x1b1c21, roughness: 0.34, metalness: 0.06 }),
  spline: std({ color: 0xc7a463, roughness: 0.28, metalness: 0.92 }),
  horn: std({ color: 0x17181c, roughness: 0.3, metalness: 0.35 }),
  // Black-oxide socket heads: every joint on the real hand carries a pair.
  screw: std({ color: 0x1a1b1f, roughness: 0.3, metalness: 0.72 }),
  hole: std({ color: 0x07080b, roughness: 1, metalness: 0 }),
  line: std({ color: 0xebe8df, roughness: 0.72, metalness: 0, transparent: true }),
  wireBrown: std({ color: 0x5b3a22, roughness: 0.42, metalness: 0 }),
  wireRed: std({ color: 0xc9301d, roughness: 0.4, metalness: 0 }),
  wireOrange: std({ color: 0xf28b1a, roughness: 0.4, metalness: 0 }),
};
// Printed geometry is drawn with this until explorer.js swaps in the PLA.
const PRINT = std({ color: 0x2f62e0 });

const keep = (m) => { m.userData.keepMat = true; m.castShadow = true; return m; };
const print = (geo) => { const m = new THREE.Mesh(geo, PRINT); m.castShadow = true; return m; };

/* ----------------------------------------------------------------- MG996R */

// Datasheet: 40.7 x 19.7 x 42.9 mm including the output spline, 54 mm across
// the mounting ears, ears 26.6 mm up from the base. The output shaft sits
// 10.2 mm in from one end of the case.
export const MG996R = {
  L: 40.7, W: 19.7, H: 37.0, EAR_SPAN: 54, EAR_T: 2.5,
  EAR_FROM_TOP: 7.9, SHAFT_IN: 10.2, MASS: 55,
};

let labelTex = null;
function servoLabel() {
  if (labelTex) return labelTex;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 480;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 512, 480);
  grad.addColorStop(0, '#a5115f');
  grad.addColorStop(0.5, '#d42f8a');
  grad.addColorStop(1, '#9c0f5a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 480);
  // Foil sheen bands, as on the real sticker.
  g.globalAlpha = 0.14;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 6; i++) g.fillRect(-80 + i * 112, 0, 30, 480);
  g.globalAlpha = 1;
  g.strokeStyle = '#2a0718';
  g.lineWidth = 8;
  g.strokeRect(30, 120, 452, 230);
  g.fillStyle = '#1a0510';
  g.textAlign = 'center';
  g.font = '700 104px "Arial Black", Arial, sans-serif';
  g.fillText('MG996R', 256, 272);
  g.font = '600 30px Arial, sans-serif';
  g.fillText('METAL GEAR', 256, 92);
  g.fillText('11 kg·cm · 6 V', 256, 412);
  labelTex = new THREE.CanvasTexture(c);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = 4;
  return labelTex;
}

// One servo, centred on its case, long axis +Y, output shaft facing -Z with
// the shaft toward +Y. Rotate the holder about Z to put the shaft at the other
// end.
export function buildServo() {
  const { L, W, H, EAR_SPAN, EAR_T, EAR_FROM_TOP, SHAFT_IN } = MG996R;
  const g = new THREE.Group();
  const top = -H / 2;            // shaft face, toward the palm

  const body = keep(new THREE.Mesh(new RoundedBoxGeometry(W, L, H, 2, 1.1), MAT.servoCase));
  g.add(body);

  // Ears, the full width of the case, at their datasheet height.
  const earZ = top + EAR_FROM_TOP + EAR_T / 2;
  const ears = keep(new THREE.Mesh(new RoundedBoxGeometry(W, EAR_SPAN, EAR_T, 1, 0.6), MAT.servoCase));
  ears.position.z = earZ;
  g.add(ears);
  const holeGeo = new THREE.CylinderGeometry(2.2, 2.2, EAR_T + 0.3, 14).rotateX(Math.PI / 2);
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) {
    const h = keep(new THREE.Mesh(holeGeo, MAT.hole));
    h.position.set(sx * 5, sy * (EAR_SPAN / 2 - 3.4), earZ);
    g.add(h);
  }

  // Output: the gear-train boss, a smaller idler bump, and the 25T spline.
  const shaftY = L / 2 - SHAFT_IN;
  const boss = keep(new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.9, 2.6, 28).rotateX(Math.PI / 2), MAT.servoTop));
  boss.position.set(0, shaftY, top - 1.3);
  g.add(boss);
  const bump = keep(new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.6, 1.4, 22).rotateX(Math.PI / 2), MAT.servoTop));
  bump.position.set(0, shaftY - 9.5, top - 0.7);
  g.add(bump);
  const spline = keep(new THREE.Mesh(new THREE.CylinderGeometry(2.95, 2.95, 4, 18).rotateX(Math.PI / 2), MAT.spline));
  spline.position.set(0, shaftY, top - 4.6);
  g.add(spline);

  // The pink label. On these servos it is on the shaft face, filling the half
  // away from the output, and it reads with its top toward the shaft -- which
  // is why it is upside down on every servo mounted shaft-down in the photos.
  const labelMat = new THREE.MeshStandardMaterial({ map: servoLabel(), roughness: 0.36, metalness: 0.18 });
  const lab = keep(new THREE.Mesh(new THREE.PlaneGeometry(W - 2.6, L / 2 - 1.5), labelMat));
  lab.rotation.y = Math.PI;
  lab.position.set(0, -L / 4 + 0.2, top - 0.06);
  g.add(lab);

  g.userData.shaft = new THREE.Vector3(0, shaftY, top - 6.6);
  return g;
}

/* ------------------------------------------------------------------ spool */

// The printed spool on each horn. Two lines wind its groove in opposite
// directions: pulling one curls the finger and pays the other out, so one
// servo drives the finger both ways.
export const SPOOL = { R: 15, GROOVE: 12.6, DEPTH: 9 };

export function buildSpool() {
  const g = new THREE.Group();
  const { R, GROOVE, DEPTH } = SPOOL;
  const cyl = (r, h) => new THREE.CylinderGeometry(r, r, h, 40).rotateX(Math.PI / 2);
  // A flange is a ring with a gap in it -- the slot the line is fed through
  // before it is wound, visible as the break in every blue ring in the photos.
  const flange = (h) => {
    const shape = new THREE.Shape();
    const gap = 0.42;
    shape.absarc(0, 0, R, -Math.PI / 2 + gap / 2, Math.PI * 1.5 - gap / 2, false);
    shape.absarc(0, 0, 10.4, Math.PI * 1.5 - gap / 2, -Math.PI / 2 + gap / 2, true);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: h, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 1, curveSegments: 40,
    });
    geo.translate(0, 0, -h / 2);
    return geo;
  };

  // Back flange, groove core, front flange. The local origin is the back face,
  // which seats on the servo boss, and the spool runs out along -Z.
  const back = print(cyl(R, 1.6)); back.position.z = -0.8; g.add(back);
  const core = print(cyl(GROOVE, DEPTH - 3.2)); core.position.z = -DEPTH / 2; g.add(core);
  const front = print(flange(1.8)); front.position.z = -DEPTH + 0.6; g.add(front);

  // Line wound into the groove: two turns.
  const torus = new THREE.TorusGeometry(GROOVE + 0.55, 0.55, 6, 48);
  for (const dz of [-1.3, 1.3]) {
    const t = keep(new THREE.Mesh(torus, MAT.line));
    t.position.z = -DEPTH / 2 + dz;
    g.add(t);
  }

  // The round horn, set into the front of the spool, with its screws.
  const horn = keep(new THREE.Mesh(cyl(10.2, 1.4), MAT.horn));
  horn.position.z = -DEPTH - 0.3;
  g.add(horn);
  const sGeo = new THREE.CylinderGeometry(1.25, 1.25, 1.0, 12).rotateX(Math.PI / 2);
  const hGeo = new THREE.CylinderGeometry(0.75, 0.75, 1.2, 10).rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const s = keep(new THREE.Mesh(i % 2 ? hGeo : sGeo, i % 2 ? MAT.hole : MAT.screw));
    s.position.set(Math.cos(a) * 6.6, Math.sin(a) * 6.6, -DEPTH - 1.1);
    g.add(s);
  }
  const centre = keep(new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 1.2, 16).rotateX(Math.PI / 2), MAT.screw));
  centre.position.z = -DEPTH - 1.2;
  g.add(centre);

  // The tie: each line is threaded through the horn and knotted across it,
  // which is the white X on every spool in the photographs.
  const tie = (a, b) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(a[0], a[1], -DEPTH - 1.2),
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -DEPTH - 2.4),
      new THREE.Vector3(b[0], b[1], -DEPTH - 1.2),
    ]);
    g.add(keep(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.6, 5), MAT.line)));
  };
  tie([-6.5, -6.5], [6.5, 6.5]);
  tie([-6.5, 6.5], [6.5, -6.5]);
  const knot = keep(new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8), MAT.line));
  knot.position.set(1.2, -1.6, -DEPTH - 2.6);
  g.add(knot);
  return g;
}

/* -------------------------------------------------------------- servo bed */

// The bed is three printed cross plates. Each servo's ears screw to the front
// face of the plate above and the plate below it, so the plates both locate
// the servos and carry their reaction torque into the shell.
export function buildPlate(width, { centreScrew = false } = {}) {
  const g = new THREE.Group();
  g.add(print(new RoundedBoxGeometry(width, 12, 14, 2, 1.6)));
  // Two notches at the ends, where the plate keys into the shell ribs.
  const key = print(new RoundedBoxGeometry(5, 6, 18, 1, 1));
  for (const s of [-1, 1]) {
    const k = key.clone();
    k.position.set(s * (width / 2 - 2.5), 0, 1);
    g.add(k);
  }
  if (centreScrew) {
    const s = keep(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 1.6, 16).rotateX(Math.PI / 2), MAT.screw));
    s.position.z = -7.6;
    g.add(s);
  }
  return g;
}

/* --------------------------------------------------------- wrist housing */

// The cylinder between the palm and the forearm shells: the wrist rotation
// housing. In the photos it is about 0.75 of the palm's width and 74 mm long,
// printed as two bands with a seam a third of the way down, with an octagonal
// turntable on top carrying the wrist hinge.
export const WRIST = { R: 31.2, LEN: 74, WALL: 2.4 };

export function buildWristHousing() {
  const g = new THREE.Group();
  const { R, LEN, WALL } = WRIST;
  const band1 = 24.5;

  // Outer bands, open-ended so the inside reads when the shells come off.
  const upper = print(new THREE.CylinderGeometry(R - 0.4, R, band1, 64, 1, true));
  upper.position.y = -band1 / 2;
  g.add(upper);
  const seam = print(new THREE.CylinderGeometry(R - 0.9, R - 0.9, 1.4, 64, 1, true));
  seam.position.y = -band1 - 0.7;
  g.add(seam);
  const lowLen = LEN - band1 - 1.4;
  const lower = print(new THREE.CylinderGeometry(R + 0.2, R + 0.5, lowLen, 64, 1, true));
  lower.position.y = -band1 - 1.4 - lowLen / 2;
  g.add(lower);

  // Inner wall: the same tube turned inside out, so it faces inward.
  const inner = new THREE.CylinderGeometry(R - WALL, R - WALL, LEN, 64, 1, true);
  inner.scale(-1, 1, 1);
  inner.computeVertexNormals();
  const innerM = print(inner);
  innerM.position.y = -LEN / 2;
  g.add(innerM);

  // Rims, top and bottom.
  const rim = (y, up) => {
    const r = print(new THREE.RingGeometry(R - WALL, R + (up ? -0.4 : 0.5), 64));
    r.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
    r.position.y = y;
    g.add(r);
  };
  rim(0, true);
  rim(-LEN, false);

  // The pointer ridge on the ulnar side, and the set-screw hole on the radial.
  const ridgeShape = new THREE.Shape();
  ridgeShape.moveTo(0, 0); ridgeShape.lineTo(5.5, -9); ridgeShape.lineTo(0, -26); ridgeShape.lineTo(0, 0);
  const ridge = print(new THREE.ExtrudeGeometry(ridgeShape, { depth: 7, bevelEnabled: false }));
  ridge.position.set(R - 0.6, -10, -3.5);
  g.add(ridge);
  const hole = keep(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3, 12).rotateZ(Math.PI / 2), MAT.hole));
  hole.position.set(-R - 0.2, -band1 - 9, -6);
  g.add(hole);

  // Octagonal turntable carrying the hinge, with its centre screw.
  const table = print(new THREE.CylinderGeometry(24, 25, 6, 8));
  table.rotation.y = Math.PI / 8;
  table.position.y = 3;
  g.add(table);
  const screw = keep(new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 1.6, 16).rotateX(Math.PI / 2), MAT.screw));
  screw.position.set(0, 3, -24.2);
  g.add(screw);
  return g;
}

/* -------------------------------------------------------------- tendons */

// A tube along a centripetal Catmull-Rom spline through the control points.
export function lineTube(points, r = 0.55, mat = MAT.line, segs = 96) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, r, 5, false), mat);
  m.userData.keepMat = true;
  return m;
}

// Three-conductor servo lead (brown ground, red supply, orange signal) along a
// path, the conductors laid side by side as a ribbon.
export function servoLead(points, across = new THREE.Vector3(1, 0, 0)) {
  const g = new THREE.Group();
  const mats = [MAT.wireBrown, MAT.wireRed, MAT.wireOrange];
  mats.forEach((mat, i) => {
    const o = across.clone().multiplyScalar((i - 1) * 1.15);
    g.add(lineTube(points.map((p) => [p[0] + o.x, p[1] + o.y, p[2] + o.z]), 0.58, mat, 80));
  });
  return g;
}

/* -------------------------------------------------------------- palm body */

// The palm itself -- the block the fingers pivot in and the back-of-hand
// covers screw onto -- is not among the print files: topsurface6 and
// topsurfaceUP6 turn out to be the same three back covers in two print
// orientations. So the body is drawn here, to the outline those covers close
// over, with a socket cut into its top edge for each finger and the palm-side
// detail of the photographs: two diagonal tendon channels with their turning
// pins, and the window over the thumb's pulley.
//
// outline: [[x, y], ...] counter-clockwise in the palm plane (world XY).
// sockets: [{ x, y, w, depth }] -- notch centres on the top edge.
export function buildPalmBody(outline, sockets, { z0 = -17, z1 = 5 } = {}) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  // Finger sockets: rectangular notches through the top edge.
  for (const s of sockets) {
    const h = new THREE.Path();
    const top = s.y + 8;
    h.moveTo(s.x - s.w / 2, s.y - s.depth);
    h.lineTo(s.x + s.w / 2, s.y - s.depth);
    h.lineTo(s.x + s.w / 2, top);
    h.lineTo(s.x - s.w / 2, top);
    h.closePath();
    shape.holes.push(h);
  }
  const bevel = 1.4;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - bevel * 2, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 4,
  });
  geo.translate(0, 0, z0 + bevel);
  g.add(print(geo));

  // Palm-side tendon channels: a dark recess, a turning pin across it, and the
  // line running along it -- the detail every palm photo shows.
  const face = z0 - 0.2;
  const channel = (cx, cy, len, ang, w = 6.5) => {
    const c = new THREE.Group();
    c.position.set(cx, cy, face);
    c.rotation.z = ang;
    const rec = keep(new THREE.Mesh(new RoundedBoxGeometry(len, w, 1.6, 1, 0.8), MAT.hole));
    c.add(rec);
    const pinGeo = new THREE.CylinderGeometry(1.2, 1.2, w - 0.6, 12);
    for (const px of [-len * 0.28, len * 0.28]) {
      const pin = keep(new THREE.Mesh(pinGeo, MAT.screw));
      pin.position.set(px, 0, -0.9);
      c.add(pin);
    }
    for (const dy of [-1.3, 1.3]) {
      c.add(lineTube([[-len / 2 + 2, dy, -1.1], [0, dy * 0.6, -1.6], [len / 2 - 2, dy, -1.1]], 0.45, MAT.line, 12));
    }
    g.add(c);
  };
  // The raised facet across the index-middle side of the palm face: the
  // diagonal step that runs through every palm-side photo, with the two
  // channels cut along its edge.
  const facet = new THREE.Shape();
  [[-45, 55], [-8, 58.5], [4, 57], [-6, 22], [-26, -6], [-44, 16]]
    .forEach(([x, y], i) => (i ? facet.lineTo(x, y) : facet.moveTo(x, y)));
  facet.closePath();
  const fGeo = new THREE.ExtrudeGeometry(facet, {
    depth: 1.6, bevelEnabled: true, bevelThickness: 0.6, bevelSize: 0.6, bevelSegments: 1,
  });
  fGeo.translate(0, 0, z0 - 2.2);
  g.add(print(fGeo));

  channel(12, 16, 40, -Math.PI * 0.27);
  channel(-1, 38, 32, -Math.PI * 0.27);
  // window over the thumb pulley
  channel(-36, 6, 26, Math.PI / 2, 8);
  return g;
}
