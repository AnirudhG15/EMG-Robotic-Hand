// Components tab: one capture per listed part id, plus the As built section.
import { chromium } from 'playwright';
const ids = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await p.goto('http://localhost:5199/', { waitUntil: 'load' });
await p.waitForTimeout(2500);
await p.evaluate(() => document.querySelector('.asbuilt').scrollIntoView({ block: 'start' }));
await p.waitForTimeout(2500);
await p.screenshot({ path: '/tmp/shots5/asbuilt.png' });
await p.click('#tab-parts');
await p.evaluate(() => document.querySelector('#panel-parts').scrollIntoView({ block: 'start' }));
for (const id of ids) {
  await p.click(`.part-btn[data-id="${id}"]`);
  await p.waitForTimeout(1200);
  const el = await p.$('.parts-layout');
  await el.screenshot({ path: `/tmp/shots5/part-${id}.png` });
}
await b.close(); console.log('ok');
