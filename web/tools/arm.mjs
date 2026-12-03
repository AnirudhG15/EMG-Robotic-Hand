// Full-arm captures, assembled and exploded, for comparing against the build
// photos. Usage: node tools/arm.mjs [outdir] [explode]
import { chromium } from 'playwright';
const out = process.argv[2] || '/tmp/shots5';
const ex = Number(process.argv[3] ?? 0);
const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
const VIEWS = (process.env.VIEWS || 'dorsal,palmar,side,three').split(',');
const ALL = {
  dorsal: { targetYaw: 0, targetPitch: 0.0 },
  palmar: { targetYaw: Math.PI, targetPitch: 0.0 },
  side:   { targetYaw: -Math.PI / 2, targetPitch: 0.0 },
  three:  { targetYaw: Math.PI * 0.78, targetPitch: 0.18 },
  ulnar:  { targetYaw: Math.PI / 2, targetPitch: 0.0 },
  top:    { targetYaw: 0, targetPitch: 0.7 },
  dq:     { targetYaw: -0.6, targetPitch: 0.25 },
};
for (const name of VIEWS) {
  const p = await b.newPage({ viewport: { width: Number(process.env.W || 700), height: Number(process.env.H || 1000) }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.text()); });
  await p.addInitScript(() => { window.__forceQuality = true; });
  await p.goto(`http://localhost:5199/?lift=${process.env.LIFT ?? -150}&dist=${process.env.DIST ?? 1150}`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__explorer && window.__explorer.ready, null, { timeout: 60000 });
  await p.evaluate(([s, ex]) => {
    const e = window.__explorer;
    const L = Number(new URLSearchParams(location.search).get('lift') ?? -150);
    Object.assign(e.state, s, { targetDist: Number(new URLSearchParams(location.search).get('dist') ?? 1150), targetLift: L, autoSpin: false });
    e.setExplode(ex);
    e.settle();
    for (const sel of ['.stage-head', '.stage-controls', '.stage-stats', '.scroll-cue', '.nav', '.chapters', '.stage-glow'])
      document.querySelectorAll(sel).forEach((n) => (n.style.display = 'none'));
    // snap the eased values so a slow headless frame rate doesn't matter
    Object.assign(e.state, { yaw: s.targetYaw, pitch: s.targetPitch, dist: e.state.targetDist, lift: L, poseYaw: 0, posePitch: 0, poseLift: 0, poseDist: 1 });
    document.querySelector('.stage').style.setProperty('--stage-fade', '0');
    e.setScrollPose(0);
  }, [ALL[name], ex]);
  await p.waitForTimeout(Number(process.env.WAIT || 9000));
  await p.screenshot({ path: `${out}/${name}-${ex}.png`, animations: 'disabled', timeout: 60000 });
  await p.close();
}
await b.close(); console.log('ok');
