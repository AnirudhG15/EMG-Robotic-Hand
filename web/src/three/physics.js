import * as THREE from 'three';

// The exploded view as a mechanical system rather than a tween.
//
// Every part is a mass on a damped spring. The scroll position does not place
// the part; it moves the spring's anchor along the part's removal path, and the
// part follows the way a real body would -- accelerating, carrying momentum,
// settling with a small overshoot. Three pieces of physics make it read as
// physical rather than animated:
//
//  1. Mass from geometry. Each printed part's mass is its mesh volume (by the
//     divergence theorem, summing signed tetrahedra) times the density of PLA,
//     1.24 g/cm^3, times a fill fraction for walls and infill. Bought parts use
//     their datasheet mass. A 55 g servo and a 2 g tip cap do not move alike.
//
//  2. One spring stiffness, many masses. All parts share the same spring
//     constant k, so each part's natural frequency is w = sqrt(k / m): a
//     forearm shell lags and swings slowly, a fingertip snaps into place.
//     Damping is set per part for a fixed ratio zeta = 0.62 -- slightly
//     underdamped, about 8 % overshoot -- so every part settles in the same
//     number of oscillations whatever it weighs.
//
//  3. Removal paths, not radial scatter. Each part leaves along the axis it is
//     actually assembled on -- a shell lifts off its mating rim, a spool slides
//     off its spline, a pin backs out along its bore, a finger pulls off its
//     knuckle -- in the order a person would take the arm apart. A part riding
//     on another (a spool on a servo, a finger on the palm) inherits its
//     carrier's path and adds its own.
//
// Integration is semi-implicit (symplectic) Euler at a fixed 240 Hz substep,
// which is stable for every frequency here (w*h < 0.15) and costs a few
// microseconds per part per frame.
//
// A moving part also tips slightly into its direction of travel and rights
// itself as it stops, through a second, stiffer angular spring driven by its
// speed -- the visual cue that it has inertia.

export const PLA_DENSITY = 1.24e-3;   // g / mm^3
export const FILL = 0.55;             // walls + 20 % infill, of the solid volume

const H = 1 / 240;                    // substep, seconds
const ZETA = 0.62;
const M_REF = 40;                     // grams
const W_REF = 8.5;                    // rad/s for a 40 g part
const K = M_REF * W_REF * W_REF;      // shared stiffness, g/s^2
const W_MIN = 4.2;
const W_MAX = 24;
const TILT_GAIN = 0.0009;             // rad per mm/s of speed
const TILT_MAX = 0.16;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _t = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _Y = new THREE.Vector3(0, 1, 0);
const _Z = new THREE.Vector3(0, 0, 1);

// Solid volume of everything under obj, in mm^3, in obj's parent frame.
export function meshVolume(obj) {
  let vol = 0;
  obj.updateWorldMatrix(true, true);
  const inv = obj.parent ? obj.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const m = new THREE.Matrix4();
  obj.traverse((o) => {
    if (!o.isMesh || o.userData.keepMat) return;
    const g = o.geometry;
    const pos = g.attributes.position;
    if (!pos) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const det = Math.abs(m.determinant());
    const idx = g.index;
    const n = idx ? idx.count : pos.count;
    let v = 0;
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(pos, i0);
      _b.fromBufferAttribute(pos, i1);
      _t.fromBufferAttribute(pos, i2);
      v += _a.dot(_b.cross(_t));
    }
    vol += Math.abs(v / 6) * det;
  });
  return vol;
}

export function createExplodeSim({ reduced = false } = {}) {
  const bodies = [];

  // moves: [{ v: [x,y,z] in the parent frame, at: [p0, p1] }]
  function add(obj, { moves = [], mass = 20, fade = null } = {}) {
    const w = Math.max(W_MIN, Math.min(W_MAX, Math.sqrt(K / Math.max(mass, 0.5))));
    const b = {
      obj,
      rest: obj.position.clone(),
      restQ: obj.quaternion.clone(),
      moves: moves.map((m) => ({ v: new THREE.Vector3(...m.v), a: m.at[0], b: m.at[1] })),
      mass,
      w,
      x: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      tilt: 0,
      tiltV: 0,
      axis: new THREE.Vector3(1, 0, 0),
      fade,
      opacity: 1,
    };
    bodies.push(b);
    obj.userData.body = b;
    return b;
  }

  function target(b, p, out) {
    out.set(0, 0, 0);
    for (const m of b.moves) out.addScaledVector(m.v, smooth((p - m.a) / (m.b - m.a)));
    return out;
  }

  // dtMs is the frame time. Long frames (a background tab coming back) are
  // clamped so the integrator never takes one enormous step.
  function step(p, dtMs) {
    const dt = Math.min(dtMs, 66) / 1000;
    const n = Math.max(1, Math.ceil(dt / H));
    const h = dt / n;
    for (const b of bodies) {
      target(b, p, _t);
      if (b.fade) b.opacity = 1 - smooth((p - b.fade[0]) / (b.fade[1] - b.fade[0]));
      if (reduced) {
        b.x.copy(_t);
        b.vel.set(0, 0, 0);
      } else {
        const w2 = b.w * b.w;
        const c = 2 * ZETA * b.w;
        const wr = b.w * 1.7;
        for (let i = 0; i < n; i++) {
          // a = w^2 (anchor - x) - 2 zeta w v   (k/m = w^2, c/m = 2 zeta w)
          _a.subVectors(_t, b.x).multiplyScalar(w2).addScaledVector(b.vel, -c);
          b.vel.addScaledVector(_a, h);
          b.x.addScaledVector(b.vel, h);
          // Tip into the direction of travel, proportional to speed.
          const speed = b.vel.length();
          const want = Math.min(TILT_MAX, speed * TILT_GAIN);
          const ta = wr * wr * (want - b.tilt) - 2 * 0.8 * wr * b.tiltV;
          b.tiltV += ta * h;
          b.tilt += b.tiltV * h;
        }
        const speed = b.vel.length();
        if (speed > 4) {
          _axis.crossVectors(b.vel, Math.abs(b.vel.y) > speed * 0.9 ? _Z : _Y);
          if (_axis.lengthSq() > 1e-6) b.axis.lerp(_axis.normalize(), 0.2).normalize();
        }
      }
      b.obj.position.copy(b.rest).add(b.x);
      if (!reduced && Math.abs(b.tilt) > 1e-4) {
        _q.setFromAxisAngle(b.axis, b.tilt);
        b.obj.quaternion.copy(_q).multiply(b.restQ);
      } else {
        b.obj.quaternion.copy(b.restQ);
      }
    }
  }

  // Settle instantly at p: used on load and when motion is reduced.
  function snap(p) {
    for (const b of bodies) {
      target(b, p, b.x);
      b.vel.set(0, 0, 0);
      b.tilt = 0; b.tiltV = 0;
      b.obj.position.copy(b.rest).add(b.x);
      b.obj.quaternion.copy(b.restQ);
      if (b.fade) b.opacity = 1 - smooth((p - b.fade[0]) / (b.fade[1] - b.fade[0]));
    }
  }

  // Total kinetic energy, in microjoules -- a dev probe for "has it settled".
  function energy() {
    let e = 0;
    for (const b of bodies) e += 0.5 * b.mass * 1e-3 * (b.vel.lengthSq() * 1e-6);
    return e * 1e6;
  }

  return { add, step, snap, energy, bodies };
}
