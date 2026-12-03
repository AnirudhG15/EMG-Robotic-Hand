import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadHandPack } from './handpack.js';
import { buildHandAssembly } from './assembly.js';
import { createExplodeSim } from './physics.js';

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The teardown's shot list: [scroll progress, yaw offset, pitch offset, lift
// offset (mm), distance multiplier], relative to the resting hero view. Yaw
// pi turns the camera to the palm side, where the forearm is open.
const SHOTS = [
  [0.00, 0.00, 0.00, 0, 1.00],
  [0.08, 0.50, 0.04, -70, 1.04],
  [0.27, 3.28, 0.10, -252, 1.12],
  [0.36, 3.34, 0.12, -254, 1.16],
  [0.50, 3.46, 0.16, -236, 1.42],
  [0.60, 3.54, 0.18, -190, 1.58],
  [0.76, 3.62, 0.20, -104, 1.84],
  [0.92, 3.68, 0.22, -52, 2.04],
  [1.00, 3.70, 0.22, -48, 2.08],
];

// Every animated value is a target the frame loop eases toward with a
// time-based exponential, so input never steps the model — it glides. One
// helper keeps the response identical everywhere.
const ease = (cur, target, dt, speed) =>
  cur + (target - cur) * (1 - Math.exp(-dt * speed));

export function createExplorer(canvas, { onHover, onSelect, onReady, onError } = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Khronos PBR Neutral rather than ACES: ACES pushes saturated blues toward
  // violet, and the whole model is saturated blue. Neutral keeps the filament's
  // hue as photographed and only rolls off the highlights.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 1, 6000);

  // Image-based lighting does most of the realism: printed PLA reads by what it
  // reflects, and direct lights alone leave it flat.
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();

  // Backdrop.
  //
  // This has to be geometry, not CSS. The canvas is created with alpha, but the
  // effect composer writes an opaque alpha into the final buffer, so anything
  // painted behind the canvas is invisible no matter what the stylesheet says.
  // A back-faced sphere carrying the gradient gets rendered with the scene
  // instead, which also means it sits behind the model correctly and turns with
  // the orbit like a real cyclorama.
  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(4200, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        // A photographer's sweep: bright behind and above the subject, cooling
        // and darkening toward the floor so a white model still has an edge.
        uTop:    { value: new THREE.Color(0xc9d6ec) },
        uHorizon:{ value: new THREE.Color(0xe6ecf8) },
        uFloor:  { value: new THREE.Color(0x8b9cba) },
        uPool:   { value: new THREE.Color(0xffffff) },
        // The page behind the hero carries drifting pools of accent light. The
        // hero cannot show that layer -- this canvas is opaque and sits over it
        // -- so the sweep renders its own, in the same hues, and the two read as
        // one continuous room.
        uTime:   { value: 0 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uTop, uHorizon, uFloor, uPool;
        uniform float uTime;

        // One drifting pool: a soft falloff around a direction that wanders.
        // The visible backdrop is the far hemisphere from the camera, so a pool
        // aimed at +Z -- toward the viewer -- lands entirely behind the lens and
        // never shows. These aim away.
        vec3 pool(vec3 base, vec3 d, vec3 c, float ph, float amt) {
          vec3 dir = normalize(vec3(
            0.80 * sin(uTime * 0.13 + ph),
            0.25 + 0.40 * sin(uTime * 0.09 + ph * 1.7),
            -0.72));
          float f = pow(max(0.0, dot(d, dir)), 1.15);
          return mix(base, c, f * amt);
        }

        void main() {
          float h = vDir.y;
          // Two-stop vertical ramp: a lit wall above the horizon falling to a
          // dark floor below it, the way a seamless backdrop actually reads.
          vec3 c = mix(uFloor, uHorizon, smoothstep(-0.40, 0.10, h));
          c = mix(c, uTop, smoothstep(0.05, 0.72, h));
          // Soft pool of light behind the subject, up and slightly camera-left.
          c += uPool * pow(max(0.0, dot(vDir, normalize(vec3(0.18, 0.30, -0.94)))), 5.0) * 0.16;
          // Same four hues as the page's field, at the same restraint.
          c = pool(c, vDir, vec3(0.169, 0.169, 0.961), 0.0, 0.10);
          c = pool(c, vDir, vec3(0.000, 0.760, 1.000), 2.1, 0.10);
          c = pool(c, vDir, vec3(1.000, 0.176, 0.608), 4.2, 0.07);
          c = pool(c, vDir, vec3(0.486, 0.227, 0.929), 5.6, 0.09);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  backdrop.renderOrder = -1;
  backdrop.frustumCulled = false;
  scene.add(backdrop);

  scene.add(new THREE.AmbientLight(0xffffff, 0.05));
  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x8c98b0, 0.16));

  // The rig turns with the camera. The scroll teardown swings the view round to
  // the palm side, where the open forearm is, and a fixed key light would leave
  // that whole side in silhouette. Lights authored relative to the lens keep the
  // product-shot lighting -- key high and to one side, cool fill, blue rim --
  // whichever way the arm is facing.
  const key = new THREE.DirectionalLight(0xfffdf8, 1.6);
  key.position.set(260, 420, 340);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 80;
  key.shadow.camera.far = 1400;
  const S = 430;
  Object.assign(key.shadow.camera, { left: -S, right: S, top: S, bottom: -S });
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 1.2;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0x9fb6e8, 0.30);
  fill.position.set(-380, 90, 180);
  scene.add(fill);

  // On a bright ground a white model loses its edge, so the rim is the light
  // doing the most work here -- it is what draws the silhouette.
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.0);
  rim.position.set(-120, 200, -420);
  scene.add(rim);
  const RIG = [[key, 260, 420, 340], [fill, -380, 90, 180], [rim, -120, 200, -420]];
  function aimRig(yaw) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [l, x, y, z] of RIG) l.position.set(x * c + z * s, y, -x * s + z * c);
  }

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    new THREE.ShadowMaterial({ opacity: 0.30, color: 0x1d2942 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -430;
  floor.receiveShadow = true;
  scene.add(floor);

  /* ------------------------------------------------------------ composer */

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  // Ambient occlusion is what stops this reading as CG. Without it the gaps
  // between fingers, the inside of the shell and every joint crevice stay
  // uniformly lit and printed plastic has no depth. Radius is in scene units,
  // so it is set in millimetres like everything else.
  const gtao = new GTAOPass(scene, camera, 1, 1);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 1.25;
  gtao.updateGtaoMaterial({
    radius: 14, distanceExponent: 1.4, thickness: 12,
    scale: 1.05, samples: 16, screenSpaceRadius: false,
  });
  composer.addPass(gtao);
  // Threshold above 1.0 so only emissive highlights bloom; printed PLA lit by
  // the key light must not.
  // Bloom is a dark-scene device: on a bright ground it only washes the
  // highlights out. Kept at a trace so selection glow still reads.
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.14, 0.5, 1.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* --------------------------------------------------------------- state */

  const state = {
    yaw: -0.9, targetYaw: -0.35,
    pitch: 0.12, targetPitch: 0.06,
    dist: 1220, targetDist: 680,
    lift: -140, targetLift: 34,
    explode: 0, targetExplode: 0,
    // Scroll-driven camera offset, layered on top of whatever the viewer has
    // dragged to. Kept separate so a drag mid-teardown is not fought over.
    poseYaw: 0, posePitch: 0, poseLift: 0, poseDist: 1,
    // Viewer zoom and pan, on top of everything else: pinch, Ctrl/Cmd+wheel or
    // the +/- buttons. Pan follows zoom toward the cursor, and a selection pans
    // to the part, so anything in the exploded view can be brought up close.
    zoom: 1, targetZoom: 1,
    pan: new THREE.Vector3(), targetPan: new THREE.Vector3(),
    slide: -0.12,
    xray: 0, targetXray: 0,
    autoSpin: true,
  };
  // Remembers whether the viewer asked for x-ray, so auto-opening the shell to
  // reveal an enclosed part can be undone without overriding their choice.
  let userXray = false;
  // The view the hero rests on, and whether scrolling has paused the spin.
  const REST_YAW = -0.35;
  let spinPaused = false;
  let dragged = false;
  const NEUTRAL_POSE = { yaw: 0, pitch: 0, lift: 0, dist: 1 };
  const scrollPose = { ...NEUTRAL_POSE };

  let hand = null;
  let sim = null;
  let items = [];
  let hovered = null;
  let selected = null;
  let lastT = 0;
  let ready = false;

  // Blue silk PLA, as the arm is actually printed.
  //
  // Silk filament is ordinary PLA with a pearlescent additive: the colour is a
  // saturated royal blue, but the surface carries a bright, slightly metallic
  // sheen that follows the layer lines. A clearcoat over a mid-roughness base
  // is the cheapest model of that -- the base gives the colour and its soft
  // falloff, the coat gives the glossy streak the photographs are full of.
  const BASE = {
    // Sampled off the build photos: mid-tone #1458C8, highlights to #60A4FF.
    color: 0x1f5ad8, roughness: 0.33, metalness: 0.34,
    clearcoat: 0.3, clearcoatRoughness: 0.2,
    // The pearl additive glows at grazing angles; sheen is the cheap model.
    sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x6aa8ff),
  };
  const BASE_COLOR = new THREE.Color(BASE.color);
  const LIFT = new THREE.Color(0xd9e6ff);

  loadHandPack(new THREE.MeshPhysicalMaterial(BASE)).then((parts) => {
    hand = buildHandAssembly(parts);
    scene.add(hand);
    items = hand.userData.items;

    sim = createExplodeSim({ reduced: REDUCED });
    for (const it of items) {
      sim.add(it, { moves: it.userData.moves, mass: it.userData.mass, fade: it.userData.fade });
    }
    for (const e of hand.userData.extraBodies) sim.add(e.obj, e);
    sim.snap(state.explode);

    // One material per item so hover, selection and x-ray can act on a single
    // part without touching the rest of the model.
    for (const it of items) {
      // transparent is fixed at creation: flipping it later needs a shader
      // recompile, which is why fading silently did nothing when it was toggled
      // per frame. depthWrite carries the cost instead — at full opacity these
      // still depth-sort like opaque geometry.
      const mat = new THREE.MeshPhysicalMaterial({ ...BASE, transparent: true });
      let printed = false;
      it.traverse((m) => {
        if (!m.isMesh) return;
        // Bought parts -- servo cases, horns, screws, line, boards -- keep the
        // materials they were built with.
        if (m.userData.keepMat) return;
        m.material = mat;
        printed = true;
        m.castShadow = it.userData.sub === 'shell' || it.userData.sub === 'palm';
        m.receiveShadow = false;
      });
      it.userData.mat = printed ? mat : null;
      // Items that fade out of the teardown (the tendons) get a private copy of
      // their material so nothing else that shares it fades with them.
      if (it.userData.fade) {
        const fm = new Map();
        it.traverse((m) => {
          if (!m.isMesh) return;
          if (!fm.has(m.material)) fm.set(m.material, m.material.clone());
          m.material = fm.get(m.material);
          m.material.transparent = true;
        });
        it.userData.fadeMats = [...fm.values()];
      }
    }
    ready = true;
    if (onReady) onReady(items.map((it) => ({
      id: it.userData.id,
      label: it.userData.label,
      sub: it.userData.sub,
      hue: it.userData.hue,
    })));
  }).catch((e) => {
    console.warn('handpack failed', e);
    if (onError) onError(e);
  });

  /* ------------------------------------------------------------ picking */

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointerInside = false;

  function pick(cx, cy) {
    if (!items.length) return null;
    const r = canvas.getBoundingClientRect();
    ndc.x = ((cx - r.left) / r.width) * 2 - 1;
    ndc.y = -((cy - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(items, true);
    if (!hits.length) return null;

    // Once the shells are see-through, clicking should reach what is visible
    // behind them, so skip a hit the viewer can no longer really see.
    const seeThrough = state.xray > 0.45;
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.sub) o = o.parent;
      if (!o) continue;
      if (seeThrough && o.userData.sub === 'shell') continue;
      return o;
    }
    // Nothing but shells under the cursor — take the nearest one anyway.
    let o = hits[0].object;
    while (o && !o.userData.sub) o = o.parent;
    return o || null;
  }

  /* ------------------------------------------------------- pointer input */

  let dragging = false;
  let lastX = 0, lastY = 0, moved = 0;
  const touches = new Map();
  let pinchDist = 0;

  const ZOOM_MIN = 0.26, ZOOM_MAX = 1.8;
  const _plane = new THREE.Plane();
  const _hitP = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const aim = new THREE.Vector3();      // the point the camera looked at last frame

  // Zoom by a factor, holding the point under (cx, cy) still on screen. Moving
  // the camera to zNew/zOld of its distance shrinks every on-screen offset from
  // the aim point by that ratio, so panning by (1 - zNew/zOld) of the cursor's
  // offset puts the point back under the cursor.
  function zoomAt(factor, cx, cy) {
    const zOld = state.targetZoom;
    const zNew = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zOld * factor));
    if (zNew === zOld) return;
    if (cx != null) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      camera.getWorldDirection(_dir);
      _plane.setFromNormalAndCoplanarPoint(_dir, aim);
      if (ray.ray.intersectPlane(_plane, _hitP)) {
        state.targetPan.addScaledVector(_hitP.sub(aim), 1 - zNew / zOld);
        state.targetPan.clampLength(0, 520);
      }
    }
    state.targetZoom = zNew;
  }

  // Plain wheel scrolls the page -- that is what takes the arm apart. A pinch
  // on a trackpad arrives as a wheel event with ctrlKey set, and Ctrl/Cmd+wheel
  // is the desktop convention, so those zoom instead.
  canvas.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    zoomAt(Math.exp(e.deltaY * 0.0025), e.clientX, e.clientY);
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        dragging = false;
        moved = 99;
        return;
      }
    }
    dragging = true; moved = 0;
    lastX = e.clientX; lastY = e.clientY;
    state.autoSpin = false;
    dragged = true;
    spinPaused = false;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    pointerInside = true;
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0 && dd > 0) zoomAt(pinchDist / dd, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinchDist = dd;
        return;
      }
    }
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      state.targetYaw -= dx * 0.006;
      state.targetPitch = Math.max(-0.5, Math.min(0.7, state.targetPitch + dy * 0.004));
      lastX = e.clientX; lastY = e.clientY;
      return;
    }
    const hit = pick(e.clientX, e.clientY);
    if (hit !== hovered) {
      hovered = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (onHover) onHover(hit ? hit.userData : null);
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinchDist = 0;
    dragging = false;
    if (moved < 6) {
      const hit = pick(e.clientX, e.clientY);
      select(hit);
    }
  });
  canvas.addEventListener('pointercancel', (e) => {
    touches.delete(e.pointerId);
    pinchDist = 0;
    dragging = false;
  });
  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
    if (hovered) { hovered = null; if (onHover) onHover(null); }
  });

  /* ---------------------------------------------------------- selection */

  const _box = new THREE.Box3();
  const _sph = new THREE.Sphere();

  function select(item) {
    selected = item || null;
    if (onSelect) onSelect(selected ? selected.userData : null);
    if (hovered) { hovered = null; if (onHover) onHover(null); }

    if (!selected) {
      state.targetLift = 34;
      state.targetDist = 680;
      state.targetPan.set(0, 0, 0);
      state.targetZoom = 1;
      state.targetXray = userXray ? 1 : 0;
      return;
    }
    state.autoSpin = false;

    // Electronics live inside the forearm. Selecting one and leaving the shell
    // opaque just puts the camera against a wall, so open it automatically.
    if (selected.userData.sub === 'electronics') state.targetXray = 1;
    else state.targetXray = userXray ? 1 : 0;

    // Frame by the part's own size. A fingertip and a forearm shell differ by
    // an order of magnitude, so a fixed distance crops one and loses the other.
    _box.setFromObject(selected);
    _box.getBoundingSphere(_sph);
    const fov = camera.fov * Math.PI / 180;
    const need = (_sph.radius * 2.6) / Math.tan(fov / 2);
    // Centre on the part in all three axes. Exploded, a part can be parked a
    // long way off the arm's axis, and framing only its height left it off the
    // side of the screen.
    state.targetLift = _sph.center.y;
    state.targetPan.set(_sph.center.x, 0, _sph.center.z);
    state.targetZoom = 1;
    state.targetDist = Math.max(260, Math.min(1000, need));
  }

  /* -------------------------------------------------------------- frame */

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    const dpr = renderer.getPixelRatio();
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      gtao.setSize(w, h);
      bloom.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  const target = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _tint = new THREE.Color();

  // Adaptive quality. GTAO and bloom are the two expensive passes; on a device
  // that cannot hold a smooth frame they are dropped in that order rather than
  // letting the whole scene stutter. Sampling starts after a warm-up so shader
  // compilation and the first upload do not count against it.
  let qualityFrames = 0;
  let slowFrames = 0;
  let tier = 2;
  function checkQuality(dt) {
    // Headless capture runs on software WebGL at a couple of frames a second,
    // so the adaptive tier drops instantly and every screenshot comes back with
    // no ambient occlusion -- which is most of what gives the printed parts
    // their form. This lets the capture scripts hold full quality.
    if (typeof window !== 'undefined' && window.__forceQuality) return;
    if (tier === 0) return;
    qualityFrames++;
    if (qualityFrames < 40) return;      // warm-up
    if (dt > 34) slowFrames++;
    if (qualityFrames < 130) return;     // ~2s sample
    if (slowFrames > 45) {
      tier--;
      if (tier === 1) gtao.enabled = false;
      else if (tier === 0) bloom.enabled = false;
    }
    qualityFrames = 40;
    slowFrames = 0;
  }

  function frame(t) {
    resize();
    const dt = Math.min(60, lastT ? t - lastT : 16.7);
    lastT = t;
    if (ready) checkQuality(dt);
    if (!REDUCED) backdrop.material.uniforms.uTime.value += dt * 0.001;

    // Scrolling hands the camera to the teardown. Auto-spin stops, and the base
    // yaw settles on the nearest turn of the resting angle, so the choreography
    // below always starts from the same view however long the hero was spinning.
    const scrolled = state.targetExplode > 0.015;
    if (scrolled && state.autoSpin && !dragged) {
      const TAU = Math.PI * 2;
      state.targetYaw = REST_YAW + Math.round((state.targetYaw - REST_YAW) / TAU) * TAU;
      state.autoSpin = false;
      spinPaused = true;
    } else if (!scrolled && spinPaused) {
      state.autoSpin = true;
      spinPaused = false;
    }
    if (state.autoSpin && !REDUCED && !selected) state.targetYaw += dt * 0.00022;

    const k = REDUCED ? 60 : 0.0062;
    state.yaw = ease(state.yaw, state.targetYaw, dt, k);
    state.pitch = ease(state.pitch, state.targetPitch, dt, k);
    state.dist = ease(state.dist, state.targetDist, dt, k * 0.8);
    state.lift = ease(state.lift, state.targetLift, dt, k * 0.8);
    // The scroll value goes to the springs almost directly: the physics is the
    // smoothing now, and a second easing on top would only add lag.
    state.explode = ease(state.explode, state.targetExplode, dt, REDUCED ? 60 : 0.03);
    // A selected part takes the framing; the scroll pose stands down meanwhile.
    // Selected, the part takes the framing -- but the viewing angle stays where
    // the teardown has it, so the camera does not swing away mid-explode.
    const pose = selected ? { ...NEUTRAL_POSE, yaw: scrollPose.yaw, pitch: scrollPose.pitch } : scrollPose;
    const kp = REDUCED ? 60 : 0.0042;
    state.poseYaw = ease(state.poseYaw, pose.yaw, dt, kp);
    state.posePitch = ease(state.posePitch, pose.pitch, dt, kp);
    state.poseLift = ease(state.poseLift, pose.lift, dt, kp);
    state.poseDist = ease(state.poseDist, pose.dist, dt, kp);
    state.xray = ease(state.xray, state.targetXray, dt, 0.009);
    state.zoom = ease(state.zoom, state.targetZoom, dt, REDUCED ? 60 : 0.012);
    state.pan.lerp(state.targetPan, REDUCED ? 1 : 1 - Math.exp(-dt * 0.008));
    // The model sits right of centre to clear the headline, and left of centre
    // once a part is selected, to clear the detail panel on the right.
    state.slide = ease(state.slide, selected ? 0.14 : -0.12, dt, REDUCED ? 60 : 0.006);

    if (hand) {
      sim.step(state.explode, dt);

      for (const it of items) {
        if (it.userData.fadeMats) {
          const o = it.userData.body ? it.userData.body.opacity : 1;
          for (const fm of it.userData.fadeMats) fm.opacity = o;
          it.visible = o > 0.01;
        }
        const m = it.userData.mat;
        if (!m) continue;
        const isShell = it.userData.sub === 'shell';
        const dim = selected && selected !== it ? 0.5 : 1;
        // X-ray thins the shells to an outline; the teardown itself no longer
        // needs to, because the shells physically come off.
        const targetOp = isShell ? (1 - state.xray * 0.66) * dim : dim;
        m.opacity = targetOp;
        m.depthWrite = targetOp > 0.9;

        // Hover and selection light the part up: the albedo lifts toward a pale
        // tint of its subsystem colour and picks up a trace of glow. On a blue
        // print a plain hue tint would vanish into the blue; brightening reads.
        const kk = it === hovered ? 0.34 : it === selected ? 0.6 : 0;
        if (kk === 0) {
          if (m.userData.tinted) { m.color.copy(BASE_COLOR); m.userData.tinted = false; }
          m.emissiveIntensity = 0;
        } else {
          _tint.setHex(it.userData.hue).lerp(LIFT, 0.55);
          m.color.copy(BASE_COLOR).lerp(_tint, kk * 0.75);
          m.emissive.setHex(it.userData.hue);
          m.emissiveIntensity = kk * 0.22;
          m.userData.tinted = true;
        }
      }
    }

    // A portrait viewport is much narrower than the model is tall, so it needs
    // considerably more distance or the arm fills the screen and lands on the
    // headline.
    const portrait = canvas.clientHeight > canvas.clientWidth * 1.15;
    const d = state.dist * state.poseDist * state.zoom * (portrait ? 1.5 : 1);
    const yaw = state.yaw + state.poseYaw;
    const pitch = Math.max(-0.5, Math.min(0.7, state.pitch + state.posePitch));
    const cp = Math.cos(pitch);
    const lift = state.lift + state.poseLift;
    camera.position.set(
      Math.sin(yaw) * d * cp,
      lift + Math.sin(pitch) * d + 60,
      Math.cos(yaw) * d * cp,
    );
    camera.position.add(state.pan);
    aimRig(yaw);

    // On a portrait viewport the copy owns the top of the screen and the detail
    // panel is a bottom sheet, so the model is aimed low to sit between them.
    const visH = 2 * d * Math.tan((camera.fov * Math.PI / 180) / 2);
    // Once the teardown starts the chapter copy moves to the bottom instead, so
    // the aim swings the other way and the model rides above it.
    const lead = Math.min(1, state.explode / 0.1);
    target.set(0, lift + (portrait ? visH * (0.20 - 0.36 * lead) : 0), 0).add(state.pan);

    // On a wide viewport the headline owns the left third, so the model is
    // pushed right of centre. Sliding the camera sideways rather than turning it
    // keeps the model square to the lens -- swinging the aim would skew it.
    if (!portrait) {
      const visW = visH * (canvas.clientWidth / canvas.clientHeight);
      _right.set(camera.matrixWorld.elements[0], 0, camera.matrixWorld.elements[2]).normalize();
      _right.multiplyScalar(visW * state.slide);
      camera.position.add(_right);
      target.add(_right);
    }
    camera.lookAt(target);
    aim.copy(target);

    composer.render();
  }

  const byId = (id) => items.find((it) => it.userData.id === id) || null;

  return {
    state, frame, resize, select,
    // Dev probe: which passes actually survived the adaptive quality check.
    get quality() { return { tier, gtao: gtao.enabled, bloom: bloom.enabled }; },
    get ready() { return ready; },
    selectById: (id) => select(byId(id)),
    hoverById: (id) => {
      const it = id ? byId(id) : null;
      if (it === hovered) return;
      hovered = it;
      if (onHover) onHover(it ? it.userData : null);
    },
    setExplode: (v) => { state.targetExplode = v; },
    // Dev probe: jump straight to the settled pose for the current target.
    settle: () => {
      state.explode = state.targetExplode;
      if (sim) sim.snap(state.explode);
      const pose = selected ? NEUTRAL_POSE : scrollPose;
      state.poseYaw = pose.yaw; state.posePitch = pose.pitch;
      state.poseLift = pose.lift; state.poseDist = pose.dist;
      state.yaw = state.targetYaw; state.pitch = state.targetPitch;
      state.dist = state.targetDist; state.lift = state.targetLift;
      state.zoom = state.targetZoom; state.pan.copy(state.targetPan);
    },
    // Camera choreography for the scroll teardown. A shot list keyed to scroll
    // progress: the arm turns to show its open palm side as the first shells
    // come off -- the view in the build photos -- then the camera pulls back and
    // rises as the servo bed, the palm and finally the digits come apart. The
    // frame loop eases toward each target, so the camera never steps.
    setScrollPose: (p) => {
      let i = 0;
      while (i < SHOTS.length - 2 && p > SHOTS[i + 1][0]) i++;
      const [p0, ...a] = SHOTS[i];
      const [p1, ...b] = SHOTS[i + 1];
      let t = Math.max(0, Math.min(1, (p - p0) / (p1 - p0)));
      t = t * t * (3 - 2 * t);
      scrollPose.yaw = a[0] + (b[0] - a[0]) * t;
      scrollPose.pitch = a[1] + (b[1] - a[1]) * t;
      scrollPose.lift = a[2] + (b[2] - a[2]) * t;
      scrollPose.dist = a[3] + (b[3] - a[3]) * t;
    },
    setXray: (v) => { userXray = v > 0.5; state.targetXray = v; },
    // Button zoom, about the middle of the view.
    zoomBy: (f) => zoomAt(f),
    // Back to the hero view by the short way round. Auto-spin keeps adding to
    // the yaw, so after a minute on the page the resting angle is several turns
    // behind; easing straight to it would unwind every one of them. Aim instead
    // for the copy of the resting angle nearest to where the camera is now.
    resetView: () => {
      select(null);
      const TAU = Math.PI * 2;
      state.targetYaw = REST_YAW + Math.round((state.yaw - REST_YAW) / TAU) * TAU;
      state.targetPitch = 0.06;
      state.targetDist = 680;
      state.targetLift = 34;
      state.targetZoom = 1;
      state.targetPan.set(0, 0, 0);
      dragged = false;
      state.autoSpin = state.targetExplode < 0.015;
      spinPaused = !state.autoSpin;
    },
    get items() { return items; },
  };
}

export { REDUCED };
