/* =====================================================
   TRUST GAME — script.js
   Start Overlay + Core Game Logic (Round 1)
   No psychological lie mechanics yet.
   ===================================================== */

'use strict';

/* ─────────────────────────────────────────────────────
   1. DOM REFERENCES
───────────────────────────────────────────────────── */
const DOM = {
  // Overlay
  startOverlay: document.getElementById('start-overlay'),
  btnEnter: document.getElementById('btn-enter'),

  // HUD
  canvas: document.getElementById('particle-canvas'),
  scoreValue: document.getElementById('score-value'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  iconExpand: document.getElementById('icon-expand'),
  iconCompress: document.getElementById('icon-compress'),
  flashOverlay: document.getElementById('flash-overlay'),

  // Game arena
  gameArena: document.getElementById('game-arena'),
  timerRing: document.getElementById('timer-ring'),
  timerWrapper: document.getElementById('timer-wrapper'),
  countdownNumber: document.getElementById('countdown-number'),
  instructionText: document.getElementById('instruction-text'),
  feedbackText: document.getElementById('feedback-text'),
  ruleBanner: document.getElementById('rule-banner'),
  buttonRow: document.getElementById('button-row'),
  btnRed: document.getElementById('btn-red'),
  btnBlue: document.getElementById('btn-blue'),
  btnGreen: document.getElementById('btn-green'),
};

/* ─────────────────────────────────────────────────────
   2. CONSTANTS
───────────────────────────────────────────────────── */
const TIMER_DURATION = 5;                          // seconds per round
const RING_RADIUS = 100;                        // matches SVG r attribute
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS; // ≈ 628.318
const COLORS = ['red', 'blue', 'green'];

/* ─────────────────────────────────────────────────────
   MODULE R — SOUND ENGINE
   Thin wrapper around HTMLAudioElement.
   currentTime=0 before every play() allows rapid re-triggering.
   .catch(()=>{}) silences autoplay-policy rejections gracefully.
   Volumes balanced so hover < click < correct/wrong < glitch.
───────────────────────────────────────────────────── */
const Sound = {
  click: new Audio('./sounds/click.mp3'),
  hover: new Audio('./sounds/hover.mp3'),
  correct: new Audio('./sounds/correct.mp3'),
  wrong: new Audio('./sounds/wrong.mp3'),
  glitch: new Audio('./sounds/glitch.mp3'),

  init() {
    this.click.volume = 0.5;
    this.hover.volume = 0.25;
    this.correct.volume = 0.6;
    this.wrong.volume = 0.6;
    this.glitch.volume = 0.7;
  },

  /** Called once inside a user-gesture to lift the browser autoplay block. */
  unlock() {
    Object.values(this).forEach(snd => {
      if (!(snd instanceof Audio)) return;
      snd.volume = snd.volume; // touch property to satisfy some browsers
      snd.play().then(() => {
        snd.pause();
        snd.currentTime = 0;
      }).catch(() => { });
    });
  },

  play(name) {
    const snd = this[name];
    if (!snd) return;
    try {
      snd.pause();           // stop any overlapping instance
      snd.currentTime = 0;
      snd.play();
    } catch (e) {
      console.warn('Sound play blocked:', name);
    }
  }
};

/* Button hover sounds — wired once, never duplicated */
[document.getElementById('btn-red'),
document.getElementById('btn-blue'),
document.getElementById('btn-green')].forEach(btn => {
  if (!btn) return;
  btn.addEventListener('mouseenter', () => {
    if (gameState === 'playing') Sound.play('hover');
  });
});

/* ─────────────────────────────────────────────────────
   3. GAME STATE
───────────────────────────────────────────────────── */
const state = {
  score: 0,
  currentColor: null,   // the WORD shown this round
  inkColor: null,   // the ink colour applied to the text
  correctAnswer: null,   // single source of truth — set in applyMechanic()
  activeMechanic: 'basic',// mechanic that ran this round
  roundActive: false,  // true ONLY while timer is live and input is valid
  roundInProgress: false,  // lock: true from startRound() until beginCountdown() fires
  roundId: 0,      // incremented every startRound(); guards stale callbacks
  timerStart: null,
  timerRAF: null,
  timerRunning: false,
  hesitateShown: false,
  // NOTE: no persistent mechanic-rule flags. followTextColor banner logic
  // is derived per-round from score vs. MECHANIC_THRESHOLDS (see applyMechanic).
  followTextColorAnnounced: false,  // banner shown once this session; reset by resetGame()
  correctStreak: 0,      // consecutive correct; forces hardest mechanic at 3
  falseVictoryTriggered: false,  // score-20 cutscene; reset by resetGame()
  timerDurationScale: 1.0,    // multiplied into TIMER_DURATION; 0.9 post-victory

  // ── Psych tracking (MODULE N) ──
  roundStartTime: 0,      // performance.now() snapshot when input opens
  lastPressedButtons: [],     // rolling history of last 3 presses
  commentaryStreak: 0,      // mirrors correctStreak for commentary decisions
};

/**
 * Global game-state machine.
 * Valid values: 'idle' | 'playing' | 'falseVictory' | 'paused'
 * Guards timer tick and button input at the engine level.
 */
let gameState = 'idle';

/* ═══════════════════════════════════════════════════════
   MODULE A — SVG TICK MARKS
   Decorative graduation marks around the timer ring.
═══════════════════════════════════════════════════════ */
function buildTickMarks() {
  const group = document.getElementById('tick-marks');
  const CX = 110, CY = 110, INNER = 88, OUTER = 96;
  const numTicks = 60;

  for (let i = 0; i < numTicks; i++) {
    const angle = (i / numTicks) * 2 * Math.PI - Math.PI / 2;
    const isMajor = i % 5 === 0;
    const r1 = isMajor ? INNER - 4 : INNER;
    const r2 = OUTER + (isMajor ? 4 : 0);

    const x1 = CX + r1 * Math.cos(angle);
    const y1 = CY + r1 * Math.sin(angle);
    const x2 = CX + r2 * Math.cos(angle);
    const y2 = CY + r2 * Math.sin(angle);

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1.toFixed(2));
    line.setAttribute('y1', y1.toFixed(2));
    line.setAttribute('x2', x2.toFixed(2));
    line.setAttribute('y2', y2.toFixed(2));
    line.setAttribute('stroke', isMajor ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.07)');
    line.setAttribute('stroke-width', isMajor ? '1.5' : '0.8');
    line.setAttribute('stroke-linecap', 'round');
    group.appendChild(line);
  }
}

/* ═══════════════════════════════════════════════════════
   MODULE B — COUNTDOWN TIMER
═══════════════════════════════════════════════════════ */

/**
 * Updates the SVG ring and digit for the current elapsed time.
 * @param {number} elapsed   ms elapsed since timer start
 * @param {number} duration  total round duration in ms
 */
function updateTimerVisuals(elapsed, duration) {
  const progress = Math.min(elapsed / duration, 1);
  const remaining = Math.max(duration - elapsed, 0);
  const secondsLeft = Math.ceil(remaining / 1000);

  // Drain ring clockwise
  DOM.timerRing.style.strokeDashoffset = (CIRCUMFERENCE * progress).toFixed(3);

  // Digit pop each second
  if (DOM.countdownNumber.textContent !== String(secondsLeft)) {
    DOM.countdownNumber.textContent = secondsLeft;
    triggerTickAnimation();
  }

  // Urgent red state below 1.5 s
  DOM.timerWrapper.classList.toggle('urgent', remaining <= 1500);

  // ── Hesitation trigger: fires once when < 1 000 ms remains ──
  if (state.roundActive && remaining < 1000 && !state.hesitateShown) {
    state.hesitateShown = true;
    showFeedback('Hesitating?', 'hesitate', 1800);
  }
}

/** Scale-pop animation on the countdown digit */
function triggerTickAnimation() {
  DOM.countdownNumber.classList.remove('tick');
  void DOM.countdownNumber.offsetWidth;
  DOM.countdownNumber.classList.add('tick');
  setTimeout(() => DOM.countdownNumber.classList.remove('tick'), 200);
}

/**
 * Starts a fresh countdown for one round.
 * Calls onTimerExpired() when time runs out.
 *
 * The tick() closure captures roundId at birth and self-aborts
 * if state.roundId has changed — this eliminates the ghost-timer
 * race where a stale RAF frame fires after the next round began.
 */
function startCountdown() {
  stopCountdown();

  // Snapshot the round this timer belongs to.
  // If roundId changes while we are running, we are a ghost — abort.
  const myRoundId = state.roundId;

  // Chaos Distortion — adaptive timer instability
  let baseDuration = TIMER_DURATION * state.timerDurationScale * 1000;

  // Speed up slightly when player is on a confident streak
  if (state.commentaryStreak >= 4) {
    baseDuration *= 0.85; // 15% faster when confident
  }

  // Random micro-jitter (±5%) to make timing subtly unpredictable
  const jitter = 1 + (Math.random() * 0.1 - 0.05);
  const duration = baseDuration * jitter;

  state.timerRunning = true;
  state.timerStart = performance.now();

  // Reset ring visuals immediately
  DOM.timerWrapper.classList.remove('urgent', 'success');
  updateTimerVisuals(0, duration);

  function tick(now) {
    // Bail if the timer was stopped OR we are a stale tick from a previous round
    if (!state.timerRunning) return;
    if (state.roundId !== myRoundId) return; // ghost — a new round already started
    if (gameState !== 'playing') return; // engine is paused / in cutscene

    const elapsed = now - state.timerStart;
    updateTimerVisuals(elapsed, duration);

    if (elapsed < duration) {
      state.timerRAF = requestAnimationFrame(tick);
    } else {
      onTimerExpired(myRoundId);
    }
  }

  state.timerRAF = requestAnimationFrame(tick);
}

/** Stops the running timer loop without triggering expiry. */
function stopCountdown() {
  state.timerRunning = false;
  if (state.timerRAF) {
    cancelAnimationFrame(state.timerRAF);
    state.timerRAF = null;
  }
  DOM.timerWrapper.classList.remove('urgent');
}

/* ═══════════════════════════════════════════════════════
   MODULE C — SCORE DISPLAY
═══════════════════════════════════════════════════════ */

/**
 * Updates score in state and DOM with a bump animation.
 * @param {number} newScore
 */
function setScore(newScore) {
  state.score = newScore;
  DOM.scoreValue.textContent = newScore;

  DOM.scoreValue.classList.remove('bump');
  void DOM.scoreValue.offsetWidth;
  DOM.scoreValue.classList.add('bump');
  setTimeout(() => DOM.scoreValue.classList.remove('bump'), 300);
}

/* ═══════════════════════════════════════════════════════
   MODULE D — VISUAL FEEDBACK
═══════════════════════════════════════════════════════ */

/**
 * Flashes the full-screen overlay in the given colour.
 * @param {'red'|'blue'|'green'} color
 */
function triggerFlash(color) {
  DOM.flashOverlay.className = '';
  void DOM.flashOverlay.offsetWidth;
  DOM.flashOverlay.classList.add(`flash-${color}`);
}

/**
 * Shakes the game arena to signal a wrong answer.
 */
function triggerShake() {
  Sound.play('glitch');
  DOM.gameArena.classList.remove('shake');
  void DOM.gameArena.offsetWidth;
  DOM.gameArena.classList.add('shake');
  setTimeout(() => DOM.gameArena.classList.remove('shake'), 500);
}

/* ═══════════════════════════════════════════════════════
   MODULE E — CORE GAME LOGIC
═══════════════════════════════════════════════════════ */

/**
 * Picks a random colour from COLORS and returns it.
 * @returns {'red'|'blue'|'green'}
 */
function pickRandomColor() {
  const randomIndex = Math.floor(Math.random() * COLORS.length);
  return COLORS[randomIndex];
}

/**
 * Full session reset. Clears all timers, resets all state to defaults,
 * sets gameState = 'playing', and starts a fresh round.
 * Call this to restart from any state (false victory, game over, etc.).
 */
function resetGame() {
  console.log('[Engine] resetGame() called');

  stopCountdown();
  hideFeedback();

  // ── Full state wipe: every field reset so no mechanic state leaks between sessions ──
  state.score = 0;
  state.currentColor = null;
  state.inkColor = null;
  state.correctAnswer = null;
  state.activeMechanic = 'basic';
  state.roundActive = false;
  state.roundInProgress = false; // release lock on reset
  state.roundId = 0;
  state.hesitateShown = false;
  state.followTextColorAnnounced = false;
  state.correctStreak = 0;
  state.timerDurationScale = 1.0;
  state.roundStartTime = 0;
  state.lastPressedButtons = [];
  state.commentaryStreak = 0;
  state.falseVictoryTriggered = false;

  DOM.scoreValue.textContent = '0';
  DOM.timerWrapper.classList.remove('success', 'urgent');
  DOM.timerRing.style.strokeDashoffset = '0';

  gameState = 'playing';
  startRound();
}

/**
 * Updates the instruction text with a smooth cross-fade.
 * Always routes through here — never set instructionText directly.
 *
 * @param {string} text       The text to display
 * @param {string} [color=''] CSS color string; empty string resets to CSS default
 */
function setInstruction(text, color = '') {
  const el = DOM.instructionText;

  // Fade out
  el.classList.add('cmd-fade-out');

  setTimeout(() => {
    // Swap content while invisible
    el.textContent = text;
    el.style.color = color;

    // Fade back in
    el.classList.remove('cmd-fade-out');
  }, 185); // matches the 0.18s CSS transition
}

/**
 * Begins a new game round:
 *  - Picks a target colour
 *  - Updates instruction text
 *  - Resets and starts the countdown timer
 *  - Enables button input
 */
function startRound() {
  if (gameState !== 'playing') {
    console.warn(`[startRound] Blocked — gameState is '${gameState}'`);
    return;
  }
  // Round lock: prevents double-start from rapid async paths.
  // Released inside beginCountdown() once input is truly armed.
  if (state.roundInProgress) {
    console.warn('[startRound] Blocked — round already in progress');
    return;
  }
  state.roundInProgress = true;

  state.roundId++;
  console.log(`[Round ${state.roundId}] Starting new round.`);

  // ── 2. Tear down previous timer completely ──
  stopCountdown();

  // ── 3. Reset per-round state ──
  const newColor = pickRandomColor();
  state.currentColor = newColor;
  console.log('New Round Color:', state.currentColor);
  state.roundActive = false;  // beginCountdown() inside applyMechanic sets true
  state.correctAnswer = null;   // null until applyMechanic commits a value
  state.hesitateShown = false;

  // ── 4. Clear visual state ──
  hideFeedback();
  DOM.timerWrapper.classList.remove('success');
  DOM.buttonRow.style.pointerEvents = 'auto'; // safety: always restore on new round
  resetButtonDrift(); // Chaos: snap buttons back to neutral on each new round

  // ── 5. Select mechanic, configure answer, start timer ──
  const mechanic = pickMechanic();
  applyMechanic(mechanic);
}

/**
 * Called when the player presses the correct button.
 * Increments score + streak, runs psych commentary, then starts the next round.
 */
function onCorrectAnswer() {
  Sound.play('correct');
  navigator.vibrate?.(30); // subtle haptic where supported
  state.roundActive = false;
  stopCountdown();

  // ── Reaction time ──
  const reactionMs = performance.now() - state.roundStartTime;

  // ── Visual feedback ──
  DOM.timerWrapper.classList.add('success');
  DOM.timerRing.style.strokeDashoffset = '0';
  triggerFlash(state.currentColor);

  // ── Score + streak ──
  state.correctStreak++;
  state.commentaryStreak++;
  setScore(state.score + 1);
  console.log(`[Round ${state.roundId}] Correct! score=${state.score} streak=${state.correctStreak} reaction=${reactionMs.toFixed(0)}ms`);

  // ── Standard feedback then adaptive commentary ──
  showFeedback(pickFrom(FEEDBACK.correct), 'correct', 800);
  // Commentary fires 900 ms later, replacing the standard message
  const snapStreak = state.commentaryStreak;
  const snapPressed = state.lastPressedButtons.slice();
  setTimeout(() => showPsychCommentary(reactionMs, snapStreak, snapPressed, 'correct'), 900);

  // ── False victory intercept at score ≥ 20 (fires once per session) ──
  if (state.score >= 20 && !state.falseVictoryTriggered) {
    state.falseVictoryTriggered = true;
    console.log('[FalseVictory] Score >= 20 — triggering sequence');
    triggerFalseVictory();
    return; // startRound() is called by triggerFalseVictory() at the end
  }

  // ── Normal path: micro-delay lets rendering flush before next round ──
  setTimeout(() => {
    if (gameState === 'playing') startRound();
  }, 50);
}


/**
 * Called when the player presses the wrong button.
 * Resets score + streak, shows feedback, then starts the next round after
 * a 600ms delay so the feedback is visible before the UI resets.
 */
function onWrongAnswer() {
  Sound.play('wrong');
  state.roundActive = false;
  stopCountdown();

  const reactionMs = performance.now() - state.roundStartTime;

  triggerFlash('red');
  triggerShake();

  // Reset score AND streak on any failure
  const snapStreak = state.commentaryStreak;
  const snapPressed = state.lastPressedButtons.slice();
  state.correctStreak = 0;
  state.commentaryStreak = 0;
  setScore(0);
  console.log(`[Round ${state.roundId}] Wrong! score reset. streak reset.`);

  showFeedback(pickFrom(FEEDBACK.wrong), 'wrong', 800);
  setInstruction('WRONG!', '#ff2d55');
  setTimeout(() => showPsychCommentary(reactionMs, snapStreak, snapPressed, 'wrong'), 900);

  // Micro-delay lets rendering flush; roundInProgress lock prevents double-calls.
  setTimeout(() => {
    if (gameState === 'playing') startRound();
  }, 50);
}

/**
 * Called when the countdown reaches zero.
 * The ownerRoundId parameter proves this expiry belongs to the
 * current round — if the round advanced already, we are a ghost.
 * @param {number} ownerRoundId  The roundId that started this timer
 */
function onTimerExpired(ownerRoundId) {
  // Double-guard: roundActive check AND roundId check
  if (!state.roundActive) return; // already handled
  if (state.roundId !== ownerRoundId) return; // ghost from a previous round
  Sound.play('wrong');

  state.roundActive = false;

  DOM.countdownNumber.textContent = '0';
  DOM.timerWrapper.classList.remove('urgent');

  triggerFlash('red');
  triggerShake();

  const snapStreak = state.commentaryStreak;
  const snapPressed = state.lastPressedButtons.slice();
  state.correctStreak = 0;
  state.commentaryStreak = 0;
  setScore(0);
  console.log(`[Round ${state.roundId}] Expired! score reset. streak reset.`);

  showFeedback(pickFrom(FEEDBACK.wrong), 'wrong', 800);
  setInstruction('TOO SLOW!', '#ff2d55');
  setTimeout(() => showPsychCommentary(null, snapStreak, snapPressed, 'timeout'), 900);

  // Micro-delay lets rendering flush; roundInProgress lock prevents double-calls.
  setTimeout(() => {
    if (gameState === 'playing') startRound();
  }, 50);
}


/**
 * Handles a player's button press.
 * ONLY processes when gameState === 'playing' AND the round is active.
 * Validation is a single comparison against state.correctAnswer — the rule
 * is never re-evaluated here.
 * @param {string} pressedColor  The data-color value of the pressed button
 */
function handleButtonClick(pressedColor) {
  if (gameState !== 'playing') return;  // block during cutscenes / paused
  if (!state.roundActive) return;   // block during mechanic setup phases
  if (!state.correctAnswer || typeof state.correctAnswer !== 'string') {
    console.warn('Invalid correctAnswer detected:', state.correctAnswer);
    return;
  }
  Sound.play('click');

  // ── Diagnostic logs ──
  console.log('Mechanic:', state.activeMechanic);
  console.log('Correct Answer:', state.correctAnswer);
  console.log('Clicked:', pressedColor);

  // Track for psych commentary (rolling last-3 history)
  state.lastPressedButtons.push(pressedColor);
  if (state.lastPressedButtons.length > 3) state.lastPressedButtons.shift();

  if (pressedColor === state.correctAnswer) {
    onCorrectAnswer();
  } else {
    onWrongAnswer();
  }
}

// Wire all three buttons via event delegation
DOM.buttonRow.addEventListener('click', (e) => {
  const btn = e.target.closest('.neon-btn');
  if (!btn) return;
  handleButtonClick(btn.dataset.color);
});

/* ═══════════════════════════════════════════════════════
   MODULE L — ROUND MECHANIC SYSTEM
   Mechanic types (round-scoped, no persistent rule flags):
     'basic'           score ≥  0  — word + ink match; answer = word
     'colorConflict'   score ≥  5  — word vs ink mismatch; answer = word (trust the text)
     'followTextColor' score ≥ 10  — word vs ink mismatch; answer = ink colour
     'memory'          score ≥ 15  — ink revealed 1.2 s then hidden; answer = recalled ink

   Key invariant: correctAnswer is written ONCE per round inside applyMechanic().
   handleButtonClick() only reads it, never recomputes it.
═══════════════════════════════════════════════════════ */

/**
 * Unlock thresholds for each mechanic (score ≥ value to enter the pool).
 * This is the single source of truth for difficulty gating.
 */
const MECHANIC_THRESHOLDS = {
  basic: 0,
  colorConflict: 5,
  followTextColor: 10,
  memory: 15,
};

/**
 * Selects a mechanic for this round.
 * Uses score-gated pools + a streak override at 3 consecutive corrects.
 * Returns one of: 'basic' | 'colorConflict' | 'followTextColor' | 'memory'
 *
 * Weighting: 'basic' has 2 tickets so it stays common at low scores.
 * Every additional unlocked mechanic gets 1 ticket.
 *
 * @returns {'basic'|'colorConflict'|'followTextColor'|'memory'}
 */
function pickMechanic() {
  const score = state.score;

  // ── Streak override: 3 consecutive corrects forces the hardest unlocked mechanic ──
  if (state.correctStreak >= 3) {
    state.correctStreak = 0; // consume now so it doesn’t trigger again next round
    const forced =
      score >= MECHANIC_THRESHOLDS.memory ? 'memory'
        : score >= MECHANIC_THRESHOLDS.followTextColor ? 'followTextColor'
          : score >= MECHANIC_THRESHOLDS.colorConflict ? 'colorConflict'
            : 'basic';
    console.log(`[Round ${state.roundId}] Streak override! Forcing mechanic: ${forced}`);
    return forced;
  }

  // ── Normal weighted pool ──
  const pool = ['basic', 'basic']; // basic always has extra weight
  if (score >= MECHANIC_THRESHOLDS.colorConflict) pool.push('colorConflict');
  if (score >= MECHANIC_THRESHOLDS.followTextColor) pool.push('followTextColor');
  if (score >= MECHANIC_THRESHOLDS.memory) pool.push('memory');

  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Configures one round for the chosen mechanic.
 *
 * EACH CALL:
 *   - Writes state.activeMechanic and state.correctAnswer ONCE
 *   - Sets up the instruction UI
 *   - Calls beginCountdown() (immediately or deferred) to arm input
 *
 * No mechanic leaks state to future rounds. The only session-level
 * flag used here is state.followTextColorAnnounced (one-time banner),
 * which is reset by resetGame().
 *
 * @param {'basic'|'colorConflict'|'followTextColor'|'memory'} mechanic
 */
function applyMechanic(mechanic) {
  state.activeMechanic = mechanic;


  // Snapshot current round ID so deferred callbacks can self-abort
  // if startRound() has been called again in the meantime.
  const myRoundId = state.roundId;

  /**
   * Arms input and starts the countdown.
   * Only called when the round is visually ready.
   */
  function beginCountdown() {
    if (state.roundId !== myRoundId) return; // stale — another round already started
    if (gameState !== 'playing') return; // engine paused mid-transition
    // Release the round lock — startRound() can now be called again after this round ends
    state.roundInProgress = false;
    state.roundActive = true;
    state.roundStartTime = performance.now();
    DOM.buttonRow.style.pointerEvents = 'auto';
    applyButtonDrift();
    console.log('Mechanic:', mechanic);
    console.log('Correct:', state.correctAnswer);
    startCountdown();
  }

  switch (mechanic) {

    /* -----------------------------------------------------------------------
       BASIC
       Word and ink match. correctAnswer = the word/colour shown.
       No mismatch, no deception. Pure reaction test.
    ----------------------------------------------------------------------- */
    case 'basic': {
      const color = state.currentColor;
      state.inkColor = color;
      state.correctAnswer = color;           // only written here
      const lockedAnswer = state.correctAnswer; state.correctAnswer = lockedAnswer;
      setInstruction(`PRESS  ${color.toUpperCase()}`, colorToHex(color));
      beginCountdown();
      break;
    }

    /* -----------------------------------------------------------------------
       COLOR CONFLICT (formerly 'stroop')
       Word and ink disagree. correctAnswer = THE WORD (trust the text).
       ink colour is a distractor.
    ----------------------------------------------------------------------- */
    case 'colorConflict': {
      const word = state.currentColor;
      const ink = pickConflictColor(word);
      state.inkColor = ink;
      state.correctAnswer = word;             // follow the WORD
      const lockedAnswer = state.correctAnswer; state.correctAnswer = lockedAnswer;
      setInstruction(`PRESS  ${word.toUpperCase()}`, colorToHex(ink));
      beginCountdown();
      break;
    }

    /* -----------------------------------------------------------------------
       FOLLOW TEXT COLOR
       Word and ink disagree. correctAnswer = THE INK COLOUR (follow the ink).
       Phase 1 (0ms):   brief "FOLLOW TEXT COLOUR" instruction — no timer yet
       Phase 2 (800ms): coloured PRESS instruction + timer armed
       No pointer-blocking, no session flag, no banner race condition.
    ----------------------------------------------------------------------- */
    case 'followTextColor': {
      const word = state.currentColor;
      const ink = pickConflictColor(word);

      const lockedWord = word;
      const lockedInk = ink;

      state.inkColor = lockedInk;
      state.correctAnswer = lockedInk;  // follow the INK — written once, immutable

      function startMechanic() {
        if (state.roundId !== myRoundId) return;

        setInstruction(
          'FOLLOW TEXT COLOUR',
          'rgba(255,255,255,0.6)'
        );

        setTimeout(() => {
          if (state.roundId !== myRoundId) return;

          setInstruction(
            `PRESS  ${lockedWord.toUpperCase()}`,
            colorToHex(lockedInk)
          );

          beginCountdown();
        }, 800);
      }

      startMechanic();
      break;
    }

    /* -----------------------------------------------------------------------
       MEMORY
       Ink is revealed for 1.2 s, then hidden. correctAnswer = recalled ink.
       Input is blocked during the reveal phase.
    ----------------------------------------------------------------------- */
    case 'memory': {
      const color = state.currentColor;
      state.inkColor = color;
      state.correctAnswer = color;
      const lockedAnswer = state.correctAnswer; state.correctAnswer = lockedAnswer;

      // Phase 1 — reveal
      setInstruction(`REMEMBER  ${color.toUpperCase()}`, colorToHex(color));
      Sound.play('glitch'); // memory reveal sting

      // Phase 2 — recall
      setTimeout(() => {
        if (state.roundId !== myRoundId) return;
        setInstruction('PRESS IT', 'rgba(255,255,255,0.6)');
        beginCountdown();
      }, 1200);
      break;
    }
  }
}

/* ═══════════════════════════════════════════════════════
   MODULE K — PSYCHOLOGICAL FEEDBACK TEXT
   Displays short messages below the timer ring.
   All display logic is self-contained here; no game logic
   is altered.
═══════════════════════════════════════════════════════ */

/** Message pools */
const FEEDBACK = {
  correct: ['Good.', 'Obedient.', 'Predictable.', 'Efficient.'],
  wrong: ['You trusted that?', 'Too easy.', 'Think again.', 'Careless.'],
};

/**
 * Picks a random element from an array.
 * @template T
 * @param {T[]} arr
 * @returns {T}
 */
function pickFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Active auto-hide timer handle */
let _feedbackHideTimer = null;

/**
 * Shows a feedback message with fade-in, holds for `duration` ms, then fades out.
 * A new call replaces any in-progress message immediately.
 *
 * @param {string} message   Text to display
 * @param {'correct'|'wrong'|'hesitate'} type  Controls colour via CSS [data-type]
 * @param {number} duration  How long (ms) to hold the message before fading out
 */
function showFeedback(message, type, duration) {
  const el = DOM.feedbackText;

  // Cancel any pending auto-hide
  if (_feedbackHideTimer) {
    clearTimeout(_feedbackHideTimer);
    _feedbackHideTimer = null;
  }

  // Swap content and type instantly (no flicker — CSS transition fades opacity)
  el.textContent = message;
  el.dataset.type = type;

  // Force a reflow so the transition fires even if the element was already visible
  void el.offsetWidth;
  el.classList.add('fb-visible');

  // Schedule fade-out
  _feedbackHideTimer = setTimeout(() => hideFeedback(), duration);
}

/**
 * Fades out the feedback text immediately.
 * Clears content after the CSS transition completes (350 ms).
 */
function hideFeedback() {
  if (_feedbackHideTimer) {
    clearTimeout(_feedbackHideTimer);
    _feedbackHideTimer = null;
  }

  const el = DOM.feedbackText;
  el.classList.remove('fb-visible');

  // Clean up text & data-type after the fade-out transition finishes
  setTimeout(() => {
    if (!el.classList.contains('fb-visible')) {
      el.textContent = '';
      el.dataset.type = '';
    }
  }, 380); // slightly longer than the 0.35s CSS transition
}

/**
 * Displays the rule-switch banner with a fade-in → hold → fade-out animation.
 * The animation is entirely CSS-driven (rule-banner-flash keyframe).
 * @param {string} message  Text to show (e.g. 'NEW RULE: FOLLOW TEXT COLOR')
 */
function showRuleBanner(message) {
  Sound.play('glitch');
  const el = DOM.ruleBanner;
  el.textContent = message;

  // Reset: remove the class, force reflow, re-add to retrigger the animation
  el.classList.remove('rb-show');
  void el.offsetWidth;
  el.classList.add('rb-show');

  // Clean up after animation (1800ms) so the element doesn't block interactions
  setTimeout(() => {
    el.classList.remove('rb-show');
    el.textContent = '';
  }, 1900);
}

/* ═══════════════════════════════════════════════════════
   MODULE F — START OVERLAY
   Fullscreen is requested SYNCHRONOUSLY inside the click handler
   (direct user-gesture call — no await, no setTimeout before it).
   Game start is deferred to the fullscreenchange event so the
   first round only begins once the browser is truly fullscreen.
═══════════════════════════════════════════════════════ */

/**
 * Called once to dismiss the overlay, enter fullscreen, and start the game.
 * Must be wired as a direct click listener — NOT through async wrappers.
 */
function enterGame() {
  Sound.unlock(); // lift autoplay policy block (must be first in user-gesture handler)
  Sound.play('click');
  // ── 1. Request fullscreen IMMEDIATELY (synchronous user-gesture path) ──
  const el = document.documentElement;
  const req = el.requestFullscreen          // standard
    || el.webkitRequestFullscreen    // Safari / older Chrome
    || null;

  if (req) {
    // Bind to the element so `this` is correct for webkit
    req.call(el).catch((err) => {
      // Fullscreen blocked (e.g. cross-origin iframe) — start anyway
      console.warn('[TrustGame] Fullscreen blocked:', err.message);
    });
  }

  // ── 2. Begin overlay fade-out immediately ──
  DOM.startOverlay.classList.add('fade-out');

  // ── 3. Start game after fullscreen activates OR after a safety timeout ──
  //    The fullscreenchange event fires once the browser enters fullscreen.
  //    We only want to call startGame() once, so we use a one-shot handler.
  let gameStarted = false;

  function onFullscreenChange() {
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    if (!gameStarted) {
      gameStarted = true;
      startGame();
    }
  }

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  // Safety: if fullscreen never fires (denied / unsupported), start after fade completes
  setTimeout(() => {
    if (!gameStarted) {
      gameStarted = true;
      startGame();
    }
  }, 850); // slightly longer than the 0.8s CSS transition
}

/**
 * Hides the overlay element and starts the first round.
 */
function startGame() {
  DOM.startOverlay.classList.add('hidden');
  gameState = 'playing'; // unlock the engine before the first startRound()
  startRound();
}

// Wire directly as a synchronous click listener — preserves user-gesture context
DOM.btnEnter.addEventListener('click', enterGame);

// Hover sound on enter button — no gameState guard needed (it's the pre-game overlay)
if (DOM.btnEnter) {
  DOM.btnEnter.addEventListener('mouseenter', () => {
    Sound.play('hover');
  });
}


/* ═══════════════════════════════════════════════════════
   MODULE G — FULLSCREEN TOGGLE (HUD button)
═══════════════════════════════════════════════════════ */
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch((err) => {
      console.warn('[TrustGame] Fullscreen request failed:', err.message);
    });
  } else {
    document.exitFullscreen();
  }
}

function syncFullscreenIcon() {
  const isFs = !!document.fullscreenElement;
  DOM.iconExpand.style.display = isFs ? 'none' : 'block';
  DOM.iconCompress.style.display = isFs ? 'block' : 'none';
}

DOM.btnFullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenIcon);

/* Overlay parallax — gently tracks mouse before game starts */
document.addEventListener('mousemove', (e) => {
  const overlay = document.querySelector('.overlay-center');
  if (!overlay) return;
  const x = (e.clientX / window.innerWidth - 0.5) * 10;
  const y = (e.clientY / window.innerHeight - 0.5) * 10;
  overlay.style.transform = `translate(${x}px, ${y}px)`;
});

// Hover sound on fullscreen button
DOM.btnFullscreen.addEventListener('mouseenter', () => {
  Sound.play('hover');
});

/* ═══════════════════════════════════════════════════════
   MODULE H — AMBIENT PARTICLE SYSTEM
═══════════════════════════════════════════════════════ */
const ParticleSystem = (() => {
  const ctx = DOM.canvas.getContext('2d');
  let particles = [];
  let rafId;

  const CONFIG = {
    count: 80,
    minRadius: 0.6,
    maxRadius: 2.2,
    minSpeed: 0.08,
    maxSpeed: 0.35,
    colors: ['#00f5ff', '#bf00ff', '#007aff', '#39ff14', '#ff2d55'],
    minOpacity: 0.15,
    maxOpacity: 0.65,
    connectDist: 120,
  };

  const rand = (min, max) => Math.random() * (max - min) + min;

  function createParticle() {
    return {
      x: rand(0, DOM.canvas.width),
      y: rand(0, DOM.canvas.height),
      vx: rand(-CONFIG.maxSpeed, CONFIG.maxSpeed),
      vy: rand(-CONFIG.maxSpeed, CONFIG.maxSpeed) || CONFIG.minSpeed,
      r: rand(CONFIG.minRadius, CONFIG.maxRadius),
      color: CONFIG.colors[Math.floor(Math.random() * CONFIG.colors.length)],
      opacity: rand(CONFIG.minOpacity, CONFIG.maxOpacity),
    };
  }

  function resize() {
    DOM.canvas.width = window.innerWidth;
    DOM.canvas.height = window.innerHeight;
  }

  function drawConnections() {
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist < CONFIG.connectDist) {
          ctx.beginPath();
          ctx.strokeStyle = `rgba(0,245,255,${(1 - dist / CONFIG.connectDist) * 0.12})`;
          ctx.lineWidth = 0.6;
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.stroke();
        }
      }
    }
  }

  function update() {
    ctx.clearRect(0, 0, DOM.canvas.width, DOM.canvas.height);
    drawConnections();

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < -10) p.x = DOM.canvas.width + 10;
      if (p.x > DOM.canvas.width + 10) p.x = -10;
      if (p.y < -10) p.y = DOM.canvas.height + 10;
      if (p.y > DOM.canvas.height + 10) p.y = -10;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.opacity;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    rafId = requestAnimationFrame(update);
  }

  function start() {
    resize();
    particles = Array.from({ length: CONFIG.count }, createParticle);
    update();

    window.addEventListener('resize', () => {
      resize();
      particles.forEach((p) => {
        p.x = rand(0, DOM.canvas.width);
        p.y = rand(0, DOM.canvas.height);
      });
    });
  }

  return { start };
})();

/* ═══════════════════════════════════════════════════════
   MODULE I — UTILITY
═══════════════════════════════════════════════════════ */

/**
 * Converts a colour name to its neon hex value.
 * @param {'red'|'blue'|'green'} name
 * @returns {string} hex colour
 */
function colorToHex(name) {
  const map = { red: '#ff2d55', blue: '#007aff', green: '#39ff14' };
  return map[name] ?? '#ffffff';
}

/**
 * Picks a random colour from COLORS that is NOT the excluded value.
 * Used for the Stroop effect — guarantees the ink colour ≠ word meaning.
 *
 * @param {'red'|'blue'|'green'} exclude  The colour to avoid
 * @returns {'red'|'blue'|'green'}
 */
function pickConflictColor(exclude) {
  const others = COLORS.filter((c) => c !== exclude);
  return others[Math.floor(Math.random() * others.length)];
}

/* ═══════════════════════════════════════════════════════
   MODULE J — KEYBOARD SHORTCUTS
═══════════════════════════════════════════════════════ */
document.addEventListener('keydown', (e) => {
  switch (e.key) {
    case 'f':
    case 'F':
      toggleFullscreen();
      break;

    // Optional: allow keyboard play with R / B / G
    case 'r':
    case 'R':
      handleButtonClick('red');
      break;
    case 'b':
    case 'B':
      handleButtonClick('blue');
      break;
    case 'g':
    case 'G':
      handleButtonClick('green');
      break;

    // Enter / Space also confirm from overlay
    case 'Enter':
    case ' ':
      if (!DOM.startOverlay.classList.contains('hidden') &&
        !DOM.startOverlay.classList.contains('fade-out')) {
        e.preventDefault();
        enterGame();
      }
      break;
  }
});


/* ═══════════════════════════════════════════════════════
   MODULE N — ADAPTIVE PSYCHOLOGICAL COMMENTARY
   Analyses each round’s reaction time, streak, and button history
   to produce personalised taunting messages.
   Commentary fires ~900 ms after a round ends, after the standard
   feedback has had its moment. Uses the existing showFeedback()
   pipeline — no new UI elements needed.
═══════════════════════════════════════════════════════ */

/**
 * Chooses and displays a short psychological comment based on:
 *  - reactionMs  : ms from input-open to button press (null if timeout)
 *  - streak      : number of consecutive correct answers just before this round ended
 *  - lastButtons : last 3 button presses (BEFORE this round’s press, for history)
 *  - outcome     : 'correct' | 'wrong' | 'timeout'
 *
 * Rules are evaluated in priority order; the FIRST match wins.
 *
 * @param {number|null} reactionMs
 * @param {number}      streak
 * @param {string[]}    lastButtons
 * @param {string}      outcome
 */
function showPsychCommentary(reactionMs, streak, lastButtons, outcome) {
  let msg = null;
  let type = 'hesitate'; // CSS type for the feedback element

  // ── Priority 1: streak-based (overrides everything) ──
  if (streak >= 5) {
    msg = 'Confidence rising.';
    type = 'correct';
  }

  // ── Priority 2: button history – predictable pattern ──
  if (!msg && lastButtons.length === 3 &&
    lastButtons[0] === lastButtons[1] &&
    lastButtons[1] === lastButtons[2]) {
    msg = 'Predictable.';
    type = 'wrong';
  }

  // ── Priority 3: reaction time ──
  if (!msg && reactionMs !== null) {
    if (reactionMs < 500) {
      msg = 'Impulsive.';
      type = 'wrong';
    } else if (reactionMs > 3000) {
      msg = 'Hesitation detected.';
      type = 'hesitate';
    }
  }

  // ── Priority 4: timeout-specific ──
  if (!msg && outcome === 'timeout') {
    msg = 'Froze.';
    type = 'hesitate';
  }

  if (msg) {
    console.log(`[Psych] Commentary: "${msg}" (reaction=${reactionMs?.toFixed(0)}ms, streak=${streak})`);
    showFeedback(msg, type, 1600);
  }
}

/* ═══════════════════════════════════════════════════════
   MODULE M — FALSE VICTORY BETRAYAL SEQUENCE
   A one-time psychological cutscene at score 20.
   Pauses the engine (gameState = 'falseVictory'), plays a four-phase
   betrayal narrative, then resumes with 10% shorter timer.
   Self-contained: overlay created + destroyed entirely in JS.
═══════════════════════════════════════════════════════ */

/**
 * Crossfades the overlay text element to a new message.
 * @param {HTMLElement} el
 * @param {string}      msg
 * @param {string}      [clr='']
 */
function _fvSetText(el, msg, clr = '') {
  el.style.opacity = '0';
  setTimeout(() => {
    el.textContent = msg;
    if (clr) el.style.color = clr;
    el.style.opacity = '1';
  }, 400);
}

/**
 * Rapid red screen-flicker for dramatic effect.
 * @param {number} count
 * @param {number} interval  ms between flashes
 */
function _fvFlicker(count, interval) {
  let fired = 0;
  const id = setInterval(() => {
    triggerFlash('red');
    fired++;
    if (fired >= count) clearInterval(id);
  }, interval);
}

/**
 * False-victory betrayal cutscene:
 *   Phase 1 (0 s)     — "YOU WIN."
 *   Phase 2 (3 s)     — "You believed that?"
 *   Phase 3 (6 s)     — flicker (0.5 s) → "Did you really think it would be that easy?"
 *   Phase 4 (9.5 s)   — screen shake, overlay fades, timer speed − 10%, resume
 */
function triggerFalseVictory() {
  gameState = 'falseVictory';
  state.roundActive = false;
  stopCountdown();
  hideFeedback();
  console.log('[FalseVictory] gameState → falseVictory');

  // ── Build overlay ──
  const overlay = document.createElement('div');
  overlay.className = 'fv-overlay';

  const textEl = document.createElement('p');
  textEl.className = 'fv-text';
  textEl.textContent = 'YOU WIN.';
  overlay.appendChild(textEl);
  document.body.appendChild(overlay);

  requestAnimationFrame(() => overlay.classList.add('fv-visible'));

  // Phase 2 — t = 3 s : betrayal
  setTimeout(() => {
    Sound.play('glitch');
    _fvSetText(textEl, 'You believed that?');
  }, 3000);

  // Phase 3 — t = 6 s : flicker then crushing truth
  setTimeout(() => {
    Sound.play('glitch');
    _fvFlicker(5, 100); // 5 rapid flashes over 0.5 s

    // playDevilLaugh();

    setTimeout(() => {
      _fvSetText(textEl, 'Did you really think it would be that easy?', 'rgba(255,255,255,0.65)');
    }, 600); // after flicker settles
  }, 6000);

  // Phase 4 — t = 9.5 s : shake, fade, resume
  setTimeout(() => {
    triggerShake(); // slight screen shake

    overlay.classList.remove('fv-visible');
    setTimeout(() => {
      document.body.removeChild(overlay);

      state.timerDurationScale = 0.9;
      gameState = 'playing';
      console.log('[FalseVictory] Resuming. timerDurationScale=0.9, gameState=playing');

      startRound();
      startDistractionMode();
    }, 700);
  }, 9500);
}

/* ═══════════════════════════════════════════════════════
   MODULE O — CHAOS DISTORTION SYSTEM
   Visual micro-distortions that activate at high streak.
   Pure presentation layer — no game logic modified.
═══════════════════════════════════════════════════════ */

/**
 * Applies a small random XY drift to each colour button when the player
 * is on a streak of 4 or more. Has no effect below that threshold.
 * Called from beginCountdown() every round input opens.
 */
function applyButtonDrift() {
  if (state.commentaryStreak < 4) return; // only distort when confident
  if (state.commentaryStreak === 4) Sound.play('glitch'); // one-time chaos-onset sting

  [DOM.btnRed, DOM.btnBlue, DOM.btnGreen].forEach(btn => {
    const x = Math.random() * 6 - 3; // −3 px … +3 px
    const y = Math.random() * 6 - 3;
    btn.style.transform = `translate(${x}px, ${y}px)`;
  });
}

/**
 * Snaps all buttons back to their neutral position.
 * Called from startRound() so drift never persists across rounds.
 */
function resetButtonDrift() {
  [DOM.btnRed, DOM.btnBlue, DOM.btnGreen].forEach(btn => {
    btn.style.transform = 'translate(0,0)';
  });
}

/* ═══════════════════════════════════════════════════════
   MODULE P — CURSOR REPULSION SYSTEM (SAFE VISUAL CHAOS)
   Buttons subtly flee the cursor when score >= 6.
   Pure presentation — zero effect on click detection,
   correctAnswer, scoring, or mechanic logic.
═══════════════════════════════════════════════════════ */

let mouseX = 0;
let mouseY = 0;

document.addEventListener('mousemove', (e) => {
  mouseX = e.clientX;
  mouseY = e.clientY;
});

function applyCursorRepulsion() {
  if (state.score < 6) return;

  const buttons = [DOM.btnRed, DOM.btnBlue, DOM.btnGreen];
  const maxDist = 150;

  buttons.forEach(btn => {
    const rect = btn.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const dx = mouseX - centerX;
    const dy = mouseY - centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < maxDist) {
      const force = (maxDist - distance) / maxDist;
      const moveX = -dx * force * 0.15;
      const moveY = -dy * force * 0.15;
      btn.style.transform = `translate(${moveX}px, ${moveY}px)`;
    } else {
      btn.style.transform = 'translate(0px, 0px)';
    }
  });
}

// Use rAF instead of setInterval to avoid timer-stack memory leak
function repulsionLoop() {
  applyCursorRepulsion();
  requestAnimationFrame(repulsionLoop);
}
repulsionLoop();

/* ═══════════════════════════════════════════════════════
   INIT — Bootstrap everything on DOMContentLoaded
═══════════════════════════════════════════════════════ */
function init() {
  buildTickMarks();
  ParticleSystem.start();

  // Score starts at 0
  DOM.scoreValue.textContent = '0';

  // Instruction text starts neutral (game not running yet)
  DOM.instructionText.textContent = 'Get ready…';
  DOM.instructionText.style.color = '';

  // Ring should be full (no drain) while overlay is showing
  DOM.timerRing.style.strokeDashoffset = '0';
  DOM.countdownNumber.textContent = TIMER_DURATION;

  Sound.init(); // Initialise audio volumes (must run after Audio objects are constructed)
  console.log('[TrustGame] Initialised. Waiting for player to enter.');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/* ═══════════════════════════════════════════════════════
   OVERLAY ROTATING LINES
   Cycles psychological insight lines on the start screen.
   Interval matches subtlePulse animation duration (2.2s).
═══════════════════════════════════════════════════════ */

const experimentLines = [
  "You trust instructions too easily.",
  "Speed creates mistakes.",
  "Confidence creates patterns.",
  "Patterns can be manipulated.",
  "Let's measure your perception."
];

let expIndex = 0;

function rotateExperimentLine() {
  const el = document.getElementById('overlay-dynamic-line');
  if (!el) return; // guard: overlay removed when game starts
  el.textContent = experimentLines[expIndex];
  expIndex = (expIndex + 1) % experimentLines.length;
}

setInterval(rotateExperimentLine, 2200);
rotateExperimentLine(); // show first line immediately on load


/* ═══════════════════════════════════════════════════════
   MODULE Q — VISUAL DISTRACTION SYSTEM
   Pure UI layer. No game logic affected.
   Activated after false-victory cutscene by startDistractionMode().
═══════════════════════════════════════════════════════ */

let distractionInterval = null;

function spawnFakeWord() {
  const words = ['TRUST', 'WRONG', 'ARE YOU SURE?', 'FASTER', 'LOOK AWAY'];
  const el = document.createElement('div');

  el.className = 'fake-word';
  el.textContent = words[Math.floor(Math.random() * words.length)];

  el.style.left = Math.random() * 90 + 'vw';
  el.style.top = Math.random() * 80 + 'vh';

  document.body.appendChild(el);

  setTimeout(() => {
    el.remove();
  }, 1200);
}

function startDistractionMode() {
  if (distractionInterval) return; // already running — no stacking

  distractionInterval = setInterval(() => {
    spawnFakeWord();
  }, 1500);
}

function stopDistractionMode() {
  clearInterval(distractionInterval);
  distractionInterval = null;
}
