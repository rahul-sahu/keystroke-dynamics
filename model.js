/*
 * Keyprint model — pure functions, no DOM.
 *
 * A typing sample is a list of keystrokes [{down, up}] (milliseconds).
 * From it we take two kinds of timing:
 *   - dwell time:  how long each key is held          (up_i - down_i)
 *   - flight time: gap from one key press to the next  (down_{i+1} - down_i)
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
    for (var i = 0; i < keys.length; i++) f.push(keys[i].up - keys[i].down);
    for (var j = 0; j < keys.length - 1; j++) f.push(keys[j + 1].down - keys[j].down);
    return f;
  }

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

  // Build a profile from feature vectors (all the same length).
  function profile(vectors) {
    var m = vectors[0].length, mu = [], spread = [];
    for (var j = 0; j < m; j++) {
      var col = vectors.map(function (v) { return v[j]; });
      var mj = mean(col);
      var mad = mean(col.map(function (x) { return Math.abs(x - mj); }));
      mu.push(mj);
      spread.push(Math.max(mad, MIN_SPREAD_MS, MIN_SPREAD_RATIO * Math.abs(mj)));
    }
    return { mean: mu, spread: spread };
  }

  function distance(p, v) {
    var s = 0;
    for (var j = 0; j < v.length; j++) s += Math.abs(v[j] - p.mean[j]) / p.spread[j];
    return s / v.length;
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
    features: features, train: train, verify: verify,
    averageKeys: averageKeys, MATCH_AT_THRESHOLD: MATCH_AT_THRESHOLD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Keyprint = api;
})(this);
