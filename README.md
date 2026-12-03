# Keyprint — keystroke dynamics in your browser

Your typing has a fingerprint. Keyprint learns the rhythm of how you type a short phrase, then checks whether the next person typing it is really you.

**Live demo:** https://rahul-sahu.github.io/keystroke-dynamics/

## How it works

1. **Measure.** For every keystroke, record the *dwell time* (how long the key is held) and the *flight time* (gap until the next key is pressed).
2. **Learn.** From 5 training samples, average each timing and measure how much it naturally varies.
3. **Compare.** Score a new attempt with the scaled Manhattan distance: how far each timing is from your average, in units of your own variation. The pass mark adapts to how consistent you were while training.

Everything runs client-side. Nothing you type is sent or stored.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page: intro, 3-step demo, explainer |
| `style.css` | Styles |
| `model.js` | Feature extraction, training and scoring (no DOM; also runs in Node) |
| `app.js` | Captures keystrokes, runs the demo flow, draws the rhythm chart |

No build step and no dependencies. Open `index.html`, or serve the folder with any static server.

## Reference

Killourhy, K. S. & Maxion, R. A. (2009). *Comparing Anomaly-Detection Algorithms for Keystroke Dynamics.* DSN 2009.
