/*
 * Keyprint model — pure functions, no DOM.
 *
 * A typing sample is a list of keystrokes [{down, up}] (milliseconds).
 * From it we take two kinds of timing:
 *   - dwell time:  how long each key is held          (up_i - down_i)
 *   - flight time: gap from one key press to the next  (down_{i+1} - down_i)
 *
 * A keystroke can be marked `missing` (a letter of the phrase that wasn't
 * typed), `noDwell` (key release not seen) or `breakBefore` (a typo fix or
 * extra key happened just before it). Those timings become NaN and are
 * left out, so small typos don't count against you.
 *
 * Training averages these across samples and records how much each one
 * naturally varies. Verification uses the "scaled Manhattan" distance:
 * for every timing, how far the new attempt is from your average, measured
 * in units of your own usual variation, then averaged. It is simple and
 * one of the best performers in published keystroke-dynamics benchmarks
 * (Killourhy & Maxion, 2009).
 */
(function (root) {
  'use strict';

  var MIN_SPREAD_MS = 8;        // never trust a spread smaller than this
  var MIN_SPREAD_RATIO = 0.12;  // ...or smaller than 12% of the average
  var MATCH_AT_THRESHOLD = 70;  // score shown when distance == threshold

  function features(keys) {
    var f = [];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      f.push(k.missing || k.noDwell ? NaN : k.up - k.down);
    }
    for (var j = 0; j < keys.length - 1; j++) {
      var a = keys[j], b = keys[j + 1];
      f.push(a.missing || b.missing || b.breakBefore ? NaN : b.down - a.down);
    }
    return f;
  }

  function known(x) { return typeof x === 'number' && isFinite(x); }

  function mean(a) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  }

  function median(a) {
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Build a profile from feature vectors (all the same length), skipping
  // timings that are unknown (NaN) in a given sample.
  function profile(vectors) {
    var m = vectors[0].length, n = (m + 1) / 2, mu = [], spread = [];
    for (var j = 0; j < m; j++) {
      var col = vectors.map(function (v) { return v[j]; }).filter(known);
      if (!col.length) { mu.push(NaN); spread.push(NaN); continue; }
      var mj = mean(col);
      var mad = mean(col.map(function (x) { return Math.abs(x - mj); }));
      mu.push(mj);
      spread.push(Math.max(mad, MIN_SPREAD_MS, MIN_SPREAD_RATIO * Math.abs(mj)));
    }
    // A timing never seen in any sample: borrow the typical one of its kind.
    [[0, n], [n, m]].forEach(function (r) {
      var ok = [];
      for (var j = r[0]; j < r[1]; j++) if (known(mu[j])) ok.push(j);
      if (!ok.length) return;
      var fm = mean(ok.map(function (j) { return mu[j]; })), fs = mean(ok.map(function (j) { return spread[j]; }));
      for (var j2 = r[0]; j2 < r[1]; j2++) if (!known(mu[j2])) { mu[j2] = fm; spread[j2] = fs; }
    });
    return { mean: mu, spread: spread };
  }

  function distance(p, v) {
    var s = 0, c = 0;
    for (var j = 0; j < v.length; j++) {
      if (!known(v[j]) || !known(p.mean[j])) continue;
      s += Math.abs(v[j] - p.mean[j]) / p.spread[j];
      c++;
    }
    return c ? s / c : Infinity;
  }

  /*
   * Train on several samples. The acceptance threshold adapts to the
   * person: we hold each sample out in turn, score it against the others,
   * and set the bar a comfortable margin above how far "you" usually land.
   */
  function train(samples) {
    var vectors = samples.map(features);
    var p = profile(vectors);
    var loo = vectors.map(function (v, i) {
      var rest = vectors.filter(function (_, k) { return k !== i; });
      return distance(profile(rest), v);
    });
    var threshold = Math.min(2.8, Math.max(1.6, 1.4 * median(loo)));

    // Consistency: average relative spread of your timings.
    var rel = mean(p.spread.map(function (s, j) { return s / Math.max(1, Math.abs(p.mean[j])); }));
    var consistency = rel < 0.16 ? 'very consistent' : rel < 0.24 ? 'fairly consistent' : 'a bit variable';

    return {
      profile: p,
      threshold: threshold,
      consistency: consistency,
      length: samples[0].length
    };
  }

  // 100% = identical to your average; 70% = right at the threshold.
  function score(distanceValue, threshold) {
    var k = Math.log(100 / MATCH_AT_THRESHOLD) / threshold;
    return Math.max(0, Math.min(100, 100 * Math.exp(-k * distanceValue)));
  }

  function verify(model, keys) {
    var d = distance(model.profile, features(keys));
    var s = score(d, model.threshold);
    return { distance: d, score: s, accepted: d <= model.threshold };
  }

  // Average rhythm as keystrokes, for drawing.
  function averageKeys(model) {
    var n = model.length, mu = model.profile.mean, keys = [], t = 0;
    for (var i = 0; i < n; i++) {
      keys.push({ down: t, up: t + mu[i] });
      if (i < n - 1) t += mu[n + i];
    }
    return keys;
  }

  var api = {
    features: features, known: known, train: train, verify: verify,
    averageKeys: averageKeys, MATCH_AT_THRESHOLD: MATCH_AT_THRESHOLD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Keyprint = api;
})(this);
