/*
 * 이음새 없는 반복용 노이즈 샘플 생성 (순수 함수).
 * 버퍼보다 fade 만큼 더 길게 만든 뒤, 넘친 꼬리를 앞부분에 등전력 크로스페이드로 겹친다.
 * 그러면 마지막 샘플 다음에 첫 샘플이 와도 원래 신호처럼 이어진다.
 */
(function (root) {
  'use strict';

  var TARGET_RMS = 0.12;

  function makeRandom(seed) {
    if (seed == null) return Math.random;
    var s = seed >>> 0;
    return function () {
      // mulberry32
      s = (s + 0x6d2b79f5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function raw(type, length, rand) {
    var out = new Float32Array(length);
    var i, w;
    if (type === 'white') {
      for (i = 0; i < length; i++) out[i] = rand() * 2 - 1;
    } else if (type === 'pink') {
      // Paul Kellet 근사 필터
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (i = 0; i < length; i++) {
        w = rand() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    } else {
      // brown: 누설 적분기 + 1차 DC 차단
      var last = 0, prevIn = 0, prevOut = 0;
      for (i = 0; i < length; i++) {
        w = rand() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        var y = last - prevIn + 0.9995 * prevOut;
        prevIn = last;
        prevOut = y;
        out[i] = y;
      }
    }
    return out;
  }

  function normalize(buf) {
    var sum = 0, mean = 0, i;
    for (i = 0; i < buf.length; i++) mean += buf[i];
    mean /= buf.length;
    for (i = 0; i < buf.length; i++) {
      buf[i] -= mean;
      sum += buf[i] * buf[i];
    }
    var rms = Math.sqrt(sum / buf.length) || 1;
    var k = TARGET_RMS / rms;
    for (i = 0; i < buf.length; i++) {
      var v = buf[i] * k;
      buf[i] = v > 0.98 ? 0.98 : v < -0.98 ? -0.98 : v;
    }
    return buf;
  }

  /**
   * @param {'white'|'pink'|'brown'} type
   * @param {number} length  반복 버퍼 길이 (샘플)
   * @param {number} fade    이음새 크로스페이드 길이 (샘플)
   * @param {number} [seed]  테스트용 고정 시드
   * @returns {Float32Array}
   */
  function seamless(type, length, fade, seed) {
    var rand = makeRandom(seed);
    var src = raw(type, length + fade, rand);
    var out = new Float32Array(length);
    out.set(src.subarray(0, length));
    for (var i = 0; i < fade; i++) {
      var x = (i / fade) * (Math.PI / 2);
      // 앞부분은 서서히 원래 신호로, 넘친 꼬리는 서서히 사라진다
      out[i] = src[i] * Math.sin(x) + src[length + i] * Math.cos(x);
    }
    return normalize(out);
  }

  var api = { seamless: seamless, TARGET_RMS: TARGET_RMS };
  root.BW = root.BW || {};
  root.BW.noise = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
