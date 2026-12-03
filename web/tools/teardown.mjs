// The scroll teardown at fixed points, with the real scroll camera, settled.
// Usage: node tools/teardown.mjs [outdir] p1 p2 ...
import { chromium } from 'playwright';
const out = process.argv[2] || '/tmp/shots5';
const ps = process.argv.slice(3).map(Number);
const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
for (const pv of ps) {
  const p = await b.newPage({ viewport: { width: Number(process.env.W || 1440), height: Number(process.env.H || 900) }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.addInitScript(() => { window.__forceQuality = true; });
  await p.goto('http://localhost:5199/', { waitUntil: 'load' });
  await p.waitForFunction(() => window.__explorer && window.__explorer.ready, null, { timeout: 60000 });
  // Scroll the page for real so the chapter copy and headline state match.
  await p.evaluate((pv) => {
    const tr = document.querySelector('#build');
    const top = tr.getBoundingClientRect().top + scrollY;
    const len = tr.offsetHeight - innerHeight;
    (window.__lenis ? window.__lenis.scrollTo(top + len * pv, { immediate: true }) : scrollTo(0, top + len * pv));
  }, pv);
  await p.waitForTimeout(2500);
  await p.evaluate((pv) => {
    const e = window.__explorer;
    e.setExplode(pv); e.setScrollPose(pv); e.settle();
  }, pv);
  await p.waitForTimeout(Number(process.env.WAIT || 6000));
  await p.screenshot({ path: `${out}/td-${pv}.png`, animations: 'disabled', timeout: 60000 });
  await p.close();
}
await b.close(); console.log('ok');
