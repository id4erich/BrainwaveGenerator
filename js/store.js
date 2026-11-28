/* 설정 상태 하나 + 변경 구독 + localStorage 저장. */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'bw.settings.v1';

  var SCHEMA = {
    presetId: { type: 'string', def: 'sleep' },
    mode: { type: 'enum', values: ['binaural', 'monaural', 'isochronic'], def: 'binaural' },
    beat: { type: 'number', min: 0.5, max: 45, step: 0.5, def: 10 },
    carrier: { type: 'number', min: 100, max: 1000, step: 5, def: 150 },
    duty: { type: 'number', min: 15, max: 85, step: 5, def: 50 },
    toneLevel: { type: 'number', min: 0, max: 1, def: 0.7 },
    noiseType: { type: 'enum', values: ['off', 'brown', 'pink', 'white'], def: 'brown' },
    noiseLevel: { type: 'number', min: 0, max: 1, def: 0.35 },
    cutoff: { type: 'number', min: 200, max: 8000, def: 1600 },
    volume: { type: 'number', min: 0, max: 1, def: 0.3 },
    program: { type: 'enum', values: ['hold', 'descend'], def: 'descend' },
    duration: { type: 'number', min: 0, max: 480, step: 1, def: 30 }
  };

  function clean(key, value) {
    var rule = SCHEMA[key];
    if (!rule) return undefined;
    if (rule.type === 'enum') return rule.values.indexOf(value) >= 0 ? value : undefined;
    if (rule.type === 'string') return typeof value === 'string' ? value : undefined;
    var n = Number(value);
    if (!isFinite(n)) return undefined;
    n = Math.min(rule.max, Math.max(rule.min, n));
    if (rule.step) n = Math.round(n / rule.step) * rule.step;
    return Math.round(n * 1000) / 1000;
  }

  /** 알 수 없는 키와 범위 밖 값을 걸러 낸 사본 */
  function sanitize(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(SCHEMA).forEach(function (k) {
      if (k in obj) {
        var v = clean(k, obj[k]);
        if (v !== undefined) out[k] = v;
      }
    });
    // 하강 프로그램은 길이가 있어야 한다
    if (out.program === 'descend' && out.duration === 0) out.duration = 30;
    return out;
  }

  function defaults() {
    var d = {};
    Object.keys(SCHEMA).forEach(function (k) { d[k] = SCHEMA[k].def; });
    return d;
  }

  function create(storage) {
    var state = defaults();
    var subs = [];
    var saveTimer = null;

    if (storage) {
      try {
        var saved = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
        Object.assign(state, sanitize(saved));
      } catch (e) { /* 손상된 저장값은 무시 */ }
    }

    function save() {
      if (!storage) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 저장 공간 없음 */ }
      }, 300);
    }

    return {
      get: function () { return state; },
      set: function (patch, meta) {
        var clean = sanitize(patch);
        // 합친 결과에서도 하강 프로그램은 길이가 있어야 한다
        var program = 'program' in clean ? clean.program : state.program;
        var duration = 'duration' in clean ? clean.duration : state.duration;
        if (program === 'descend' && duration === 0) clean.duration = 30;
        var changed = [];
        Object.keys(clean).forEach(function (k) {
          if (state[k] !== clean[k]) {
            state[k] = clean[k];
            changed.push(k);
          }
        });
        if (!changed.length) return changed;
        save();
        subs.forEach(function (fn) { fn(state, changed, meta || {}); });
        return changed;
      },
      subscribe: function (fn) { subs.push(fn); },
      reset: function () {
        return this.set(defaults(), { source: 'reset' });
      }
    };
  }

  var api = { create: create, sanitize: sanitize, defaults: defaults, SCHEMA: SCHEMA };
  root.BW = root.BW || {};
  root.BW.store = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
