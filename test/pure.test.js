'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const schedule = require('../js/schedule.js');
const noise = require('../js/noise.js');
const store = require('../js/store.js');
const presets = require('../js/presets.js');

test('hold without duration is unlimited', () => {
  const s = schedule.build({ program: 'hold', beat: 6, end: Infinity });
  assert.equal(s.total, Infinity);
  assert.equal(schedule.beatAt(s.points, 99999), 6);
  assert.equal(schedule.fadeStart(s.total), null);
});

test('descend reaches the target before the end and holds it', () => {
  const s = schedule.build({ program: 'descend', beat: 10, end: 1800 });
  assert.equal(s.total, 1800);
  assert.equal(schedule.beatAt(s.points, 0), 10);
  assert.equal(schedule.beatAt(s.points, 120), 10);         // 처음 2분 유지
  const T = schedule.DESCEND_TARGET;
  assert.equal(T, 3);
  const mid = schedule.beatAt(s.points, 120 + 630);          // 하강 구간의 절반
  assert.ok(Math.abs(mid - (10 + T) / 2) < 1e-9, `mid ${mid}`);
  assert.equal(schedule.beatAt(s.points, 1500), T);
  assert.equal(schedule.beatAt(s.points, 1800), T);
  for (let t = 0; t < 1800; t += 10) {
    assert.ok(schedule.beatAt(s.points, t + 10) <= schedule.beatAt(s.points, t) + 1e-12);
  }
});

test('descend from below the target just holds', () => {
  const s = schedule.build({ program: 'descend', beat: 2, end: 600 });
  assert.equal(schedule.beatAt(s.points, 300), 2);
});

test('replanning from mid-session keeps the end and starts at the new beat', () => {
  const s = schedule.build({ program: 'descend', beat: 8, start: 900, end: 1800 });
  assert.equal(s.points[0].t, 900);
  assert.equal(schedule.beatAt(s.points, 900), 8);
  assert.equal(s.total, 1800);
});

test('a span shorter than 30 s is stretched', () => {
  const s = schedule.build({ program: 'hold', beat: 10, start: 590, end: 600 });
  assert.equal(s.total, 620);
});

test('keepEnd never moves the end, even inside the fade window', () => {
  const s = schedule.build({ program: 'hold', beat: 8, start: 1785, end: 1800, keepEnd: true });
  assert.equal(s.total, 1800);
  const late = schedule.build({ program: 'descend', beat: 8, start: 1799.6, end: 1800, keepEnd: true });
  assert.equal(late.total, 1800);
  const past = schedule.build({ program: 'hold', beat: 8, start: 1801, end: 1800, keepEnd: true });
  assert.equal(past.total, 1800);
});

test('splice keeps the past and jumps to the new plan at the cut', () => {
  const a = schedule.build({ program: 'hold', beat: 10, end: 600 }).points;
  const b = schedule.build({ program: 'hold', beat: 6, start: 300, end: 600 }).points;
  const c = schedule.splice(a, b, 300);
  assert.equal(schedule.beatAt(c, 100), 10);
  assert.equal(schedule.beatAt(c, 300), 6);   // 같은 시점이면 새 계획
  assert.equal(schedule.beatAt(c, 500), 6);
});

for (const type of ['white', 'pink', 'brown']) {
  test(`${type} noise loops without a jump at the seam`, () => {
    const len = 48000, fade = 2400;
    const buf = noise.seamless(type, len, fade, 7);
    assert.equal(buf.length, len);
    let maxStep = 0, sum = 0;
    for (let i = 1; i < len; i++) {
      maxStep = Math.max(maxStep, Math.abs(buf[i] - buf[i - 1]));
      sum += buf[i] * buf[i];
    }
    const seamStep = Math.abs(buf[0] - buf[len - 1]);
    // 이음새의 변화량이 버퍼 안의 일반적인 변화량을 넘지 않아야 한다
    assert.ok(seamStep <= maxStep, `seam ${seamStep} vs max ${maxStep}`);
    const rms = Math.sqrt(sum / len);
    assert.ok(Math.abs(rms - noise.TARGET_RMS) < 0.02, `rms ${rms}`);
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(buf[i]));
    assert.ok(peak <= 0.98);
  });
}

test('brown noise seam step is as small as its neighbours', () => {
  const len = 48000, fade = 2400;
  const buf = noise.seamless('brown', len, fade, 11);
  let total = 0;
  for (let i = 1; i < len; i++) total += Math.abs(buf[i] - buf[i - 1]);
  const avg = total / (len - 1);
  assert.ok(Math.abs(buf[0] - buf[len - 1]) < avg * 6);
});

test('sanitize clamps, rounds and drops unknown keys', () => {
  const s = store.sanitize({ beat: 99, carrier: 'x', mode: 'laser', volume: -1, junk: 1, duty: 37 });
  assert.equal(s.beat, 45);
  assert.equal('carrier' in s, false);
  assert.equal('mode' in s, false);
  assert.equal(s.volume, 0);
  assert.equal(s.duty, 35);
  assert.equal('junk' in s, false);
});

test('descend without a duration gets 30 minutes', () => {
  assert.equal(store.sanitize({ program: 'descend', duration: 0 }).duration, 30);
});

test('a zero duration on an existing descend becomes 30 minutes', () => {
  const st = store.create(null);
  st.set({ program: 'descend', duration: 30 });
  st.set({ duration: 0 });
  assert.equal(st.get().duration, 30);
});

test('store notifies only changed keys', () => {
  const st = store.create(null);
  const seen = [];
  st.subscribe((state, changed) => seen.push(changed));
  st.set({ beat: st.get().beat });
  st.set({ beat: 12, mode: 'monaural' });
  assert.deepEqual(seen[0].slice().sort(), ['beat', 'mode']);
  assert.equal(seen.length, 1);
});

test('every preset passes the schema unchanged', () => {
  for (const p of presets.PRESETS) {
    const keys = ['beat', 'carrier', 'mode', 'duty', 'noiseType', 'noiseLevel', 'program', 'duration'];
    const picked = Object.fromEntries(keys.map(k => [k, p[k]]));
    assert.deepEqual(store.sanitize(picked), picked, p.id);
  }
});

test('bandOf maps edges to the upper band', () => {
  assert.equal(presets.bandOf(2.5).sym, 'δ');
  assert.equal(presets.bandOf(4).sym, 'θ');
  assert.equal(presets.bandOf(10).sym, 'α');
  assert.equal(presets.bandOf(13).sym, 'β');
  assert.equal(presets.bandOf(40).sym, 'γ');
});
