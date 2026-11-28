/* 대역 정의와 목적별 프리셋. 데이터만 담는다. */
(function (root) {
  'use strict';

  var BANDS = [
    { key: 'delta', sym: 'δ', name: '델타', min: 0.5, max: 4 },
    { key: 'theta', sym: 'θ', name: '세타', min: 4, max: 8 },
    { key: 'alpha', sym: 'α', name: '알파', min: 8, max: 13 },
    { key: 'beta', sym: 'β', name: '베타', min: 13, max: 30 },
    { key: 'gamma', sym: 'γ', name: '감마', min: 30, max: 45 }
  ];

  function bandOf(hz) {
    for (var i = 0; i < BANDS.length; i++) {
      if (hz < BANDS[i].max) return BANDS[i];
    }
    return BANDS[BANDS.length - 1];
  }

  var MODES = {
    binaural: { name: '바이노럴', output: '이어폰 필요', headphones: true },
    monaural: { name: '모노럴', output: '스피커 가능', headphones: false },
    isochronic: { name: '아이소크로닉', output: '스피커 가능', headphones: false }
  };

  // 수치 근거와 한계: docs/preset-evidence.md
  var PRESETS = [
    {
      id: 'sleep',
      name: '깊은 수면',
      desc: '알파에서 델타로 30분에 걸쳐 내려갑니다',
      beat: 10, carrier: 150, mode: 'binaural', duty: 50,
      noiseType: 'pink', noiseLevel: 0.35,
      program: 'descend', duration: 30
    },
    {
      id: 'meditation',
      name: '명상',
      desc: '세타 6 Hz를 일정하게 유지합니다',
      beat: 6, carrier: 200, mode: 'binaural', duty: 50,
      noiseType: 'pink', noiseLevel: 0.25,
      program: 'hold', duration: 0
    },
    {
      id: 'focus',
      name: '이완된 집중',
      desc: '알파 10 Hz, 스피커로도 들을 수 있습니다',
      beat: 10, carrier: 250, mode: 'monaural', duty: 50,
      noiseType: 'pink', noiseLevel: 0.2,
      program: 'hold', duration: 0
    },
    {
      id: 'flow',
      name: '몰입',
      desc: '베타 16 Hz 펄스로 끊어 들려 줍니다',
      beat: 16, carrier: 300, mode: 'isochronic', duty: 40,
      noiseType: 'off', noiseLevel: 0.2,
      program: 'hold', duration: 0
    },
    {
      id: 'gamma40',
      name: '40 Hz',
      desc: '1 kHz 톤을 1초에 40번 끊어 들려 줍니다',
      beat: 40, carrier: 1000, mode: 'isochronic', duty: 25,
      noiseType: 'off', noiseLevel: 0.2,
      program: 'hold', duration: 0
    }
  ];

  var api = { BANDS: BANDS, MODES: MODES, PRESETS: PRESETS, bandOf: bandOf };
  root.BW = root.BW || {};
  root.BW.presets = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
