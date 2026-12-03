import * as THREE from 'three';
import { buildComponent } from './components.js';
import {
  MAT, MG996R, SPOOL, WRIST, buildServo, buildSpool, buildPlate, buildWristHousing,
  lineTube, servoLead,
} from './forearm.js';
import { meshVolume, PLA_DENSITY, FILL } from './physics.js';

// Builds an upright right hand and forearm from the real InMoov print files.
//
// The source OBJs are STL exports in PRINT position — every part flat on the
// bed, and the fingers arriving as plates of six loose phalanx pieces laid out
// in a grid. Nothing self-assembles, so every rotation and position here is
// authored, and the fingers are genuinely reassembled piece by piece.
//
// World: +Y up (fingertips), +Z toward the viewer (palm faces us), millimetres.

const D = Math.PI / 180;

/* ------------------------------------------------------------ orientation */

// Maps a piece's longest axis onto +Y, so a phalanx printed on its side still
// stacks correctly along the finger.
function alignLongestToY(size) {
  const i = size.indexOf(Math.max(...size));
  if (i === 0) return [0, 0, 90];   // local +X -> +Y
  if (i === 2) return [-90, 0, 0];  // local +Z -> +Y
  return [0, 0, 0];
}

// Standing a printed piece up on the finger axis.
//
// The first version of this ranked the bounding-box extents and sent the
// longest to +Y. That works for a long phalanx and fails badly for a short fat
// one: the thumb's distal segment is 22 mm across and only 18 mm long, so its
// "longest axis" is its diameter and the piece came out end-on, reading as a
// ball rather than a bone.
//
// The files say it plainly instead. Every island in every part has min z = 0 --
// they are STL exports in print position, each piece standing on the bed -- and
// looking down that Z axis shows a ring for every tube-shaped piece. So the
// digit axis IS local +Z, for the 27 mm proximal and the 18 mm thumb tip alike.
// One fixed rotation stands a piece up; only its sign is in question.
const _AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

const _UP = new THREE.Quaternion().setFromAxisAngle(_AX[0], -Math.PI / 2);
const _DOWN = new THREE.Quaternion().setFromAxisAngle(_AX[0], Math.PI / 2);

// Which way up. The rotation pins the axis but not its sign, and half the
// pieces are printed nose-down. The vertex centroid settles it: a segment with
// a clevis at one end and a solid knuckle at the other carries most of its
// surface on the knuckle, so putting the heavy end at -Y makes every piece in a
// digit point the same way and the joints actually mate.
function alignPrintAxisToY(vc, noseUp = false) {
  const heavyAtTop = vc ? vc[2] > 0 : false;
  return (heavyAtTop !== noseUp) ? _DOWN.clone() : _UP.clone();
}

function setEuler(obj, deg) {
  obj.rotation.set(deg[0] * D, deg[1] * D, deg[2] * D);
}

// A part as one movable unit: outer group carries the "stand it up" rotation,
// inner carries a roll about the part's own axis. Two levels keeps the two
// concerns from fighting over Euler order.
function unit(part, { up = [0, 0, 0], roll = [0, 0, 0] } = {}) {
  const inner = new THREE.Group();
  for (const isl of part.islands) inner.add(isl.mesh);
  inner.position.set(-part.center[0], -part.center[1], -part.center[2]);

  const rolled = new THREE.Group();
  setEuler(rolled, roll);
  rolled.add(inner);

  const outer = new THREE.Group();
  setEuler(outer, up);
  outer.add(rolled);

  const holder = new THREE.Group();
  holder.name = part.id;
  holder.add(outer);
  return holder;
}

/* ---------------------------------------------------------------- fingers */

// A finger plate holds six pieces. The three longest are the phalanges —
// proximal, middle, distal, in descending length, which matches real finger
// proportions. The three shorter ones are the joint pieces that sit between
// them. Stacking them along +Y rebuilds the digit.
// Black-oxide socket heads and the braided line, as on the built hand.
const jointMat = MAT.screw;
const tendonMat = MAT.line;

// What is actually on a finger plate, and how it goes together.
//
// Rendering each island on its own (tools/islands.html) and then finding the
// moulded pin bores (tools/find-pivots.py) settles a question the bounding
// boxes could not. A long-finger plate holds:
//
//   3 CLEVIS pieces  — a tapering tube whose pin bore crosses the full width,
//                      because it passes through two prongs. These are the
//                      phalanges: 27, 22 and 17 mm on the index.
//   2 TONGUE pieces  — a short link whose bore crosses only a 7 mm tab. The tab
//                      drops into a clevis and takes the pin; the other end is
//                      swallowed by the next phalanx. These are the joints.
//   1 CAP            — the domed fingertip, no bore at all.
//
// The thumb plate is the same idea with two phalanges (which is anatomically
// right), one tongue, a cap, and two unpinned brackets that mount the digit to
// the palm. So nothing here is indexed by hand: the bore span classifies every
// piece, and the chain is assembled on the measured pin positions.
const byLen2 = (a, b) => Math.max(...b.size) - Math.max(...a.size);

const CLEVIS_SPAN = 0.7;   // bore/width ratio above which a bore is two-pronged

const AXIAL = [1.32, 0.92, 0.72];  // per-phalanx axial stretch, proximal first
// The cap sleeves the distal phalanx rather than sitting on its end, so it needs
// to be a touch wider than the 15 mm piece it covers -- it is printed at 14.2.
const TIP_AXIAL = 1.0;
const TIP_GIRTH = 1.10;
// ...and the distal it covers is taken in a little, so its clevis prongs do not
// break out through the cap's wall and saw a ring of teeth around the fingertip.
const DISTAL_GIRTH = 0.88;
// Phalanges butt against each other with a couple of millimetres of overlap; the
// link bridging them lives inside. Starting each one at the pin instead made it
// slide over the segment below and the digit telescoped, every joint showing a
// collar. With this, the bones come out 51 / 28 / 21 against a human 51 / 29 / 20.
const JOINT_OVERLAP = 2.0;
// The thumb plate is a chunkier part than the finger plates -- 22.8 mm across
// where the index is 17.3 -- so it takes the opposite correction: barely any
// axial stretch, and a uniform trim below so the digit is only a little wider
// than the fingers, which is what a thumb is.
const AXIAL_THUMB = [1.05, 0.95];
const THUMB_SCALE = 0.96;

function classify(s) {
  if (!s.bore) return 'cap';
  return s.bore.span > Math.max(s.size[0], s.size[1]) * CLEVIS_SPAN ? 'clevis' : 'tongue';
}

// Standing a piece up maps its local axes to world: +Z (print height) becomes
// the finger axis, and the pin bore's local X stays world X, so a digit flexes
// in the YZ plane exactly as the printed part is built to.
//   upright  (rot -90 about X): (x, y, z) -> ( x,  z, -y)
//   inverted (rot +90 about X): (x, y, z) -> ( x, -z,  y)
const boreOffset = (b, inverted) => (inverted
  ? new THREE.Vector3(b.c[0], -b.c[2], b.c[1])
  : new THREE.Vector3(b.c[0], b.c[2], -b.c[1]));

function place(mesh, vc, noseUp = false) {
  mesh.position.set(0, 0, 0);
  mesh.quaternion.copy(alignPrintAxisToY(vc, noseUp));
}

// Two black socket-head screws at the ends of a bore -- the pin each joint turns
// on. They are the only bought part on a finger, and every photograph of the
// built hand shows them standing proud of the knuckles.
const _headGeo = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2);
const _sockGeo = new THREE.CylinderGeometry(0.55, 0.55, 1, 6).rotateZ(Math.PI / 2);
function pinAt(g, name, p, bore) {
  const r = Math.max(1.9, bore.r * 1.8);
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(_headGeo, jointMat);
    head.scale.set(1.5, r, r);
    head.position.set(p.x + side * (bore.span * 0.5 + 0.45), p.y, p.z);
    head.castShadow = true;
    head.userData.keepMat = true;
    head.name = name;
    g.add(head);
    const sock = new THREE.Mesh(_sockGeo, MAT.hole);
    sock.scale.set(0.4, r, r);
    sock.position.set(p.x + side * (bore.span * 0.5 + 1.05), p.y, p.z);
    sock.userData.keepMat = true;
    g.add(sock);
  }
}

function buildFinger(part, id, { tipUp = true, axial = AXIAL, cover = null } = {}) {
  const g = new THREE.Group();
  g.name = `finger.${id}`;

  const kind = new Map(part.islands.map((s) => [s, classify(s)]));
  const byLen = (a, b) => b.size[2] - a.size[2];
  const clevis = part.islands.filter((s) => kind.get(s) === 'clevis').sort(byLen);
  const tongue = part.islands.filter((s) => kind.get(s) === 'tongue').sort(byLen);
  const caps = part.islands.filter((s) => kind.get(s) === 'cap');

  // The fingertip is the roundest cap; anything else left over is a bracket and
  // belongs to the palm, not to the digit.
  const roundness = (s) => Math.min(...s.size) / Math.max(...s.size);
  const tip = caps.length ? caps.reduce((a, b) => (roundness(b) > roundness(a) ? b : a)) : null;
  const spare = caps.filter((s) => s !== tip);

  const pins = [];
  let y = 0;                     // running base height of the next piece
  let x = 0, z = 0;              // running centreline, so joints stay coaxial
  let girth = Math.max(clevis[0]?.size[0] ?? 16, clevis[0]?.size[1] ?? 16);
  const girth0 = girth;          // the proximal's, for seating its cover
  let bend = 0;
  let distalBase = 0;            // joint the cap slides down from
  let proximal = null;           // span of the first phalanx, for its cover

  clevis.forEach((s, i) => {
    // Axial stretch. Measured joint to joint, the printed finger runs about
    // 40 / 30 / 30 proximal-middle-distal; a human index is 51 / 29 / 20. The
    // parts are the parts, so the correction is a scale along the digit's own
    // axis only -- girth is untouched, and a tapering tube 20 per cent longer
    // or shorter reads as the same part, where a knuckle 20 per cent wider
    // would not. This gets the bones to roughly 47 / 29 / 24.
    const k = axial[i] ?? 1;
    const len = s.size[2] * k;
    girth = Math.max(s.size[0], s.size[1]);

    place(s.mesh, s.vc);
    const h = new THREE.Group();
    h.name = `finger.${id}.phalanx${i}`;
    h.add(s.mesh);
    h.position.set(x, y + len / 2, z);
    const last = i === clevis.length - 1;
    h.scale.set(last ? DISTAL_GIRTH : 1, k, last ? DISTAL_GIRTH : 1);
    // Each phalanx leans a few degrees further forward than the last, so an open
    // hand reads as relaxed rather than as a stack of blocks.
    h.rotation.x = (bend += i ? 3.4 : 0) * D;
    g.add(h);

    if (i === 0) proximal = { base: y, len };
    if (i === clevis.length - 1) distalBase = y;
    if (!s.bore) { y += len; return; }
    const off = boreOffset(s.bore, false);
    const pin = new THREE.Vector3(x + off.x, y + len / 2 + off.y * k, z + off.z);
    pinAt(g, `finger.${id}.pin${i}`, pin, s.bore);
    pins.push(pin.y);

    const link = tongue[i];
    if (link && link.bore) {
      // The tongue drops into the clevis tab-first, so it is inverted, and its
      // own bore lands exactly on the pin just placed.
      place(link.mesh, link.vc, true);
      const lo = boreOffset(link.bore, true);
      const lh = new THREE.Group();
      lh.name = `finger.${id}.link${i}`;
      lh.add(link.mesh);
      lh.position.set(pin.x - lo.x, pin.y - lo.y, pin.z - lo.z);
      lh.rotation.x = bend * D;
      g.add(lh);
    }
    // The next phalanx butts against the top of this one. The pin stays where the
    // bore is -- part way down this segment, through its clevis prongs and the
    // link's tab -- which is where the screws sit on the real hand.
    x = pin.x; z = pin.z;
    y += len - JOINT_OVERLAP;
  });

  // Domed tip. It is a SLEEVE over the distal phalanx, not a bead on the end of
  // it: seated on the end it added 17 mm to a 68 mm finger and the distal bone
  // came out half again its anatomical share. Slid down over the distal from the
  // last joint, it is the distal bone, and the piece it covers hides inside.
  if (tip) {
    const len = tip.size[2] * TIP_AXIAL;
    place(tip.mesh, tip.vc, tipUp);
    const h = new THREE.Group();
    h.name = `finger.${id}.tip`;
    h.add(tip.mesh);
    h.scale.set(TIP_GIRTH, TIP_AXIAL, TIP_GIRTH);
    // Clear of the joint below, or the cap's rim intersects the middle phalanx
    // -- which is wider than the cap -- and the seam saws through it.
    const seat = distalBase + JOINT_OVERLAP + 1;
    h.position.set(x, seat + len / 2, z);
    h.rotation.x = bend * D;
    g.add(h);
    y = seat + len;
  }

  // Dorsal cover over the proximal phalanx.
  //
  // These sat on the palmar side for a long time, floating a centimetre in front
  // of the hand, and then on the back of the palm, because at 33-39 mm they were
  // far too long for a proximal phalanx -- when the proximal was 21 mm. It is
  // 38-41 mm now that the segments butt instead of telescoping, and the four
  // covers match the four digits in length order. They are finger covers; they
  // just never fitted the finger the assembly used to build.
  //
  // A curved shell carries its material toward the convex side, so the vertex
  // centroid points at the back and the gutter opens the other way. These open
  // toward +Z, which is the palm, so they cup the phalanx from behind.
  if (cover && proximal) {
    cover.mesh.position.set(0, 0, 0);
    setEuler(cover.mesh, alignLongestToY(cover.size));
    const h = new THREE.Group();
    h.name = `finger.${id}.cover`;
    h.add(cover.mesh);
    h.scale.y = (proximal.len * 0.94) / cover.size[1];
    h.position.set(0, proximal.base + proximal.len * 0.52, -girth0 * 0.42);
    g.add(h);
    g.userData.cover = h;
  }

  // Anything unpinned and un-domed is a mounting bracket. It sits at the base of
  // the digit, inside the palm shell, so it stays in the part count, the explode
  // and x-ray without cluttering the silhouette of a closed finger.
  spare.forEach((s, i) => {
    place(s.mesh, s.vc);
    const h = new THREE.Group();
    h.name = `finger.${id}.bracket${i}`;
    h.add(s.mesh);
    h.position.set((i - 0.5) * 13, -17, 0);
    h.scale.setScalar(0.6);
    g.add(h);
  });

  // Tendon: the braided line that closes the finger, up the palmar side and
  // anchored behind the tip. (Local +Z here; the digit is mounted turned 180
  // degrees, which puts it on the palm.)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -6, girth * 0.34),
    new THREE.Vector3(0, pins[0] ?? 16, girth * 0.44),
    new THREE.Vector3(0, pins[1] ?? 34, girth * 0.40),
    new THREE.Vector3(x, y - 7, z + girth * 0.20),
  ]);
  const tendon = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.6, 6, false), tendonMat);
  tendon.name = `tendon.${id}`;
  tendon.userData.keepMat = true;
  g.add(tendon);

  g.userData.length = y;
  return g;
}


/* ----------------------------------------------------------- the layout */

// sub drives colour coding and grouping in the parts index.
const SUBS = {
  shell: { hue: 0x6D3BE0 },
  wrist: { hue: 0x6D3BE0 },
  palm: { hue: 0x6D3BE0 },
  finger: { hue: 0x2340D6 },
  cover: { hue: 0x2340D6 },
  servo: { hue: 0xB4470E },
  tendon: { hue: 0xB4470E },
  electronics: { hue: 0x0E7490 },
  hardware: { hue: 0x4C7A0B },
};

// The knuckle line, set from human hand anthropometry rather than by eye.
//
// A hand is not four fingers on a flat edge. Standard adult measurements put
// the metacarpal heads on a clear arc -- the index knuckle about 5 mm below the
// middle, the ring 4 mm, the little finger a full 15 mm -- and that arc is most
// of what makes a hand read as a hand. The built hand in the photographs shows
// exactly this stagger.
// On the built hand each finger leaves the palm right at its top edge, with the
// proximal cover starting there; buried deeper, 15 mm of finger went missing.
const MCP_Y = 61;                 // middle-finger knuckle height

// Relative digit lengths, middle finger = 1, as measured off the photographs
// of the built hand (and within a few per cent of a human hand).
const DIGIT_RATIO = { index: 0.90, middle: 1.0, ring: 0.95, pinky: 0.77 };

// The printed fingers are long: on the built hand the middle finger stands
// about 1.06 palm-lengths clear of the palm (measured off the back-of-hand
// photo, tip to cover edge against cover edge to wrist). This brings the
// model's to that.
const DIGIT_GAIN = 1.4;

const DIGITS = [
  // Tilts are the splay of the open hand in the photographs: the index leans
  // out about 7 degrees, the little finger about 13. (A positive rotation about
  // Z leans a digit toward -X, the thumb side, so the fan is + to -.)
  { id: 'index',  part: 'Index3',       x: -23.5, y: MCP_Y - 5,  z: 1,  tilt: 7,   yaw: -3 },
  { id: 'middle', part: 'Majeure3',     x: -2,    y: MCP_Y,      z: 0,  tilt: 1,   yaw: 0 },
  { id: 'ring',   part: 'ringfinger3',  x: 17.5,  y: MCP_Y - 4,  z: -1, tilt: -6,  yaw: 3 },
  { id: 'pinky',  part: 'Auriculaire3', x: 36,    y: MCP_Y - 15, z: -3, tilt: -13, yaw: 7 },
];
const THUMB_AT = new THREE.Vector3(-34, -6, -4);

// Down the arm, from the photographs: palm, wrist hinge, a 74 mm wrist housing,
// then the two shell sections butted end to end, then the end cap.
const Y_WRIST_TOP = -60;
const Y_WRIST_BOT = Y_WRIST_TOP - WRIST.LEN;

// The servo bed: three cross plates, three servos above two. Each servo's ears
// sit on the front face of the plate above and below it.
const PLATE_H = 12;
const Y_PLATE_TOP = -213;
const SERVO_TOP_FACE_Z = -2;       // shaft face, just inside the palm-side rim
const Y_TIER1 = Y_PLATE_TOP - PLATE_H / 2 - 0.5 - MG996R.L / 2;
const Y_PLATE_MID = Y_TIER1 - MG996R.L / 2 - 0.5 - PLATE_H / 2;
const Y_TIER2 = Y_PLATE_MID - PLATE_H / 2 - 0.5 - MG996R.L / 2;
const Y_PLATE_BOT = Y_TIER2 - MG996R.L / 2 - 0.5 - PLATE_H / 2;

// Three abreast is 22.5 mm on centres; a spool is 30 mm across, so the middle
// servo is turned shaft-up and its spool clears its neighbours by sitting a
// tier above them. That stagger is the first thing you see in the photos.
const SERVOS = [
  { id: 'index',  x: -22.5, y: Y_TIER1, shaftUp: false, label: 'Index servo' },
  { id: 'middle', x: 0,     y: Y_TIER1, shaftUp: true,  label: 'Middle servo' },
  { id: 'ring',   x: 22.5,  y: Y_TIER1, shaftUp: false, label: 'Ring servo' },
  { id: 'thumb',  x: -17,   y: Y_TIER2, shaftUp: false, label: 'Thumb servo' },
  { id: 'pinky',  x: 17,    y: Y_TIER2, shaftUp: false, label: 'Little finger servo' },
];

/* --------------------------------------------------------- the timeline */

// Scroll progress at which each stage of the teardown runs. The four chapters
// on the page split 0.14..1 into quarters; each stage sits inside its chapter.
const T = {
  shellPalm: [[0.12, 0.25], [0.16, 0.29]],
  cap: [0.22, 0.33],
  tendonFade: [0.355, 0.40],
  spool: (i) => [0.37 + i * 0.012, 0.43 + i * 0.012],
  servo: (i) => [0.41 + i * 0.014, 0.50 + i * 0.014],
  plates: [0.46, 0.54],
  pcb: [0.49, 0.56],
  esp: [0.53, 0.585],
  bracket: [0.51, 0.57],
  shellBack: [[0.585, 0.68], [0.605, 0.70]],
  handLift: [0.62, 0.72],
  palm: [0.69, 0.77],
  wrist: [0.70, 0.78],
  pins: [0.79, 0.86],
  finger: (i) => [0.80 + i * 0.018, 0.90 + i * 0.018],
  cover: (i) => [0.875 + i * 0.015, 0.95 + i * 0.015],
};
const HAND_LIFT = { v: [0, 70, 0], at: T.handLift };

/* ------------------------------------------------------------- assembly */

export function buildHandAssembly(parts) {
  const root = new THREE.Group();
  root.name = 'inmoov.right';
  const items = [];
  // Bodies the physics should move that are not separately pickable: the
  // finger covers ride inside their digits.
  const extra = [];

  const add = (obj, { sub, id, label, info, moves = [], mass = null, fade = null }) => {
    obj.userData = {
      ...obj.userData,
      sub, id, label, info,
      moves, mass, fade,
      hue: SUBS[sub].hue,
    };
    root.add(obj);
    items.push(obj);
    return obj;
  };

  /* ---- forearm shells ---- */
  // Each shell is a half-tube standing on its print axis. The deeper half of
  // each section is the back: in the side-on photo the back of the forearm
  // bulges and the palm side is flat and open. So the 48 mm and 62.5 mm halves
  // go on +Z and the shallow ones on the palm side, turned 180 degrees about
  // the arm so their open rims face each other on z = 0.
  const upper = parts.get('robpart2V4');
  const lower = parts.get('robpart4V4');
  const upperLen = upper ? upper.size[2] : 97.5;
  const lowerLen = lower ? lower.size[2] : 105.6;
  const Y_UPPER = Y_WRIST_BOT - upperLen / 2;
  const Y_LOWER = Y_WRIST_BOT - upperLen - lowerLen / 2;
  const Y_END = Y_WRIST_BOT - upperLen - lowerLen;

  const SHELLS = [
    // id, opens, y, label, side (+1 back / -1 palm), stage
    ['robpart3V4', +1, Y_UPPER, 'Forearm shell, wrist section (palm side)', -1, 0],
    ['robpart4V4', +1, Y_LOWER, 'Forearm shell, elbow section (palm side)', -1, 1],
    ['robpart2V4', -1, Y_UPPER, 'Forearm shell, wrist section (back)', +1, 0],
    ['robpart5V4', -1, Y_LOWER, 'Forearm shell, elbow section (back)', +1, 1],
  ];
  SHELLS.forEach(([pid, opens, y, label, side, k]) => {
    const p = parts.get(pid);
    if (!p) return;
    const u = unit(p, { up: [-90, 0, 0] });
    u.rotation.y = Math.PI;
    u.position.set(0, y, side * (p.size[1] / 2));
    // A shell lifts straight off its mating rim, then is carried aside --
    // palm side first, which leaves the forearm as photographed: open, with
    // the servo bed showing. Carried aside rather than straight out, or it
    // would fly into the camera that is looking at that side.
    const [a, b] = side < 0 ? T.shellPalm[k] : T.shellBack[k];
    const mid = a + (b - a) * 0.45;
    add(u, {
      sub: 'shell', id: pid, label, info: 'shell',
      moves: [
        { v: [0, 0, side * 42], at: [a, mid] },
        // Both pairs park on the radial side (-X), which is screen-right from
        // the palm-side camera, clear of the chapter copy on the left. The back
        // pair goes further back so it does not stack on the first.
        side < 0
          ? { v: [-(168 + k * 10), k ? -30 : 16, -18], at: [mid - 0.02, b] }
          : { v: [-(150 + k * 10), k ? -40 : 30, 170], at: [mid - 0.02, b] },
      ],
    });
  });

  const cap = parts.get('robcap3V2');
  if (cap) {
    const u = unit(cap, { up: [-90, 0, 0] });
    u.position.set(0, Y_END - 6, 0);
    add(u, {
      sub: 'shell', id: 'robcap3V2', label: 'Forearm end cap', info: 'shell',
      moves: [{ v: [0, -78, 0], at: T.cap }],
    });
  }

  /* ---- wrist housing ---- */
  const housing = buildWristHousing();
  housing.name = 'wrist.housing';
  housing.position.set(0, Y_WRIST_TOP, 0);
  add(housing, {
    sub: 'wrist', id: 'wrist.housing', label: 'Wrist rotation housing', info: 'wristrot',
    mass: 46,
  });

  /* ---- servo bed ---- */
  const plateDefs = [
    ['bed.plate.top', Y_PLATE_TOP, 90, false, 'Servo bed, top plate', 14],
    ['bed.plate.mid', Y_PLATE_MID, 92, true, 'Servo bed, middle plate', 0],
    ['bed.plate.bottom', Y_PLATE_BOT, 86, false, 'Servo bed, bottom plate', -14],
  ];
  const plateZ = SERVO_TOP_FACE_Z + MG996R.EAR_FROM_TOP + MG996R.EAR_T + 7;
  for (const [id, y, w, screw, label, dy] of plateDefs) {
    const pl = buildPlate(w, { centreScrew: screw });
    pl.name = id;
    pl.position.set(0, y, plateZ);
    add(pl, {
      sub: 'servo', id, label, info: 'servobed', mass: 9,
      moves: [{ v: [0, dy, -46], at: T.plates }],
    });
  }

  const servoZ = SERVO_TOP_FACE_Z + MG996R.H / 2;
  const spoolAt = new Map();
  SERVOS.forEach((s, i) => {
    const sv = buildServo();
    sv.name = `servo.${s.id}`;
    sv.position.set(s.x, s.y, servoZ);
    if (!s.shaftUp) sv.rotation.z = Math.PI;
    const sgn = s.shaftUp ? 1 : -1;
    const shaftY = s.y + sgn * (MG996R.L / 2 - MG996R.SHAFT_IN);
    spoolAt.set(s.id, new THREE.Vector3(s.x, shaftY, SERVO_TOP_FACE_Z - 2.6));

    // The lead leaves the end away from the shaft and runs down the inside of
    // the shell wall to the bottom of the forearm, where the supply comes in.
    const exitY = s.y - sgn * (MG996R.L / 2 + 0.6);
    const ex = s.x;
    const wall = s.x === 0 ? 6 : Math.sign(s.x) * 41;
    const world = s.shaftUp
      ? [[ex, exitY, 30], [ex + 1, exitY - 4, 33], [4, Y_TIER2, 38], [8, Y_PLATE_BOT - 8, 32], [10, Y_END + 4, 22]]
      : [[ex, exitY, 30], [ex, exitY + 3.5, 32], [(ex + wall) / 2, exitY + 2, 33],
        [wall, exitY - 10, 30], [wall * 1.04, Y_PLATE_BOT, 25], [wall * 0.8, Y_END + 4, 18]];
    // into the servo's own frame (a translation and, shaft-down, a half turn)
    const local = world.map(([x, y, z]) => [sgn * (x - s.x), sgn * (y - s.y), z - servoZ]);
    sv.add(servoLead(local, new THREE.Vector3(1, 0, 0)));

    const spread = s.x * 0.9;
    const servoMove = { v: [spread, s.y === Y_TIER1 ? 10 : -22, -66], at: T.servo(i) };
    add(sv, {
      sub: 'servo', id: sv.name, label: s.label, info: 'mg996r', mass: MG996R.MASS,
      moves: [servoMove],
    });

    const sp = buildSpool();
    sp.name = `spool.${s.id}`;
    sp.position.copy(spoolAt.get(s.id));
    // The feed slot ends up wherever the line was tied off.
    sp.rotation.z = [0.5, -2.2, 2.6, -0.9, 1.4][i];
    add(sp, {
      sub: 'servo', id: sp.name, label: `${s.label.replace(' servo', '')} spool`, info: 'spool', mass: 7,
      // Off the spline along the shaft axis first, then away with its servo.
      moves: [{ v: [0, 0, -40], at: T.spool(i) }, servoMove],
    });
  });

  /* ---- tendons: spool -> wrist -> palm -> finger base ---- */
  const fingerBase = new Map(DIGITS.map((d) => [d.id, new THREE.Vector3(d.x, d.y - 8, 0)]));
  fingerBase.set('thumb', THUMB_AT.clone().add(new THREE.Vector3(4, -4, 0)));
  // Where each finger's pair crosses the wrist, ordered like the fingers.
  const LANE = { thumb: -11, index: -6, middle: -1, ring: 4, pinky: 9 };
  const tendons = new THREE.Group();
  tendons.name = 'tendons';
  for (const s of SERVOS) {
    const c = spoolAt.get(s.id);
    const gz = c.z - SPOOL.DEPTH / 2;
    const rr = SPOOL.GROOVE + 0.55;
    const front = s.y === Y_TIER1 ? -16.5 : -18.5;   // clear of the horns below
    const lane = LANE[s.id];
    const fb = fingerBase.get(s.id);
    for (const side of [-1, 1]) {
      const flexor = side < 0;
      const x0 = c.x + side * rr;
      const zWrist = flexor ? -14 : 6;
      const pts = [
        [x0, c.y - 3, gz],
        [x0, c.y + 4, gz - 2],
        [x0 * 0.92, c.y + 16, front],
        [x0 * 0.62 + lane * 0.3, -200, front + 1],
        [lane * 0.9 + side * 1.5, Y_WRIST_BOT - 2, flexor ? -12 : 2],
        [lane * 0.8 + side * 1.2, Y_WRIST_TOP - 2, zWrist],
        [lane * 0.8 + side * 1.2, -55, flexor ? -17 : 9],
        [fb.x * 0.6 + side, -30, flexor ? -9 : 4],
        [fb.x, fb.y, flexor ? -6 : 4],
      ];
      tendons.add(lineTube(pts, 0.55, MAT.line, 140));
    }
  }
  add(tendons, {
    sub: 'tendon', id: 'tendons', label: 'Tendons (10 braided lines)', info: 'tendon',
    mass: 1, fade: T.tendonFade,
  });

  /* ---- electronics, on the back wall above the servo bed ---- */
  const ELECTRONICS = [
    { id: 'pcb.afe', label: 'Analog front-end board', model: 'pcb', mm: [80, 3, 60], pos: [0, -182, 16], info: 'pcb', mass: 24,
      moves: [{ v: [0, 34, -128], at: T.pcb }] },
    { id: 'mcu.esp32', label: 'ESP32-S3 controller', model: 'devboard', mm: [63, 7, 25], pos: [0, -184, 9.5], info: 'esp32', mass: 10,
      moves: [{ v: [0, 34, -128], at: T.pcb }, { v: [0, 16, -40], at: T.esp }] },
  ];
  for (const e of ELECTRONICS) {
    const m = buildComponent(e.model);
    const bb = new THREE.Box3().setFromObject(m);
    const sz = bb.getSize(new THREE.Vector3());
    m.scale.multiply(new THREE.Vector3(e.mm[0] / sz.x, e.mm[1] / sz.y, e.mm[2] / sz.z));
    m.traverse((o) => { if (o.isMesh) o.userData.keepMat = true; });
    const holder = new THREE.Group();
    holder.name = e.id;
    // Component side toward the palm: the board's +Y onto -Z.
    holder.rotation.x = -Math.PI / 2;
    holder.add(m);
    holder.position.set(...e.pos);
    add(holder, { sub: 'electronics', id: e.id, label: e.label, info: e.info, mass: e.mass, moves: e.moves });
  }

  const sup = parts.get('ardiuinosupport');
  if (sup) {
    const u = unit(sup, { up: [0, 0, 90] });
    u.position.set(0, -182, 22.5);
    add(u, {
      sub: 'hardware', id: 'ardiuinosupport', label: 'Controller bracket', info: 'bracket',
      moves: [{ v: [0, 34, -86], at: T.bracket }],
    });
  }

  /* ---- wrist ---- */
  const wl = parts.get('WristlargeV4');
  if (wl) {
    const u = unit(wl, { up: [0, 0, 0] });
    u.position.set(0, -4, 0);
    add(u, { sub: 'wrist', id: 'WristlargeV4', label: 'Wrist plate, large', info: 'wrist', moves: [HAND_LIFT] });
  }
  const ws = parts.get('WristsmallV4');
  if (ws) {
    const u = unit(ws, { up: [0, 0, 0] });
    u.position.set(0, -24, 0);
    add(u, {
      sub: 'wrist', id: 'WristsmallV4', label: 'Wrist hinge blocks', info: 'wrist',
      moves: [HAND_LIFT, { v: [0, -30, 0], at: T.wrist }],
    });
  }

  /* ---- palm: base plate (palm side) and top cover (back) ---- */
  const base = parts.get('topsurface6');
  if (base) {
    const u = unit(base, { up: [0, 0, 0] });
    u.position.set(0, 6, -10);
    add(u, {
      sub: 'palm', id: 'topsurface6', label: 'Palm plate', info: 'palm',
      moves: [HAND_LIFT, { v: [0, 0, -66], at: T.palm }],
    });
  }
  const cover = parts.get('topsurfaceUP6');
  if (cover) {
    const u = unit(cover, { up: [-90, 0, 0] });
    u.position.set(0, 6, 12);
    add(u, {
      sub: 'palm', id: 'topsurfaceUP6', label: 'Back-of-hand cover', info: 'palm',
      moves: [HAND_LIFT, { v: [0, 0, 70], at: T.palm }],
    });
  }

  /* ---- four long digits ---- */
  // The proximal covers, longest to shortest, go to the digits in the same
  // order -- middle, index, ring, little.
  const coverPart = parts.get('coverfinger1');
  const proxCovers = coverPart
    ? coverPart.islands.filter((c) => Math.max(...c.size) < 45).sort(byLen2)
    : [];
  const COVER_ORDER = ['middle', 'index', 'ring', 'pinky'];

  const built = DIGITS.map((d) => {
    const p = parts.get(d.part);
    if (!p) return null;
    const cv = proxCovers[COVER_ORDER.indexOf(d.id)] ?? null;
    return { d, f: buildFinger(p, d.id, { cover: cv }) };
  }).filter(Boolean);

  const refLen = built.find((b) => b.d.id === 'middle')?.f.userData.length
    ?? built[0]?.f.userData.length ?? 1;

  const _ax = new THREE.Vector3();
  built.forEach(({ d, f }, i) => {
    // The printed digit has its tendon channel on one face and its cover on the
    // other. Turned 180 degrees about its own axis, the channel and the line run
    // up the palm and the cover sits on the back -- which is how every photo of
    // the built hand has them.
    f.rotation.y = Math.PI;
    const holder = new THREE.Group();
    holder.name = d.part;
    holder.add(f);
    setEuler(holder, [0, d.yaw, d.tilt]);
    holder.position.set(d.x, d.y, d.z);
    holder.scale.set(1, (refLen * DIGIT_RATIO[d.id] * DIGIT_GAIN) / f.userData.length, 1);
    // A finger pulls straight off its knuckle, along its own axis.
    _ax.set(0, 1, 0).applyEuler(holder.rotation).multiplyScalar(54);
    add(holder, {
      sub: 'finger', id: d.part,
      label: `${d.id[0].toUpperCase()}${d.id.slice(1)} finger`,
      info: 'digit',
      moves: [HAND_LIFT, { v: [_ax.x + (d.x + 2) * 0.35, _ax.y, _ax.z], at: T.finger(i) }],
    });
    if (f.userData.cover) {
      extra.push({ obj: f.userData.cover, moves: [{ v: [0, 0, -24], at: T.cover(i) }], mass: 3 });
    }
  });

  /* ---- thumb: offset, rotated out of the palm plane ---- */
  const th = parts.get('thumb5');
  if (th) {
    const f = buildFinger(th, 'thumb', { tipUp: false, axial: AXIAL_THUMB });
    f.rotation.y = Math.PI;
    const holder = new THREE.Group();
    holder.name = 'thumb5';
    holder.add(f);
    // Opposition is the whole point of a thumb. It sits low on the radial side,
    // aims up and out at about 45 degrees, and comes forward of the palm by
    // about 20 -- toward the palm side, where it can meet the fingers.
    setEuler(holder, [-15, -16, 45]);
    holder.position.copy(THUMB_AT);
    // Longer than the fingers' own proportion: in the photos the thumb reaches
    // most of the way up the index's first segment.
    holder.scale.set(THUMB_SCALE, THUMB_SCALE * 1.5, THUMB_SCALE);
    _ax.set(0, 1, 0).applyEuler(holder.rotation).multiplyScalar(54);
    add(holder, {
      sub: 'finger', id: 'thumb5', label: 'Thumb', info: 'digit',
      moves: [HAND_LIFT, { v: [_ax.x - 10, _ax.y, _ax.z], at: T.finger(4) }],
    });
  }

  /* ---- the long cover from the finger-cover plate: inside the palm ---- */
  const coverSet = parts.get('coverfinger1');
  if (coverSet) {
    const wristCover = coverSet.islands.find((c) => Math.max(...c.size) >= 45);
    if (wristCover) {
      wristCover.mesh.position.set(0, 0, 0);
      setEuler(wristCover.mesh, alignLongestToY(wristCover.size));
      const h = new THREE.Group();
      h.name = 'cover.wrist';
      h.add(wristCover.mesh);
      h.position.set(0, -36, 2);
      add(h, {
        sub: 'cover', id: 'cover.wrist', label: 'Palm channel cover', info: 'cover',
        moves: [HAND_LIFT, { v: [0, -14, 48], at: T.wrist }],
      });
    }
  }

  /* ---- pins at the wrist hinge ---- */
  // Printed pins and spacers. The long ones are the wrist hinge pins, which
  // run across the joint and stand out either side of it in the photos; they
  // back out along their own axis.
  const bolts = parts.get('Bolt_entretoise7');
  if (bolts) {
    const u = unit(bolts, { up: [0, 90, 0] });
    u.position.set(0, -50, 2);
    // Trimmed to the width of the hinge they cross.
    u.scale.x = 0.84;
    add(u, {
      sub: 'hardware', id: 'Bolt_entretoise7', label: 'Hinge pins and spacers', info: 'bolts',
      moves: [HAND_LIFT, { v: [-74, -6, 0], at: T.pins }],
    });
  }

  // Masses for the printed parts, from their solid volume.
  root.updateMatrixWorld(true);
  for (const it of items) {
    if (it.userData.mass == null) {
      const v = meshVolume(it);
      it.userData.mass = Math.max(1, v * PLA_DENSITY * FILL);
    }
  }

  root.userData.items = items;
  root.userData.extraBodies = extra;
  return root;
}

// Dev-only handle used by tools/digit.html to inspect one digit in isolation.
export const __debugFinger = buildFinger;
