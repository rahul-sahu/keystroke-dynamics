(function () {
  'use strict';

  var K = window.Keyprint;
  var TRAIN_COUNT = 5;
  var MAX_PAUSE_MS = 3000;
  var THRESHOLD_PCT = K.MATCH_AT_THRESHOLD;

  var $ = function (id) { return document.getElementById(id); };
  var input = $('typing'), chart = $('chart');

  var state = {
    phrase: '',
    step: 1,
    samples: [],
    model: null,
    attempts: [],
    last: null
  };
  var rec = freshRecording();

  function freshRecording() { return { keys: [], ops: [], tainted: false }; }

  /* ---------- Recording keystrokes ---------- */

  input.addEventListener('keydown', function (e) {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); return; }
    if (e.key === 'Backspace') {
      if ((e.metaKey || e.ctrlKey || e.altKey) && input.value.length) rec.tainted = true;
      return;                                         // the deletion itself is logged by 'input'
    }
    if (e.key === 'Delete' || /^(Arrow|Home|End|Page)/.test(e.key)) {
      if (input.value.length) rec.tainted = true;     // moving the cursor makes the edit unreadable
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
    var key = { down: e.timeStamp, up: null, code: e.code || '', ch: e.key.length === 1 ? e.key : null };
    rec.keys.push(key);
    rec.ops.push({ key: key });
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
    if (t === 'deleteContentBackward') rec.ops.push({ bs: true });
    else if (t === 'insertText' || t === 'insertCompositionText') {
      if (e.data && e.data.length === 1) {            // on-screen keyboards don't say which key it was
        for (var i = rec.keys.length - 1; i >= 0; i--) {
          if (rec.keys[i].ch === null) { rec.keys[i].ch = e.data; break; }
        }
      }
    } else rec.tainted = true;
    if (input.value === '') { rec = freshRecording(); redraw(); }   // cleared: clean restart
  });

  input.addEventListener('paste', function () { rec.tainted = true; });
  $('submit').addEventListener('click', function () { submit(); input.focus(); });

  // The keys that ended up in the box, after Backspace fixes. The key typed
  // right after a fix gets breakBefore, since the gap before it isn't natural.
  function survivors() {
    var stack = [], broke = false, fixes = 0;
    rec.ops.forEach(function (op) {
      if (op.bs) { if (stack.length) { stack.pop(); fixes++; broke = true; } return; }
      stack.push({ down: op.key.down, up: op.key.up, ch: op.key.ch, breakBefore: broke });
      broke = false;
    });
    return { keys: stack, fixes: fixes };
  }

  // Line the typed keys up with the phrase (edit distance). Each phrase
  // letter gets a typed key (same or wrong letter) or null (left out).
  function align(phrase, typed) {
    var n = typed.length, m = phrase.length, D = [], i, j;
    for (i = 0; i <= n; i++) { D.push([]); for (j = 0; j <= m; j++) D[i].push(i === 0 ? j : j === 0 ? i : 0); }
    for (i = 1; i <= n; i++) for (j = 1; j <= m; j++) {
      var c = typed[i - 1].ch === phrase[j - 1] ? 0 : 1;
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + c);
    }
    var map = new Array(m), extraBefore = {};
    i = n; j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (typed[i - 1].ch === phrase[j - 1] ? 0 : 1)) { map[j - 1] = typed[i - 1]; i--; j--; }
      else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { extraBefore[j] = true; i--; }   // an extra key
      else { map[j - 1] = null; j--; }                                                // a letter left out
    }
    return { map: map, extraBefore: extraBefore, edits: D[n][m] };
  }

  function maxTypos(p) { return Math.max(1, Math.floor(p.length / 5)); }

  // Turn what was typed into one keystroke per phrase letter, or explain why not.
  function readAttempt(value) {
    if (!value) return { problem: state.phrase ? 'Type the phrase first, then press Enter.' : 'Type any phrase first, then press Enter.' };
    if (rec.tainted) return { problem: 'Only Backspace works for fixing typos here (no pasting or moving the cursor). Try once more.' };
    var sv = survivors();
    var text = sv.keys.map(function (k) { return k.ch === null ? '\u0000' : k.ch; }).join('');
    if (sv.keys.length !== value.length) return { problem: 'Some keystrokes were missed. Try once more.' };
    if (text.indexOf('\u0000') === -1 && text !== value) return { problem: 'Some keystrokes were missed. Try once more.' };
    var phrase = state.phrase || value;
    if (!state.phrase && (value.trim().length < 6 || value.length > 30)) return { problem: 'Pick something between 6 and 30 characters.' };
    sv.keys.forEach(function (k, i) { if (k.ch === null) k.ch = value[i]; });
    var a = align(phrase, sv.keys);
    if (a.edits > maxTypos(phrase)) {
      return { problem: 'That’s a bit too different from “' + phrase + '”. A typo or two is fine; give it another go.' };
    }
    var mapped = a.map.filter(Boolean);
    var held = mapped.filter(function (k) { return k.up !== null; }).map(function (k) { return k.up - k.down; }).sort(function (x, y) { return x - y; });
    var typical = held.length ? held[Math.floor(held.length / 2)] : 90;
    var t0 = mapped[0].down;
    var keys = a.map.map(function (k, i) {
      if (!k) return { missing: true, ch: phrase[i] };
      return {
        down: k.down - t0, up: (k.up === null ? k.down + typical : k.up) - t0, ch: phrase[i],
        noDwell: k.up === null, breakBefore: k.breakBefore || !!a.extraBefore[i] || (i > 0 && !a.map[i - 1])
      };
    });
    // Give left-out letters a place on the chart (they don't count in scoring).
    keys.forEach(function (k, i) {
      if (!k.missing) return;
      var prev = keys[i - 1], next = keys.slice(i + 1).filter(function (x) { return !x.missing; })[0];
      k.down = prev ? prev.up + 20 : (next ? Math.max(0, next.down - typical - 20) : 0);
      k.up = k.down + typical;
    });
    var f = K.features(keys);
    var flights = f.slice(keys.length);
    for (var x = 0; x < flights.length; x++) {
      if (K.known(flights[x]) && flights[x] > MAX_PAUSE_MS) return { problem: 'You paused in the middle. Type it in one smooth go.' };
    }
    if (f.filter(K.known).length < 0.6 * f.length) return { problem: 'Too many fixes to read your rhythm. Try once more.' };
    return { keys: keys, phrase: phrase, typos: a.edits + sv.fixes };
  }

  function submit() {
    var r = readAttempt(input.value);
    resetInput();
    if (r.problem) { say(r.problem, 'warn'); return; }
    if (!state.phrase) state.phrase = r.phrase;
    var note = r.typos ? ' (Typos are fine; I skipped the timing around them.)' : '';
    if (state.step === 1) addSample(r.keys, note); else addAttempt(r.keys, note);
  }

  function resetInput() {
    input.value = '';
    rec = freshRecording();
    redraw();
  }

  /* ---------- Flow ---------- */

  function addSample(keys, note) {
    state.samples.push(keys);
    var n = state.samples.length;
    if (n < TRAIN_COUNT) {
      var nudges = ['Got it. Again, at your natural pace.', 'Nice. Keep it natural — don’t try to be consistent.',
        'Good. A couple more.', 'Last one.'];
      say((nudges[n - 1] || 'Again.') + (note || ''), 'good');
      render();
      return;
    }
    state.model = K.train(state.samples);
    state.step = 2;
    say('Learned your rhythm from ' + TRAIN_COUNT + ' tries — you’re ' + state.model.consistency + '.' + (note || ''), 'good');
    render();
  }

  function addAttempt(keys, note) {
    var r = K.verify(state.model, keys);
    r.keys = keys;
    r.step = state.step;
    state.last = r;
    state.attempts.push(r);
    if (note) say(note.replace(/^ \(|\)$/g, ''), ''); else clearMessage();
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
        if (!state.phrase) {
          return 'Type any phrase you like (6 to 30 characters, not a real password) and press Enter. ' +
            'You\u2019ll type it ' + TRAIN_COUNT + ' times, at your normal speed.';
        }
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
    input.placeholder = state.phrase || 'Type anything, e.g. \u201cJust do it\u201d';

    // progress
    var prog = $('progress');
    if (s === 1) {
      var html = '';
      for (var i = 0; i < TRAIN_COUNT; i++) html += '<i class="' + (i < state.samples.length ? 'filled' : '') + '"></i>';
      prog.innerHTML = html + '<span>' + state.samples.length + ' of ' + TRAIN_COUNT + '</span>';
    } else {
      prog.innerHTML = '<span>Pass mark: ' + THRESHOLD_PCT + '% match</span>';
    }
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
        svg += '<rect class="key ' + r.cls + (k.missing ? ' missing' : '') + '" x="' + x0.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) +
          '" height="' + rowH + '" rx="4"/>';
        var ch = k.ch !== undefined ? k.ch : state.phrase[i];
        if (ch !== undefined && w >= 11 && !k.missing) {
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
    state.step = 1; state.phrase = ''; state.samples = []; state.model = null; state.attempts = []; state.last = null;
    resetInput();
    if (!keepMessage) clearMessage();
    render();
  }

  $('reset').addEventListener('click', function () { startOver(); input.focus(); });

  document.querySelectorAll('a[href="#demo"]').forEach(function (a) {
    a.addEventListener('click', function () { setTimeout(function () { input.focus({ preventScroll: true }); }, 400); });
  });

  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) setTouchNote(true);

  var resizeTimer;
  window.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(redraw, 100); });

  render();
})();
