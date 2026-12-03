(function () {
  'use strict';

  var K = window.Keyprint;
  var TRAIN_COUNT = 5;
  var MAX_PAUSE_MS = 3000;
  var THRESHOLD_PCT = K.MATCH_AT_THRESHOLD;

  var $ = function (id) { return document.getElementById(id); };
  var input = $('typing'), chart = $('chart');

  var state = {
    phrase: 'open sesame',
    step: 1,
    samples: [],
    model: null,
    attempts: [],
    last: null
  };
  var rec = freshRecording();

  function freshRecording() { return { keys: [], tainted: false }; }

  /* ---------- Recording keystrokes ---------- */

  input.addEventListener('keydown', function (e) {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || /^(Arrow|Home|End|Page)/.test(e.key)) {
      if (input.value.length) rec.tainted = true;
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if (e.key.length === 1) rec.tainted = true;   // paste, select-all, etc.
      return;
    }
    var printable = e.key.length === 1 || e.key === 'Unidentified' || e.key === 'Process';
    if (!printable) return;                           // Shift, CapsLock, Tab...
    if (e.repeat) { rec.tainted = true; return; }
    if (e.key !== 'Unidentified' && e.key !== 'Process') setTouchNote(false);
    else setTouchNote(true);
    if (rec.keys.length === 0 && input.value.length > 0) rec.tainted = true;
    rec.keys.push({ down: e.timeStamp, up: null, code: e.code || '' });
    clearMessage();
    redraw();
  });

  input.addEventListener('keyup', function (e) {
    for (var i = 0; i < rec.keys.length; i++) {
      var k = rec.keys[i];
      if (k.up === null && k.code === (e.code || '')) { k.up = e.timeStamp; break; }
    }
    redraw();
  });

  input.addEventListener('input', function (e) {
    var t = e.inputType || 'insertText';
    if (t !== 'insertText' && t !== 'insertCompositionText') rec.tainted = true;
    if (input.value === '') { rec = freshRecording(); redraw(); }   // cleared: clean restart
  });

  input.addEventListener('paste', function () { rec.tainted = true; });
  $('submit').addEventListener('click', function () { submit(); input.focus(); });

  function problemWith(value) {
    var p = state.phrase;
    if (!value) return 'Type the phrase first, then press Enter.';
    if (value !== p) {
      return value.toLowerCase() === p.toLowerCase()
        ? 'Almost — check the capital letters and type it exactly as shown.'
        : 'That didn’t match “' + p + '”. Give it another go.';
    }
    if (rec.tainted) return 'Looks like a typo got fixed along the way. Type it in one clean go.';
    if (rec.keys.length !== p.length) return 'Some keystrokes were missed. Try once more.';
    for (var i = 1; i < rec.keys.length; i++) {
      if (rec.keys[i].down - rec.keys[i - 1].down > MAX_PAUSE_MS) {
        return 'You paused in the middle. Type it in one smooth go.';
      }
    }
    return null;
  }

  function cleanKeys() {
    var keys = rec.keys.map(function (k) { return { down: k.down, up: k.up }; });
    var held = keys.filter(function (k) { return k.up !== null; }).map(function (k) { return k.up - k.down; });
    held.sort(function (a, b) { return a - b; });
    var typical = held.length ? held[Math.floor(held.length / 2)] : 90;
    var t0 = keys[0].down;
    return keys.map(function (k, i) {
      var up = k.up === null ? k.down + typical : k.up;
      return { down: k.down - t0, up: up - t0, ch: state.phrase[i] };
    });
  }

  function submit() {
    var problem = problemWith(input.value);
    if (problem) {
      say(problem, 'warn');
      resetInput();
      return;
    }
    var keys = cleanKeys();
    resetInput();
    if (state.step === 1) addSample(keys); else addAttempt(keys);
  }

  function resetInput() {
    input.value = '';
    rec = freshRecording();
    redraw();
  }

  /* ---------- Flow ---------- */

  function addSample(keys) {
    state.samples.push(keys);
    var n = state.samples.length;
    if (n < TRAIN_COUNT) {
      var nudges = ['Got it. Again, at your natural pace.', 'Nice. Keep it natural — don’t try to be consistent.',
        'Good. A couple more.', 'Last one.'];
      say(nudges[n - 1] || 'Again.', 'good');
      render();
      return;
    }
    state.model = K.train(state.samples);
    state.step = 2;
    say('Learned your rhythm from ' + TRAIN_COUNT + ' tries — you’re ' + state.model.consistency + '.', 'good');
    render();
  }

  function addAttempt(keys) {
    var r = K.verify(state.model, keys);
    r.keys = keys;
    r.step = state.step;
    state.last = r;
    state.attempts.push(r);
    clearMessage();
    render();
  }

  function explain(r) {
    var avg = K.averageKeys(state.model);
    var ratio = r.keys[r.keys.length - 1].up / Math.max(1, avg[avg.length - 1].up);
    if (r.accepted) return 'Within your normal range (anything over ' + THRESHOLD_PCT + '% passes).';
    if (ratio > 1.25) return 'Noticeably slower than your usual pace.';
    if (ratio < 0.8) return 'Noticeably faster than your usual pace.';
    return 'A similar speed, but the timing between keys was different.';
  }

  /* ---------- Rendering ---------- */

  var STEP_COPY = {
    1: {
      title: 'Teach it your rhythm',
      text: function () {
        return 'Type <span class="phrase">' + esc(state.phrase) + '</span> and press Enter. ' +
          'Do it ' + TRAIN_COUNT + ' times, at your normal speed.';
      }
    },
    2: {
      title: 'Now, check it’s you',
      text: function () {
        return 'Type <span class="phrase">' + esc(state.phrase) + '</span> once more, just like before.';
      }
    },
    3: {
      title: 'Try to fool it',
      text: function () {
        return 'Hand the keyboard to someone else and have them type <span class="phrase">' + esc(state.phrase) +
          '</span>. Or try yourself: slower, faster, or with one finger.';
      }
    }
  };

  function render() {
    var s = state.step;
    document.querySelectorAll('.step').forEach(function (el) {
      var n = +el.dataset.step;
      el.classList.toggle('active', n === s);
      el.classList.toggle('done', n < s);
    });
    $('prompt-title').textContent = STEP_COPY[s].title;
    $('prompt-text').innerHTML = STEP_COPY[s].text();
    input.placeholder = state.phrase;

    // progress
    var prog = $('progress');
    if (s === 1) {
      var html = '';
      for (var i = 0; i < TRAIN_COUNT; i++) html += '<i class="' + (i < state.samples.length ? 'filled' : '') + '"></i>';
      prog.innerHTML = html + '<span>' + state.samples.length + ' of ' + TRAIN_COUNT + '</span>';
    } else {
      prog.innerHTML = '<span>Pass mark: ' + THRESHOLD_PCT + '% match</span>';
    }
    $('change-phrase').hidden = s !== 1 || state.samples.length > 0;
    $('reset').hidden = s === 1 && state.samples.length === 0;

    // result
    var last = state.last && state.last.step === s ? state.last : null;
    var res = $('result');
    res.hidden = !last;
    if (last) {
      res.className = 'result ' + (last.accepted ? 'ok' : 'no');
      $('score-num').textContent = Math.round(last.score);
      $('verdict').textContent = last.accepted
        ? (s === 3 ? 'Accepted — that passed as you.' : 'That’s you.')
        : (s === 3 ? 'Blocked — not your rhythm.' : 'That doesn’t look like you.');
      $('verdict-detail').textContent = explain(last) +
        (!last.accepted && s === 2 ? ' Try again at your natural pace.' : '');
    }

    // next button
    var next = $('next');
    if (s === 2 && last) {
      next.hidden = false;
      next.textContent = 'Next: try to fool it →';
      next.onclick = function () { state.step = 3; clearMessage(); render(); input.focus(); };
    } else {
      next.hidden = true;
    }

    // log
    var log = $('log');
    var shown = state.attempts.filter(function (a) { return a.step === 3; });
    log.hidden = s !== 3 || shown.length === 0;
    log.innerHTML = shown.map(function (a, i) {
      return '<li><span>Attempt ' + (i + 1) + '</span><span>' + Math.round(a.score) + '% · <span class="tag ' +
        (a.accepted ? 'ok">Accepted' : 'no">Blocked') + '</span></span></li>';
    }).reverse().join('');

    redraw();
  }

  function redraw() {
    var rows = [];
    var live = rec.keys.length ? rec.keys.map(function (k) {
      return { down: k.down - rec.keys[0].down, up: k.up === null ? null : k.up - rec.keys[0].down };
    }) : null;

    if (state.step === 1) {
      $('chart-title').textContent = 'Your tries so far';
      state.samples.forEach(function (keys, i) { rows.push({ label: 'Try ' + (i + 1), keys: keys, cls: '' }); });
      if (live) rows.push({ label: 'Typing…', keys: live, cls: 'live', strong: true });
    } else {
      $('chart-title').textContent = 'Your learned rhythm vs. this try';
      var avg = K.averageKeys(state.model).map(function (k, i) { return { down: k.down, up: k.up, ch: state.phrase[i] }; });
      rows.push({ label: 'Learned', keys: avg, cls: 'avg', strong: true });
      var last = state.last && state.last.step === state.step ? state.last : null;
      if (live) rows.push({ label: 'Typing…', keys: live, cls: 'live', strong: true });
      else if (last) rows.push({ label: 'This try', keys: last.keys, cls: 'attempt ' + (last.accepted ? 'ok' : 'no'), strong: true });
    }
    drawChart(rows);
  }

  function drawChart(rows) {
    var W = Math.max(300, Math.round(chart.getBoundingClientRect().width) || 760), L = W < 500 ? 62 : 78, R = 10, rowH = 24, gap = 10, top = 4, axisH = 24;
    var svg = '';
    if (!rows.length) {
      chart.setAttribute('viewBox', '0 0 ' + W + ' 70');
      chart.innerHTML = '<text class="empty" x="' + W / 2 + '" y="40" text-anchor="middle">' +
        'Your keystrokes will appear here as you type.</text>';
      return;
    }
    var maxT = 800;
    rows.forEach(function (r) {
      r.keys.forEach(function (k) { maxT = Math.max(maxT, (k.up === null ? k.down + 60 : k.up)); });
    });
    var stepMs = maxT > 4000 ? 1000 : maxT > 1800 ? 500 : 250;
    if (W < 500 && maxT / stepMs > 4) stepMs *= 2;
    maxT = Math.ceil(maxT / stepMs) * stepMs;
    var plotW = W - L - R;
    var x = function (t) { return L + (t / maxT) * plotW; };
    var H = top + rows.length * (rowH + gap) + axisH;

    rows.forEach(function (r, ri) {
      var y = top + ri * (rowH + gap);
      svg += '<text class="row-label' + (r.strong ? ' strong' : '') + '" x="0" y="' + (y + rowH / 2 + 4) + '">' + r.label + '</text>';
      r.keys.forEach(function (k, i) {
        var x0 = x(k.down);
        var w = k.up === null ? 6 : Math.max(3, x(k.up) - x0);
        svg += '<rect class="key ' + r.cls + '" x="' + x0.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) +
          '" height="' + rowH + '" rx="4"/>';
        var ch = k.ch !== undefined ? k.ch : state.phrase[i];
        if (ch !== undefined && w >= 11) {
          var light = r.cls && r.cls !== '';
          svg += '<text class="key-t' + (light ? ' light' : '') + '" x="' + (x0 + w / 2).toFixed(1) + '" y="' + (y + rowH / 2 + 4) + '">' +
            (ch === ' ' ? '␣' : esc(ch)) + '</text>';
        }
      });
    });

    var axisY = top + rows.length * (rowH + gap) + 2;
    svg += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + axisY + '" y2="' + axisY + '"/>';
    for (var t = 0; t <= maxT; t += stepMs) {
      var label = t === 0 ? '0' : (t / 1000).toFixed(stepMs < 1000 ? (stepMs === 250 ? 2 : 1) : 0).replace(/\.?0+$/, '') + 's';
      svg += '<text class="tick" x="' + x(t).toFixed(1) + '" y="' + (axisY + 16) + '" text-anchor="middle">' + label + '</text>';
    }
    chart.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    chart.innerHTML = svg;
  }

  /* ---------- Bits ---------- */

  function say(text, kind) {
    var m = $('message');
    m.textContent = text;
    m.className = 'message ' + (kind || '');
  }
  function clearMessage() { say('', ''); }

  function setTouchNote(show) { $('touch-note').hidden = !show; }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function startOver(keepMessage) {
    state.step = 1; state.samples = []; state.model = null; state.attempts = []; state.last = null;
    resetInput();
    if (!keepMessage) clearMessage();
    render();
  }

  $('reset').addEventListener('click', function () { startOver(); input.focus(); });

  $('change-phrase').addEventListener('click', function () {
    var f = $('phrase-form');
    f.hidden = !f.hidden;
    if (!f.hidden) { $('phrase-input').value = state.phrase; $('phrase-input').select(); $('phrase-input').focus(); }
  });

  $('phrase-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('phrase-input').value.replace(/^\s+|\s+$/g, '');
    if (v.length < 6 || v.length > 30) { say('Pick something between 6 and 30 characters.', 'warn'); return; }
    state.phrase = v;
    $('phrase-form').hidden = true;
    startOver(true);
    say('New phrase set.', 'good');
    input.focus();
  });

  document.querySelectorAll('a[href="#demo"]').forEach(function (a) {
    a.addEventListener('click', function () { setTimeout(function () { input.focus({ preventScroll: true }); }, 400); });
  });

  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) setTouchNote(true);

  var resizeTimer;
  window.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(redraw, 100); });

  render();
})();
