# Keyprint

**Your typing has a fingerprint.** Keyprint learns the rhythm of how you type a short phrase, then checks whether the next person typing it is really you.

### [▶ Try it live — takes about 30 seconds](https://rahul-sahu.github.io/keystroke-dynamics/)

![Keyprint demo: the learned typing rhythm compared with a new attempt, scored 86% — "That's you."](docs/screenshot.png)

Runs entirely in your browser. Nothing you type is sent or stored.

## Try it

1. **Teach it your rhythm.** Type any phrase you like (6 to 30 characters) five times at your normal pace.
2. **Check it's you.** Type it once more and get a match score.
3. **Try to fool it.** Hand the keyboard to a friend, or type slower, faster, or with one finger.

A live chart shows every keystroke as a block, so you can see your own rhythm repeat.

Typos are fine. Fix them with Backspace, or leave a small one in (about one per five characters): Keyprint lines your text up with the phrase and skips the timings around the mistake.

## How it works

Keystroke dynamics is the study of *how* someone types, not *what* they type.

1. **Measure.** Each keystroke gives two timings: **dwell time** (how long the key is held) and **flight time** (the gap until the next key is pressed).
2. **Learn.** From five samples, Keyprint averages each timing and measures how much it naturally varies for you.
3. **Compare.** A new attempt is scored with the *scaled Manhattan distance*: how far each timing lands from your average, measured in units of your own variation. The pass mark adapts to how consistent you were while training.

This method is simple and was among the best performers in a well-known benchmark of keystroke-dynamics detectors ([Killourhy & Maxion, 2009](https://www.cs.cmu.edu/~keystroke/)).

### Where it's used

- **Fraud checks.** Banks compare how you type a login with how you usually do.
- **Continuous sign-in.** Systems can notice when a different person takes over a session.
- **Bot and agent detection.** Scripts and AI agents type with a rhythm that doesn't look human, or doesn't look like you.

### Limitations

- Your rhythm shifts when you're tired, injured, or on a different keyboard.
- Five samples are enough for a demo, not for real security.
- On-screen phone keyboards don't report how long keys are held, so it works best with a physical keyboard.
- It's best as a quiet second signal alongside a password, not a replacement for one.

## Run it locally

No build step and no dependencies:

```sh
git clone https://github.com/rahul-sahu/keystroke-dynamics.git
cd keystroke-dynamics
python3 -m http.server 8000   # then open http://localhost:8000
```

## Project structure

| File | What it does |
| --- | --- |
| `index.html` | The page: intro, 3-step demo, explainer |
| `style.css` | Styles |
| `model.js` | Timing features, training and scoring (no DOM, also runs in Node) |
| `app.js` | Captures keystrokes, runs the demo flow, draws the rhythm chart |

Hosted on GitHub Pages from the `master` branch.

## Author

Built by [Rahul Sahu](https://rahul-sahu.github.io) · [LinkedIn](https://www.linkedin.com/in/rahul-sahu)
