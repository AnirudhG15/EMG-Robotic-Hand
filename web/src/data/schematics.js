// Schematic drawings for the parts that do not have a photograph yet.
//
// These are not pictures of the parts. They are the parts as they appear on
// the circuit drawing -- the op-amp, the RC pair, the diode -- with the real
// component values and the cutoff each pair sets. Every value matches
// src/data/parts.js and hardware/pcb/bom.csv.
//
// Drawn on a 360 x 220 grid. Strokes use currentColor so the stylesheet sets
// the ink; accents use the --sch-hue custom property.

const W = 360;
const H = 220;

const P = (d, cls = '') => `<path d="${d}" class="${cls}"/>`;
const T = (x, y, s, cls = '', anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${s}</text>`;
const sub = (t) => `<tspan baseline-shift="sub" font-size="72%">${t}</tspan>`;
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3.2" class="dot"/>`;
const pin = (x, y) => `<circle cx="${x}" cy="${y}" r="3.6" class="pin"/>`;

// Resistor (zigzag) between two points on a horizontal or vertical line.
function R(x1, y1, x2, y2) {
  const horiz = y1 === y2;
  const len = horiz ? x2 - x1 : y2 - y1;
  const body = 34;
  const lead = (len - body) / 2;
  const n = 6;
  const amp = 7;
  let d = '';
  if (horiz) {
    d = `M${x1} ${y1}h${lead}`;
    for (let i = 0; i < n; i++) d += `l${body / n / 2} ${i % 2 ? amp : -amp}l${body / n / 2} ${i % 2 ? -amp : amp}`;
    d += `h${lead}`;
  } else {
    d = `M${x1} ${y1}v${lead}`;
    for (let i = 0; i < n; i++) d += `l${i % 2 ? amp : -amp} ${body / n / 2}l${i % 2 ? -amp : amp} ${body / n / 2}`;
    d += `v${lead}`;
  }
  return P(d, 'part');
}

// Capacitor: two plates across the line.
function C(x1, y1, x2, y2, polar = false) {
  const horiz = y1 === y2;
  const mid = horiz ? (x1 + x2) / 2 : (y1 + y2) / 2;
  const g = 6;
  if (horiz) {
    return P(`M${x1} ${y1}H${mid - g}M${mid - g} ${y1 - 14}v28M${mid + g} ${y1 - 14}v28M${mid + g} ${y1}H${x2}`, 'part')
      + (polar ? T(mid - 14, y1 - 16, '+', 'tiny') : '');
  }
  return P(`M${x1} ${y1}V${mid - g}M${x1 - 14} ${mid - g}h28M${x1 - 14} ${mid + g}h28M${x1} ${mid + g}V${y2}`, 'part')
    + (polar ? T(x1 - 20, mid - 8, '+', 'tiny') : '');
}

const GND = (x, y) => P(`M${x} ${y}v8M${x - 12} ${y + 8}h24M${x - 7} ${y + 13}h14M${x - 3} ${y + 18}h6`, 'wire');

// Op-amp triangle, apex to the right. Returns pin coordinates.
function opamp(x, y, s = 64, label = '') {
  const h = s * 0.9;
  const tri = P(`M${x} ${y - h / 2}L${x + s} ${y}L${x} ${y + h / 2}Z`, 'amp');
  const inv = { x, y: y - h * 0.25 };
  const non = { x, y: y + h * 0.25 };
  const signs = T(x + 10, inv.y + 5, '−', 'sign') + T(x + 10, non.y + 5, '+', 'sign');
  return {
    svg: tri + signs + (label ? T(x + s * 0.42, y + 4, label, 'tiny') : ''),
    inv, non, out: { x: x + s, y },
  };
}

const wire = (d) => P(d, 'wire');
const value = (x, y, name, val) => T(x, y, name, 'ref') + T(x, y + 15, val, 'val');

const sheet = (body, title) => `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}" class="sch">
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;

/* ----------------------------------------------------------------- parts */

function ina333() {
  const a = opamp(170, 110, 78);
  const top = (x) => 110 - 35.1 + ((x - 170) / 78) * 35.1;   // upper edge of the body
  return sheet(
    a.svg
    + wire(`M70 ${a.inv.y}H${a.inv.x}M70 ${a.non.y}H${a.non.x}`)
    + pin(70, a.inv.y) + pin(70, a.non.y)
    + T(58, a.inv.y + 4, 'IN−', 'lbl', 'end') + T(58, a.non.y + 4, 'IN+', 'lbl', 'end')
    + wire(`M180 ${top(180)}V46M226 ${top(226)}V46`) + R(180, 46, 226, 46)
    + T(203, 30, `R${sub('G')}  5.1 kΩ`, 'ref')
    + wire(`M${a.out.x} ${a.out.y}H316`) + pin(316, a.out.y) + T(316, a.out.y - 12, 'OUT', 'lbl')
    + wire(`M210 ${220 - top(210)}V168`) + T(210, 184, 'REF', 'lbl')
    + T(180, 210, `G = 1 + 100 kΩ / R${sub('G')} = 20.6`, 'eq'),
    'Instrumentation amplifier with gain resistor',
  );
}

function tl072() {
  // DIP-8 pinout, from the TL072 datasheet.
  const x = 130, y = 46, w = 100, h = 132;
  const left = ['OUT A', '−IN A', '+IN A', 'V−'];
  const right = ['V+', 'OUT B', '−IN B', '+IN B'];
  let s = P(`M${x} ${y}h${w / 2 - 12}a12 12 0 0 0 24 0h${w / 2 - 12}v${h}h${-w}Z`, 'amp');
  left.forEach((l, i) => {
    const py = y + 22 + i * 30;
    s += wire(`M${x - 26} ${py}H${x}`) + T(x - 32, py + 4, l, 'lbl', 'end') + T(x + 12, py + 4, String(i + 1), 'tiny', 'start');
  });
  right.forEach((l, i) => {
    const py = y + 22 + i * 30;
    s += wire(`M${x + w} ${py}H${x + w + 26}`) + T(x + w + 32, py + 4, l, 'lbl', 'start') + T(x + w - 12, py + 4, String(8 - i), 'tiny', 'end');
  });
  return sheet(s + T(180, 206, 'TL072 · DIP-8 · two op-amps per package', 'eq'), 'TL072 DIP-8 pinout');
}

function highpass() {
  const a = opamp(212, 92, 66);
  return sheet(
    wire(`M40 ${a.non.y}H70`) + pin(40, a.non.y) + T(40, a.non.y - 12, 'IN', 'lbl')
    + C(70, a.non.y, 150, a.non.y)
    + wire(`M150 ${a.non.y}H${a.non.x}`) + dot(170, a.non.y)
    + R(170, a.non.y, 170, 190) + GND(170, 190)
    + value(110, 76, 'C1', '100 nF') + value(130, 160, 'R2', '82 kΩ')
    + a.svg
    + wire(`M${a.inv.x} ${a.inv.y}H196V40H296V${a.out.y}M${a.out.x} ${a.out.y}H330`) + dot(296, a.out.y)
    + pin(330, a.out.y) + T(330, a.out.y - 12, 'OUT', 'lbl')
    + T(272, 176, `f${sub('c')} = 1 / 2πRC = 19.4 Hz`, 'eq'),
    'Active first-order high-pass filter',
  );
}

function gain() {
  const a = opamp(150, 96, 70);
  return sheet(
    wire(`M40 ${a.non.y}H${a.non.x}`) + pin(40, a.non.y) + T(40, a.non.y - 12, 'IN', 'lbl')
    + a.svg
    + wire(`M${a.out.x} ${a.out.y}H330`) + dot(262, a.out.y) + pin(330, a.out.y) + T(330, a.out.y - 12, 'OUT', 'lbl')
    + wire(`M${a.inv.x} ${a.inv.y}H124M124 ${a.inv.y}V40H160`) + R(160, 40, 262, 40) + wire(`M262 40V${a.out.y}`)
    + dot(124, a.inv.y)
    + wire(`M124 ${a.inv.y}V120`) + R(124, 120, 124, 176) + GND(124, 176)
    + T(211, 22, `R${sub('f')}  47 kΩ`, 'ref') + value(88, 146, 'R' + sub('in'), '1 kΩ')
    + T(262, 168, `G = 1 + R${sub('f')} / R${sub('in')} = 48`, 'eq'),
    'Non-inverting gain stage',
  );
}

function lowpass() {
  const a = opamp(212, 92, 66);
  return sheet(
    wire(`M40 ${a.non.y}H70`) + pin(40, a.non.y) + T(40, a.non.y - 12, 'IN', 'lbl')
    + R(70, a.non.y, 150, a.non.y)
    + wire(`M150 ${a.non.y}H${a.non.x}`) + dot(170, a.non.y)
    + C(170, a.non.y, 170, 186) + GND(170, 186)
    + value(110, 80, 'R6', '36 kΩ') + value(130, 150, 'C2', '10 nF')
    + a.svg
    + wire(`M${a.inv.x} ${a.inv.y}H196V40H296V${a.out.y}M${a.out.x} ${a.out.y}H330`) + dot(296, a.out.y)
    + pin(330, a.out.y) + T(330, a.out.y - 12, 'OUT', 'lbl')
    + T(272, 176, `f${sub('c')} = 1 / 2πRC = 442 Hz`, 'eq'),
    'Active first-order low-pass filter',
  );
}

const D = (x1, y, x2, flip = false) => {
  // diode on a horizontal line, anode left unless flipped
  const m = (x1 + x2) / 2;
  const a = flip ? 1 : -1;
  return P(`M${x1} ${y}H${m + a * 9}M${x2} ${y}H${m - a * 9}`, 'wire')
    + P(`M${m + a * 9} ${y - 10}L${m - a * 9} ${y}L${m + a * 9} ${y + 10}Z`, 'amp')
    + P(`M${m - a * 9} ${y - 11}v22`, 'part');
};

function rectifier() {
  const a = opamp(150, 120, 64);
  return sheet(
    wire(`M30 ${a.inv.y}H50`) + pin(30, a.inv.y) + T(30, a.inv.y - 12, 'IN', 'lbl')
    + R(50, a.inv.y, 120, a.inv.y) + T(85, a.inv.y + 26, 'R1', 'ref')
    + wire(`M120 ${a.inv.y}H${a.inv.x}`) + dot(130, a.inv.y)
    + wire(`M${a.non.x} ${a.non.y}H130V176`) + GND(130, 176)
    + a.svg
    + wire(`M130 ${a.inv.y}V60H164`) + D(164, 60, 226) + wire(`M226 60H240V${a.out.y}`)
    + T(195, 46, 'D1', 'ref') + dot(130, 60)
    + wire(`M${a.out.x} ${a.out.y}H240`) + dot(240, a.out.y)
    + D(240, a.out.y, 296) + T(268, a.out.y - 18, 'D2', 'ref')
    + wire(`M296 ${a.out.y}H334`) + pin(334, a.out.y) + T(334, a.out.y - 12, 'OUT', 'lbl') + dot(296, a.out.y)
    + wire(`M296 ${a.out.y}V28M130 28V60`) + R(130, 28, 296, 28)
    + T(213, 14, 'R2', 'ref')
    + T(180, 206, '2 × 1N4148 in the loop: no 0.7 V dead zone', 'eq'),
    'Precision rectifier with two diodes in the feedback loop',
  );
}

function envelope() {
  return sheet(
    wire(`M40 96H80`) + pin(40, 96) + T(40, 84, 'IN', 'lbl')
    + R(80, 96, 190, 96) + value(135, 72, 'R7', '10 kΩ')
    + wire(`M190 96H320`) + dot(230, 96) + pin(320, 96) + T(320, 84, 'TO ADC', 'lbl')
    + C(230, 96, 230, 168) + GND(230, 168) + value(274, 128, 'C3', '1 µF')
    + T(180, 206, `τ = RC = 10 ms · f${sub('c')} = 16 Hz`, 'eq'),
    'Passive RC envelope filter',
  );
}

function electrodes() {
  const pad = (x, y, l) => `<circle cx="${x}" cy="${y}" r="17" class="amp"/><circle cx="${x}" cy="${y}" r="6" class="part"/>${T(x, y + 36, l, 'lbl')}`;
  return sheet(
    P('M24 70C90 52 270 52 336 70M24 150C90 170 270 170 336 150', 'skin')
    + T(30, 46, 'FOREARM · FLEXOR GROUP', 'tiny', 'start')
    + pad(110, 110, 'IN+') + pad(180, 110, 'IN−') + pad(270, 110, 'REF')
    + T(180, 206, 'Ag/AgCl: a reversible ion–electron interface', 'eq'),
    'Electrode placement on the forearm',
  );
}

function drivenref() {
  const a = opamp(190, 110, 62, '−A');
  return sheet(
    wire(`M30 64H60`) + pin(30, 64) + T(30, 52, 'IN+', 'lbl')
    + wire(`M30 156H60`) + pin(30, 156) + T(30, 176, 'IN−', 'lbl')
    + R(60, 64, 130, 64) + R(60, 156, 130, 156)
    + wire(`M130 64H150V156H130M150 ${a.inv.y}H${a.inv.x}`) + dot(150, a.inv.y)
    + value(96, 34, 'R8', '10 kΩ') + value(96, 186, 'R9', '10 kΩ')
    + wire(`M${a.non.x} ${a.non.y}H172V170`) + T(172, 186, 'MID', 'tiny')
    + a.svg
    + R(a.out.x, a.out.y, 330, a.out.y) + value(292, a.out.y - 30, 'R10', '1 MΩ')
    + pin(330, a.out.y) + T(330, a.out.y + 24, 'REF', 'lbl')
    + T(180, 18, 'Average, invert, feed back', 'eq'),
    'Driven reference electrode circuit',
  );
}

function board() {
  const blocks = ['INA', 'HPF', '×48', 'LPF', 'RECT', 'ENV'];
  let s = '';
  blocks.forEach((b, i) => {
    const x = 10 + i * 54;
    s += `<rect x="${x}" y="84" width="42" height="44" rx="6" class="amp"/>` + T(x + 21, 110, b, 'tiny');
    if (i) s += wire(`M${x - 12} 106H${x}`);
  });
  s += wire('M322 106H340') + pin(344, 106) + T(344, 84, 'ADC', 'tiny');
  s += P('M14 66H340M14 146H340', 'gnd') + T(14, 58, 'ANALOG GROUND', 'tiny', 'start')
    + T(14, 166, 'SINGLE-POINT STAR TO DIGITAL', 'tiny', 'start');
  return sheet(s + T(180, 204, 'Six stages on one 80 × 60 mm two-layer board', 'eq'), 'Board block diagram');
}

function passives() {
  return sheet(
    wire('M30 50H330') + T(30, 40, 'V+', 'lbl', 'start')
    + `<rect x="200" y="96" width="74" height="54" rx="6" class="amp"/>` + T(237, 128, 'OP-AMP', 'tiny')
    + wire('M237 50V96M237 150V176') + GND(237, 176)
    + dot(170, 50) + C(170, 50, 170, 168) + GND(170, 168) + value(132, 104, '100 nF', '× 4')
    + dot(80, 50) + C(80, 50, 80, 168, true) + GND(80, 168) + value(34, 104, '10 µF', '× 2')
    + T(180, 206, 'Small caps at the pins, bulk caps at the rail', 'eq'),
    'Decoupling capacitors on the supply rail',
  );
}


function esp32() {
  // Pin use from firmware/emg_hand/emg_hand.ino: EMG envelope on A0, the five
  // servo signals on GPIO 4-8.
  const x = 120, y = 30, w = 120, h = 160;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" class="amp"/>`
    + `<rect x="${x + 16}" y="${y + 12}" width="${w - 32}" height="34" rx="4" class="part" fill="none"/>`
    + T(x + w / 2, y + 34, 'ESP32-S3', 'tiny');
  // left: analog in and supply
  s += wire(`M40 ${y + 72}H${x}`) + pin(40, y + 72) + T(40, y + 60, 'ENV IN', 'lbl') + T(x + 8, y + 76, 'A0', 'tiny', 'start');
  s += wire(`M76 ${y + 108}H${x}`) + T(70, y + 112, '3V3', 'lbl', 'end') + T(x + 8, y + 112, '3V3', 'tiny', 'start');
  s += wire(`M${x} ${y + 136}H96V${y + 140}`) + GND(96, y + 140) + T(x + 8, y + 140, 'GND', 'tiny', 'start');
  // right: five PWM lines
  ['IO4', 'IO5', 'IO6', 'IO7', 'IO8'].forEach((io, i) => {
    const py = y + 70 + i * 20;
    s += wire(`M${x + w} ${py}H300`) + pin(304, py) + T(x + w - 8, py + 4, io, 'tiny', 'end') + T(316, py + 4, `M${i + 1}`, 'ref', 'start');
  });
  return sheet(s + T(180, 212, '50 Hz PWM to five servos · one ADC channel in', 'eq'), 'ESP32-S3 pin use');
}

function mg996r() {
  // Pulse width sets position: firmware writes 1000 us (closed) to 2000 us (open).
  const y0 = 120, hi = 70;
  const sx = (ms) => 40 + ms * 13.5;   // 20 ms frame across the sheet
  const pulse = (ms, yb, cls) => P(`M${sx(0)} ${yb}V${yb - hi / 2}H${sx(ms)}V${yb}H${sx(20)}V${yb - hi / 2}H${sx(20) + 8}`, cls);
  return sheet(
    pulse(1.0, 86, 'wire') + T(sx(1.0) + 6, 58, '1.0 ms · closed', 'lbl', 'start')
    + pulse(2.0, 160, 'part') + T(sx(2.0) + 6, 132, '2.0 ms · open', 'lbl', 'start')
    + P(`M${sx(0)} 186H${sx(20)}`, 'gnd') + P(`M${sx(0)} 180v12M${sx(20)} 180v12`, 'wire')
    + T((sx(0) + sx(20)) / 2, 204, '20 ms frame · 50 Hz', 'eq')
    + T(sx(20) - 2, 30, 'BROWN GND · RED V+ · ORANGE SIGNAL', 'tiny', 'end'),
    'Servo PWM timing',
  );
}

export const SCHEMATICS = {
  ina333, tl072, hpf: highpass, gain2: gain, lpf: lowpass, rectifier, envelope,
  electrodes, drivenref, pcb: board, passives, esp32, mg996r,
};
