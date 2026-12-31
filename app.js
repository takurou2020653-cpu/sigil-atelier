(() => {
  const canvas = document.getElementById("canvas");
  const mainCtx = canvas.getContext("2d");
  let ctx = mainCtx;
  let __grimoireSavedState = null;
  function __restoreMainCanvasCtx() {
    if (__grimoireSavedState) {
      ctx = mainCtx;
      W = __grimoireSavedState.W;
      H = __grimoireSavedState.H;
      strokes = __grimoireSavedState.strokes;
      __grimoireSavedState = null;
    }
  }
  const wrap = document.getElementById("parchmentWrap");
  const labelsLayer = document.getElementById("labelsLayer");
  const hintChip = document.getElementById("hintChip");

  const toolFree = document.getElementById("toolFree");
  const toolLine = document.getElementById("toolLine");
  const toolCircle = document.getElementById("toolCircle");

  const btnRules = document.getElementById("btnRules");
  const btnCloseRules = document.getElementById("btnCloseRules");
  const rulesModal = document.getElementById("rulesModal");
  const btnUndo = document.getElementById("btnUndo");
  const btnClear = document.getElementById("btnClear");
  const btnCast = document.getElementById("btnCast");

  const critiqueModal = document.getElementById("critiqueModal");
  const sealImg = document.getElementById("sealImg");
  const snapshotImg = document.getElementById("snapshotImg");
  const critiqueTitle = document.getElementById("critiqueTitle");
  const statsList = document.getElementById("statsList");
  const commentBox = document.getElementById("commentBox");
  const btnShare = document.getElementById("btnShare");
  const btnRetry = document.getElementById("btnRetry");

  const ELEMENT_COLORS = {
    fire: "#ff6b35",
    water: "#38b6ff",
    wind: "#43d9a2",
    light: "#ffe17d",
    circle: "#d9ae5f",
    error: "#d91e41",
    secret: "#e27dff",
  };
  const ELEMENT_NAMES = {
    fire: "火 (┴/┬)", water: "水 (＝)", wind: "風 (≡)", light: "光 (＋)", circle: "結界 (○)",
  };
  const RANK_TIER = { C: 0, B: 1, A: 2, S: 3, SS: 4 };

  // =========================================================================
  // 音響エンジン (Stereo Reverb + 4属性×5ランク専用SE)
  // =========================================================================
  const AudioEngine = (() => {
    let ac = null;
    let master = null;
    let dryBus = null;
    let wetBus = null;
    let noiseBuf = null;
    let inkNode = null;

    function init() {
      if (!ac) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        ac = new AudioCtx();

        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.18;

        master = ac.createGain();
        master.gain.value = 0.8;
        comp.connect(master);
        master.connect(ac.destination);

        dryBus = ac.createGain();
        dryBus.gain.value = 0.85;
        dryBus.connect(comp);

        const conv = ac.createConvolver();
        const revLen = Math.floor(ac.sampleRate * 2.6);
        const impulse = ac.createBuffer(2, revLen, ac.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const data = impulse.getChannelData(ch);
          let lp = 0;
          for (let i = 0; i < revLen; i++) {
            const t = i / revLen;
            const raw = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6);
            lp = lp * 0.65 + raw * 0.35;
            data[i] = lp;
          }
        }
        conv.buffer = impulse;

        wetBus = ac.createGain();
        wetBus.gain.value = 0.45;
        wetBus.connect(conv);
        conv.connect(comp);

        noiseBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
        const nd = noiseBuf.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      }
      if (ac.state === "suspended") ac.resume().catch(() => {});
      return ac;
    }

    function send(node, dry = 1, wet = 0.35) {
      if (dry > 0) {
        const dg = ac.createGain();
        dg.gain.value = dry;
        node.connect(dg);
        dg.connect(dryBus);
      }
      if (wet > 0) {
        const wg = ac.createGain();
        wg.gain.value = wet;
        node.connect(wg);
        wg.connect(wetBus);
      }
    }

    function playBell(freq, startT, dur, vol = 0.08, modRatio = 2.0, modIndex = 1.5, wet = 0.55) {
      if (!ac) return;
      const car = ac.createOscillator();
      const mod = ac.createOscillator();
      const modGain = ac.createGain();
      const env = ac.createGain();
      car.type = "sine"; mod.type = "sine";
      car.frequency.setValueAtTime(freq, startT);
      mod.frequency.setValueAtTime(freq * modRatio, startT);
      modGain.gain.setValueAtTime(freq * modIndex, startT);
      modGain.gain.exponentialRampToValueAtTime(0.01, startT + dur * 0.55);
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
      mod.connect(modGain); modGain.connect(car.frequency); car.connect(env);
      send(env, 0.75, wet);
      car.start(startT); mod.start(startT);
      car.stop(startT + dur + 0.05); mod.stop(startT + dur + 0.05);
    }

    function playPadChord(freqs, startT, dur, vol = 0.035, cutoffStart = 350, cutoffPeak = 1800) {
      if (!ac) return;
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass"; filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(cutoffStart, startT);
      filter.frequency.exponentialRampToValueAtTime(cutoffPeak, startT + dur * 0.35);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoffStart * 0.8), startT + dur);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + Math.min(0.35, dur * 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
      filter.connect(env);
      send(env, 0.55, 0.88);
      for (const f of freqs) {
        for (const detune of [-7, 7]) {
          const osc = ac.createOscillator();
          osc.type = "sawtooth";
          osc.frequency.setValueAtTime(f, startT);
          osc.detune.setValueAtTime(detune, startT);
          osc.connect(filter);
          osc.start(startT); osc.stop(startT + dur + 0.05);
        }
      }
    }

    function playSubDrop(startFreq, endFreq, startT, dur, vol = 0.28) {
      if (!ac) return;
      const osc = ac.createOscillator();
      const env = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(startFreq, startT);
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, endFreq), startT + dur * 0.72);
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
      osc.connect(env); send(env, 1.0, 0.22);
      osc.start(startT); osc.stop(startT + dur + 0.04);
    }

    function playNoiseBurst(startT, dur, vol, filterType, fStart, fEnd, q = 1.2, wet = 0.4) {
      if (!ac || !noiseBuf) return;
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const flt = ac.createBiquadFilter();
      flt.type = filterType; flt.Q.value = q;
      flt.frequency.setValueAtTime(fStart, startT);
      flt.frequency.exponentialRampToValueAtTime(Math.max(30, fEnd), startT + dur);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + Math.min(0.08, dur * 0.22));
      env.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
      src.connect(flt); flt.connect(env); send(env, 0.8, wet);
      src.start(startT, Math.random() * 1.5, dur + 0.05);
    }

    function playBubblePop(startT, fStart, fEnd, vol = 0.05) {
      if (!ac) return;
      const osc = ac.createOscillator();
      const env = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(fStart, startT);
      osc.frequency.exponentialRampToValueAtTime(fEnd, startT + 0.075);
      env.gain.setValueAtTime(0.0001, startT);
      env.gain.linearRampToValueAtTime(vol, startT + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, startT + 0.085);
      osc.connect(env); send(env, 0.8, 0.65);
      osc.start(startT); osc.stop(startT + 0.1);
    }

    function startInkScratch() {
      if (!init() || inkNode) return;
      const src = ac.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      const flt = ac.createBiquadFilter();
      flt.type = "bandpass"; flt.frequency.value = 1850; flt.Q.value = 2.4;
      const gain = ac.createGain(); gain.gain.value = 0.0001;
      src.connect(flt); flt.connect(gain); gain.connect(dryBus);
      src.start();
      inkNode = { src, flt, gain };
    }
    function updateInkScratch(speed) {
      if (!inkNode || !ac) return;
      const now = ac.currentTime;
      inkNode.gain.gain.setTargetAtTime(Math.min(0.032, speed * 0.018), now, 0.025);
      inkNode.flt.frequency.setTargetAtTime(1300 + Math.min(2200, speed * 1100), now, 0.03);
    }
    function stopInkScratch() {
      if (!inkNode || !ac) return;
      const node = inkNode; inkNode = null;
      node.gain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.02);
      setTimeout(() => { try { node.src.stop(); } catch (_) {} }, 120);
    }

    function playStrokeFeedback(kind) {
      if (!init()) return;
      const now = ac.currentTime;
      if (kind === "unknown") {
        playNoiseBurst(now, 0.09, 0.04, "lowpass", 420, 140, 1.0, 0.1);
      } else {
        const pitchMap = { circle: 392.0, fire: 440.0, water: 523.25, wind: 587.33, light: 659.25 };
        playBell(pitchMap[kind] || 440, now, 0.55, 0.045, 2.0, 0.8, 0.45);
      }
    }

    function playSealStamp(result) {
      if (!init()) return;
      const now = ac.currentTime;
      playSubDrop(145, 42, now, 0.22, 0.28);
      playNoiseBurst(now, 0.12, 0.11, "bandpass", 950, 320, 1.5, 0.2);
      if (result.isTaboo) playBell(138.6, now + 0.02, 1.1, 0.06, 2.75, 2.5, 0.7);
      else if (result.rank === "SS" || result.isSecret) {
        playBell(880, now + 0.02, 1.4, 0.055, 2.0, 1.2, 0.75);
        playBell(1318.5, now + 0.07, 1.4, 0.045, 2.0, 1.0, 0.8);
      } else if (result.rank === "S" || result.rank === "A") {
        playBell(659.25, now + 0.02, 0.85, 0.045, 2.0, 0.9, 0.55);
      }
    }

    function playGlassShatter(startT) {
      playNoiseBurst(startT, 0.26, 0.18, "highpass", 2800, 7200, 0.9, 0.65);
      [2349, 3136, 3729, 4186, 5274, 2793].forEach((f, i) => {
        playBell(f * (0.96 + Math.random() * 0.08), startT + i * 0.016, 0.45 + Math.random() * 0.3, 0.042, 2.76, 2.4, 0.7);
      });
    }

    // 4属性 単品×5ランク（Aを基準に C/B/A/S/SS で段階進化）
    function playSoloElementSound(el, rank) {
      if (!init()) return;
      const now = ac.currentTime;
      const tier = RANK_TIER[rank] ?? 2; // 0:C, 1:B, 2:A, 3:S, 4:SS
      const impDelay = tier === 4 ? 0.72 : tier === 3 ? 0.50 : el === "light" ? 0.62 : el === "wind" ? 0.35 : 0.38;

      if (el === "fire") {
        if (tier === 0) {
          // C：チリッという不発着火と消える煙
          playNoiseBurst(now, 0.28, 0.06, "bandpass", 900, 320, 2.0, 0.2);
          for (let i = 0; i < 4; i++) playNoiseBurst(now + 0.15 + i * 0.16, 0.025, 0.04, "highpass", 3200, 5200, 1.5, 0.15);
          return;
        }
        // チャージ
        playNoiseBurst(now, impDelay, 0.06 + tier * 0.018, "bandpass", 420, 1600 + tier * 450, 1.6, 0.45);
        const tIgn = now + impDelay;
        playSubDrop(125 + tier * 12, Math.max(26, 48 - tier * 5), tIgn, 0.55 + tier * 0.25, 0.16 + tier * 0.06);
        playNoiseBurst(tIgn, 1.3 + tier * 0.45, 0.13 + tier * 0.035, "lowpass", 880 + tier * 240, 180, 1.1, 0.4 + tier * 0.1);
        if (tier >= 2) {
          playNoiseBurst(tIgn + 0.04, 1.4 + tier * 0.3, 0.12 + tier * 0.02, "bandpass", 650, 190, 1.8, 0.48);
          const chord = tier === 4 ? [82.41, 110.0, 164.81, 220.0, 277.18, 329.63]
            : tier === 3 ? [110.0, 164.81, 220.0, 277.18, 329.63]
            : [110.0, 164.81, 220.0, 277.18];
          playPadChord(chord, tIgn + 0.04, 1.8 + tier * 0.45, 0.022 + tier * 0.005, 280, 1200 + tier * 450);
        }
        if (tier === 4) {
          // SS専用：業火の二次爆燃＋高温鐘倍音
          playSubDrop(160, 24, tIgn + 0.22, 1.25, 0.32);
          [440, 554.37, 659.25, 880].forEach((f, idx) => playBell(f, tIgn + 0.08 + idx * 0.07, 1.6, 0.04, 2.0, 1.6, 0.8));
        }
        const crackles = tier === 1 ? 8 : tier === 2 ? 18 : tier === 3 ? 28 : 38;
        for (let i = 0; i < crackles; i++) {
          const d = tIgn + 0.06 + Math.random() * (1.2 + tier * 0.45);
          playNoiseBurst(d, 0.025 + Math.random() * 0.03, 0.04 + Math.random() * 0.055, "highpass", 2400 + Math.random() * 2800, 5400, 1.5, 0.25);
        }
        return;
      }

      if (el === "water") {
        if (tier === 0) {
          // C：ポタッ…ポタッ…と数粒滲むだけ
          [0.08, 0.34, 0.62].forEach((d, i) => playBubblePop(now + d, 420 + i * 90, 760 + i * 110, 0.045));
          return;
        }
        const preBubbles = 4 + tier * 2;
        for (let i = 0; i < preBubbles; i++) {
          const base = 240 + Math.random() * 340;
          playBubblePop(now + (i / preBubbles) * impDelay, base, base * 2.1, 0.04 + tier * 0.008);
        }
        const tGush = now + impDelay;
        playSubDrop(115 + tier * 10, Math.max(30, 54 - tier * 5), tGush, 0.45 + tier * 0.2, 0.14 + tier * 0.05);
        playNoiseBurst(tGush, 1.2 + tier * 0.42, 0.11 + tier * 0.03, "bandpass", 1500 + tier * 250, 420, 1.1, 0.72 + tier * 0.05);
        if (tier >= 2) {
          playNoiseBurst(tGush + 0.06, 1.1 + tier * 0.3, 0.10 + tier * 0.02, "highpass", 2200, 880, 0.9, 0.72);
          const chord = tier === 4 ? [130.81, 174.61, 261.63, 329.63, 392.0, 493.88]
            : tier === 3 ? [174.61, 261.63, 329.63, 392.0, 493.88]
            : [174.61, 261.63, 329.63, 392.0];
          playPadChord(chord, tGush + 0.05, 1.7 + tier * 0.45, 0.022 + tier * 0.005, 340, 1500 + tier * 420);
        }
        if (tier >= 3) {
          // S/SS：澄んだ水晶・氷晶ハープアルペジオ
          const notes = tier === 4 ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98, 2093.0] : [523.25, 659.25, 783.99, 1046.5];
          notes.forEach((f, idx) => playBell(f, tGush + 0.06 + idx * 0.075, 1.6, 0.038, 2.0, 0.8, 0.9));
        }
        const drops = 5 + tier * 4;
        for (let i = 0; i < drops; i++) {
          const f = 540 + Math.random() * 980;
          playBubblePop(tGush + 0.2 + i * (1.2 / drops) + Math.random() * 0.05, f * 0.75, f * 1.48, 0.035 + tier * 0.005);
        }
        return;
      }

      if (el === "wind") {
        if (tier === 0) {
          // C：そよっと短い風切りだけ
          playNoiseBurst(now, 0.75, 0.07, "bandpass", 480, 980, 3.2, 0.45);
          return;
        }
        playNoiseBurst(now, impDelay, 0.07 + tier * 0.018, "bandpass", 300, 1200 + tier * 450, 2.8, 0.6);
        const tGust = now + impDelay;
        playSubDrop(90 + tier * 10, Math.max(28, 48 - tier * 5), tGust, 0.48 + tier * 0.2, 0.14 + tier * 0.05);
        playNoiseBurst(tGust, 1.5 + tier * 0.45, 0.13 + tier * 0.035, "bandpass", 420, 2600 + tier * 600, 2.4, 0.82);
        if (tier >= 2) {
          playNoiseBurst(tGust + 0.1, 1.5 + tier * 0.4, 0.11 + tier * 0.025, "bandpass", 1400, 580, 4.5, 0.82);
        }
        const slashes = tier === 1 ? 2 : tier === 2 ? 4 : tier === 3 ? 6 : 9;
        for (let idx = 0; idx < slashes; idx++) {
          const d = 0.04 + idx * (1.25 / slashes);
          playNoiseBurst(tGust + d, 0.28, Math.max(0.05, 0.12 - idx * 0.008), "bandpass", 1100 + idx * 280, 4200, 5.5, 0.75);
        }
        if (tier >= 2) {
          const notes = tier === 4 ? [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0]
            : tier === 3 ? [587.33, 739.99, 880.0, 1174.66, 1479.98]
            : [587.33, 739.99, 880.0, 1174.66];
          notes.forEach((f, i) => playBell(f, tGust + 0.08 + i * 0.075, 1.6 + tier * 0.2, 0.028 + tier * 0.005, 2.0, 0.65, 0.88));
        }
        if (tier === 4) {
          playPadChord([146.83, 220.0, 293.66, 369.99, 440.0], tGust + 0.04, 2.5, 0.028, 380, 2800);
        }
        return;
      }

      if (el === "light") {
        if (tier === 0) {
          // C：小さく瞬く単音チャイムだけ
          playBell(523.25, now + 0.08, 0.85, 0.045, 2.0, 0.6, 0.5);
          playBell(659.25, now + 0.22, 0.75, 0.03, 2.0, 0.5, 0.45);
          return;
        }
        playNoiseBurst(now, impDelay, 0.05 + tier * 0.014, "bandpass", 550, 2600 + tier * 600, 1.8, 0.85);
        playBell(440, now + 0.05, impDelay + 0.6, 0.038 + tier * 0.006, 2.0, 0.75, 0.85);
        const tGlow = now + impDelay;
        playSubDrop(130.81, Math.max(24, 44 - tier * 5), tGlow, 0.9 + tier * 0.35, 0.16 + tier * 0.055);
        if (tier >= 2) {
          const chord = tier === 4
            ? [65.41, 130.81, 196.0, 261.63, 329.63, 392.0, 493.88, 587.33]
            : tier === 3
            ? [130.81, 196.0, 261.63, 329.63, 392.0, 493.88, 587.33]
            : [130.81, 196.0, 261.63, 329.63, 392.0, 493.88];
          playPadChord(chord, tGlow, 2.1 + tier * 0.45, 0.026 + tier * 0.005, 400, 2800 + tier * 700);
        }
        const cascade = tier === 1 ? [523.25, 659.25, 783.99, 1046.5]
          : tier === 2 ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 2093.0]
          : tier === 3 ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 1975.53, 2093.0, 2637.02]
          : [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98, 1975.53, 2093.0, 2349.32, 2637.02, 3135.96];
        cascade.forEach((f, i) => {
          playBell(f, tGlow + 0.03 + i * (tier === 4 ? 0.065 : 0.075), 1.6 + tier * 0.35, 0.038 + tier * 0.004, 2.0, 1.0 + tier * 0.12, 0.95);
        });
      }
    }

    function playCastSequence(result) {
      if (!init()) return;
      const now = ac.currentTime;

      if (result.soloElement) {
        playSoloElementSound(result.soloElement, result.rank);
        return;
      }

      if (result.isTaboo) {
        playPadChord([65.4, 92.5, 98.0], now, 2.4, 0.055, 180, 920);
        playNoiseBurst(now, 0.7, 0.11, "lowpass", 500, 110, 2.2, 0.6);
        [0.25, 0.58, 0.92, 1.35].forEach(d => playNoiseBurst(now + d, 0.14, 0.14, "bandpass", 3400, 750, 3.0, 0.5));
        playSubDrop(96, 32, now + 1.05, 0.55, 0.34);
        playSubDrop(78, 28, now + 1.24, 0.7, 0.28);
        playBell(185.0, now + 1.08, 1.5, 0.06, 2.83, 3.5, 0.85);
        return;
      }

      if (result.isSecret) {
        playPadChord([73.4, 103.8, 110.0], now, 0.62, 0.06, 220, 1200);
        playNoiseBurst(now, 0.58, 0.11, "bandpass", 600, 2600, 2.5, 0.45);
        const flipT = now + 0.62;
        playGlassShatter(flipT);
        playSubDrop(130, 34, flipT + 0.02, 1.2, 0.35);
        playPadChord([146.83, 220.0, 293.66, 369.99, 415.30, 554.37], flipT + 0.03, 2.5, 0.034, 420, 3200);
        [587.33, 739.99, 830.61, 1108.73, 1174.66, 1479.98, 1760.0].forEach((f, idx) => {
          playBell(f, flipT + 0.06 + idx * 0.065, 1.8, 0.052, 2.0, 1.4, 0.85);
        });
        return;
      }

      if (result.rank === "C") {
        playNoiseBurst(now, 0.45, 0.07, "bandpass", 800, 260, 1.8, 0.3);
        playBell(261.6, now + 0.15, 0.45, 0.05, 1.5, 1.2, 0.3);
        playBell(246.9, now + 0.32, 0.45, 0.04, 1.5, 1.0, 0.25);
        return;
      }

      const impactDelay = result.rank === "SS" ? 0.88 : result.rank === "S" ? 0.72 : 0.52;
      playNoiseBurst(now, impactDelay, 0.075, "bandpass", 340, 2600, 2.0, 0.65);
      playBell(220, now + 0.05, impactDelay + 0.4, 0.04, 2.0, 0.7, 0.6);
      const tImp = now + impactDelay;
      if (result.rank === "B") {
        playSubDrop(120, 52, tImp, 0.45, 0.16);
        [293.66, 369.99, 440.0].forEach((f, i) => playBell(f, tImp + i * 0.05, 1.1, 0.055, 2.0, 1.0, 0.55));
      } else if (result.rank === "A") {
        playSubDrop(130, 44, tImp, 0.75, 0.24);
        playPadChord([146.83, 220.0, 293.66, 369.99], tImp, 1.6, 0.032, 320, 1900);
        [440.0, 554.37, 659.25, 880.0].forEach((f, i) => playBell(f, tImp + i * 0.055, 1.4, 0.055, 2.0, 1.1, 0.7));
      } else if (result.rank === "S") {
        playSubDrop(140, 38, tImp, 1.0, 0.30);
        playNoiseBurst(tImp, 0.85, 0.12, "bandpass", 1600, 420, 1.0, 0.75);
        playPadChord([130.81, 196.0, 261.63, 329.63, 392.0, 493.88], tImp, 2.1, 0.034, 380, 2800);
        [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5].forEach((f, i) => playBell(f, tImp + i * 0.055, 1.7, 0.052, 2.0, 1.2, 0.8));
      } else {
        playSubDrop(145, 32, tImp, 1.4, 0.36);
        playNoiseBurst(tImp, 1.2, 0.14, "bandpass", 2400, 480, 0.8, 0.85);
        playPadChord([130.81, 196.0, 261.63, 329.63, 392.0, 493.88, 587.33], tImp + 0.02, 2.8, 0.034, 420, 3600);
        [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.5, 1567.98, 2093.0].forEach((f, i) => {
          playBell(f, tImp + 0.04 + i * 0.06, 2.1, 0.048, 2.0, 1.3, 0.9);
        });
      }
    }

    return { init, startInkScratch, updateInkScratch, stopInkScratch, playStrokeFeedback, playCastSequence, playSealStamp };
  })();

  // =========================================================================
  // 状態管理 & 基本作図
  // =========================================================================
  let drawMode = "free";
  let dpr = 1, W = 800, H = 500;
  let strokes = [];
  let currentStroke = null;
  let shapeStart = null;
  let shapeCurr = null;
  let entities = [];
  let isCasting = false;
  let lastResult = null;
  let animFrameId = null;

  let ambientMotes = [];
  let recognizeFlashes = [];
  let ambientLoopId = null;

  function setMode(mode) {
    drawMode = mode;
    [toolFree, toolLine, toolCircle].forEach(b => b.classList.remove("active"));
    if (mode === "free") toolFree.classList.add("active");
    if (mode === "line") toolLine.classList.add("active");
    if (mode === "circle") toolCircle.classList.add("active");
  }
  toolFree.addEventListener("click", () => setMode("free"));
  toolLine.addEventListener("click", () => setMode("line"));
  toolCircle.addEventListener("click", () => setMode("circle"));

  function resizeCanvas() {
    const rect = wrap.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(100, rect.width); H = Math.max(100, rect.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!isCasting) redrawBoard();
  }
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (W / (rect.width || W)), y: (e.clientY - rect.top) * (H / (rect.height || H)), t: performance.now() };
  }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function easeOutExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  function easeOutBack(x) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }

  function bbox(pts) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
  }
  function strokeAngleDeg(s) {
    const a = s.points[0], b = s.points[s.points.length - 1];
    return ((Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI)) % 180 + 180) % 180;
  }
  function angleDiff(a, b) {
    const d = Math.abs(a - b) % 180;
    return Math.min(d, 180 - d);
  }
  function isStraight(s) {
    return s.length >= 18 && dist(s.points[0], s.points[s.points.length - 1]) / s.length >= 0.94;
  }

  function classifyCircle(s) {
    if (s.length < 110 || s.points.length < 12) return null;
    const gap = dist(s.points[0], s.points[s.points.length - 1]);
    let cx = 0, cy = 0;
    for (const p of s.points) { cx += p.x; cy += p.y; }
    cx /= s.points.length; cy /= s.points.length;
    const radii = s.points.map(p => Math.hypot(p.x - cx, p.y - cy));
    const meanR = radii.reduce((a, b) => a + b, 0) / radii.length;
    if (meanR < 22) return null;
    const variance = radii.reduce((a, r) => a + (r - meanR) ** 2, 0) / radii.length;
    const cv = Math.sqrt(variance) / meanR;
    let sweep = 0;
    for (let i = 1; i < s.points.length; i++) {
      let d = Math.atan2(s.points[i].y - cy, s.points[i].x - cx) - Math.atan2(s.points[i - 1].y - cy, s.points[i - 1].x - cx);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      sweep += d;
    }
    const gapRatio = gap / (meanR * 2);
    if (gapRatio <= 0.10 && cv <= 0.11 && Math.abs(sweep) * (180 / Math.PI) >= 310) {
      return { type: "circle", cx, cy, r: meanR, gapRatio, cv, strokes: [s], bbox: bbox(s.points), angle: 0, order: s.order };
    }
    return null;
  }

  function intersectionParam(a1, a2, b1, b2) {
    const denom = (b2.y - b1.y) * (a2.x - a1.x) - (b2.x - b1.x) * (a2.y - a1.y);
    if (Math.abs(denom) < 1e-6) return null;
    return {
      ua: ((b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x)) / denom,
      ub: ((a2.x - a1.x) * (a1.y - b1.y) - (a2.y - a1.y) * (a1.x - b1.x)) / denom,
    };
  }

  function recognizeAll() {
    const circles = [], lines = [], unknowns = [];
    for (const s of strokes) {
      const c = classifyCircle(s);
      if (c) circles.push(c);
      else if (isStraight(s)) lines.push({ ...s, angle: strokeAngleDeg(s), used: false });
      else {
        const b = bbox(s.points);
        unknowns.push({ type: "unknown", reason: s.length < 18 ? "短すぎる線" : "曲がり/閉じ不足", strokes: [s], bbox: b, cx: b.cx, cy: b.cy });
      }
    }

    const checkTShape = (base, stem) => {
      const ip = intersectionParam(base.points[0], base.points[base.points.length - 1], stem.points[0], stem.points[stem.points.length - 1]);
      if (!ip) return false;
      const ratio = Math.min(base.length, stem.length) / Math.max(base.length, stem.length);
      if (ratio < 0.40) return false;
      const onBaseMid = ip.ua >= 0.28 && ip.ua <= 0.72;
      const stemEndTouches = (ip.ub >= -0.22 && ip.ub <= 0.22) || (ip.ub >= 0.78 && ip.ub <= 1.22);
      return onBaseMid && stemEndTouches;
    };

    const runes = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].used) continue;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].used) continue;
        const l1 = lines[i], l2 = lines[j];
        const aDiff = angleDiff(l1.angle, l2.angle);
        if (aDiff < 78 || aDiff > 102) continue;
        const ip = intersectionParam(l1.points[0], l1.points[l1.points.length - 1], l2.points[0], l2.points[l2.points.length - 1]);
        if (!ip) continue;
        const ratio = Math.min(l1.length, l2.length) / Math.max(l1.length, l2.length);

        if (ip.ua >= 0.32 && ip.ua <= 0.68 && ip.ub >= 0.32 && ip.ub <= 0.68 && ratio >= 0.65) {
          l1.used = l2.used = true;
          const b = bbox([...l1.points, ...l2.points]);
          runes.push({ type: "light", strokes: [l1, l2], bbox: b, cx: b.cx, cy: b.cy, size: Math.max(b.w, b.h), angle: Math.min(l1.angle, l2.angle), order: Math.max(l1.order, l2.order) });
          break;
        }
        let fireBase = null;
        if (checkTShape(l1, l2)) fireBase = l1;
        else if (checkTShape(l2, l1)) fireBase = l2;
        if (fireBase) {
          l1.used = l2.used = true;
          const b = bbox([...l1.points, ...l2.points]);
          runes.push({ type: "fire", strokes: [l1, l2], bbox: b, cx: b.cx, cy: b.cy, size: Math.max(b.w, b.h), angle: Math.min(angleDiff(fireBase.angle, 0), angleDiff(fireBase.angle, 90)), order: Math.max(l1.order, l2.order) });
          break;
        }
      }
    }

    const rem = lines.filter(l => !l.used);
    const groups = [];
    for (const l of rem) {
      const lb = bbox(l.points);
      let placed = false;
      for (const g of groups) {
        const ref = g[0];
        if (angleDiff(l.angle, ref.angle) > 15) continue;
        const rb = bbox(ref.points);
        const rad = (ref.angle * Math.PI) / 180;
        const ux = Math.cos(rad), uy = Math.sin(rad);
        const dx = lb.cx - rb.cx, dy = lb.cy - rb.cy;
        const along = Math.abs(dx * ux + dy * uy);
        const perp = Math.abs(dx * -uy + dy * ux);
        const maxLen = Math.max(l.length, ref.length);
        if (along <= maxLen * 0.45 && perp <= maxLen * 0.95) { g.push(l); placed = true; break; }
      }
      if (!placed) groups.push([l]);
    }

    for (const g of groups) {
      const b = bbox(g.flatMap(s => s.points));
      const lens = g.map(s => s.length);
      const r = Math.min(...lens) / Math.max(...lens);
      const normAngle = Math.min(angleDiff(g[0].angle, 0), angleDiff(g[0].angle, 90));
      if (g.length === 3 && r >= 0.60) {
        const rad = (g[0].angle * Math.PI) / 180;
        const nx = -Math.sin(rad), ny = Math.cos(rad);
        const projs = g.map(s => { const sb = bbox(s.points); return sb.cx * nx + sb.cy * ny; }).sort((a, c) => a - c);
        const d1 = projs[1] - projs[0], d2 = projs[2] - projs[1];
        if (Math.min(d1, d2) / Math.max(1e-3, Math.max(d1, d2)) >= 0.45) {
          runes.push({ type: "wind", strokes: g, bbox: b, cx: b.cx, cy: b.cy, size: Math.max(b.w, b.h), angle: normAngle, order: Math.max(...g.map(s => s.order)) });
          continue;
        }
      }
      if (g.length === 2 && r >= 0.65) {
        runes.push({ type: "water", strokes: g, bbox: b, cx: b.cx, cy: b.cy, size: Math.max(b.w, b.h), angle: normAngle, order: Math.max(...g.map(s => s.order)) });
        continue;
      }
      unknowns.push({ type: "unknown", reason: g.length === 1 ? "余分な線" : "比率/間隔不良", strokes: g, bbox: b, cx: b.cx, cy: b.cy });
    }

    entities = [...circles, ...runes, ...unknowns];
    return { circles, runes, unknowns };
  }

  function renderLabels(errorStrokeSet = new Set()) {
    labelsLayer.innerHTML = "";
    for (const ent of entities) {
      const div = document.createElement("div");
      const isErr = ent.type === "unknown" || ent.strokes.some(s => errorStrokeSet.has(s));
      div.className = "glyph-label" + (isErr ? " error" : "");
      div.textContent = ent.type === "unknown" ? `? ${ent.reason}` : ELEMENT_NAMES[ent.type];
      div.style.left = `${ent.cx}px`;
      div.style.top = `${ent.bbox.minY}px`;
      labelsLayer.appendChild(div);
    }
  }

  function drawInkStroke(s, isErr) {
    /* GRIMOIRE_GUARD_DRAW_INK */ if (typeof isGrimoireReplaying !== "undefined" && isGrimoireReplaying) return;
    const pts = s.points;
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = isErr ? "#a8182d" : "#1e1510";
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dt = Math.max(1, b.t - a.t);
      const speed = dist(a, b) / dt;
      const w = s.fixedWidth ? s.fixedWidth : (isErr ? 4.2 : Math.max(1.8, Math.min(4.6, 4.4 - speed * 1.9)));
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
  }

  function drawShapePreview() {
    /* GRIMOIRE_GUARD_MAIN_REDRAW */ if (typeof isGrimoireReplaying !== "undefined" && isGrimoireReplaying) return;
    if (!shapeStart || !shapeCurr) return;
    ctx.save();
    ctx.strokeStyle = "rgba(140, 100, 38, 0.85)";
    ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    if (drawMode === "line") {
      ctx.beginPath(); ctx.moveTo(shapeStart.x, shapeStart.y); ctx.lineTo(shapeCurr.x, shapeCurr.y); ctx.stroke();
    } else if (drawMode === "circle") {
      const r = dist(shapeStart, shapeCurr);
      ctx.beginPath(); ctx.arc(shapeStart.x, shapeStart.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = "rgba(140, 100, 38, 0.85)";
      ctx.beginPath(); ctx.arc(shapeStart.x, shapeStart.y, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function redrawBoard(errorStrokeSet = new Set(), includeAmbient = true) {
    ctx.clearRect(0, 0, W, H);
    for (const s of strokes) drawInkStroke(s, errorStrokeSet.has(s));
    if (currentStroke) drawInkStroke(currentStroke, false);
    if (shapeStart && shapeCurr) drawShapePreview();

    if (includeAmbient && !isCasting) {
      for (const f of recognizeFlashes) {
        const a = Math.max(0, 1 - f.life / f.maxLife);
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = f.color; ctx.globalAlpha = a * 0.65; ctx.lineWidth = 5 * a + 1; ctx.lineCap = "round";
        for (const s of f.strokes) {
          ctx.beginPath(); s.points.forEach((pt, idx) => idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)); ctx.stroke();
        }
        ctx.restore();
      }
      for (const m of ambientMotes) {
        const a = Math.max(0, 1 - m.life / m.maxLife);
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = m.color; ctx.globalAlpha = a * 0.65;
        ctx.beginPath(); ctx.arc(m.x, m.y, m.r * a, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }

  function tickAmbient() {
    if (isCasting || (ambientMotes.length === 0 && recognizeFlashes.length === 0)) { ambientLoopId = null; return; }
    const dt = 1 / 60;
    for (let i = ambientMotes.length - 1; i >= 0; i--) {
      const m = ambientMotes[i]; m.life += dt; m.x += m.vx * dt; m.y += m.vy * dt; m.vy -= 12 * dt;
      if (m.life >= m.maxLife) ambientMotes.splice(i, 1);
    }
    for (let i = recognizeFlashes.length - 1; i >= 0; i--) {
      recognizeFlashes[i].life += dt;
      if (recognizeFlashes[i].life >= recognizeFlashes[i].maxLife) recognizeFlashes.splice(i, 1);
    }
    redrawBoard();
    ambientLoopId = requestAnimationFrame(tickAmbient);
  }
  function ensureAmbientLoop() {
    if (!ambientLoopId && !isCasting) ambientLoopId = requestAnimationFrame(tickAmbient);
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (isCasting) return;
    AudioEngine.init();
    canvas.setPointerCapture(e.pointerId);
    const p = getPos(e);
    hintChip.style.opacity = "0";
    if (drawMode === "free") {
      currentStroke = { points: [p], order: strokes.length, startT: p.t, endT: p.t, length: 0 };
      AudioEngine.startInkScratch();
    } else {
      shapeStart = p; shapeCurr = p;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (isCasting) return;
    const p = getPos(e);
    if (drawMode === "free" && currentStroke) {
      const prev = currentStroke.points[currentStroke.points.length - 1];
      const d = dist(prev, p);
      if (d < 2) return;
      const spd = d / Math.max(1, p.t - prev.t);
      currentStroke.points.push(p); currentStroke.length += d; currentStroke.endT = p.t;
      AudioEngine.updateInkScratch(spd);
      if (Math.random() < 0.35) {
        ambientMotes.push({ x: p.x + (Math.random() - 0.5) * 6, y: p.y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 18, vy: -8 - Math.random() * 14, r: 1.4 + Math.random() * 1.8, life: 0, maxLife: 0.45 + Math.random() * 0.35, color: "#d9ae5f" });
        ensureAmbientLoop();
      }
      redrawBoard();
    } else if (shapeStart) {
      shapeCurr = p; redrawBoard();
    }
  });

  function finishStroke() {
    AudioEngine.stopInkScratch();
    const prevCount = entities.filter(e => e.type !== "unknown").length;
    let added = false;

    if (drawMode === "free" && currentStroke) {
      if (currentStroke.points.length >= 2 && currentStroke.length >= 6) { strokes.push(currentStroke); added = true; }
      currentStroke = null;
    } else if (shapeStart && shapeCurr) {
      const now = performance.now();
      if (drawMode === "line") {
        const len = dist(shapeStart, shapeCurr);
        if (len >= 18) { strokes.push({ points: [shapeStart, shapeCurr], order: strokes.length, startT: shapeStart.t, endT: now, length: len, fixedWidth: 2.8 }); added = true; }
      } else if (drawMode === "circle") {
        const r = dist(shapeStart, shapeCurr);
        if (r >= 22) {
          const pts = []; const steps = 64;
          for (let i = 0; i <= steps; i++) {
            const ang = (i / steps) * Math.PI * 2;
            pts.push({ x: shapeStart.x + Math.cos(ang) * r, y: shapeStart.y + Math.sin(ang) * r, t: shapeStart.t + (i / steps) * Math.max(1, now - shapeStart.t) });
          }
          strokes.push({ points: pts, order: strokes.length, startT: shapeStart.t, endT: now, length: Math.PI * 2 * r, fixedWidth: 2.8 });
          added = true;
        }
      }
      shapeStart = null; shapeCurr = null;
    }

    const rec = recognizeAll();
    if (added) {
      const validEnts = [...rec.circles, ...rec.runes];
      const latest = strokes[strokes.length - 1];
      const matched = validEnts.find(e => e.strokes.includes(latest));
      if (matched && validEnts.length >= prevCount) {
        AudioEngine.playStrokeFeedback(matched.type);
        recognizeFlashes.push({ strokes: matched.strokes, color: ELEMENT_COLORS[matched.type] || "#d9ae5f", life: 0, maxLife: 0.45 });
        ensureAmbientLoop();
      } else if (rec.unknowns.some(u => u.strokes.includes(latest))) {
        AudioEngine.playStrokeFeedback("unknown");
      }
    }
    redrawBoard(); renderLabels();
  }
  canvas.addEventListener("pointerup", finishStroke);
  canvas.addEventListener("pointercancel", finishStroke);

  // =========================================================================
  // 厳格評価（単属性の純属性共鳴に対応：単属性でもC〜SSまで全段階評価）
  // =========================================================================
  function checkSecretRecipes(circles, runes, unknowns) {
    if (unknowns.length > 0 || circles.length === 0 || runes.length === 0) return null;
    const main = [...circles].sort((a, b) => b.r - a.r)[0];
    if (circles.length >= 2) {
      const inner = [...circles].sort((a, b) => a.r - b.r)[0];
      const d = Math.hypot(inner.cx - main.cx, inner.cy - main.cy);
      if (d >= main.r * 0.30 && d <= main.r * 0.60 && d + inner.r <= main.r * 1.05) {
        return { name: "黄金比の偏心円", comment: "……は？ 中心がズレておるのに、魔力の軌道が完璧に噛み合っておる。異端のSSをくれてやろう！" };
      }
    }
    const crossing = runes.filter(r => {
      const ds = r.strokes.flatMap(s => s.points).map(pt => Math.hypot(pt.x - main.cx, pt.y - main.cy));
      return Math.min(...ds) < main.r - 4 && Math.max(...ds) > main.r + 4;
    });
    if (crossing.length >= 2) {
      for (let i = 0; i < crossing.length; i++) {
        for (let j = i + 1; j < crossing.length; j++) {
          if (Math.hypot((crossing[i].cx + crossing[j].cx) / 2 - main.cx, (crossing[i].cy + crossing[j].cy) / 2 - main.cy) <= main.r * 0.25) {
            return { name: "境界跨ぎの術", comment: "結界の縁に印を跨がせるとは正気か……いや、点対称で相殺しておる。異端のSSだ！" };
          }
        }
      }
    }
    const avgSpeed = strokes.reduce((a, s) => a + s.length / Math.max(1, s.endT - s.startT), 0) / Math.max(1, strokes.length);
    if (main.order === strokes.length - 1 && runes.length >= 3 && runes.every(r => Math.hypot(r.cx - main.cx, r.cy - main.cy) <= main.r * 0.95) && avgSpeed >= 0.45) {
      return { name: "逆順封じ込め", comment: "先に紋章を散らしてから最後に円を一気に閉じるとは… 並の術士には真似できぬ異端のSSだ。" };
    }
    if (runes.length >= 2 && runes.every(r => r.angle >= 35 && r.angle <= 55)) {
      return { name: "傾斜星陣", comment: "水平垂直を捨てて全紋章を斜め45度に揃えるとは。狂気と計算が同居した異端のSSだ！" };
    }
    if (new Set(runes.map(r => r.type)).size === 1 && runes.length >= 5) {
      const sizes = runes.map(r => r.size);
      if (Math.max(...sizes) / Math.max(1, Math.min(...sizes)) >= 2.0) {
        return { name: "過密一点突破", comment: "1属性だけで大小5つ以上を詰め込む力技… 調和を捨てた極限の術式、異端のSSだ。" };
      }
    }
    return null;
  }

  function calcSymmetryScore(main, runes) {
    if (!main || runes.length === 0) return 0;
    if (runes.length === 1) {
      const d = Math.hypot(runes[0].cx - main.cx, runes[0].cy - main.cy) / Math.max(1, main.r);
      return clamp(1 - d * 1.4, 0.2, 0.8);
    }
    const avgX = runes.reduce((a, r) => a + r.cx, 0) / runes.length;
    const avgY = runes.reduce((a, r) => a + r.cy, 0) / runes.length;
    const cOffset = Math.hypot(avgX - main.cx, avgY - main.cy) / Math.max(1, main.r);
    const rads = runes.map(r => Math.hypot(r.cx - main.cx, r.cy - main.cy));
    const meanR = rads.reduce((a, b) => a + b, 0) / rads.length;
    const radSpread = meanR > 1 ? Math.sqrt(rads.reduce((a, r) => a + (r - meanR) ** 2, 0) / rads.length) / meanR : 0;
    return clamp(1 - cOffset * 1.8 - radSpread * 1.2, 0.15, 1.0);
  }

  // 2属性の互換性テーブル（キーは必ずアルファベット昇順）
  const COMPATIBLE_PAIRS = {
    "fire+wind": {
      name: "炎嵐",
      desc: "風が炎を煽り、荒れ狂う火の渦となっておる。",
      variants: {
        fire: { name: "紅蓮旋風", desc: "膨大な炎を風が四方へ煽り散らす、烈火の旋風だ。" },
        wind: { name: "烈火疾風", desc: "吹き荒れる暴風が炎を巻き込み、鋭い火の刃となっておる。" },
      },
    },
    "fire+light": {
      name: "陽炎",
      desc: "太陽のように眩く、清らかな熱を帯びた聖炎だ。",
      variants: {
        fire:  { name: "灼陽爆炎", desc: "灼熱の業火が主となり、黄金の熱波となって炸裂しておる。" },
        light: { name: "白夜聖炎", desc: "神々しい天光が降り注ぎ、縁を静かな金紅の炎が縁取っておる。" },
      },
    },
    "water+wind": {
      name: "嵐霧",
      desc: "渦潮と気流が噛み合い、冷たく鋭い嵐を生んでおる。",
      variants: {
        water: { name: "豪雨大渦", desc: "深淵の渦潮と豪雨のような飛沫を、風が叩きつけておる。" },
        wind:  { name: "疾風氷霧", desc: "鋭い風刃と疾風が主軸となり、水飛沫を霧のように吹き飛ばしておる。" },
      },
    },
    "light+water": {
      name: "聖泉",
      desc: "澄んだ水面に光が宿り、静かな虹彩を放っておる。",
      variants: {
        water: { name: "星海湧泉", desc: "湧き上がる豊かな水面と気泡に、星の光が幾重にも映り込んでおる。" },
        light: { name: "天鏡光雨", desc: "降り注ぐ天光と星屑を、静かな水紋が鏡のように受け止めておる。" },
      },
    },
  };
  const PAIR_KEY = (a, b) => [a, b].sort().join("+");
  const SHORT_NAME = { fire: "火", water: "水", wind: "風", light: "光" };

  function evaluate() {
    const { circles, runes, unknowns } = recognizeAll();
    const errorStrokeSet = new Set();
    const errors = [];
    const main = circles.length ? [...circles].sort((a, b) => b.r - a.r)[0] : null;

    if (strokes.length === 0) {
      return {
        rank: "禁忌", sub: "白紙", isTaboo: true, isSecret: false, soloElement: null, combo: null,
        stats: { output: 0, stability: 0, harmony: 0, originality: 0 },
        comment: "まだ何も描かれていない。", errors: ["描画なし"], errorStrokeSet,
        colors: [ELEMENT_COLORS.error], mainCircle: null, circles: [], runes: [],
      };
    }

    // 隠しレシピ（異端SS）を禁忌判定より最優先でチェック
    const secret = checkSecretRecipes(circles, runes, unknowns);
    if (secret) {
      return {
        rank: "SS", sub: "異端", isTaboo: false, isSecret: true, soloElement: null, combo: null, recipeName: secret.name,
        stats: { output: 94, stability: 82, harmony: 80, originality: 100 },
        comment: `【隠しレシピ：${secret.name}】${secret.comment}`,
        errors: [], errorStrokeSet,
        colors: runes.map(r => ELEMENT_COLORS[r.type]).concat(["#ffe17d", "#c77dff"]),
        mainCircle: main, circles, runes,
      };
    }

    const uniqueTypeArr = [...new Set(runes.map(r => r.type))];
    const uniqueTypes = uniqueTypeArr.length;

    // 3・4種類混合はすべて禁忌
    if (uniqueTypes >= 3) {
      runes.forEach(r => r.strokes.forEach(s => errorStrokeSet.add(s)));
      unknowns.forEach(u => u.strokes.forEach(s => errorStrokeSet.add(s)));
      return {
        rank: "禁忌", sub: "過密混在", isTaboo: true, isSecret: false, soloElement: null, combo: null,
        stats: { output: 0, stability: 0, harmony: 0, originality: 0 },
        comment: `【エラー／禁忌】属性が${uniqueTypes}種も混ざっておる（最大2種まで）。術式が制御できず破綻した。`,
        errors: [`${uniqueTypes}属性混在`], errorStrokeSet,
        colors: [ELEMENT_COLORS.error], mainCircle: main, circles, runes,
      };
    }

    // 2属性の互換性チェック＆比率（偏り）算出
    let combo = null;
    if (uniqueTypes === 2) {
      const key = PAIR_KEY(uniqueTypeArr[0], uniqueTypeArr[1]);
      const pairInfo = COMPATIBLE_PAIRS[key];
      if (!pairInfo) {
        const pairLabel = `${SHORT_NAME[uniqueTypeArr[0]]}×${SHORT_NAME[uniqueTypeArr[1]]}`;
        runes.forEach(r => r.strokes.forEach(s => errorStrokeSet.add(s)));
        unknowns.forEach(u => u.strokes.forEach(s => errorStrokeSet.add(s)));
        return {
          rank: "禁忌", sub: "属性反発", isTaboo: true, isSecret: false, soloElement: null, combo: null,
          stats: { output: 0, stability: 0, harmony: 0, originality: 0 },
          comment: `【エラー／禁忌】${pairLabel}は互換性がなく、互いの魔力が反発して術式が破綻した。`,
          errors: [`属性不適合（${pairLabel}）`], errorStrokeSet,
          colors: [ELEMENT_COLORS.error], mainCircle: main, circles, runes,
        };
      }
      const counts = {};
      for (const r of runes) counts[r.type] = (counts[r.type] || 0) + 1;
      const [eA, eB] = key.split("+");
      const cA = counts[eA] || 0, cB = counts[eB] || 0;
      let dominant = "even", bias = 0, name = pairInfo.name, desc = pairInfo.desc;
      if (cA > cB) {
        dominant = eA;
        bias = (cA - cB) / Math.max(1, cA + cB);
        if (pairInfo.variants && pairInfo.variants[eA]) {
          name = pairInfo.variants[eA].name;
          desc = pairInfo.variants[eA].desc;
        }
      } else if (cB > cA) {
        dominant = eB;
        bias = (cB - cA) / Math.max(1, cA + cB);
        if (pairInfo.variants && pairInfo.variants[eB]) {
          name = pairInfo.variants[eB].name;
          desc = pairInfo.variants[eB].desc;
        }
      }
      combo = { key, name, desc, dominant, bias, counts, elements: [eA, eB] };
    }

    unknowns.forEach(u => u.strokes.forEach(s => errorStrokeSet.add(s)));
    if (unknowns.length > 0) errors.push(`未認識の線（${unknowns.length}箇所）`);
    if (circles.length === 0) errors.push("結界（閉じた円）がない");
    if (runes.length === 0) errors.push("属性の紋章がない");

    if (main) {
      for (const r of runes) {
        if (Math.hypot(r.cx - main.cx, r.cy - main.cy) + r.size * 0.25 > main.r) {
          errors.push("紋章のはみ出し"); r.strokes.forEach(s => errorStrokeSet.add(s));
        }
      }
    }
    for (let i = 0; i < runes.length; i++) {
      for (let j = i + 1; j < runes.length; j++) {
        if (Math.hypot(runes[i].cx - runes[j].cx, runes[i].cy - runes[j].cy) < (runes[i].size + runes[j].size) * 0.35) {
          errors.push("紋章の重なり"); runes[i].strokes.forEach(s => errorStrokeSet.add(s)); runes[j].strokes.forEach(s => errorStrokeSet.add(s));
        }
      }
    }

    const avgSpeed = strokes.reduce((a, s) => a + s.length / Math.max(1, s.endT - s.startT), 0) / strokes.length;
    const symScore = calcSymmetryScore(main, runes);

    const output = Math.min(100, Math.round(30 + runes.length * 15 + (circles.length >= 2 ? 18 : 0) + (avgSpeed > 0.35 ? 10 : 0)));
    const stability = main ? Math.max(0, Math.min(100, Math.round(100 - main.cv * 350 - main.gapRatio * 200 - unknowns.length * 30 - errors.length * 20))) : 0;

    let harmony, originality;
    if (uniqueTypes === 1) {
      harmony = Math.min(100, Math.round(35 + Math.min(4, runes.length) * 11 + (circles.length >= 2 ? 14 : 0) + symScore * 16 - unknowns.length * 20));
      originality = Math.min(100, Math.round(28 + Math.min(4, runes.length) * 11 + (circles.length >= 2 ? 18 : 0) + (avgSpeed > 0.40 ? 12 : 0)));
    } else {
      harmony = Math.min(100, Math.round(28 + Math.min(4, runes.length) * 12 + (circles.length >= 2 ? 16 : 0) + symScore * 14 - unknowns.length * 20));
      originality = Math.min(100, Math.round(28 + Math.min(4, runes.length) * 12 + (circles.length >= 2 ? 18 : 0) + (avgSpeed > 0.40 ? 14 : 0)));
    }

    const stats = { output, stability, harmony, originality };
    const total = output + stability + harmony + originality;

    if (errors.length > 0) {
      return {
        rank: "禁忌", sub: "閉じた目", isTaboo: true, isSecret: false, soloElement: null, combo: null, stats,
        comment: `【エラー／禁忌】${errors.join("・")}。形と配置を整えて描き直せ。`,
        errors, errorStrokeSet, colors: [ELEMENT_COLORS.error], mainCircle: main, circles, runes,
      };
    }

    let rank = "C", sub = "要修正", comment = "形は通ったが荒削りだ。紋章の数や円周の精度を高めよ。";
    if (total >= 365 && output >= 85 && stability >= 85 && harmony >= 85 && originality >= 85) { rank = "SS"; sub = "至高"; comment = "完璧な真円と精密な紋章の調和… お手本のような至高の術式だ。"; }
    else if (total >= 320 && stability >= 75) { rank = "S"; sub = "傑作"; comment = "実に美しい術式だ。わずかな歪みを削れば至高（SS）に届く。"; }
    else if (total >= 265) { rank = "A"; sub = "優秀"; comment = "安定した発動だ。二重円や対称配置を極めればさらに跳ねるぞ。"; }
    else if (total >= 200) { rank = "B"; sub = "合格"; comment = "基礎はできておる。紋章の配置バランスや円の精度を磨け。"; }

    if (combo) {
      const biasNote = combo.dominant === "even" ? "均衡" : `${SHORT_NAME[combo.dominant]}優勢`;
      comment = `【複合術式：${combo.name}（${biasNote}）】${combo.desc} ${comment}`;
    }

    const soloElement = uniqueTypes === 1 ? uniqueTypeArr[0] : null;
    return {
      rank, sub, isTaboo: false, isSecret: false, soloElement, combo, stats, comment, errors: [], errorStrokeSet,
      colors: runes.map(r => ELEMENT_COLORS[r.type]), mainCircle: main, circles, runes,
    };
  }
  // =========================================================================
  // 共通描画ヘルパー
  // =========================================================================
  function drawStarburst(x, y, r, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot);
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rad = i % 2 === 0 ? r : r * 0.2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawArcaneAstrolabe(cx, cy, r, angle, alpha, color, tier = 1) {
    if (r < 6 || alpha <= 0.005) return;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(angle);
    ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 0.85;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.93, 0, Math.PI * 2); ctx.stroke();
    const ticks = tier >= 2 ? 48 : 24;
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      const major = i % 6 === 0;
      const rIn = major ? r * 0.89 : r * 0.93;
      ctx.lineWidth = major ? 1.5 : 0.7;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    if (tier >= 2) {
      ctx.lineWidth = 1.0;
      const poly = tier >= 3 ? 4 : 3;
      for (let s = 0; s < 2; s++) {
        const offset = (s * Math.PI) / poly;
        ctx.beginPath();
        for (let i = 0; i <= poly; i++) {
          const a = offset + (i / poly) * Math.PI * 2;
          const x = Math.cos(a) * r * 0.92;
          const y = Math.sin(a) * r * 0.92;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawStrokeIgnition(traceRatio, traceFade, outerCol, coreCol = "#fff9e6", width = 5.5, intensity = 1) {
    /* GRIMOIRE_GUARD_IGNITION */ if (typeof isGrimoireReplaying !== "undefined" && isGrimoireReplaying) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    strokes.forEach((s, sIdx) => {
      const localProg = clamp(traceRatio * strokes.length - sIdx * 0.45, 0, 1);
      if (localProg <= 0) return;
      const maxPt = Math.max(2, Math.floor(s.points.length * localProg));
      ctx.beginPath();
      for (let i = 0; i < maxPt; i++) {
        const pt = s.points[i];
        if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = outerCol;
      ctx.globalAlpha = 0.25 * traceFade * intensity;
      ctx.lineWidth = width * 2.4;
      ctx.stroke();

      ctx.globalAlpha = 0.68 * traceFade * intensity;
      ctx.lineWidth = width;
      ctx.stroke();

      ctx.strokeStyle = coreCol;
      ctx.globalAlpha = 0.85 * traceFade * intensity;
      ctx.lineWidth = Math.max(1.2, 1.8 * intensity);
      ctx.stroke();
    });
    ctx.restore();
  }

  // =========================================================================
  // 4属性 単品専用マスター演出（俯瞰視点特化・厳選25枚水彩スプライト／5段階進化）
  // =========================================================================
  const FX_SPRITES = (() => {
    const names = {
      // 火（6枚：俯瞰・放射系）
      fireRing:    "assets/ひ_01_炎環.webp",
      fireWisp:    "assets/ひ_02_炎筋.webp",
      smokeWash:   "assets/ひ_03_薄煙.webp",
      fireSparks:  "assets/ひ_05_火粉.webp",
      fireSmoke:   "assets/ひ_06_黒煙.webp",
      fireBlast:   "assets/ひ_07_爆炎.webp",
      fireCrack:   "assets/ひ_08_焦裂.webp",
      // 水（6枚：水面・渦・気泡系）
      waterRing:      "assets/みず_01_渦輪.webp",
      waterCrest:     "assets/みず_02_波巻.webp",
      waterRipple:    "assets/みず_03_波紋.webp",
      waterWhirlpool: "assets/みず_05_渦潮.webp",
      waterSplash:    "assets/みず_06_飛沫.webp",
      waterBubbles:   "assets/みず_07_気泡.webp",
      // 風（6枚：気流・上昇渦・風刃系）
      windRing:      "assets/かぜ_01_渦輪.webp",
      windGust:      "assets/かぜ_02_突風.webp",
      windRipple:    "assets/かぜ_03_波紋.webp",
      windLeaves:    "assets/かぜ_05_木葉.webp",
      windBlades:    "assets/かぜ_06_風刃.webp",
      windStreamers: "assets/かぜ_07_気流.webp",
      // 光（7枚：後光・星芒・星屑・聖羽系）
      lightRing:      "assets/ひかり_01_聖輪.webp",
      lightFlare:     "assets/ひかり_02_星羽.webp",
      lightRays:      "assets/ひかり_03_後光.webp",
      lightStarburst: "assets/ひかり_04_星芒.webp",
      lightStardust:  "assets/ひかり_05_星屑.webp",
      lightSunburst:  "assets/ひかり_06_天光.webp",
      lightFeathers:  "assets/ひかり_07_光羽.webp",
      // 禁忌・エラー（6枚）
      tabooEyeClosed: "assets/きんき_01_閉眼.webp",
      tabooEyeOpen:   "assets/きんき_02_開眼.webp",
      tabooThorns:    "assets/きんき_03_茨環.webp",
      tabooCrack:     "assets/きんき_04_亀裂.webp",
      tabooStain:     "assets/きんき_05_滲み.webp",
      tabooMiasma:    "assets/きんき_06_瘴気.webp",
      // 異端SS（4枚）
      hereticEye:     "assets/いたん_01_覚醒眼.webp",
      hereticShatter: "assets/いたん_02_砕茨.webp",
      hereticRing:    "assets/いたん_03_紫金輪.webp",
      hereticStar:    "assets/いたん_04_異端星芒.webp",
    };
    const imgs = {};
    for (const [k, src] of Object.entries(names)) {
      const im = new Image();
      im.src = encodeURI(src);
      imgs[k] = im;
    }
    return imgs;
  })();

  // 発動ピーク時の魔法陣＋エフェクトを羊皮紙ごと自動切り抜きして保持
  let lastCastSnapshotBlob = null;
  const PARCHMENT_BG_IMG = (() => {
    const im = new Image();
    im.src = "assets/bg_parchment.png";
    return im;
  })();

  function captureCastSnapshot(fx, fy, fR) {
    try {
      const srcCanvas = ctx.canvas;
      const dpr = srcCanvas.width / Math.max(1, W);
      const cropHalf = clamp(fR * 1.75, Math.min(W, H) * 0.32, Math.min(W, H) * 0.5);
      const side = Math.min(W, H, cropHalf * 2);
      const sx = clamp(fx - side / 2, 0, Math.max(0, W - side));
      const sy = clamp(fy - side / 2, 0, Math.max(0, H - side));

      const outSize = 1080;
      const off = document.createElement("canvas");
      off.width = outSize;
      off.height = outSize;
      const octx = off.getContext("2d");

      if (PARCHMENT_BG_IMG.complete && PARCHMENT_BG_IMG.naturalWidth > 0) {
        const bgW = PARCHMENT_BG_IMG.naturalWidth;
        const bgH = PARCHMENT_BG_IMG.naturalHeight;
        octx.drawImage(
          PARCHMENT_BG_IMG,
          (sx / Math.max(1, W)) * bgW, (sy / Math.max(1, H)) * bgH,
          (side / Math.max(1, W)) * bgW, (side / Math.max(1, H)) * bgH,
          0, 0, outSize, outSize
        );
      } else {
        octx.fillStyle = "#efe3c8";
        octx.fillRect(0, 0, outSize, outSize);
      }

      octx.drawImage(
        srcCanvas,
        sx * dpr, sy * dpr, side * dpr, side * dpr,
        0, 0, outSize, outSize
      );

      off.toBlob((blob) => {
        if (blob) lastCastSnapshotBlob = blob;
      }, "image/png");
    } catch (e) {
      console.warn("Snapshot capture failed:", e);
    }
  }

  async function copySnapshotForX(btnEl) {
    if (!lastCastSnapshotBlob) return false;
    let copied = false;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": lastCastSnapshotBlob })
        ]);
        copied = true;
      }
    } catch (e) {
      console.warn("Clipboard copy failed, falling back to download:", e);
    }

    if (!copied) {
      try {
        const url = URL.createObjectURL(lastCastSnapshotBlob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `sigil_atelier_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch (_) {}
    }

    if (btnEl) {
      const orig = btnEl.dataset.origLabel || btnEl.textContent;
      btnEl.dataset.origLabel = orig;
      btnEl.textContent = copied ? "画像コピー済（Ctrl+Vで貼付）" : "画像を保存しました";
      setTimeout(() => { btnEl.textContent = orig; }, 3200);
    }
    return copied;
  }

  function drawSprite(img, x, y, w, h, rot = 0, alpha = 1, comp = "source-over", flipX = 1, flipY = 1) {
    if (!img || !img.complete || img.naturalWidth === 0 || alpha <= 0.008 || w < 2 || h < 2) return false;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    if (flipX !== 1 || flipY !== 1) ctx.scale(flipX, flipY);
    ctx.globalCompositeOperation = comp;
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
    return true;
  }

  // 水彩・ペン画タッチのインク縁取り水滴
  function drawInkDroplet(px, py, r, vx, vy, alpha) {
    if (alpha <= 0.01 || r < 0.9) return;
    const spd = Math.hypot(vx, vy);
    const ang = spd > 14 ? Math.atan2(vy, vx) : 0;
    const stretch = clamp(1 + spd / 220, 1.0, 1.9);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * stretch, r * 0.78, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(130, 184, 212, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(30, 62, 86, 0.85)";
    ctx.lineWidth = Math.max(0.8, r * 0.2);
    ctx.stroke();
    ctx.fillStyle = "rgba(248, 253, 255, 0.92)";
    ctx.beginPath();
    ctx.arc(r * 0.24 * stretch, -r * 0.22, Math.max(0.7, r * 0.26), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function playSoloElementAnimation(result, done) {
    isCasting = true;
    ambientMotes = [];
    recognizeFlashes = [];
    AudioEngine.playCastSequence(result);

    const el = result.soloElement;
    const tier = RANK_TIER[result.rank] ?? 2; // 0:C, 1:B, 2:A(基準), 3:S, 4:SS
    const main = result.mainCircle;
    const fx = main ? main.cx : W / 2;
    const fy = main ? main.cy : H / 2;
    const fR = main ? main.r : Math.min(W, H) * 0.30;
    const runes = result.runes || [];
    const FOCAL = 380;

    const start = performance.now();
    let lastNow = start;
    const durMap = {
      fire:  [1750, 2400, 3150, 3650, 4200],
      water: [1850, 2550, 3300, 3800, 4350],
      wind:  [1750, 2450, 3200, 3700, 4250],
      light: [1950, 2650, 3500, 4050, 4600],
    };
    const duration = durMap[el][tier];
    const impactMap = {
      fire:  [0.24, 0.28, 0.32, 0.38, 0.46],
      water: [0.28, 0.34, 0.38, 0.44, 0.52],
      wind:  [0.22, 0.26, 0.30, 0.36, 0.42],
      light: [0.34, 0.44, 0.54, 0.62, 0.72],
    };
    const impactTime = impactMap[el][tier];
    let impactTriggered = false;
    let shakeAmp = 0;
    let snapshotTaken = false; lastCastSnapshotBlob = null;

    // 火プール
    const fireBlasts = [];
    const fireSparkBursts = [];
    const fireWisps = [];
    const smokePuffs = [];
    const darkSmokes = [];
    const scorchCracks = [];
    const fireSparks = [];

    // 水プール
    const waterRipples = [];
    const waterSplashes = [];
    const waterCrests = [];
    const waterBubbles = [];
    const droplets = [];
    const iceGlints = [];

    // 風プール
    const windRipples = [];
    const windBlades = [];
    const windStreams = [];
    const windLeaves = [];
    const windGusts = [];
    const windDebris = [];

    // 光プール
    const lightStars = [];
    const lightDustCols = [];
    const lightFeathers = [];
    const lightFlares = [];
    const lightHalos = [];
    const lightMotes = [];


    function spawnSoloBurst() {
      impactTriggered = true;
      const shakeTable = {
        fire:  [1.0, 4.0, 8.5, 12.5, 17.0],
        water: [0.8, 2.8, 5.5, 8.5, 11.5],
        wind:  [0.8, 3.2, 6.8, 10.5, 14.0],
        light: [0.0, 0.8, 2.0, 3.5, 5.0],
      };
      shakeAmp = shakeTable[el][tier];

      // =================== 🔥 火：炸裂＋炎環＋火の粉＋煙 ===================
      if (el === "fire") {
        // 爆炎（A〜SS）：着火瞬間だけシャープに炸裂してスッと引く（魔法陣を隠さない）
        if (tier >= 2) {
          const bCnt = tier === 4 ? 2 : 1;
          for (let b = 0; b < bCnt; b++) {
            fireBlasts.push({
              size0: fR * (0.55 + b * 0.15),
              sizeMax: fR * (2.5 + tier * 0.42 + b * 0.55),
              rot: Math.random() * Math.PI * 2,
              delay: b * 0.18,
              life: 0, maxLife: 0.44 + b * 0.14,
            });
          }
        }
        // 火の粉バースト（ひ_05_火粉）：放射状に爆ぜる
        const sbCnt = [1, 1, 2, 3, 4][tier];
        for (let k = 0; k < sbCnt; k++) {
          fireSparkBursts.push({
            size0: fR * (1.0 + k * 0.18),
            sizeMax: fR * (2.3 + tier * 0.48 + k * 0.48),
            rot: Math.random() * Math.PI * 2,
            vRot: (k % 2 === 0 ? 1 : -1) * 0.25,
            delay: k * 0.22,
            life: 0, maxLife: 1.0 + tier * 0.15,
          });
        }
        // 結界周縁から外側へ舐める炎筋（ひ_02_炎筋）
        const wispCnt = [1, 2, 4, 6, 9][tier];
        for (let i = 0; i < wispCnt; i++) {
          const a = (i / wispCnt) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
          const distR = fR * (0.82 + Math.random() * 0.24);
          fireWisps.push({
            x: fx + Math.cos(a) * distR, y: fy + Math.sin(a) * distR, z: 4 + Math.random() * 14,
            vx: Math.cos(a) * (20 + tier * 14), vy: Math.sin(a) * (20 + tier * 14) - 14,
            vz: 40 + Math.random() * (40 + tier * 22),
            size: (62 + Math.random() * 44) * (0.52 + tier * 0.18),
            rot: a + Math.PI / 2 + (Math.random() - 0.5) * 0.4,
            vRot: (Math.random() - 0.5) * 0.4,
            flipX: i % 2 === 0 ? 1 : -1,
            life: 0, maxLife: 0.85 + Math.random() * (0.55 + tier * 0.16),
          });
        }
        // 紙面に馴染む薄煙（ひ_03_薄煙）
        const smkCnt = [2, 4, 7, 10, 14][tier];
        for (let i = 0; i < smkCnt; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = fR * (0.68 + Math.random() * 0.48);
          smokePuffs.push({
            x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, z: 6,
            vx: Math.cos(a) * (18 + Math.random() * 26), vy: Math.sin(a) * (18 + Math.random() * 26) - 18,
            vz: 24 + Math.random() * 32,
            size: (88 + Math.random() * 68) * (0.58 + tier * 0.16),
            rot: Math.random() * Math.PI * 2, vRot: (Math.random() - 0.5) * 0.45,
            life: 0, maxLife: 1.45 + Math.random() * 0.8,
          });
        }
        // S/SS専用：外縁から漂う濃い煤煙（ひ_06_黒煙・控えめ乗算で重厚感を出す）
        if (tier >= 3) {
          const dCnt = tier === 4 ? 7 : 4;
          for (let i = 0; i < dCnt; i++) {
            const a = (i / dCnt) * Math.PI * 2 + Math.random() * 0.4;
            const d = fR * (0.95 + Math.random() * 0.35);
            darkSmokes.push({
              x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d,
              vx: Math.cos(a) * 26 + 10, vy: Math.sin(a) * 26 - 24,
              size0: fR * 0.85, sizeMax: fR * (1.7 + tier * 0.2),
              rot: Math.random() * Math.PI * 2, vRot: (Math.random() - 0.5) * 0.3,
              flipX: i % 2 === 0 ? 1 : -1,
              delay: i * 0.08, life: 0, maxLife: 1.65 + Math.random() * 0.65,
            });
          }
        }
        // 繊細な火の粉スパーク線
        const spCnt = [10, 26, 54, 88, 125][tier];
        for (let i = 0; i < spCnt; i++) {
          const a = Math.random() * Math.PI * 2;
          const rad = fR * (0.45 + Math.random() * 0.68);
          fireSparks.push({
            x: fx + Math.cos(a) * rad, y: fy + Math.sin(a) * rad, z: 4,
            vx: Math.cos(a) * (30 + Math.random() * (85 + tier * 32)),
            vy: Math.sin(a) * (30 + Math.random() * (85 + tier * 32)) - 28,
            vz: (55 + Math.random() * 115) * (0.6 + tier * 0.22),
            size: 1.5 + Math.random() * (1.7 + tier * 0.4), phase: Math.random() * Math.PI * 2,
            gold: i % 3 === 0, life: 0, maxLife: 0.8 + Math.random() * 0.8,
          });
        }

      // =================== 💧 水：渦潮（下敷き）＋波紋＋飛沫＋気泡 ===================
      } else if (el === "water") {
        // 水彩波紋（みず_03_波紋）
        const ripCnt = [1, 2, 3, 4, 6][tier];
        for (let k = 0; k < ripCnt; k++) {
          waterRipples.push({
            size0: fR * (1.55 + k * 0.22),
            sizeMax: fR * (2.75 + tier * 0.52 + k * 0.28),
            rot: Math.random() * Math.PI * 2, vRot: (k % 2 === 0 ? 1 : -1) * 0.16,
            delay: k * 0.16, life: 0, maxLife: 1.5 + tier * 0.18,
          });
        }
        // 放射飛沫（みず_06_飛沫）
        const splCnt = [0, 1, 2, 3, 4][tier];
        for (let k = 0; k < splCnt; k++) {
          waterSplashes.push({
            x: fx + (k === 0 ? 0 : (Math.random() - 0.5) * fR * 0.5),
            y: fy + (k === 0 ? 0 : (Math.random() - 0.5) * fR * 0.5),
            size0: fR * 0.85,
            sizeMax: fR * (2.15 + tier * 0.46 + k * 0.35),
            rot: Math.random() * Math.PI * 2, vRot: (k % 2 === 0 ? 1 : -1) * 0.22,
            delay: k * 0.18, life: 0, maxLife: 0.95 + Math.random() * 0.28,
          });
        }
        // 結界周縁に沿って巻く小波（みず_02_波巻：接線方向に配置）
        const crCnt = [0, 2, 5, 8, 12][tier];
        for (let i = 0; i < crCnt; i++) {
          const a = (i / Math.max(1, crCnt)) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
          const d = fR * (0.72 + Math.random() * 0.24);
          waterCrests.push({
            x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, z: 2,
            vx: Math.cos(a) * (24 + tier * 12), vy: Math.sin(a) * (24 + tier * 12),
            vz: 38 + Math.random() * (42 + tier * 18),
            size: (68 + Math.random() * 40) * (0.5 + tier * 0.16),
            rot: a + Math.PI * 0.65, vRot: (i % 2 === 0 ? 1 : -1) * 0.65,
            flipX: i % 2 === 0 ? 1 : -1,
            life: 0, maxLife: 1.0 + Math.random() * (0.45 + tier * 0.15),
          });
        }
        // ゆらゆら浮かび上がる気泡群（みず_07_気泡：3D浮上）
        const bubCnt = [1, 2, 3, 5, 7][tier];
        for (let i = 0; i < bubCnt; i++) {
          const a = (i / bubCnt) * Math.PI * 2 + Math.random() * 0.6;
          const d = fR * (0.45 + Math.random() * 0.68);
          waterBubbles.push({
            x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, z: 0,
            vx: Math.cos(a) * 14, vy: Math.sin(a) * 14 - 22,
            vz: 45 + Math.random() * (55 + tier * 18),
            size: fR * (0.62 + Math.random() * 0.48) * (0.75 + tier * 0.08),
            rot: (Math.random() - 0.5) * 0.5, vRot: (Math.random() - 0.5) * 0.35,
            swayAmp: 12 + Math.random() * 14, phase: Math.random() * Math.PI * 2,
            flipX: i % 2 === 0 ? 1 : -1,
            delay: 0.1 + i * 0.14, life: 0, maxLife: 1.65 + Math.random() * 0.75,
          });
        }
        // インク縁取り水滴
        const dropCnt = [8, 28, 56, 88, 128][tier];
        for (let i = 0; i < dropCnt; i++) {
          const src = (i % 3 === 0 && runes.length) ? runes[i % runes.length] : { cx: fx, cy: fy };
          const a = Math.random() * Math.PI * 2;
          const spd = (32 + Math.random() * 135) * (0.52 + tier * 0.22);
          droplets.push({
            x: src.cx + Math.cos(a) * Math.random() * fR * 0.35,
            y: src.cy + Math.sin(a) * Math.random() * fR * 0.35, z: 2 + Math.random() * 8,
            vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, vz: (75 + Math.random() * 135) * (0.52 + tier * 0.22),
            size: 2.0 + Math.random() * (2.4 + tier * 0.55), landed: false,
            life: 0, maxLife: 1.05 + Math.random() * 0.55,
          });
        }
        if (tier === 4) {
          for (let i = 0; i < 28; i++) {
            const a = Math.random() * Math.PI * 2, d = fR * (0.35 + Math.random() * 1.25);
            iceGlints.push({ x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, vx: Math.cos(a) * 18, vy: Math.sin(a) * 18 - 14, size: 4.5 + Math.random() * 8, phase: Math.random() * Math.PI * 2, life: 0, maxLife: 1.5 + Math.random() * 0.8 });
          }
        }

      // =================== 🍃 風：吸い込み→破裂・多波横薙ぎ・斜め交差風刃 ===================
      } else if (el === "wind") {
        // 1. 気圧波紋（かぜ_03_波紋）：楕円パースで机から手前へ一気に吹き抜ける
        const ripCnt = [1, 2, 4, 6, 8][tier];
        for (let k = 0; k < ripCnt; k++) {
          windRipples.push({
            z: 0, vz: tier === 0 ? 45 : (145 + k * 24) * (0.75 + tier * 0.16),
            size0: fR * (1.45 + k * 0.16), rot: Math.random() * Math.PI * 2,
            vRot: (k % 2 === 0 ? 1 : -1) * (1.4 + tier * 0.35),
            squash: 0.72 + Math.random() * 0.24,
            delay: k * (0.12 - tier * 0.012), life: 0, maxLife: 1.15 + tier * 0.14,
          });
        }
        // 2. 斜め交差スラッシュ風刃（かぜ_06_風刃）：中心回転ではなく画面を斜めに斬り抜ける！
        const bladeCnt = [0, 1, 3, 5, 8][tier];
        for (let k = 0; k < bladeCnt; k++) {
          const fromLeft = k % 2 === 0;
          const ang = (fromLeft ? -0.32 : 0.32) + (Math.random() - 0.5) * 0.45;
          const span = Math.max(W, fR * 3.8) * 0.62;
          windBlades.push({
            x0: fx + (fromLeft ? -span : span),
            x1: fx + (fromLeft ? span : -span),
            y0: fy + (Math.random() - 0.5) * fR * 1.1 - Math.sin(ang) * span * 0.5,
            y1: fy + (Math.random() - 0.5) * fR * 1.1 + Math.sin(ang) * span * 0.5,
            size0: fR * (1.2 + Math.random() * 0.3),
            sizeMax: fR * (2.3 + tier * 0.42),
            rot: ang + (fromLeft ? 0 : Math.PI),
            vRot: (fromLeft ? 1 : -1) * (2.4 + tier * 0.5),
            flipX: fromLeft ? 1 : -1,
            delay: 0.04 + k * (tier === 4 ? 0.16 : 0.22),
            life: 0, maxLife: 0.46,
          });
        }
        // 3. 蛇行しながら画面を横切る多波の突風帯（かぜ_07_気流）
        const strCnt = [1, 2, 4, 6, 9][tier];
        for (let i = 0; i < strCnt; i++) {
          const dir = (i % 3 === 2 && tier >= 3) ? -1 : 1; // S/SSは逆風も混ざる
          const bandY = fy + (Math.random() - 0.5) * H * 0.72;
          const tilt = (Math.random() - 0.5) * 0.38;
          windStreams.push({
            x0: dir > 0 ? -fR * 1.8 : W + fR * 1.8,
            x1: dir > 0 ? W + fR * 1.8 : -fR * 1.8,
            y0: bandY + tilt * 140, y1: bandY - tilt * 140,
            waveAmp: 22 + Math.random() * 36, waveFreq: 2.2 + Math.random() * 1.8,
            w: fR * (2.3 + Math.random() * 1.2), h: fR * (0.95 + Math.random() * 0.45),
            rot: tilt, flipX: dir, flipY: i % 2 === 0 ? 1 : -1,
            delay: i * (tier === 4 ? 0.14 : 0.2), life: 0, maxLife: 0.85 + Math.random() * 0.3,
          });
        }
        // 4. 強風に煽られて画面を斜めに吹き抜ける木葉群（かぜ_05_木葉）
        const leafCnt = [1, 2, 4, 6, 8][tier];
        for (let i = 0; i < leafCnt; i++) {
          const dir = i % 2 === 0 ? 1 : -1;
          windLeaves.push({
            x0: dir > 0 ? -fR * 1.1 : W + fR * 1.1,
            x1: dir > 0 ? W + fR * 1.2 : -fR * 1.2,
            y0: fy + (Math.random() - 0.5) * H * 0.7,
            y1: fy + (Math.random() - 0.5) * H * 0.7 - 60,
            swayAmp: 28 + Math.random() * 38,
            size: fR * (1.2 + Math.random() * 0.6) * (0.7 + tier * 0.1),
            rot: Math.random() * Math.PI * 2, vRot: dir * (1.2 + Math.random() * 1.6),
            flipX: dir, delay: 0.06 + i * 0.15, life: 0, maxLife: 1.05 + Math.random() * 0.45,
          });
        }
        // 5. 放射状に外へ吹き飛ぶ突風（かぜ_02_突風）：回転ではなく中心から四方へ噴出！
        const gustCnt = [2, 5, 10, 16, 22][tier];
        for (let i = 0; i < gustCnt; i++) {
          const ang = (i / gustCnt) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
          const spd = (120 + Math.random() * 160) * (0.55 + tier * 0.22);
          windGusts.push({
            x: fx + Math.cos(ang) * fR * 0.28, y: fy + Math.sin(ang) * fR * 0.28, z: 0,
            vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
            vz: tier === 0 ? 25 : (115 + Math.random() * 125) * (0.65 + tier * 0.22),
            ang, curve: (Math.random() - 0.5) * 1.6,
            size: (68 + Math.random() * 44) * (0.55 + tier * 0.16),
            flipX: i % 2 === 0 ? 1 : -1,
            life: 0, maxLife: 0.78 + Math.random() * 0.45,
          });
        }
        // 6. 横風に飛ばされる細かい葉・紙片
        const debCnt = [10, 26, 56, 90, 135][tier];
        for (let i = 0; i < debCnt; i++) {
          const radial = i % 3 === 0;
          const a = Math.random() * Math.PI * 2;
          windDebris.push({
            x: radial ? fx + Math.cos(a) * fR * 0.4 : -30 - Math.random() * 120,
            y: radial ? fy + Math.sin(a) * fR * 0.4 : Math.random() * H,
            vx: radial ? Math.cos(a) * (180 + Math.random() * 240) : (260 + Math.random() * 340) * (0.5 + tier * 0.2),
            vy: radial ? Math.sin(a) * (180 + Math.random() * 240) : (Math.random() - 0.5) * 110 - 30,
            rot: Math.random() * Math.PI * 2, vRot: (Math.random() - 0.5) * (12 + tier * 3),
            kind: i % 3 === 0 ? "leaf" : i % 3 === 1 ? "paper" : "mote",
            size: i % 3 === 0 ? (4.5 + Math.random() * 3.5) : (2.5 + Math.random() * 2.4),
            life: 0, maxLife: 0.95 + Math.random() * 0.85,
          });
        }
      // =================== ✨ 光：背後の天光＆後光＋紋章上の星芒＋降り注ぐ星屑＆聖羽 ===================
      } else if (el === "light") {
        // 描いた各光紋章の真上に鋭く咲く星芒（ひかり_04_星芒）
        runes.forEach((r, idx) => {
          lightStars.push({
            x: r.cx, y: r.cy,
            size: Math.max(44, r.size * (1.55 + tier * 0.26)),
            rot: Math.PI / 4 * (idx % 2), vRot: (idx % 2 === 0 ? 1 : -1) * 0.16,
            phase: idx * 1.2, delay: idx * 0.06, isCenter: false,
          });
        });
        // A以上は結界中心にも控えめな星芒コアを重ねる
        if (tier >= 2) {
          lightStars.push({
            x: fx, y: fy, size: fR * (0.9 + tier * 0.18),
            rot: 0, vRot: 0.07, phase: 0.5, delay: 0.04, isCenter: true,
          });
        }
        // 上端から静かに降り注ぐ星屑カーテン（ひかり_05_星屑）
        const dustCols = [1, 2, 3, 4, 5][tier];
        for (let c = 0; c < dustCols; c++) {
          const spanW = W / dustCols;
          lightDustCols.push({
            x: spanW * (c + 0.5) + (Math.random() - 0.5) * spanW * 0.2,
            y0: -H * 0.42 - Math.random() * H * 0.3,
            vy: 56 + Math.random() * (28 + tier * 8),
            w: spanW * 1.15, h: H * 1.05,
            flipX: c % 2 === 0 ? 1 : -1, delay: c * 0.1,
          });
        }
        // S字に舞い降りる聖光羽（ひかり_07_光羽）
        const fthCnt = [0, 2, 4, 7, 11][tier];
        for (let i = 0; i < fthCnt; i++) {
          lightFeathers.push({
            x: fx + (Math.random() - 0.5) * Math.min(W * 0.88, fR * 3.8),
            y: -30 - Math.random() * H * 0.45,
            vx: (Math.random() - 0.5) * 22 + 8,
            vy: 46 + Math.random() * 44,
            swayAmp: 22 + Math.random() * 28, swayFreq: 1.4 + Math.random() * 1.1,
            size: fR * (0.48 + Math.random() * 0.46) * (tier === 4 ? 1.1 : 0.92),
            rot: (Math.random() - 0.5) * 0.5, phase: Math.random() * Math.PI * 2,
            flipX: i % 2 === 0 ? 1 : -1,
            delay: Math.random() * 0.48, life: 0, maxLife: 2.5 + Math.random() * 1.1,
          });
        }
        // 漂い降りる星羽パーツ（ひかり_02_星羽）
        const flCnt = [1, 2, 4, 6, 9][tier];
        for (let i = 0; i < flCnt; i++) {
          const a = (i / flCnt) * Math.PI * 2 + Math.random() * 0.4;
          const d = fR * (0.45 + Math.random() * 0.78);
          lightFlares.push({
            x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d - fR * 0.25,
            vx: Math.cos(a) * 10, vy: 20 + Math.random() * 24,
            size: (60 + Math.random() * 38) * (0.52 + tier * 0.14),
            rot: (Math.random() - 0.5) * 0.45, vRot: (Math.random() - 0.5) * 0.35,
            flipX: i % 2 === 0 ? 1 : -1, life: 0, maxLife: 1.85 + Math.random() * 0.85,
          });
        }
        if (tier >= 3) {
          lightHalos.push({ r: fR * 0.35, maxR: Math.max(W, H) * 0.76, life: 0, maxLife: 1.35, width: 3.2, color: "#fff6d6" });
          if (tier === 4) {
            lightHalos.push({ r: fR * 0.18, maxR: Math.max(W, H) * 0.94, life: -0.22, maxLife: 1.6, width: 2.4, color: "#e5f5ff" });
          }
        }
        // 舞い落ちる金箔・星粒
        const moteCnt = [12, 34, 68, 108, 155][tier];
        for (let i = 0; i < moteCnt; i++) {
          lightMotes.push({
            x: Math.random() * W, y: Math.random() * H * 0.85,
            vx: (Math.random() - 0.5) * 14, vy: 16 + Math.random() * 34,
            size: i % 3 === 0 ? (4.2 + Math.random() * 6.0) : (1.8 + Math.random() * 2.8),
            kind: i % 3 === 0 ? "star" : "dot", phase: Math.random() * Math.PI * 2,
            life: 0, maxLife: 1.5 + Math.random() * 1.3,
          });
        }
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const t = (now - start) / 1000;
      const progress = clamp((now - start) / duration, 0, 1);

      if (t >= impactTime && !impactTriggered) spawnSoloBurst();
      const activeEnv = impactTriggered ? clamp(1 - (t - impactTime) / (duration / 1000 - impactTime - 0.35), 0, 1) : 0;

      // ----- 控えめな継続エミッタ -----
      if (el === "fire" && activeEnv > 0.12 && tier >= 1) {
        if (Math.random() < (0.015 + tier * 0.012) * activeEnv) {
          const a = Math.random() * Math.PI * 2;
          fireWisps.push({
            x: fx + Math.cos(a) * fR * (0.82 + Math.random() * 0.22),
            y: fy + Math.sin(a) * fR * (0.82 + Math.random() * 0.22), z: 6,
            vx: Math.cos(a) * (16 + tier * 12), vy: Math.sin(a) * (16 + tier * 12) - 14,
            vz: 44 + Math.random() * 44, size: (58 + Math.random() * 36) * (0.52 + tier * 0.16),
            rot: a + Math.PI / 2, vRot: (Math.random() - 0.5) * 0.4,
            flipX: Math.random() < 0.5 ? 1 : -1, life: 0, maxLife: 0.85 + Math.random() * 0.45,
          });
        }
        if (Math.random() < (0.25 + tier * 0.14) * activeEnv) {
          const a = Math.random() * Math.PI * 2;
          fireSparks.push({ x: fx + Math.cos(a) * fR * (0.5 + Math.random() * 0.55), y: fy + Math.sin(a) * fR * (0.5 + Math.random() * 0.55), z: 4, vx: (Math.random() - 0.5) * 58, vy: -48 - Math.random() * 82, vz: 80 + Math.random() * 85, size: 1.5 + Math.random() * 2.0, phase: Math.random() * Math.PI * 2, gold: Math.random() < 0.4, life: 0, maxLife: 0.78 + Math.random() * 0.55 });
        }
      } else if (el === "water" && activeEnv > 0.12 && tier >= 1) {
        if (Math.random() < (0.22 + tier * 0.14) * activeEnv) {
          const a = Math.random() * Math.PI * 2;
          droplets.push({ x: fx + Math.cos(a) * fR * Math.random() * 0.65, y: fy + Math.sin(a) * fR * Math.random() * 0.65, z: 2, vx: Math.cos(a) * (26 + Math.random() * 82), vy: Math.sin(a) * (26 + Math.random() * 82), vz: 82 + Math.random() * 105, size: 2.0 + Math.random() * (2.2 + tier * 0.45), landed: false, life: 0, maxLife: 1.0 + Math.random() * 0.5 });
        }
      } else if (el === "wind" && activeEnv > 0.14 && tier >= 1) {
        if (Math.random() < (0.07 + tier * 0.04) * activeEnv) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (110 + Math.random() * 150) * (0.6 + tier * 0.2);
          windGusts.push({
            x: fx + Math.cos(ang) * fR * 0.35, y: fy + Math.sin(ang) * fR * 0.35, z: 0,
            vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, vz: 110 + Math.random() * 110,
            ang, curve: (Math.random() - 0.5) * 1.4,
            size: (62 + Math.random() * 38) * (0.52 + tier * 0.16), flipX: Math.random() < 0.5 ? 1 : -1,
            life: 0, maxLife: 0.72 + Math.random() * 0.4,
          });
        }
      }

      shakeAmp *= Math.pow(0.05, dt);
      const sx = shakeAmp > 0.25 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
      const sy = shakeAmp > 0.25 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;

      ctx.save();
      ctx.clearRect(0, 0, W, H);
      ctx.translate(sx, sy);

      const globalFade = progress > 0.80 ? clamp((1 - progress) / 0.20, 0, 1) : 1;
      const afterT = Math.max(0, t - impactTime);

      // =====================================================================
      // 1. 下地レイヤー（描いたインク線の「下」に敷くため魔法陣が絶対に潰れない）
      // =====================================================================
      if (el === "fire") {
        const vigMax = [0.06, 0.16, 0.26, 0.38, 0.50][tier];
        const vA = Math.sin(progress * Math.PI) * vigMax;
        const vg = ctx.createRadialGradient(fx, fy, fR * 0.35, fx, fy, Math.max(W, H) * 0.86);
        vg.addColorStop(0, `rgba(255, 190, 102, ${vA * 0.25})`);
        vg.addColorStop(0.62, `rgba(60, 24, 10, ${vA * 0.58})`);
        vg.addColorStop(1, `rgba(20, 8, 3, ${vA})`);
        ctx.fillStyle = vg; ctx.fillRect(-20, -20, W + 40, H + 40);

        if (impactTriggered && tier >= 1) {
          const burnEnv = easeOutExpo(clamp(afterT / 0.45, 0, 1)) * globalFade;
          ctx.save(); ctx.globalCompositeOperation = "multiply";
          const scorchR = fR * (1.28 + tier * 0.15);
          const sc = ctx.createRadialGradient(fx, fy, fR * 0.35, fx, fy, scorchR);
          sc.addColorStop(0, `rgba(170, 92, 42, ${(0.08 + tier * 0.04) * burnEnv})`);
          sc.addColorStop(0.65, `rgba(88, 42, 18, ${(0.20 + tier * 0.08) * burnEnv})`);
          sc.addColorStop(1, "rgba(88, 42, 18, 0)");
          ctx.fillStyle = sc; ctx.beginPath(); ctx.arc(fx, fy, scorchR, 0, Math.PI * 2); ctx.fill();
          ctx.restore();

          // 水彩の焦げ亀裂（ひ_08_焦裂）をインクの下に展開
          const crProg = easeOutExpo(clamp(afterT / 0.36, 0, 1));
          const crSz = fR * (2.55 + tier * 0.26) * (0.86 + 0.14 * crProg);
          const crAlpha = crProg * (tier === 1 ? 0.52 : tier === 2 ? 0.78 : 0.92) * globalFade;
          drawSprite(FX_SPRITES.fireCrack, fx, fy, crSz, crSz, 0.12, crAlpha, "source-over");
        }
        // 背後の薄煙＆外縁煤煙（乗算で羊皮紙に馴染ませる）
        for (let i = smokePuffs.length - 1; i >= 0; i--) {
          const sm = smokePuffs[i]; sm.life += dt;
          if (sm.life >= sm.maxLife) { smokePuffs.splice(i, 1); continue; }
          const u = sm.life / sm.maxLife;
          sm.x += sm.vx * dt; sm.y += sm.vy * dt; sm.z += sm.vz * dt;
          const sc = FOCAL / Math.max(80, FOCAL - sm.z);
          drawSprite(FX_SPRITES.smokeWash, fx + (sm.x - fx) * sc, fy + (sm.y - fy) * sc, sm.size * sc * (0.8 + u * 0.75), sm.size * sc * (0.8 + u * 0.75), sm.rot + sm.vRot * sm.life, Math.sin(u * Math.PI) * (0.42 + tier * 0.07) * globalFade, "multiply");
        }
        for (let i = darkSmokes.length - 1; i >= 0; i--) {
          const ds = darkSmokes[i];
          if (afterT < ds.delay) continue;
          ds.life += dt;
          if (ds.life >= ds.maxLife) { darkSmokes.splice(i, 1); continue; }
          const u = ds.life / ds.maxLife;
          ds.x += ds.vx * dt; ds.y += ds.vy * dt;
          const sz = ds.size0 + (ds.sizeMax - ds.size0) * easeOutExpo(u);
          drawSprite(FX_SPRITES.fireSmoke, ds.x, ds.y, sz, sz, ds.rot + ds.vRot * ds.life, Math.sin(u * Math.PI) * (tier === 4 ? 0.42 : 0.32) * globalFade, "multiply", ds.flipX);
        }

      } else if (el === "water") {
        if (tier >= 3) {
          const dA = Math.sin(progress * Math.PI) * (tier === 4 ? 0.34 : 0.18);
          const dg = ctx.createRadialGradient(fx, fy, fR * 0.4, fx, fy, Math.max(W, H) * 0.85);
          dg.addColorStop(0, "rgba(180, 225, 245, 0)");
          dg.addColorStop(0.65, `rgba(22, 56, 84, ${dA * 0.55})`);
          dg.addColorStop(1, `rgba(10, 24, 42, ${dA})`);
          ctx.fillStyle = dg; ctx.fillRect(-20, -20, W + 40, H + 40);
        }
        // 濡れシミ（multiply）
        const soakEnv = easeOutExpo(clamp(t / 0.75, 0, 1)) * globalFade;
        const soakR = fR * (1.1 + tier * 0.22);
        ctx.save(); ctx.globalCompositeOperation = "multiply";
        const soak = ctx.createRadialGradient(fx, fy, fR * 0.12, fx, fy, soakR);
        soak.addColorStop(0, `rgba(144, 192, 212, ${(0.24 + tier * 0.06) * soakEnv})`);
        soak.addColorStop(0.65, `rgba(138, 174, 192, ${(0.18 + tier * 0.05) * soakEnv})`);
        soak.addColorStop(1, "rgba(138, 174, 192, 0)");
        ctx.fillStyle = soak; ctx.beginPath(); ctx.arc(fx, fy, soakR, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        // 描いた魔法陣の「下」で静かに回る深淵の渦潮（みず_05_渦潮：A〜SS）
        if (impactTriggered && tier >= 2) {
          const wEnv = easeOutExpo(clamp(afterT / 0.55, 0, 1)) * globalFade;
          const wPulse = 0.96 + 0.04 * Math.sin(t * 2.6);
          const wSz = fR * (2.25 + tier * 0.22) * wPulse;
          drawSprite(FX_SPRITES.waterWhirlpool, fx, fy, wSz, wSz, t * (0.34 + tier * 0.08), wEnv * (tier === 2 ? 0.36 : tier === 3 ? 0.48 : 0.60), "multiply");
        }
        // 水彩波紋（みず_03_波紋）
        for (let i = waterRipples.length - 1; i >= 0; i--) {
          const rp = waterRipples[i];
          if (afterT < rp.delay) continue;
          rp.life += dt;
          if (rp.life >= rp.maxLife) { waterRipples.splice(i, 1); continue; }
          const u = rp.life / rp.maxLife;
          const sz = rp.size0 + (rp.sizeMax - rp.size0) * easeOutExpo(u);
          drawSprite(FX_SPRITES.waterRipple, fx, fy, sz, sz, rp.rot + rp.vRot * rp.life, Math.sin(u * Math.PI) * (0.48 + tier * 0.1) * globalFade, "multiply");
        }

      } else if (el === "wind") {
        if (tier >= 2) {
          const wA = Math.sin(progress * Math.PI) * [0, 0, 0.14, 0.26, 0.38][tier];
          const wg = ctx.createRadialGradient(fx, fy, fR * 0.35, fx, fy, Math.max(W, H) * 0.85);
          wg.addColorStop(0, "rgba(215, 245, 232, 0)");
          wg.addColorStop(0.65, `rgba(34, 62, 52, ${wA * 0.52})`);
          wg.addColorStop(1, `rgba(14, 28, 22, ${wA})`);
          ctx.fillStyle = wg; ctx.fillRect(-20, -20, W + 40, H + 40);
        }
        const bzEnv = easeOutExpo(clamp(t / 0.65, 0, 1)) * globalFade;
        ctx.save(); ctx.globalCompositeOperation = "multiply";
        const bz = ctx.createRadialGradient(fx, fy, fR * 0.15, fx, fy, fR * (1.05 + tier * 0.18));
        bz.addColorStop(0, `rgba(176, 212, 194, ${(0.18 + tier * 0.05) * bzEnv})`);
        bz.addColorStop(1, "rgba(164, 192, 178, 0)");
        ctx.fillStyle = bz; ctx.beginPath(); ctx.arc(fx, fy, fR * (1.05 + tier * 0.18), 0, Math.PI * 2); ctx.fill();
        ctx.restore();

      } else if (el === "light") {
        // 穏やかなアンティーク・セピア暗転
        const lEnv = Math.sin(progress * Math.PI) * [0.06, 0.20, 0.36, 0.50, 0.62][tier];
        const lg = ctx.createRadialGradient(fx, fy, fR * 0.18, fx, fy, Math.max(W, H) * 0.86);
        lg.addColorStop(0, `rgba(255, 248, 218, ${lEnv * 0.32})`);
        lg.addColorStop(0.48, `rgba(54, 42, 24, ${lEnv * 0.58})`);
        lg.addColorStop(1, `rgba(16, 12, 7, ${lEnv})`);
        ctx.fillStyle = lg; ctx.fillRect(-20, -20, W + 40, H + 40);

        // インクの背後に広く敷く水彩後光（ひかり_03_後光）＆天光（ひかり_06_天光）
        const rayEnv = impactTriggered
          ? easeOutExpo(clamp(afterT / 0.42, 0, 1)) * globalFade
          : clamp(t / impactTime, 0, 1) * 0.26;
        const rSz1 = fR * (2.9 + tier * 0.5) * (0.86 + 0.18 * easeOutExpo(clamp(afterT / 1.1, 0, 1)));
        drawSprite(FX_SPRITES.lightRays, fx, fy, rSz1, rSz1, t * (0.1 + tier * 0.025), rayEnv * Math.min(0.95, 0.52 + tier * 0.12), "source-over");
        if (tier >= 1) {
          const sunSz = fR * (2.4 + tier * 0.46) * (0.9 + 0.12 * Math.sin(t * 2.1));
          drawSprite(FX_SPRITES.lightSunburst, fx, fy, sunSz, sunSz, -t * 0.08 + 0.6, rayEnv * (0.36 + tier * 0.12), "source-over", -1);
        }
        if (tier >= 3 && impactTriggered) {
          const rSz3 = fR * (tier === 4 ? 5.2 : 4.2) * (0.88 + 0.18 * easeOutExpo(clamp(afterT / 1.35, 0, 1)));
          drawSprite(FX_SPRITES.lightRays, fx, fy, rSz3, rSz3, t * 0.05 + 1.4, rayEnv * (tier === 4 ? 0.55 : 0.34), "lighter");
        }
      }

      // =====================================================================
      // 2. 描いたインク線＋属性色の控えめな点火トレース
      // =====================================================================
      for (const s of strokes) drawInkStroke(s, false);
      const traceRatio = clamp(t / Math.max(0.25, impactTime * 0.95), 0, 1);
      const traceCol = el === "fire" ? "#d96b27" : el === "water" ? "#2f7ca8" : el === "wind" ? "#458c6e" : "#d9a94e";
      const traceInt = [0.35, 0.55, 0.72, 0.88, 1.02][tier];
      drawStrokeIgnition(traceRatio, globalFade, traceCol, "#fff7e2", el === "light" ? 4.8 : 4.2, traceInt);

      // =====================================================================
      // 3. 前景メインVFX（各属性で固有の動きと主役パーツを分離）
      // =====================================================================
      if (el === "fire") {
        const ringEnv = impactTriggered ? easeOutExpo(clamp(afterT / 0.34, 0, 1)) * globalFade : clamp(t / impactTime, 0, 1) * 0.24;
        const breathe = 1 + 0.014 * Math.sin(t * 3.6);

        // 1. 着火直後に一瞬だけ鋭く炸裂する爆炎（ひ_07_爆炎）
        for (let i = fireBlasts.length - 1; i >= 0; i--) {
          const bl = fireBlasts[i];
          if (afterT < bl.delay) continue;
          bl.life += dt;
          if (bl.life >= bl.maxLife) { fireBlasts.splice(i, 1); continue; }
          const u = bl.life / bl.maxLife;
          const sz = bl.size0 + (bl.sizeMax - bl.size0) * easeOutExpo(u);
          const a = (u < 0.2 ? u / 0.2 : Math.pow(1 - (u - 0.2) / 0.8, 1.4)) * 0.86 * globalFade;
          drawSprite(FX_SPRITES.fireBlast, fx, fy, sz, sz, bl.rot + u * 0.2, a, "source-over");
        }
        // 2. 結界の輪郭を燃やす炎環（ひ_01_炎環：中空なので魔法陣がくっきり見える）
        if (tier >= 1) {
          const d1 = fR * (2.9 + 0.08 * tier) * breathe * (0.86 + 0.14 * easeOutExpo(clamp(afterT / 0.6, 0, 1)));
          drawSprite(FX_SPRITES.fireRing, fx, fy, d1, d1, t * (0.18 + tier * 0.04), ringEnv * Math.min(1, 0.74 + tier * 0.07), "source-over");
        }
        if (tier >= 2) {
          const d2 = fR * (2.52 + 0.1 * tier) * (1 + 0.016 * Math.cos(t * 3.2));
          drawSprite(FX_SPRITES.fireRing, fx, fy, d2, d2, -t * 0.22 + 1.1, ringEnv * (tier === 2 ? 0.48 : tier === 3 ? 0.7 : 0.86), "source-over", -1);
        }
        if (tier === 4) {
          const d3 = fR * 3.6 * (0.85 + 0.26 * easeOutExpo(clamp(afterT / 1.05, 0, 1)));
          drawSprite(FX_SPRITES.fireRing, fx, fy, d3, d3, t * 0.62 + 2.2, ringEnv * 0.74, "source-over");
          if (impactTriggered) drawArcaneAstrolabe(fx, fy, fR * (1.14 + 0.14 * easeOutExpo(clamp(afterT / 0.9, 0, 1))), t * 0.55, ringEnv * 0.62, "#f2b85e", 3);
        }
        // 3. 放射状に爆ぜる火の粉スプライト（ひ_05_火粉）
        for (let i = fireSparkBursts.length - 1; i >= 0; i--) {
          const sb = fireSparkBursts[i];
          if (afterT < sb.delay) continue;
          sb.life += dt;
          if (sb.life >= sb.maxLife) { fireSparkBursts.splice(i, 1); continue; }
          const u = sb.life / sb.maxLife;
          const sz = sb.size0 + (sb.sizeMax - sb.size0) * easeOutExpo(u);
          drawSprite(FX_SPRITES.fireSparks, fx, fy, sz, sz, sb.rot + sb.vRot * sb.life, Math.sin(u * Math.PI) * 0.92 * globalFade, "source-over");
        }
        // 4. 外周から立ち昇る炎筋（ひ_02_炎筋）
        for (let i = fireWisps.length - 1; i >= 0; i--) {
          const fw = fireWisps[i]; fw.life += dt;
          if (fw.life >= fw.maxLife || fw.z > FOCAL - 52) { fireWisps.splice(i, 1); continue; }
          const u = fw.life / fw.maxLife;
          fw.x += fw.vx * dt; fw.y += fw.vy * dt; fw.z += fw.vz * dt; fw.rot += fw.vRot * dt;
          const sc = FOCAL / Math.max(60, FOCAL - Math.max(0, fw.z));
          const grow = easeOutExpo(clamp(u / 0.22, 0, 1)) * (1 - u * 0.24);
          drawSprite(FX_SPRITES.fireWisp, fx + (fw.x - fx) * sc, fy + (fw.y - fy) * sc, fw.size * sc * grow, fw.size * sc * grow, fw.rot, Math.sin(u * Math.PI) * (0.82 + tier * 0.04) * globalFade, "source-over", fw.flipX);
        }
        // 5. 細かい火の粉スパーク線
        for (let i = fireSparks.length - 1; i >= 0; i--) {
          const sp = fireSparks[i]; sp.life += dt;
          if (sp.life >= sp.maxLife) { fireSparks.splice(i, 1); continue; }
          const u = sp.life / sp.maxLife;
          const prevSc = FOCAL / Math.max(70, FOCAL - sp.z);
          const ox = fx + (sp.x - fx) * prevSc, oy = fy + (sp.y - fy) * prevSc;
          sp.x += (sp.vx + Math.sin(t * 5 + sp.phase) * 14) * dt;
          sp.y += sp.vy * dt; sp.z += sp.vz * dt; sp.vx *= Math.pow(0.45, dt);
          const sc = FOCAL / Math.max(70, FOCAL - sp.z);
          ctx.save(); ctx.strokeStyle = sp.gold ? "#f0b94f" : "#c94218"; ctx.globalAlpha = (1 - u) * 0.9 * globalFade;
          ctx.lineWidth = sp.size * clamp(sc * 0.65, 0.8, 2.4); ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(fx + (sp.x - fx) * sc, fy + (sp.y - fy) * sc); ctx.stroke(); ctx.restore();
        }
        // 着火フラッシュ
        if (impactTriggered && tier >= 1 && afterT < 0.34) {
          const fa = (1 - afterT / 0.34) * (0.16 + tier * 0.08);
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          const hf = ctx.createRadialGradient(fx, fy, 4, fx, fy, fR * 1.5);
          hf.addColorStop(0, `rgba(255, 236, 180, ${fa})`); hf.addColorStop(0.5, `rgba(235, 110, 35, ${fa * 0.45})`); hf.addColorStop(1, "rgba(235, 90, 20, 0)");
          ctx.fillStyle = hf; ctx.beginPath(); ctx.arc(fx, fy, fR * 1.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }

      } else if (el === "water") {
        const ringEnv = impactTriggered ? easeOutExpo(clamp(afterT / 0.38, 0, 1)) * globalFade : clamp(t / impactTime, 0, 1) * 0.24;
        const breathe = 1 + 0.03 * Math.sin(t * 4.8);

        // 1. 中空の波渦輪（みず_01_渦輪）
        if (tier >= 1) {
          const d1 = fR * (2.88 + 0.08 * tier) * breathe * (0.86 + 0.14 * easeOutExpo(clamp(afterT / 0.7, 0, 1)));
          drawSprite(FX_SPRITES.waterRing, fx, fy, d1, d1, t * (0.3 + tier * 0.07), ringEnv * Math.min(0.95, 0.7 + tier * 0.07), "source-over");
        }
        if (tier >= 3) {
          const d2 = fR * (tier === 4 ? 3.45 : 3.1) * (0.85 + 0.22 * easeOutExpo(clamp(afterT / 1.1, 0, 1)));
          drawSprite(FX_SPRITES.waterRing, fx, fy, d2, d2, -t * 0.44 + 1.5, ringEnv * (tier === 4 ? 0.74 : 0.48), "source-over", -1);
        }
        if (tier === 4 && impactTriggered) {
          drawArcaneAstrolabe(fx, fy, fR * (1.1 + 0.15 * easeOutExpo(clamp(afterT / 1.0, 0, 1))), -t * 0.38, ringEnv * 0.54, "#c2e8f7", 2);
        }
        // 2. 放射状に弾ける水飛沫（みず_06_飛沫）
        for (let i = waterSplashes.length - 1; i >= 0; i--) {
          const sp = waterSplashes[i];
          if (afterT < sp.delay) continue;
          sp.life += dt;
          if (sp.life >= sp.maxLife) { waterSplashes.splice(i, 1); continue; }
          const u = sp.life / sp.maxLife;
          const sz = sp.size0 + (sp.sizeMax - sp.size0) * easeOutExpo(u);
          drawSprite(FX_SPRITES.waterSplash, sp.x, sp.y, sz, sz, sp.rot + sp.vRot * sp.life, Math.sin(u * Math.PI) * 0.88 * globalFade, "source-over");
        }
        // 3. 結界外周を巻く小波（みず_02_波巻）
        for (let i = waterCrests.length - 1; i >= 0; i--) {
          const ws = waterCrests[i]; ws.life += dt;
          if (ws.life >= ws.maxLife || ws.z > FOCAL - 52) { waterCrests.splice(i, 1); continue; }
          const u = ws.life / ws.maxLife;
          ws.x += ws.vx * dt; ws.y += ws.vy * dt; ws.z += ws.vz * dt; ws.vz -= 110 * dt;
          if (ws.z < 0) ws.z = 0;
          ws.rot += ws.vRot * dt;
          const sc = FOCAL / Math.max(60, FOCAL - Math.max(0, ws.z));
          const grow = easeOutExpo(clamp(u / 0.24, 0, 1)) * (1 - u * 0.2);
          drawSprite(FX_SPRITES.waterCrest, fx + (ws.x - fx) * sc, fy + (ws.y - fy) * sc, ws.size * sc * grow, ws.size * sc * grow, ws.rot, Math.sin(u * Math.PI) * 0.8 * globalFade, "source-over", ws.flipX);
        }
        // 4. 放物線を描くインク水滴
        for (let i = droplets.length - 1; i >= 0; i--) {
          const d = droplets[i]; d.life += dt;
          if (d.life >= d.maxLife) { droplets.splice(i, 1); continue; }
          d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vz -= 420 * dt;
          if (d.z <= 0 && !d.landed) { d.z = 0; d.landed = true; d.vx *= 0.14; d.vy *= 0.14; d.vz = 0; d.life = Math.max(d.life, d.maxLife - 0.35); }
          const sc = FOCAL / Math.max(70, FOCAL - Math.max(0, d.z));
          const a = clamp(1 - d.life / d.maxLife, 0, 1) * globalFade;
          if (d.z > 4) { ctx.fillStyle = `rgba(22, 52, 74, ${0.14 * a})`; ctx.beginPath(); ctx.arc(d.x, d.y, d.size * 0.78, 0, Math.PI * 2); ctx.fill(); }
          drawInkDroplet(fx + (d.x - fx) * sc, fy + (d.y - fy) * sc, d.size * sc, d.vx, d.vy, a);
        }
        // 5. ゆらゆら手前へ浮かび上がる水彩気泡（みず_07_気泡）
        for (let i = waterBubbles.length - 1; i >= 0; i--) {
          const b = waterBubbles[i];
          if (afterT < b.delay) continue;
          b.life += dt;
          if (b.life >= b.maxLife || b.z > FOCAL - 52) { waterBubbles.splice(i, 1); continue; }
          const u = b.life / b.maxLife;
          b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
          const sc = FOCAL / Math.max(60, FOCAL - Math.max(0, b.z));
          const sway = Math.sin(t * 2.4 + b.phase) * b.swayAmp;
          const nearFade = b.z > FOCAL - 120 ? clamp((FOCAL - 52 - b.z) / 68, 0, 1) : 1;
          drawSprite(FX_SPRITES.waterBubbles, fx + (b.x - fx) * sc + sway, fy + (b.y - fy) * sc, b.size * sc * (0.75 + u * 0.35), b.size * sc * (0.75 + u * 0.35), b.rot + b.vRot * b.life, Math.sin(u * Math.PI) * nearFade * 0.8 * globalFade, "source-over", b.flipX);
        }
        // SS専用：銀青の繊細な煌めき
        for (let i = iceGlints.length - 1; i >= 0; i--) {
          const g = iceGlints[i]; g.life += dt;
          if (g.life >= g.maxLife) { iceGlints.splice(i, 1); continue; }
          g.x += g.vx * dt; g.y += g.vy * dt;
          drawStarburst(g.x, g.y, g.size, t * 1.8 + g.phase, "#e0f6ff", Math.sin((g.life / g.maxLife) * Math.PI) * 0.85 * globalFade);
        }

      } else if (el === "wind") {
        // 0. 溜めフェーズ（インパクト前）：周囲の気圧が中心へギュッと吸い込まれる！
        if (!impactTriggered) {
          const pullU = clamp(t / Math.max(0.15, impactTime), 0, 1);
          const pullR = fR * (3.1 - easeOutExpo(pullU) * 1.45);
          drawSprite(FX_SPRITES.windRipple, fx, fy, pullR, pullR, -pullU * 1.2, pullU * 0.52, "multiply");
          if (tier >= 1) {
            drawSprite(FX_SPRITES.windRing, fx, fy, pullR * 0.92, pullR * 0.92, -pullU * 1.6, pullU * 0.48, "source-over");
          }
        }

        // 1. 机から手前へ吹き抜ける楕円パースの気圧波紋（かぜ_03_波紋）
        for (let i = windRipples.length - 1; i >= 0; i--) {
          const wr = windRipples[i];
          if (afterT < wr.delay) continue;
          wr.life += dt;
          if (wr.life >= wr.maxLife) { windRipples.splice(i, 1); continue; }
          wr.z += wr.vz * dt;
          if (wr.z > FOCAL - 48) continue;
          const sc = FOCAL / (FOCAL - wr.z);
          const u = wr.life / wr.maxLife;
          const nearFade = wr.z > FOCAL - 120 ? clamp((FOCAL - 48 - wr.z) / 72, 0, 1) : 1;
          drawSprite(FX_SPRITES.windRipple, fx, fy, wr.size0 * sc, wr.size0 * sc * wr.squash, wr.rot + wr.vRot * wr.life, Math.sin(u * Math.PI) * nearFade * (0.48 + tier * 0.09) * globalFade, "multiply");
        }

        // 2. 蛇行しながら画面を横切る多波の突風帯（かぜ_07_気流）
        for (let i = windStreams.length - 1; i >= 0; i--) {
          const ws = windStreams[i];
          if (afterT < ws.delay) continue;
          ws.life += dt;
          if (ws.life >= ws.maxLife) { windStreams.splice(i, 1); continue; }
          const u = ws.life / ws.maxLife;
          const eU = easeOutExpo(u) * 0.35 + u * 0.65;
          const px = ws.x0 + (ws.x1 - ws.x0) * eU;
          const py = ws.y0 + (ws.y1 - ws.y0) * eU + Math.sin(u * Math.PI * ws.waveFreq) * ws.waveAmp;
          drawSprite(FX_SPRITES.windStreamers, px, py, ws.w, ws.h, ws.rot + Math.cos(u * Math.PI * ws.waveFreq) * 0.14, Math.sin(u * Math.PI) * (0.68 + tier * 0.06) * globalFade, "source-over", ws.flipX, ws.flipY);
        }

        // 3. 急加速→急減速する衝撃突風リング（定速回転を廃止し、破裂直後に一気に広がって霧散）
        if (impactTriggered && tier >= 1) {
          const burstU = clamp(afterT / (1.05 + tier * 0.18), 0, 1);
          const whipRot = easeOutExpo(burstU) * (2.6 + tier * 0.6);
          const d1 = fR * (1.7 + easeOutExpo(burstU) * (1.8 + tier * 0.25));
          const a1 = Math.sin(burstU * Math.PI) * (0.76 + tier * 0.05) * globalFade;
          drawSprite(FX_SPRITES.windRing, fx, fy, d1, d1 * 0.86, whipRot, a1, "source-over");

          if (tier >= 3 && afterT > 0.28) {
            const b2 = clamp((afterT - 0.28) / 1.15, 0, 1);
            const d2 = fR * (1.9 + easeOutExpo(b2) * (2.2 + tier * 0.2));
            drawSprite(FX_SPRITES.windRing, fx, fy, d2, d2 * 0.9, -easeOutExpo(b2) * 3.1 + 1.2, Math.sin(b2 * Math.PI) * 0.68 * globalFade, "source-over", -1);
          }
          if (tier === 4) {
            drawArcaneAstrolabe(fx, fy, fR * (1.14 + 0.18 * easeOutExpo(clamp(afterT / 0.9, 0, 1))), whipRot * 0.6, Math.sin(burstU * Math.PI) * 0.54 * globalFade, "#b8f2dc", 3);
          }
        }

        // 4. 画面を斜めに斬り抜ける交差風刃（かぜ_06_風刃）
        for (let i = windBlades.length - 1; i >= 0; i--) {
          const bl = windBlades[i];
          if (afterT < bl.delay) continue;
          bl.life += dt;
          if (bl.life >= bl.maxLife) { windBlades.splice(i, 1); continue; }
          const u = bl.life / bl.maxLife;
          const moveU = easeOutExpo(u);
          const px = bl.x0 + (bl.x1 - bl.x0) * moveU;
          const py = bl.y0 + (bl.y1 - bl.y0) * moveU;
          const sz = bl.size0 + (bl.sizeMax - bl.size0) * u;
          drawSprite(FX_SPRITES.windBlades, px, py, sz, sz * 0.72, bl.rot + bl.vRot * bl.life, Math.sin(u * Math.PI) * 0.92 * globalFade, "source-over", bl.flipX);
        }

        // 5. 斜め強風に乗って画面を横切る木葉群（かぜ_05_木葉）
        for (let i = windLeaves.length - 1; i >= 0; i--) {
          const lf = windLeaves[i];
          if (afterT < lf.delay) continue;
          lf.life += dt;
          if (lf.life >= lf.maxLife) { windLeaves.splice(i, 1); continue; }
          const u = lf.life / lf.maxLife;
          const px = lf.x0 + (lf.x1 - lf.x0) * u;
          const py = lf.y0 + (lf.y1 - lf.y0) * u + Math.sin(u * Math.PI * 2.5) * lf.swayAmp;
          drawSprite(FX_SPRITES.windLeaves, px, py, lf.size, lf.size, lf.rot + lf.vRot * lf.life, Math.sin(u * Math.PI) * 0.88 * globalFade, "source-over", lf.flipX);
        }

        // 6. 中心から四方へカーブを描いて吹き出す突風（かぜ_02_突風）
        for (let i = windGusts.length - 1; i >= 0; i--) {
          const g = windGusts[i]; g.life += dt;
          if (g.life >= g.maxLife || g.z > FOCAL - 46) { windGusts.splice(i, 1); continue; }
          g.z += g.vz * dt;
          const cRad = g.curve * dt;
          const nvx = g.vx * Math.cos(cRad) - g.vy * Math.sin(cRad);
          const nvy = g.vx * Math.sin(cRad) + g.vy * Math.cos(cRad);
          g.vx = nvx; g.vy = nvy;
          g.x += g.vx * dt; g.y += g.vy * dt;
          const sc = FOCAL / Math.max(46, FOCAL - Math.max(0, g.z));
          const u = g.life / g.maxLife;
          const nearFade = g.z > FOCAL - 120 ? clamp((FOCAL - 46 - g.z) / 74, 0, 1) : 1;
          const rot = Math.atan2(g.vy, g.vx) + Math.PI / 2;
          drawSprite(FX_SPRITES.windGust, fx + (g.x - fx) * sc, fy + (g.y - fy) * sc, g.size * sc, g.size * sc * (0.9 + u * 0.35), rot, Math.sin(u * Math.PI) * nearFade * 0.82 * globalFade, "source-over", g.flipX);
        }

        // 7. 横風＆放射で飛び散る小葉・紙片
        for (let i = windDebris.length - 1; i >= 0; i--) {
          const db = windDebris[i]; db.life += dt;
          if (db.life >= db.maxLife) { windDebris.splice(i, 1); continue; }
          db.x += db.vx * dt; db.y += db.vy * dt + Math.sin(t * 10 + i) * 40 * dt; db.rot += db.vRot * dt;
          const a = Math.sin((db.life / db.maxLife) * Math.PI) * globalFade;
          ctx.save(); ctx.translate(db.x, db.y); ctx.rotate(db.rot); ctx.scale(Math.cos(t * 9 + i), 1);
          if (db.kind === "leaf") {
            ctx.fillStyle = `rgba(92, 138, 92, ${a * 0.9})`; ctx.strokeStyle = `rgba(38, 64, 42, ${a * 0.65})`; ctx.lineWidth = 0.8;
            ctx.beginPath(); ctx.ellipse(0, 0, db.size, db.size * 0.44, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          } else if (db.kind === "paper") {
            ctx.fillStyle = `rgba(244, 232, 204, ${a * 0.9})`; ctx.strokeStyle = `rgba(110, 86, 56, ${a * 0.45})`; ctx.lineWidth = 0.7;
            ctx.fillRect(-db.size * 0.5, -db.size * 0.35, db.size, db.size * 0.7); ctx.strokeRect(-db.size * 0.5, -db.size * 0.35, db.size, db.size * 0.7);
          } else {
            ctx.fillStyle = `rgba(148, 208, 182, ${a * 0.85})`; ctx.beginPath(); ctx.arc(0, 0, db.size * 0.5, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        }
      } else if (el === "light") {
        const ringEnv = impactTriggered ? easeOutExpo(clamp(afterT / 0.42, 0, 1)) * globalFade : clamp(t / impactTime, 0, 1) * 0.26;
        const breathe = 1 + 0.025 * Math.sin(t * 4.2);

        // 1. 聖輪（ひかり_01_聖輪）＋アストロラーベ
        if (tier >= 1) {
          const d1 = fR * (2.82 + 0.1 * tier) * breathe * (0.88 + 0.14 * easeOutExpo(clamp(afterT / 0.85, 0, 1)));
          drawSprite(FX_SPRITES.lightRing, fx, fy, d1, d1, t * (0.2 + tier * 0.04), ringEnv * Math.min(0.95, 0.68 + tier * 0.07), "source-over");
        }
        if (tier >= 3) {
          const d2 = fR * (tier === 4 ? 3.5 : 3.12) * (0.88 + 0.22 * easeOutExpo(clamp(afterT / 1.25, 0, 1)));
          drawSprite(FX_SPRITES.lightRing, fx, fy, d2, d2, -t * 0.32 + 1.5, ringEnv * (tier === 4 ? 0.76 : 0.48), "lighter", -1);
        }
        if (tier >= 2 && impactTriggered) {
          drawArcaneAstrolabe(fx, fy, fR * (1.12 + 0.15 * easeOutExpo(clamp(afterT / 1.1, 0, 1))), t * 0.24, ringEnv * (tier === 4 ? 0.72 : 0.44), "#fff2c2", Math.min(3, tier));
        }
        // 2. 柔らかなアンティークゴールドの光柱（A〜SS）
        if (impactTriggered && tier >= 2) {
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          const colW = fR * (tier === 4 ? 1.15 : tier === 3 ? 0.85 : 0.6);
          const colA = (tier === 4 ? 0.62 : tier === 3 ? 0.44 : 0.28) * ringEnv;
          const beam = ctx.createLinearGradient(fx - colW, 0, fx + colW, 0);
          beam.addColorStop(0, "rgba(255, 232, 165, 0)");
          beam.addColorStop(0.36, `rgba(255, 238, 182, ${colA * 0.45})`);
          beam.addColorStop(0.5, `rgba(255, 253, 240, ${colA})`);
          beam.addColorStop(0.64, `rgba(255, 238, 182, ${colA * 0.45})`);
          beam.addColorStop(1, "rgba(255, 232, 165, 0)");
          ctx.fillStyle = beam; ctx.fillRect(fx - colW, -20, colW * 2, H + 40);
          ctx.restore();
        }
        // 3. 描いた各光紋章の真上に鋭く咲く星芒（ひかり_04_星芒）
        if (impactTriggered) {
          for (const st of lightStars) {
            if (afterT < st.delay) continue;
            const localT = afterT - st.delay;
            const pop = easeOutBack(clamp(localT / 0.34, 0, 1));
            const pulse = 1 + 0.08 * Math.sin(t * 5.2 + st.phase);
            const sz = st.size * pop * pulse;
            const a = clamp(localT / 0.2, 0, 1) * globalFade * (st.isCenter ? 0.72 : 0.92);
            drawSprite(FX_SPRITES.lightStarburst, st.x, st.y, sz, sz, st.rot + t * st.vRot, a, "source-over");
          }
        }
        // 4. 上から静かに降り注ぐ星屑カーテン（ひかり_05_星屑）
        for (const c of lightDustCols) {
          if (t < c.delay) continue;
          const cyPos = c.y0 + (t - c.delay) * c.vy;
          drawSprite(FX_SPRITES.lightStardust, c.x, cyPos, c.w, c.h, 0, (0.5 + tier * 0.08) * globalFade, "source-over", c.flipX);
        }
        // 5. 光輪波紋（S/SS）
        for (let i = lightHalos.length - 1; i >= 0; i--) {
          const lh = lightHalos[i]; lh.life += dt;
          if (lh.life < 0) continue;
          if (lh.life >= lh.maxLife) { lightHalos.splice(i, 1); continue; }
          const u = lh.life / lh.maxLife;
          const rad = lh.r + (lh.maxR - lh.r) * easeOutExpo(u);
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = lh.color; ctx.globalAlpha = (1 - u) * 0.7 * globalFade; ctx.lineWidth = lh.width * (1 - u * 0.5);
          ctx.beginPath(); ctx.arc(fx, fy, rad, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
        // 6. 漂い降りる星羽パーツ（ひかり_02_星羽）
        for (let i = lightFlares.length - 1; i >= 0; i--) {
          const lf = lightFlares[i]; lf.life += dt;
          if (lf.life >= lf.maxLife) { lightFlares.splice(i, 1); continue; }
          const u = lf.life / lf.maxLife;
          lf.x += lf.vx * dt; lf.y += lf.vy * dt; lf.rot += lf.vRot * dt;
          drawSprite(FX_SPRITES.lightFlare, lf.x, lf.y, lf.size, lf.size, lf.rot, Math.sin(u * Math.PI) * 0.82 * globalFade, "source-over", lf.flipX);
        }
        // 7. S字を描いて舞い降りる聖光羽（ひかり_07_光羽）
        for (let i = lightFeathers.length - 1; i >= 0; i--) {
          const ft = lightFeathers[i];
          if (afterT < ft.delay) continue;
          ft.life += dt;
          if (ft.life >= ft.maxLife) { lightFeathers.splice(i, 1); continue; }
          const u = ft.life / ft.maxLife;
          ft.x += ft.vx * dt; ft.y += ft.vy * dt;
          const px = ft.x + Math.sin(t * ft.swayFreq + ft.phase) * ft.swayAmp;
          const tilt = ft.rot + Math.cos(t * ft.swayFreq + ft.phase) * 0.24;
          drawSprite(FX_SPRITES.lightFeathers, px, ft.y, ft.size, ft.size, tilt, Math.sin(u * Math.PI) * 0.88 * globalFade, "source-over", ft.flipX);
        }
        // 8. 細かい星屑・金箔粒子
        for (let i = lightMotes.length - 1; i >= 0; i--) {
          const m = lightMotes[i]; m.life += dt;
          if (m.life >= m.maxLife) { lightMotes.splice(i, 1); continue; }
          const u = m.life / m.maxLife;
          m.x += m.vx * dt; m.y += m.vy * dt;
          const a = Math.sin(u * Math.PI) * (0.62 + 0.38 * Math.sin(t * 8 + m.phase)) * globalFade;
          if (m.kind === "star") {
            drawStarburst(m.x, m.y, m.size, t * 0.85 + m.phase, "#fff4cc", a * 0.9);
          } else {
            ctx.save(); ctx.fillStyle = `rgba(220, 178, 88, ${a * 0.86})`;
            ctx.beginPath(); ctx.arc(m.x, m.y, m.size * 0.58, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          }
        }
        // 控えめな聖白フラッシュ
        if (impactTriggered && tier >= 1 && afterT < (0.34 + tier * 0.06)) {
          const fA = (1 - afterT / (0.34 + tier * 0.06)) * (0.16 + tier * 0.11);
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, Math.max(W, H) * 0.82);
          fg.addColorStop(0, `rgba(255, 254, 245, ${Math.min(0.82, fA)})`);
          fg.addColorStop(0.45, `rgba(255, 236, 175, ${fA * 0.4})`);
          fg.addColorStop(1, "rgba(245, 215, 130, 0)");
          ctx.fillStyle = fg; ctx.fillRect(-20, -20, W + 40, H + 40); ctx.restore();
        }
      }

      ctx.restore();
      if (!snapshotTaken && ((impactTriggered && afterT >= 0.35) || progress >= 0.68)) { snapshotTaken = true; captureCastSnapshot(fx, fy, fR); }

      if (progress < 1) {
        animFrameId = requestAnimationFrame(frame);
      } else {
        isCasting = false;
        redrawBoard(result.errorStrokeSet, false);
        renderLabels(result.errorStrokeSet);
        done();
      }
    }
    animFrameId = requestAnimationFrame(frame);
  }
  // =========================================================================
  // 複数属性・異端SS・禁忌用 VFX エンジン（禁忌は水彩スプライト6枚で統一）
  // =========================================================================
  // 互換性のある2属性複合（4組 × C〜SS 5段階進化 × 比率偏り別12通りの特殊演出）
  function playComboAnimation(result, done) {
    isCasting = true;
    ambientMotes = [];
    recognizeFlashes = [];
    AudioEngine.playCastSequence(result);

    const { key, dominant, bias: rawBias } = result.combo; const bias = Number.isFinite(rawBias) ? rawBias : (dominant === "even" ? 0 : 0.65);
    const tier = RANK_TIER[result.rank] ?? 2; // 0:C, 1:B, 2:A, 3:S, 4:SS
    const main = result.mainCircle;
    const fx = main ? main.cx : W / 2;
    const fy = main ? main.cy : H / 2;
    const fR = main ? main.r : Math.min(W, H) * 0.30;
    const runes = result.runes || [];
    const FOCAL = 380;

    // 優勢側の重み（均等=1.0, 優勢=1.45, 劣勢=0.58）
    const weightOf = (el) => dominant === "even" ? 1.0 : (dominant === el ? 1.38 + bias * 0.25 : 0.55);

    const start = performance.now();
    let lastNow = start;
    const duration = [1850, 2500, 3250, 3800, 4400][tier];
    const impactTime = [0.28, 0.34, 0.40, 0.48, 0.56][tier];
    let impactTriggered = false;
    let shakeAmp = 0;
    let snapshotTaken = false; lastCastSnapshotBlob = null;

    // 複合演出用パーティクルプール
    const blasts = [], sparkBursts = [], wisps = [], smokes = [], streams = [], blades = [], leaves = [], splashes = [], bubbles = [], ripples = [], feathers = [], dustCols = [], droplets = [];

    function spawnComboBurst() {
      impactTriggered = true;
      shakeAmp = [1.5, 4.0, 8.0, 12.0, 16.5][tier];

      // --- 火×風（炎嵐 / 紅蓮旋風 / 烈火疾風）---
      if (key === "fire+wind") {
        const wF = weightOf("fire"), wW = weightOf("wind");
        if (tier >= 2 || dominant === "fire") {
          const bCnt = dominant === "fire" ? Math.min(3, tier + 1) : (tier >= 3 ? 2 : 1);
          for (let b = 0; b < bCnt; b++) {
            blasts.push({ size0: fR * 0.5, sizeMax: fR * (2.2 + tier * 0.38) * wF, rot: Math.random() * Math.PI * 2, delay: b * 0.16, life: 0, maxLife: 0.45 + b * 0.12 });
          }
        }
        const spCnt = Math.max(1, Math.round([1, 1, 2, 3, 4][tier] * wF));
        for (let k = 0; k < spCnt; k++) {
          sparkBursts.push({ size0: fR * 0.9, sizeMax: fR * (2.1 + tier * 0.45) * wF, rot: Math.random() * Math.PI * 2, vRot: (k % 2 === 0 ? 1 : -1) * 0.55, delay: k * 0.2, life: 0, maxLife: 0.95 + tier * 0.14 });
        }
        const strCnt = Math.max(1, Math.round([1, 2, 3, 5, 7][tier] * wW));
        for (let i = 0; i < strCnt; i++) {
          const dir = i % 2 === 0 ? 1 : -1;
          streams.push({ x0: dir > 0 ? -fR * 1.6 : W + fR * 1.6, x1: dir > 0 ? W + fR * 1.6 : -fR * 1.6, y: fy + (Math.random() - 0.5) * H * 0.65, w: fR * (2.2 + wW * 0.8), h: fR * (0.9 + wW * 0.25), tilt: (Math.random() - 0.5) * 0.35, dir, delay: i * 0.16, life: 0, maxLife: 0.85 });
        }
        const blCnt = Math.round([0, 1, 2, 4, 6][tier] * wW);
        for (let k = 0; k < blCnt; k++) {
          const L = k % 2 === 0;
          blades.push({ x0: fx + (L ? -fR * 2.2 : fR * 2.2), x1: fx + (L ? fR * 2.2 : -fR * 2.2), y0: fy + (Math.random() - 0.5) * fR, y1: fy + (Math.random() - 0.5) * fR, sz: fR * (1.7 + tier * 0.3) * wW, rot: (L ? -0.3 : 0.3), dir: L ? 1 : -1, delay: 0.06 + k * 0.18, life: 0, maxLife: 0.48 });
        }
        const wispCnt = Math.max(2, Math.round([2, 5, 9, 14, 20][tier] * Math.max(wF, wW)));
        for (let i = 0; i < wispCnt; i++) {
          const a = (i / wispCnt) * Math.PI * 2;
          const isFire = Math.random() < (wF / (wF + wW));
          wisps.push({ sprite: isFire ? FX_SPRITES.fireWisp : FX_SPRITES.windGust, x: fx + Math.cos(a) * fR * 0.65, y: fy + Math.sin(a) * fR * 0.65, z: 4, vx: Math.cos(a) * (80 + tier * 30), vy: Math.sin(a) * (80 + tier * 30), vz: 60 + Math.random() * 80, size: (62 + Math.random() * 38) * (0.55 + tier * 0.16), rot: a + Math.PI / 2, vRot: 1.4, flipX: i % 2 === 0 ? 1 : -1, life: 0, maxLife: 0.9 + Math.random() * 0.45 });
        }
        if (dominant === "fire" && tier >= 2) {
          for (let i = 0; i < 4 + tier; i++) {
            const a = Math.random() * Math.PI * 2;
            smokes.push({ x: fx + Math.cos(a) * fR * 0.9, y: fy + Math.sin(a) * fR * 0.9, vx: Math.cos(a) * 24, vy: -24 - Math.random() * 24, size: fR * (1.0 + tier * 0.18), rot: Math.random() * 6, life: 0, maxLife: 1.5 });
          }
        }
      }

      // --- 火×光（陽炎 / 灼陽爆炎 / 白夜聖炎）---
      else if (key === "fire+light") {
        const wF = weightOf("fire"), wL = weightOf("light");
        if (tier >= 1 || dominant === "fire") {
          const bCnt = dominant === "fire" ? Math.min(3, tier + 1) : (tier >= 3 ? 2 : 1);
          for (let b = 0; b < bCnt; b++) {
            blasts.push({ size0: fR * 0.45, sizeMax: fR * (2.1 + tier * 0.38) * wF, rot: Math.random() * Math.PI * 2, delay: b * 0.18, life: 0, maxLife: 0.48 + b * 0.12 });
          }
        }
        const spCnt = Math.max(1, Math.round([1, 1, 2, 3, 4][tier] * wF));
        for (let k = 0; k < spCnt; k++) {
          sparkBursts.push({ size0: fR * 0.9, sizeMax: fR * (2.2 + tier * 0.42) * wF, rot: Math.random() * 6, vRot: 0.25, delay: k * 0.22, life: 0, maxLife: 1.05 });
        }
        const fthCnt = Math.round([0, 2, 4, 7, 10][tier] * wL);
        for (let i = 0; i < fthCnt; i++) {
          feathers.push({ x: fx + (Math.random() - 0.5) * Math.min(W * 0.85, fR * 3.6), y: -30 - Math.random() * H * 0.4, vx: (Math.random() - 0.5) * 20, vy: 45 + Math.random() * 42, swayAmp: 22 + Math.random() * 24, phase: Math.random() * 6, size: fR * (0.45 + Math.random() * 0.42) * wL, flipX: i % 2 === 0 ? 1 : -1, delay: Math.random() * 0.4, life: 0, maxLife: 2.3 + Math.random() * 0.9 });
        }
        const dCols = Math.max(1, Math.round([1, 1, 2, 3, 4][tier] * wL));
        for (let c = 0; c < dCols; c++) {
          const spanW = W / dCols;
          dustCols.push({ x: spanW * (c + 0.5), y0: -H * 0.4, vy: 58 + tier * 8, w: spanW * 1.1, h: H, flipX: c % 2 === 0 ? 1 : -1, delay: c * 0.12 });
        }
        const wispCnt = Math.max(2, Math.round([2, 4, 8, 12, 18][tier] * wF));
        for (let i = 0; i < wispCnt; i++) {
          const a = (i / wispCnt) * Math.PI * 2;
          wisps.push({ sprite: FX_SPRITES.fireWisp, x: fx + Math.cos(a) * fR * 0.78, y: fy + Math.sin(a) * fR * 0.78, z: 4, vx: Math.cos(a) * 28, vy: Math.sin(a) * 28 - 20, vz: 48 + Math.random() * 50, size: (58 + Math.random() * 34) * (0.55 + tier * 0.14) * wF, rot: a + Math.PI / 2, vRot: 0.6, flipX: i % 2 === 0 ? 1 : -1, life: 0, maxLife: 0.95 + Math.random() * 0.45 });
        }
      }

      // --- 水×風（嵐霧 / 豪雨大渦 / 疾風氷霧）---
      else if (key === "water+wind") {
        const wWa = weightOf("water"), wWi = weightOf("wind");
        const ripCnt = Math.max(1, Math.round([1, 2, 3, 4, 6][tier] * wWa));
        for (let k = 0; k < ripCnt; k++) {
          ripples.push({ sprite: k % 2 === 0 ? FX_SPRITES.waterRipple : FX_SPRITES.windRipple, size0: fR * (1.4 + k * 0.2), sizeMax: fR * (2.6 + tier * 0.48 + k * 0.25), rot: Math.random() * 6, vRot: (k % 2 === 0 ? 1 : -1) * 0.35, delay: k * 0.15, life: 0, maxLife: 1.45 });
        }
        const splCnt = Math.max(1, Math.round([1, 1, 2, 3, 5][tier] * wWa));
        for (let k = 0; k < splCnt; k++) {
          splashes.push({ x: fx + (k === 0 ? 0 : (Math.random() - 0.5) * fR * 0.7), y: fy + (k === 0 ? 0 : (Math.random() - 0.5) * fR * 0.7), size0: fR * 0.75, sizeMax: fR * (2.0 + tier * 0.42) * wWa, rot: Math.random() * 6, vRot: 0.35, delay: k * 0.18, life: 0, maxLife: 0.95 });
        }
        const blCnt = Math.round([0, 1, 2, 4, 6][tier] * wWi);
        for (let k = 0; k < blCnt; k++) {
          const L = k % 2 === 0;
          blades.push({ x0: fx + (L ? -fR * 2.2 : fR * 2.2), x1: fx + (L ? fR * 2.2 : -fR * 2.2), y0: fy + (Math.random() - 0.5) * fR, y1: fy + (Math.random() - 0.5) * fR, sz: fR * (1.7 + tier * 0.3) * wWi, rot: (L ? -0.28 : 0.28), dir: L ? 1 : -1, delay: 0.08 + k * 0.18, life: 0, maxLife: 0.48 });
        }
        const strCnt = Math.max(1, Math.round([1, 2, 3, 5, 7][tier] * wWi));
        for (let i = 0; i < strCnt; i++) {
          const dir = i % 2 === 0 ? 1 : -1;
          streams.push({ x0: dir > 0 ? -fR * 1.6 : W + fR * 1.6, x1: dir > 0 ? W + fR * 1.6 : -fR * 1.6, y: fy + (Math.random() - 0.5) * H * 0.65, w: fR * (2.2 + wWi * 0.7), h: fR * 0.95, tilt: (Math.random() - 0.5) * 0.3, dir, delay: i * 0.17, life: 0, maxLife: 0.88 });
        }
        if (dominant === "wind" && tier >= 1) {
          for (let i = 0; i < 2 + tier; i++) {
            leaves.push({ x0: -fR, x1: W + fR, y: fy + (Math.random() - 0.5) * H * 0.6, size: fR * (1.1 + tier * 0.15), rot: Math.random() * 6, delay: i * 0.18, life: 0, maxLife: 1.1 });
          }
        }
        const dCnt = Math.round([10, 26, 54, 86, 125][tier] * wWa);
        for (let i = 0; i < dCnt; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = (45 + Math.random() * 145) * (0.55 + tier * 0.2);
          droplets.push({ x: fx + Math.cos(a) * fR * 0.4, y: fy + Math.sin(a) * fR * 0.4, z: 4, vx: Math.cos(a) * spd + (dominant === "wind" ? 90 : 0), vy: Math.sin(a) * spd, vz: 80 + Math.random() * 120, size: 2.0 + Math.random() * 2.5, life: 0, maxLife: 1.05 });
        }
      }

      // --- 水×光（聖泉 / 星海湧泉 / 天鏡光雨）---
      else if (key === "light+water") {
        const wWa = weightOf("water"), wL = weightOf("light");
        const ripCnt = Math.max(1, Math.round([1, 2, 3, 4, 6][tier] * wWa));
        for (let k = 0; k < ripCnt; k++) {
          ripples.push({ sprite: FX_SPRITES.waterRipple, size0: fR * (1.45 + k * 0.2), sizeMax: fR * (2.65 + tier * 0.5 + k * 0.26) * wWa, rot: Math.random() * 6, vRot: (k % 2 === 0 ? 1 : -1) * 0.16, delay: k * 0.16, life: 0, maxLife: 1.55 });
        }
        const bubCnt = Math.max(1, Math.round([1, 2, 4, 6, 8][tier] * wWa));
        for (let i = 0; i < bubCnt; i++) {
          const a = (i / bubCnt) * Math.PI * 2 + Math.random() * 0.5;
          bubbles.push({ x: fx + Math.cos(a) * fR * (0.4 + Math.random() * 0.7), y: fy + Math.sin(a) * fR * (0.4 + Math.random() * 0.6), z: 0, vx: Math.cos(a) * 14, vy: -24 - Math.random() * 24, vz: 48 + Math.random() * 52, size: fR * (0.58 + Math.random() * 0.42) * wWa, phase: Math.random() * 6, flipX: i % 2 === 0 ? 1 : -1, delay: i * 0.12, life: 0, maxLife: 1.7 + Math.random() * 0.6 });
        }
        const dCols = Math.max(1, Math.round([1, 2, 3, 4, 5][tier] * wL));
        for (let c = 0; c < dCols; c++) {
          const spanW = W / dCols;
          dustCols.push({ x: spanW * (c + 0.5), y0: -H * 0.42, vy: 54 + tier * 8, w: spanW * 1.12, h: H * 1.02, flipX: c % 2 === 0 ? 1 : -1, delay: c * 0.1 });
        }
        const fthCnt = Math.round([0, 1, 3, 6, 10][tier] * wL);
        for (let i = 0; i < fthCnt; i++) {
          feathers.push({ x: fx + (Math.random() - 0.5) * Math.min(W * 0.85, fR * 3.6), y: -30 - Math.random() * H * 0.4, vx: (Math.random() - 0.5) * 18, vy: 42 + Math.random() * 38, swayAmp: 22 + Math.random() * 24, phase: Math.random() * 6, size: fR * (0.44 + Math.random() * 0.4) * wL, flipX: i % 2 === 0 ? 1 : -1, delay: Math.random() * 0.42, life: 0, maxLife: 2.4 + Math.random() * 0.9 });
        }
        const splCnt = Math.round([0, 1, 2, 3, 4][tier] * wWa);
        for (let k = 0; k < splCnt; k++) {
          splashes.push({ x: fx, y: fy, size0: fR * 0.8, sizeMax: fR * (2.0 + tier * 0.4) * wWa, rot: Math.random() * 6, vRot: 0.2, delay: k * 0.2, life: 0, maxLife: 0.95 });
        }
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const t = (now - start) / 1000;
      const progress = clamp((now - start) / duration, 0, 1);
      const afterT = Math.max(0, t - impactTime);
      const globalFade = progress > 0.80 ? clamp((1 - progress) / 0.20, 0, 1) : 1;

      if (t >= impactTime && !impactTriggered) spawnComboBurst();

      shakeAmp *= Math.pow(0.05, dt);
      const sx = shakeAmp > 0.25 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
      const sy = shakeAmp > 0.25 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;

      ctx.save(); ctx.clearRect(0, 0, W, H); ctx.translate(sx, sy);

      // 1. 下地ビネット（ランク＆優勢属性で色と深さが変化）
      const vigPeak = [0.08, 0.20, 0.34, 0.48, 0.60][tier];
      const vigEnv = Math.sin(progress * Math.PI) * vigPeak;
      const vg = ctx.createRadialGradient(fx, fy, fR * 0.25, fx, fy, Math.max(W, H) * 0.86);
      if (key === "fire+wind") {
        vg.addColorStop(0, dominant === "wind" ? `rgba(180, 240, 215, ${vigEnv * 0.2})` : `rgba(255, 165, 68, ${vigEnv * 0.28})`);
        vg.addColorStop(1, dominant === "wind" ? `rgba(14, 30, 24, ${vigEnv})` : `rgba(26, 12, 6, ${vigEnv})`);
      } else if (key === "fire+light") {
        vg.addColorStop(0, `rgba(255, 238, 162, ${vigEnv * 0.34})`);
        vg.addColorStop(1, dominant === "light" ? `rgba(26, 20, 10, ${vigEnv})` : `rgba(42, 16, 6, ${vigEnv})`);
      } else if (key === "water+wind") {
        vg.addColorStop(0, `rgba(150, 224, 216, ${vigEnv * 0.18})`);
        vg.addColorStop(1, `rgba(10, 28, 36, ${vigEnv})`);
      } else {
        vg.addColorStop(0, `rgba(225, 245, 255, ${vigEnv * 0.3})`);
        vg.addColorStop(1, dominant === "light" ? `rgba(28, 26, 18, ${vigEnv})` : `rgba(14, 30, 48, ${vigEnv})`);
      }
      ctx.fillStyle = vg; ctx.fillRect(-20, -20, W + 40, H + 40);

      const env = impactTriggered ? easeOutExpo(clamp(afterT / 0.38, 0, 1)) * globalFade : clamp(t / impactTime, 0, 1) * 0.26;

      // 背後に敷く主ベース（インクの下）
      if (key === "fire+light") {
        const wL = weightOf("light");
        const sunSz = fR * (2.5 + tier * 0.45) * wL;
        if (tier >= 1) drawSprite(FX_SPRITES.lightSunburst, fx, fy, sunSz, sunSz, t * 0.1, env * Math.min(0.95, (0.42 + tier * 0.12) * wL), "source-over");
        if (tier >= 2) drawSprite(FX_SPRITES.lightRays, fx, fy, sunSz * 1.15, sunSz * 1.15, -t * 0.08, env * (0.35 + tier * 0.1), "source-over", -1);
      } else if (key === "water+wind") {
        const wWa = weightOf("water");
        if (tier >= 2 || dominant === "water") {
          const whSz = fR * (2.2 + tier * 0.24) * wWa;
          drawSprite(FX_SPRITES.waterWhirlpool, fx, fy, whSz, whSz, t * (0.36 + tier * 0.08), env * Math.min(0.68, (0.32 + tier * 0.08) * wWa), "multiply");
        }
      } else if (key === "light+water") {
        const wWa = weightOf("water"), wL = weightOf("light");
        if (tier >= 2 && dominant === "water") {
          drawSprite(FX_SPRITES.waterWhirlpool, fx, fy, fR * (2.3 + tier * 0.2), fR * (2.3 + tier * 0.2), t * 0.3, env * 0.45, "multiply");
        }
        if (tier >= 1) {
          const rSz = fR * (2.6 + tier * 0.45) * wL;
          drawSprite(FX_SPRITES.lightRays, fx, fy, rSz, rSz, -t * 0.09, env * Math.min(0.9, (0.4 + tier * 0.11) * wL), "source-over");
        }
        if (tier >= 3 || dominant === "light") {
          drawSprite(FX_SPRITES.lightSunburst, fx, fy, fR * (2.3 + tier * 0.35) * wL, fR * (2.3 + tier * 0.35) * wL, t * 0.07, env * 0.55, "source-over");
        }
      } else if (key === "fire+wind") {
        if (impactTriggered && (tier >= 2 || dominant === "fire")) {
          const crProg = easeOutExpo(clamp(afterT / 0.36, 0, 1));
          const crSz = fR * (2.45 + tier * 0.24) * (dominant === "fire" ? 1.12 : 0.96);
          drawSprite(FX_SPRITES.fireCrack, fx, fy, crSz, crSz, 0.18, crProg * (dominant === "fire" ? 0.85 : 0.58) * globalFade, "source-over");
        }
        for (let i = smokes.length - 1; i >= 0; i--) {
          const sm = smokes[i]; sm.life += dt;
          if (sm.life >= sm.maxLife) { smokes.splice(i, 1); continue; }
          const u = sm.life / sm.maxLife; sm.x += sm.vx * dt; sm.y += sm.vy * dt;
          drawSprite(FX_SPRITES.smokeWash, sm.x, sm.y, sm.size * (0.8 + u * 0.6), sm.size * (0.8 + u * 0.6), sm.rot + u, Math.sin(u * Math.PI) * 0.45 * globalFade, "multiply");
        }
      }

      // 共通の波紋（乗算）
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        if (afterT < rp.delay) continue;
        rp.life += dt;
        if (rp.life >= rp.maxLife) { ripples.splice(i, 1); continue; }
        const u = rp.life / rp.maxLife;
        const sz = rp.size0 + (rp.sizeMax - rp.size0) * easeOutExpo(u);
        drawSprite(rp.sprite, fx, fy, sz, sz, rp.rot + rp.vRot * rp.life, Math.sin(u * Math.PI) * (0.46 + tier * 0.09) * globalFade, "multiply");
      }

      // 2. 描いたインク線＋複合トレース
      for (const s of strokes) drawInkStroke(s, false);
      const traceCol = dominant !== "even" ? ELEMENT_COLORS[dominant]
        : (key === "fire+wind" ? "#e07b2e" : key === "fire+light" ? "#f0b848" : key === "water+wind" ? "#3b9d9e" : "#78c8e8");
      drawStrokeIgnition(clamp(t / Math.max(0.24, impactTime * 0.92), 0, 1), globalFade, traceCol, "#fff9e6", 4.2 + tier * 0.2, [0.45, 0.65, 0.85, 1.0, 1.15][tier]);

      // 3. 前景リング＆複合メイン演出（ランク＆優勢属性で完全に変化）
      if (tier >= 1) {
        if (key === "fire+wind") {
          const wF = weightOf("fire"), wW = weightOf("wind");
          const whip = easeOutExpo(clamp(afterT / 1.1, 0, 1));
          drawSprite(FX_SPRITES.windRing, fx, fy, fR * (2.5 + whip * 0.9) * wW, fR * (2.3 + whip * 0.8) * wW, whip * 2.8, env * Math.min(0.92, 0.58 * wW + tier * 0.07), "source-over");
          drawSprite(FX_SPRITES.fireRing, fx, fy, fR * (2.6 + tier * 0.1) * wF, fR * (2.6 + tier * 0.1) * wF, -t * (0.45 + tier * 0.1), env * Math.min(0.95, 0.62 * wF + tier * 0.07), "source-over", -1);
        } else if (key === "fire+light") {
          const wF = weightOf("fire"), wL = weightOf("light");
          drawSprite(FX_SPRITES.lightRing, fx, fy, fR * (2.7 + tier * 0.14) * wL, fR * (2.7 + tier * 0.14) * wL, t * 0.24, env * Math.min(0.95, 0.62 * wL + tier * 0.07), "source-over");
          drawSprite(FX_SPRITES.fireRing, fx, fy, fR * (2.5 + tier * 0.12) * wF, fR * (2.5 + tier * 0.12) * wF, -t * 0.4, env * Math.min(0.95, 0.62 * wF + tier * 0.07), "source-over", -1);
          if (tier >= 2 && impactTriggered) {
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            const colW = fR * (0.55 + tier * 0.16) * wL;
            const bm = ctx.createLinearGradient(fx - colW, 0, fx + colW, 0);
            bm.addColorStop(0, "rgba(255,230,150,0)"); bm.addColorStop(0.5, `rgba(255,250,230,${(0.25 + tier * 0.1) * wL * env})`); bm.addColorStop(1, "rgba(255,230,150,0)");
            ctx.fillStyle = bm; ctx.fillRect(fx - colW, -20, colW * 2, H + 40); ctx.restore();
          }
        } else if (key === "water+wind") {
          const wWa = weightOf("water"), wWi = weightOf("wind");
          drawSprite(FX_SPRITES.waterRing, fx, fy, fR * (2.65 + tier * 0.12) * wWa, fR * (2.65 + tier * 0.12) * wWa, t * (0.4 + tier * 0.08), env * Math.min(0.94, 0.6 * wWa + tier * 0.07), "source-over");
          if (tier >= 2 || dominant === "wind") {
            const whip = easeOutExpo(clamp(afterT / 1.1, 0, 1));
            drawSprite(FX_SPRITES.windRing, fx, fy, fR * (2.4 + whip * 0.95) * wWi, fR * (2.2 + whip * 0.85) * wWi, -whip * 2.6, env * Math.min(0.9, 0.52 * wWi + tier * 0.07), "source-over", -1);
          }
        } else if (key === "light+water") {
          const wWa = weightOf("water"), wL = weightOf("light");
          drawSprite(FX_SPRITES.waterRing, fx, fy, fR * (2.7 + tier * 0.12) * wWa, fR * (2.7 + tier * 0.12) * wWa, t * 0.28, env * Math.min(0.94, 0.6 * wWa + tier * 0.07), "source-over");
          drawSprite(FX_SPRITES.lightRing, fx, fy, fR * (2.5 + tier * 0.14) * wL, fR * (2.5 + tier * 0.14) * wL, -t * 0.22, env * Math.min(0.94, 0.6 * wL + tier * 0.07), "source-over");
          if (tier >= 2 && impactTriggered) {
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            const colW = fR * (0.5 + tier * 0.14) * wL;
            const bm = ctx.createLinearGradient(fx - colW, 0, fx + colW, 0);
            bm.addColorStop(0, "rgba(210,245,255,0)"); bm.addColorStop(0.5, `rgba(255,254,245,${(0.24 + tier * 0.1) * wL * env})`); bm.addColorStop(1, "rgba(210,245,255,0)");
            ctx.fillStyle = bm; ctx.fillRect(fx - colW, -20, colW * 2, H + 40); ctx.restore();
          }
        }
      }
      if (tier >= 3 && impactTriggered) {
        drawArcaneAstrolabe(fx, fy, fR * (1.14 + 0.16 * easeOutExpo(clamp(afterT / 1.0, 0, 1))), t * 0.45, env * (tier === 4 ? 0.72 : 0.45), traceCol, tier === 4 ? 3 : 2);
      }

      // 爆炎・火の粉・気流・風刃・飛沫・気泡・星屑・聖羽の描画
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]; if (afterT < b.delay) continue;
        b.life += dt; if (b.life >= b.maxLife) { blasts.splice(i, 1); continue; }
        const u = b.life / b.maxLife; const sz = b.size0 + (b.sizeMax - b.size0) * easeOutExpo(u);
        drawSprite(FX_SPRITES.fireBlast, fx, fy, sz, sz, b.rot, (u < 0.2 ? u / 0.2 : Math.pow(1 - (u - 0.2) / 0.8, 1.4)) * 0.85 * globalFade, "source-over");
      }
      for (let i = sparkBursts.length - 1; i >= 0; i--) {
        const sb = sparkBursts[i]; if (afterT < sb.delay) continue;
        sb.life += dt; if (sb.life >= sb.maxLife) { sparkBursts.splice(i, 1); continue; }
        const u = sb.life / sb.maxLife; const sz = sb.size0 + (sb.sizeMax - sb.size0) * easeOutExpo(u);
        drawSprite(FX_SPRITES.fireSparks, fx, fy, sz, sz, sb.rot + sb.vRot * sb.life, Math.sin(u * Math.PI) * 0.92 * globalFade, "source-over");
      }
      for (let i = streams.length - 1; i >= 0; i--) {
        const s = streams[i]; if (afterT < s.delay) continue;
        s.life += dt; if (s.life >= s.maxLife) { streams.splice(i, 1); continue; }
        const u = s.life / s.maxLife;
        const px = s.x0 + (s.x1 - s.x0) * u, py = s.y + Math.sin(u * Math.PI * 2.5) * 28;
        drawSprite(FX_SPRITES.windStreamers, px, py, s.w, s.h, s.tilt, Math.sin(u * Math.PI) * 0.72 * globalFade, "source-over", s.dir);
      }
      for (let i = blades.length - 1; i >= 0; i--) {
        const b = blades[i]; if (afterT < b.delay) continue;
        b.life += dt; if (b.life >= b.maxLife) { blades.splice(i, 1); continue; }
        const u = b.life / b.maxLife; const m = easeOutExpo(u);
        drawSprite(FX_SPRITES.windBlades, b.x0 + (b.x1 - b.x0) * m, b.y0 + (b.y1 - b.y0) * m, b.sz, b.sz * 0.72, b.rot + b.dir * u * 1.4, Math.sin(u * Math.PI) * 0.9 * globalFade, "source-over", b.dir);
      }
      for (let i = leaves.length - 1; i >= 0; i--) {
        const lf = leaves[i]; if (afterT < lf.delay) continue;
        lf.life += dt; if (lf.life >= lf.maxLife) { leaves.splice(i, 1); continue; }
        const u = lf.life / lf.maxLife;
        drawSprite(FX_SPRITES.windLeaves, lf.x0 + (lf.x1 - lf.x0) * u, lf.y + Math.sin(u * Math.PI * 2.4) * 32, lf.size, lf.size, lf.rot + u * 1.8, Math.sin(u * Math.PI) * 0.85 * globalFade, "source-over");
      }
      for (let i = splashes.length - 1; i >= 0; i--) {
        const sp = splashes[i]; if (afterT < sp.delay) continue;
        sp.life += dt; if (sp.life >= sp.maxLife) { splashes.splice(i, 1); continue; }
        const u = sp.life / sp.maxLife; const sz = sp.size0 + (sp.sizeMax - sp.size0) * easeOutExpo(u);
        drawSprite(FX_SPRITES.waterSplash, sp.x, sp.y, sz, sz, sp.rot + sp.vRot * sp.life, Math.sin(u * Math.PI) * 0.88 * globalFade, "source-over");
      }
      for (let i = wisps.length - 1; i >= 0; i--) {
        const w = wisps[i]; w.life += dt; if (w.life >= w.maxLife || w.z > FOCAL - 50) { wisps.splice(i, 1); continue; }
        const u = w.life / w.maxLife; w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt; w.rot += w.vRot * dt;
        const sc = FOCAL / Math.max(55, FOCAL - w.z);
        drawSprite(w.sprite, fx + (w.x - fx) * sc, fy + (w.y - fy) * sc, w.size * sc, w.size * sc, w.rot, Math.sin(u * Math.PI) * 0.82 * globalFade, "source-over", w.flipX);
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]; if (afterT < b.delay) continue;
        b.life += dt; if (b.life >= b.maxLife || b.z > FOCAL - 52) { bubbles.splice(i, 1); continue; }
        const u = b.life / b.maxLife; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        const sc = FOCAL / Math.max(60, FOCAL - b.z);
        drawSprite(FX_SPRITES.waterBubbles, fx + (b.x - fx) * sc + Math.sin(t * 2.5 + b.phase) * 14, fy + (b.y - fy) * sc, b.size * sc, b.size * sc, Math.sin(t + b.phase) * 0.15, Math.sin(u * Math.PI) * 0.82 * globalFade, "source-over", b.flipX);
      }
      for (let i = droplets.length - 1; i >= 0; i--) {
        const d = droplets[i]; d.life += dt; if (d.life >= d.maxLife) { droplets.splice(i, 1); continue; }
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vz -= 420 * dt;
        if (d.z < 0) d.z = 0;
        const sc = FOCAL / Math.max(70, FOCAL - d.z);
        drawInkDroplet(fx + (d.x - fx) * sc, fy + (d.y - fy) * sc, d.size * sc, d.vx, d.vy, (1 - d.life / d.maxLife) * globalFade);
      }
      for (const c of dustCols) {
        if (t < c.delay) continue;
        drawSprite(FX_SPRITES.lightStardust, c.x, c.y0 + (t - c.delay) * c.vy, c.w, c.h, 0, (0.45 + tier * 0.09) * globalFade, "source-over", c.flipX);
      }
      for (let i = feathers.length - 1; i >= 0; i--) {
        const ft = feathers[i]; if (afterT < ft.delay) continue;
        ft.life += dt; if (ft.life >= ft.maxLife) { feathers.splice(i, 1); continue; }
        const u = ft.life / ft.maxLife; ft.x += ft.vx * dt; ft.y += ft.vy * dt;
        drawSprite(FX_SPRITES.lightFeathers, ft.x + Math.sin(t * 1.6 + ft.phase) * ft.swayAmp, ft.y, ft.size, ft.size, Math.cos(t * 1.6 + ft.phase) * 0.25, Math.sin(u * Math.PI) * 0.88 * globalFade, "source-over", ft.flipX);
      }

      // 各紋章の上にそれぞれの属性パーツをピンポイント点灯（優勢側は大きめ）
      if (impactTriggered) {
        for (const r of runes) {
          const sp = r.type === "fire" ? FX_SPRITES.fireWisp
            : r.type === "water" ? FX_SPRITES.waterSplash
            : r.type === "wind" ? FX_SPRITES.windGust
            : FX_SPRITES.lightStarburst;
          const sz = Math.max(44, r.size * (1.45 + tier * 0.12) * weightOf(r.type));
          drawSprite(sp, r.cx, r.cy, sz, sz, r.type === "light" ? t * 0.22 : Math.sin(t * 4 + r.cx) * 0.25, env * 0.88, "source-over");
        }
      }

      ctx.restore();
      if (!snapshotTaken && ((impactTriggered && afterT >= 0.35) || progress >= 0.68)) { snapshotTaken = true; captureCastSnapshot(fx, fy, fR); }

      if (progress < 1) animFrameId = requestAnimationFrame(frame);
      else { isCasting = false; redrawBoard(result.errorStrokeSet, false); renderLabels(result.errorStrokeSet); done(); }
    }
    animFrameId = requestAnimationFrame(frame);
  }
  function playCastAnimation(result, done) {
    if (!isGrimoireReplaying && typeof onSigilCastForGrimoireAndI18n === "function") {
      onSigilCastForGrimoireAndI18n(result);
    }
    if (result.soloElement) {
      playSoloElementAnimation(result, done);
      return;
    }
    if (result.combo && !result.isSecret && !result.isTaboo) {
      playComboAnimation(result, done);
      return;
    }

    isCasting = true; ambientMotes = []; recognizeFlashes = [];
    AudioEngine.playCastSequence(result);

    const main = result.mainCircle;
    const fx = main ? main.cx : W / 2;
    const fy = main ? main.cy : H / 2;
    const fR = main ? main.r : Math.min(W, H) * 0.30;
    const runes = result.runes || [];
    const primaryColor = result.isTaboo ? ELEMENT_COLORS.error : result.isSecret ? "#e5c068" : (result.colors[0] || ELEMENT_COLORS.circle);

    const start = performance.now();
    const duration = result.isSecret ? 3900 : result.isTaboo ? 2800 : 2200;
    const impactTime = (result.isSecret || result.isTaboo) ? 1.05 : 0.55;

    const inkSplatters = [], miasmaPuffs = [], hereticDustCols = [], hereticFeathers = [], hereticMotes = [], hereticHalos = [];
    let impactTriggered = false, shakeAmp = 0, lastNow = start;
    let snapshotTaken = false; lastCastSnapshotBlob = null;

    // 禁忌・異端SS共通：前半に漂う瘴気プール
    if (result.isTaboo || result.isSecret) {
      const errArr = Array.from(result.errorStrokeSet);
      for (let i = 0; i < 8; i++) {
        const refStroke = errArr.length ? errArr[i % errArr.length] : null;
        const a = (i / 8) * Math.PI * 2 + Math.random() * 0.5;
        const ox = refStroke ? refStroke.points[Math.floor(refStroke.points.length / 2)].x : fx + Math.cos(a) * fR * (0.55 + Math.random() * 0.45);
        const oy = refStroke ? refStroke.points[Math.floor(refStroke.points.length / 2)].y : fy + Math.sin(a) * fR * (0.55 + Math.random() * 0.45);
        miasmaPuffs.push({
          x: ox, y: oy,
          vx: Math.cos(a) * 16 + (Math.random() - 0.5) * 20,
          vy: -18 - Math.random() * 26,
          size: fR * (0.95 + Math.random() * 0.65),
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.45,
          flipX: i % 2 === 0 ? 1 : -1,
          delay: i * 0.09,
          life: 0, maxLife: result.isSecret ? 1.35 : (1.85 + Math.random() * 0.75),
        });
      }
    }

    function triggerImpact() {
      impactTriggered = true;
      shakeAmp = result.isSecret ? 16 : result.isTaboo ? 14 : 6;

      if (result.isTaboo) {
        for (let i = 0; i < 65; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 60 + Math.random() * 260;
          inkSplatters.push({
            x: fx + Math.cos(a) * fR * (0.1 + Math.random() * 0.55),
            y: fy + Math.sin(a) * fR * (0.1 + Math.random() * 0.55),
            vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
            r: 1.8 + Math.random() * 4.4,
            crimson: i % 3 === 0,
            life: 0, maxLife: 0.9 + Math.random() * 0.8,
          });
        }
        return;
      }

      if (result.isSecret) {
        // 異端SS反転：紫金の光輪・星屑カーテン・聖光羽・紫金星粒を一斉解放
        hereticHalos.push({ r: fR * 0.35, maxR: Math.max(W, H) * 0.85, life: 0, maxLife: 1.25, width: 3.8, color: "#ffe7a3" });
        hereticHalos.push({ r: fR * 0.18, maxR: Math.max(W, H) * 1.02, life: -0.18, maxLife: 1.45, width: 2.8, color: "#d49eff" });

        const cols = 4;
        for (let c = 0; c < cols; c++) {
          const spanW = W / cols;
          hereticDustCols.push({
            x: spanW * (c + 0.5), y0: -H * 0.42, vy: 58 + Math.random() * 24,
            w: spanW * 1.15, h: H * 1.05, flipX: c % 2 === 0 ? 1 : -1, delay: c * 0.08,
          });
        }
        for (let i = 0; i < 10; i++) {
          hereticFeathers.push({
            x: fx + (Math.random() - 0.5) * Math.min(W * 0.88, fR * 3.8),
            y: -30 - Math.random() * H * 0.45,
            vx: (Math.random() - 0.5) * 20, vy: 46 + Math.random() * 42,
            swayAmp: 24 + Math.random() * 26, swayFreq: 1.4 + Math.random() * 1.1,
            size: fR * (0.46 + Math.random() * 0.42),
            rot: (Math.random() - 0.5) * 0.5, phase: Math.random() * Math.PI * 2,
            flipX: i % 2 === 0 ? 1 : -1, delay: Math.random() * 0.35,
            life: 0, maxLife: 2.4 + Math.random() * 0.9,
          });
        }
        for (let i = 0; i < 130; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 24 + Math.random() * 185;
          hereticMotes.push({
            x: fx + Math.cos(a) * fR * (0.2 + Math.random() * 0.75),
            y: fy + Math.sin(a) * fR * (0.2 + Math.random() * 0.75),
            vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 14,
            size: i % 3 === 0 ? (4.5 + Math.random() * 7.0) : (1.8 + Math.random() * 3.0),
            kind: i % 3 === 0 ? "star" : "dot",
            purple: i % 2 === 0,
            phase: Math.random() * Math.PI * 2,
            life: 0, maxLife: 1.3 + Math.random() * 1.2,
          });
        }
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const t = (now - start) / 1000;
      const progress = clamp((now - start) / duration, 0, 1);
      if (t >= impactTime && !impactTriggered) triggerImpact();

      shakeAmp *= Math.pow(0.04, dt);
      const sx = shakeAmp > 0.3 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
      const sy = shakeAmp > 0.3 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
      const globalFade = progress > 0.80 ? clamp((1 - progress) / 0.20, 0, 1) : 1;
      const afterT = Math.max(0, t - impactTime);
      const isHereticFake = result.isSecret && !impactTriggered;
      const isHereticAwake = result.isSecret && impactTriggered;

      ctx.save(); ctx.clearRect(0, 0, W, H); ctx.translate(sx, sy);

      // ----- 1. 下地レイヤー -----
      const darkPeak = result.isTaboo ? 0.54 : result.isSecret ? 0.64 : 0.26;
      const darkEnv = Math.sin(progress * Math.PI);
      const vig = ctx.createRadialGradient(fx, fy, fR * 0.22, fx, fy, Math.max(W, H) * 0.86);
      if (result.isTaboo || isHereticFake) {
        vig.addColorStop(0, `rgba(68, 12, 22, ${darkPeak * darkEnv * 0.28})`);
        vig.addColorStop(0.6, `rgba(28, 6, 12, ${darkPeak * darkEnv * 0.65})`);
        vig.addColorStop(1, `rgba(10, 2, 5, ${darkPeak * darkEnv})`);
      } else if (isHereticAwake) {
        vig.addColorStop(0, `rgba(255, 232, 165, ${darkPeak * darkEnv * 0.26})`);
        vig.addColorStop(0.5, `rgba(42, 16, 58, ${darkPeak * darkEnv * 0.68})`);
        vig.addColorStop(1, `rgba(12, 5, 20, ${darkPeak * darkEnv})`);
      } else {
        vig.addColorStop(0, `rgba(12, 8, 12, ${darkPeak * darkEnv * 0.35})`);
        vig.addColorStop(1, `rgba(8, 4, 8, ${darkPeak * darkEnv})`);
      }
      ctx.fillStyle = vig; ctx.fillRect(-30, -30, W + 60, H + 60);

      // 禁忌・異端フェイク前半：インクの下に黒紅の滲み＆瘴気を敷く
      if (result.isTaboo || isHereticFake) {
        const stainProg = easeOutExpo(clamp(t / 0.85, 0, 1));
        const stainSz = fR * (2.55 + stainProg * 0.65);
        drawSprite(FX_SPRITES.tabooStain, fx, fy, stainSz, stainSz, t * 0.08, stainProg * 0.85 * globalFade, "multiply");
        if (result.isTaboo && impactTriggered) {
          const stainSz2 = fR * (2.8 + easeOutExpo(clamp(afterT / 0.9, 0, 1)) * 0.85);
          drawSprite(FX_SPRITES.tabooStain, fx, fy, stainSz2, stainSz2, -t * 0.06 + 1.8, 0.55 * globalFade, "multiply", -1);
        }
        for (let i = miasmaPuffs.length - 1; i >= 0; i--) {
          const mp = miasmaPuffs[i];
          if (t < mp.delay) continue;
          mp.life += dt;
          if (mp.life >= mp.maxLife) { miasmaPuffs.splice(i, 1); continue; }
          const u = mp.life / mp.maxLife;
          mp.x += mp.vx * dt; mp.y += mp.vy * dt;
          drawSprite(FX_SPRITES.tabooMiasma, mp.x, mp.y, mp.size * (0.8 + u * 0.55), mp.size * (0.8 + u * 0.55), mp.rot + mp.vRot * mp.life, Math.sin(u * Math.PI) * 0.55 * globalFade, "multiply", mp.flipX);
        }
      }

      // 異端SS後半：インクの下に紫金の異端星芒＆後光を広く敷く
      if (isHereticAwake) {
        const hEnv = easeOutExpo(clamp(afterT / 0.42, 0, 1)) * globalFade;
        const starSz = fR * (3.6 + 0.55 * easeOutExpo(clamp(afterT / 1.3, 0, 1)));
        drawSprite(FX_SPRITES.hereticStar, fx, fy, starSz, starSz, t * 0.08, hEnv * 0.9, "source-over");
        const raySz = fR * (4.4 + 0.6 * Math.sin(t * 1.8));
        drawSprite(FX_SPRITES.lightRays, fx, fy, raySz, raySz, -t * 0.1 + 0.5, hEnv * 0.52, "lighter", -1);

        // 紫金の聖光柱
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        const colW = fR * 1.05;
        const beam = ctx.createLinearGradient(fx - colW, 0, fx + colW, 0);
        beam.addColorStop(0, "rgba(180, 110, 240, 0)");
        beam.addColorStop(0.35, `rgba(195, 130, 245, ${0.32 * hEnv})`);
        beam.addColorStop(0.5, `rgba(255, 246, 215, ${0.65 * hEnv})`);
        beam.addColorStop(0.65, `rgba(195, 130, 245, ${0.32 * hEnv})`);
        beam.addColorStop(1, "rgba(180, 110, 240, 0)");
        ctx.fillStyle = beam; ctx.fillRect(fx - colW, -20, colW * 2, H + 40);
        ctx.restore();
      }

      // ----- 2. 描いたインク線＋点火トレース -----
      for (const s of strokes) drawInkStroke(s, result.errorStrokeSet.has(s));
      const traceCol = (result.isTaboo || isHereticFake) ? "#b81d38" : isHereticAwake ? "#e8c468" : primaryColor;
      const traceRatio = isHereticAwake ? easeOutExpo(clamp(afterT / 0.4, 0, 1)) : clamp(t / Math.max(0.25, impactTime * 0.9), 0, 1);
      drawStrokeIgnition(traceRatio, globalFade, traceCol, "#fff6e6", isHereticAwake ? 5.0 : 4.4, result.isTaboo ? 0.72 : 1.08);

      // ----- 3. 禁忌（エラー）前景 -----
      if (result.isTaboo) {
        const thornEnv = easeOutExpo(clamp(t / 0.55, 0, 1)) * globalFade;
        const squeeze = impactTriggered
          ? 0.96 - 0.06 * easeOutExpo(clamp(afterT / 0.45, 0, 1)) + 0.02 * Math.sin(t * 9)
          : 1.08 - 0.08 * (t / impactTime);
        const thornSz = fR * 2.95 * squeeze;
        drawSprite(FX_SPRITES.tabooThorns, fx, fy, thornSz, thornSz, -t * 0.22, thornEnv * 0.9, "source-over");

        if (impactTriggered) {
          const crProg = easeOutExpo(clamp(afterT / 0.26, 0, 1));
          const crSz = fR * (1.85 + crProg * 1.45);
          drawSprite(FX_SPRITES.tabooCrack, fx, fy, crSz, crSz, 0.08, Math.min(0.95, crProg * 1.1) * globalFade, "multiply");
        }

        const eyeBaseSz = Math.max(150, fR * 1.45);
        if (!impactTriggered) {
          const eAlpha = easeOutExpo(clamp(t / 0.45, 0, 1)) * 0.94;
          const jx = t > impactTime * 0.65 ? (Math.random() - 0.5) * 4 : 0;
          const jy = t > impactTime * 0.65 ? (Math.random() - 0.5) * 3 : 0;
          drawSprite(FX_SPRITES.tabooEyeClosed, fx + jx, fy + jy, eyeBaseSz, eyeBaseSz, 0, eAlpha, "source-over");
        } else {
          const pop = 0.94 + 0.14 * easeOutBack(clamp(afterT / 0.24, 0, 1));
          drawSprite(FX_SPRITES.tabooEyeOpen, fx + Math.sin(t * 16) * 2.2, fy + Math.cos(t * 12) * 1.6, eyeBaseSz * pop, eyeBaseSz * pop, 0, 0.98 * globalFade, "source-over");
        }

        for (let i = inkSplatters.length - 1; i >= 0; i--) {
          const sp = inkSplatters[i]; sp.life += dt;
          if (sp.life >= sp.maxLife) { inkSplatters.splice(i, 1); continue; }
          const u = sp.life / sp.maxLife;
          sp.x += sp.vx * dt; sp.y += sp.vy * dt;
          sp.vx *= Math.pow(0.18, dt); sp.vy *= Math.pow(0.18, dt);
          ctx.save();
          ctx.fillStyle = sp.crimson ? `rgba(138, 22, 42, ${(1 - u) * 0.88 * globalFade})` : `rgba(28, 18, 22, ${(1 - u) * 0.85 * globalFade})`;
          ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r * (1 - u * 0.4), 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // ----- 4. 異端SSフェイク前半（禁忌と完全同一の入りで油断させる） -----
      if (isHereticFake) {
        const fProg = clamp(t / impactTime, 0, 1);
        const thornSz = fR * 2.95 * (1.08 - 0.1 * fProg);
        drawSprite(FX_SPRITES.tabooThorns, fx, fy, thornSz, thornSz, -t * 0.24, easeOutExpo(clamp(t / 0.5, 0, 1)) * 0.9, "source-over");
        const jx = fProg > 0.65 ? (Math.random() - 0.5) * 4.5 : 0;
        const jy = fProg > 0.65 ? (Math.random() - 0.5) * 3.5 : 0;
        const eyeSz = Math.max(150, fR * 1.45);
        drawSprite(FX_SPRITES.tabooEyeClosed, fx + jx, fy + jy, eyeSz, eyeSz, 0, easeOutExpo(clamp(t / 0.45, 0, 1)) * 0.94, "source-over");
      }

      // ----- 5. 異端SS後半：砕茨 → 紫金輪 → 覚醒眼 → 星屑＆聖光羽 -----
      if (isHereticAwake) {
        const hEnv = easeOutExpo(clamp(afterT / 0.36, 0, 1)) * globalFade;
        const breathe = 1 + 0.03 * Math.sin(t * 4.8);

        // 反転直後：亀裂が一瞬走り、茨が内側から砕け散る（いたん_02_砕茨）
        if (afterT < 0.32) {
          const crU = afterT / 0.32;
          drawSprite(FX_SPRITES.tabooCrack, fx, fy, fR * (1.9 + crU * 1.1), fR * (1.9 + crU * 1.1), 0.1, (1 - crU) * 0.85, "multiply");
        }
        if (afterT < 1.15) {
          const shU = afterT / 1.15;
          const shSz = fR * (2.5 + easeOutExpo(shU) * 2.1);
          const shA = (shU < 0.18 ? shU / 0.18 : Math.pow(1 - (shU - 0.18) / 0.82, 1.3)) * 0.95 * globalFade;
          drawSprite(FX_SPRITES.hereticShatter, fx, fy, shSz, shSz, shU * 0.35, shA, "source-over");
        }

        // 二重逆回転する紫金の異端聖輪（いたん_03_紫金輪）＋繊細な星陣
        const r1 = fR * 2.95 * breathe * (0.86 + 0.18 * easeOutExpo(clamp(afterT / 0.8, 0, 1)));
        drawSprite(FX_SPRITES.hereticRing, fx, fy, r1, r1, t * 0.28, hEnv * 0.9, "source-over");
        const r2 = fR * 3.55 * (0.85 + 0.24 * easeOutExpo(clamp(afterT / 1.15, 0, 1)));
        drawSprite(FX_SPRITES.hereticRing, fx, fy, r2, r2, -t * 0.36 + 1.4, hEnv * 0.72, "source-over", -1);
        drawArcaneAstrolabe(fx, fy, fR * (1.16 + 0.16 * easeOutExpo(clamp(afterT / 1.0, 0, 1))), t * 0.34, hEnv * 0.72, "#ffe184", 3);

        // 各紋章の上にそれぞれの属性パーツをピンポイント点灯
        for (const r of runes) {
          const sp = r.type === "fire" ? FX_SPRITES.fireWisp
            : r.type === "water" ? FX_SPRITES.waterSplash
            : r.type === "wind" ? FX_SPRITES.windGust
            : FX_SPRITES.lightStarburst;
          const sz = Math.max(48, r.size * 1.65);
          drawSprite(sp, r.cx, r.cy, sz, sz, r.type === "light" ? t * 0.2 : Math.sin(t * 4 + r.cx) * 0.25, hEnv * 0.85, "source-over");
        }

        // 覚醒した異端の魔眼（いたん_01_覚醒眼）：カッと大きく開いて神秘的に鎮座
        const eyeBaseSz = Math.max(155, fR * 1.52);
        const pop = 0.92 + 0.16 * easeOutBack(clamp(afterT / 0.28, 0, 1));
        const eyeAlpha = clamp(afterT / 0.14, 0, 1) * globalFade * 0.98;
        drawSprite(FX_SPRITES.hereticEye, fx, fy + Math.sin(t * 2.8) * 2.5, eyeBaseSz * pop, eyeBaseSz * pop, 0, eyeAlpha, "source-over");

        // 降り注ぐ星屑カーテン＆S字の聖光羽
        for (const c of hereticDustCols) {
          if (afterT < c.delay) continue;
          drawSprite(FX_SPRITES.lightStardust, c.x, c.y0 + (afterT - c.delay) * c.vy, c.w, c.h, 0, 0.58 * globalFade, "source-over", c.flipX);
        }
        for (let i = hereticFeathers.length - 1; i >= 0; i--) {
          const ft = hereticFeathers[i];
          if (afterT < ft.delay) continue;
          ft.life += dt;
          if (ft.life >= ft.maxLife) { hereticFeathers.splice(i, 1); continue; }
          const u = ft.life / ft.maxLife;
          ft.x += ft.vx * dt; ft.y += ft.vy * dt;
          drawSprite(FX_SPRITES.lightFeathers, ft.x + Math.sin(t * ft.swayFreq + ft.phase) * ft.swayAmp, ft.y, ft.size, ft.size, ft.rot + Math.cos(t * ft.swayFreq + ft.phase) * 0.25, Math.sin(u * Math.PI) * 0.86 * globalFade, "source-over", ft.flipX);
        }

        // 紫金の光輪波紋＆舞う星粒
        for (let i = hereticHalos.length - 1; i >= 0; i--) {
          const lh = hereticHalos[i]; lh.life += dt;
          if (lh.life < 0) continue;
          if (lh.life >= lh.maxLife) { hereticHalos.splice(i, 1); continue; }
          const u = lh.life / lh.maxLife;
          const rad = lh.r + (lh.maxR - lh.r) * easeOutExpo(u);
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = lh.color; ctx.globalAlpha = (1 - u) * 0.72 * globalFade; ctx.lineWidth = lh.width * (1 - u * 0.5);
          ctx.beginPath(); ctx.arc(fx, fy, rad, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
        for (let i = hereticMotes.length - 1; i >= 0; i--) {
          const m = hereticMotes[i]; m.life += dt;
          if (m.life >= m.maxLife) { hereticMotes.splice(i, 1); continue; }
          const u = m.life / m.maxLife;
          m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= Math.pow(0.28, dt); m.vy *= Math.pow(0.28, dt);
          const a = Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(t * 9 + m.phase)) * globalFade;
          if (m.kind === "star") {
            drawStarburst(m.x, m.y, m.size, t * 1.1 + m.phase, m.purple ? "#e5c6ff" : "#fff2bd", a * 0.92);
          } else {
            ctx.save();
            ctx.fillStyle = m.purple ? `rgba(176, 118, 224, ${a * 0.85})` : `rgba(232, 188, 92, ${a * 0.88})`;
            ctx.beginPath(); ctx.arc(m.x, m.y, m.size * 0.6, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        }

        // 反転瞬間の白金・紫フラッシュ
        if (afterT < 0.42) {
          const fA = (1 - afterT / 0.42) * 0.62;
          ctx.save(); ctx.globalCompositeOperation = "lighter";
          const fg = ctx.createRadialGradient(fx, fy, 4, fx, fy, Math.max(W, H) * 0.85);
          fg.addColorStop(0, `rgba(255, 252, 238, ${fA})`);
          fg.addColorStop(0.45, `rgba(218, 168, 255, ${fA * 0.48})`);
          fg.addColorStop(1, "rgba(120, 60, 180, 0)");
          ctx.fillStyle = fg; ctx.fillRect(-20, -20, W + 40, H + 40); ctx.restore();
        }
      }

      ctx.restore();
      if (!snapshotTaken && ((impactTriggered && afterT >= 0.35) || progress >= 0.68)) { snapshotTaken = true; captureCastSnapshot(fx, fy, fR); }

      if (progress < 1) animFrameId = requestAnimationFrame(frame);
      else { isCasting = false; redrawBoard(result.errorStrokeSet, false); renderLabels(result.errorStrokeSet); done(); }
    }
    animFrameId = requestAnimationFrame(frame);
  }
  // =========================================================================
  // 講評オーバーレイ
  // =========================================================================
  function showCritique(result) {
    lastResult = result;
    redrawBoard(result.errorStrokeSet, false);
    snapshotImg.src = canvas.toDataURL("image/png");

    if (result.isTaboo) sealImg.src = "assets/seal_taboo.png";
    else if (result.rank === "SS") sealImg.src = "assets/seal_ss.png";
    else if (result.rank === "S") sealImg.src = "assets/seal_s.png";
    else if (result.rank === "A") sealImg.src = "assets/seal_a.png";
    else if (result.rank === "B") sealImg.src = "assets/seal_b.png";
    else sealImg.src = "assets/seal_c.png";

    sealImg.classList.remove("slam");
    void sealImg.offsetWidth;
    sealImg.classList.add("slam");
    AudioEngine.playSealStamp(result);

    critiqueTitle.textContent = (typeof formatCritiqueTitle === "function") ? formatCritiqueTitle(result) : (result.isSecret ? `異端の傑作：${result.recipeName}` : result.isTaboo ? `術式破綻・禁忌（${result.sub}）` : result.combo ? `【${result.combo.name}】${result.rank}（${result.sub}）` : `総合評価：${result.rank}（${result.sub}）`);
    const statRows = [
      ["出力", result.stats.output, "assets/icon_output.webp"],
      ["安定", result.stats.stability, "assets/icon_stability.webp"],
      ["調和", result.stats.harmony, "assets/icon_harmony.webp"],
      ["独創", result.stats.originality, "assets/icon_originality.webp"],
    ];
    statsList.innerHTML = statRows.map(([label, val, icon]) => `
      <div class="stat-row">
        <img class="stat-icon" src="${icon}" alt="${label}" />
        <span>${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${val}%"></div></div>
        <span class="stat-val">${val}</span>
      </div>
    `).join("");
    commentBox.textContent = result.comment;
    critiqueModal.hidden = false;
  }

  function triggerCast() {
    if (isCasting) return;
    AudioEngine.init();
    const r = evaluate();
    playCastAnimation(r, () => showCritique(r));
  }

  btnCast.addEventListener("click", triggerCast);
  btnUndo.addEventListener("click", () => { if (isCasting || strokes.length === 0) return; strokes.pop(); recognizeAll(); redrawBoard(); renderLabels(); });
  btnClear.addEventListener("click", () => { if (animFrameId) cancelAnimationFrame(animFrameId); isCasting = false; strokes = []; entities = []; labelsLayer.innerHTML = ""; hintChip.style.opacity = "1"; redrawBoard(); });
  btnRules.addEventListener("click", () => (rulesModal.hidden = false));
  btnCloseRules.addEventListener("click", () => (rulesModal.hidden = true));
  rulesModal.addEventListener("click", (e) => { if (e.target === rulesModal) rulesModal.hidden = true; });
  btnRetry.addEventListener("click", () => { critiqueModal.hidden = true; strokes = []; entities = []; labelsLayer.innerHTML = ""; hintChip.style.opacity = "1"; redrawBoard(); });
  btnShare.addEventListener("click", () => {
    if (!lastResult) return;
    const text = `魔陣アトリエで魔法陣を描いたら【${lastResult.rank}（${lastResult.sub}）】が出た！\n出力${lastResult.stats.output} / 安定${lastResult.stats.stability} / 調和${lastResult.stats.harmony} / 独創${lastResult.stats.originality}\n#魔陣アトリエ`;
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  });

  // =========================================================================
  // デバッグ用マトリクス作図（4属性×5ランク＝20パターン＋異端SS＋禁忌）
  // =========================================================================
  const debugToggle = document.getElementById("debugToggle");
  const debugMenu = document.getElementById("debugMenu");
  const dbgAutoCast = document.getElementById("dbgAutoCast");
  if (debugToggle && debugMenu) {
    debugToggle.addEventListener("click", () => { debugMenu.hidden = !debugMenu.hidden; });

    const makeCircleStroke = (cx, cy, r, order, durMs = 180, wobble = 0, gapFrac = 0) => {
      const pts = []; const steps = 64; const t0 = performance.now();
      const sweep = Math.PI * 2 * (1 - gapFrac); let len = 0;
      for (let i = 0; i <= steps; i++) {
        const ang = (i / steps) * sweep;
        const rr = r * (1 + wobble * Math.sin(ang * 3));
        const pt = { x: cx + Math.cos(ang) * rr, y: cy + Math.sin(ang) * rr, t: t0 + (i / steps) * durMs };
        if (i > 0) len += Math.hypot(pt.x - pts[i - 1].x, pt.y - pts[i - 1].y);
        pts.push(pt);
      }
      return { points: pts, order, startT: t0, endT: t0 + durMs, length: len, fixedWidth: 2.8 };
    };

    const makeLineStroke = (x1, y1, x2, y2, order, durMs = 90) => {
      const t0 = performance.now();
      return { points: [{ x: x1, y: y1, t: t0 }, { x: x2, y: y2, t: t0 + durMs }], order, startT: t0, endT: t0 + durMs, length: Math.hypot(x2 - x1, y2 - y1), fixedWidth: 2.8 };
    };

    const addRune = (el, arr, cx, cy, s, dur) => {
      if (el === "fire") {
        arr.push(makeLineStroke(cx - s, cy + s * 0.5, cx + s, cy + s * 0.5, arr.length, dur));
        arr.push(makeLineStroke(cx, cy - s * 0.7, cx, cy + s * 0.5, arr.length, dur));
      } else if (el === "water") {
        arr.push(makeLineStroke(cx - s, cy - s * 0.28, cx + s, cy - s * 0.28, arr.length, dur));
        arr.push(makeLineStroke(cx - s, cy + s * 0.28, cx + s, cy + s * 0.28, arr.length, dur));
      } else if (el === "wind") {
        arr.push(makeLineStroke(cx - s, cy - s * 0.45, cx + s, cy - s * 0.45, arr.length, dur));
        arr.push(makeLineStroke(cx - s, cy, cx + s, cy, arr.length, dur));
        arr.push(makeLineStroke(cx - s, cy + s * 0.45, cx + s, cy + s * 0.45, arr.length, dur));
      } else if (el === "light") {
        arr.push(makeLineStroke(cx - s, cy, cx + s, cy, arr.length, dur));
        arr.push(makeLineStroke(cx, cy - s, cx, cy + s, arr.length, dur));
      }
    };

    function loadSoloMatrix(el, rank) {
      if (animFrameId) cancelAnimationFrame(animFrameId);
      isCasting = false; critiqueModal.hidden = true; hintChip.style.opacity = "0";
      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) * 0.34;
      const s = R * 0.18;
      const next = [];

      if (rank === "C") {
        // 歪み単円＋ズレた紋章1個 (total ≈ 187 -> C)
        next.push(makeCircleStroke(cx, cy, R, 0, 5200, 0.125, 0.025));
        addRune(el, next, cx + R * 0.36, cy, s, 900);
      } else if (rank === "B") {
        // やや歪み単円＋中央紋章1個 (total ≈ 221 -> B)
        next.push(makeCircleStroke(cx, cy, R, 0, 4800, 0.06, 0.01));
        addRune(el, next, cx, cy, s * 1.15, 850);
      } else if (rank === "A") {
        // 綺麗な単円＋左右対称2紋章 (total ≈ 281 -> A)
        next.push(makeCircleStroke(cx, cy, R, 0, 4600, 0.01, 0));
        addRune(el, next, cx - R * 0.42, cy, s, 800);
        addRune(el, next, cx + R * 0.42, cy, s, 800);
      } else if (rank === "S") {
        // 綺麗な単円＋正三角形3紋章・高速 (total ≈ 340 -> S)
        next.push(makeCircleStroke(cx, cy, R, 0, 220, 0.005, 0));
        for (let k = 0; k < 3; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI * 2) / 3;
          addRune(el, next, cx + Math.cos(ang) * R * 0.48, cy + Math.sin(ang) * R * 0.48, s * 0.95, 80);
        }
      } else if (rank === "SS") {
        // 真円二重円＋四方対称4紋章・高速 (total = 400 -> SS)
        next.push(makeCircleStroke(cx, cy, R, 0, 140, 0, 0));
        next.push(makeCircleStroke(cx, cy, R * 0.25, 1, 100, 0, 0));
        for (let k = 0; k < 4; k++) {
          const ang = -Math.PI / 2 + (k * Math.PI) / 2;
          addRune(el, next, cx + Math.cos(ang) * R * 0.58, cy + Math.sin(ang) * R * 0.58, s * 0.85, 60);
        }
      }

      strokes = next;
      recognizeAll(); redrawBoard(); renderLabels();
      if (dbgAutoCast && dbgAutoCast.checked) triggerCast();
    }

    function loadSpecialPreset(preset) {
      if (animFrameId) cancelAnimationFrame(animFrameId);
      isCasting = false; critiqueModal.hidden = true; hintChip.style.opacity = "0";
      const cx = W / 2, cy = H / 2;
      const R = Math.min(W, H) * 0.34;
      const next = [];
      if (preset === "SECRET") {
        next.push(makeCircleStroke(cx, cy, R, 0, 180, 0, 0));
        next.push(makeCircleStroke(cx + R * 0.42, cy, R * 0.38, 1, 140, 0, 0));
        addRune("light", next, cx - R * 0.38, cy, R * 0.17, 90);
      } else if (preset.startsWith("COMBO_")) {
        const pairMap = {
          COMBO_FW: ["fire", "wind"],
          COMBO_FL: ["fire", "light"],
          COMBO_WW: ["water", "wind"],
          COMBO_WL: ["water", "light"],
        };
        const [e1, e2] = pairMap[preset];
        const rankSel = document.getElementById("dbgComboRank");
        const biasSel = document.getElementById("dbgComboBias");
        const rank = rankSel ? rankSel.value : "A";
        const bias = biasSel ? biasSel.value : "even";

        // 比率に応じた紋章リスト（均等: 1:1 / 2:2、偏り: 3:1 または 1:3）
        let list;
        if (bias === "left") list = [e1, e1, e1, e2];
        else if (bias === "right") list = [e1, e2, e2, e2];
        else list = (rank === "S" || rank === "SS") ? [e1, e2, e1, e2] : [e1, e2];

        const dur = rank === "SS" ? 130 : rank === "S" ? 200 : rank === "A" ? 3600 : rank === "B" ? 4800 : 5400;
        const wob = rank === "C" ? 0.135 : rank === "B" ? 0.095 : rank === "A" ? 0.025 : 0;
        const gap = rank === "C" ? 0.035 : rank === "B" ? 0.02 : 0;
        const rDur = (rank === "S" || rank === "SS") ? 65 : 850;

        next.push(makeCircleStroke(cx, cy, R, 0, dur, wob, gap));
        if (rank === "SS") {
          next.push(makeCircleStroke(cx, cy, R * 0.25, 1, 100, 0, 0));
        } else if (rank === "S" && list.length < 4) {
          next.push(makeCircleStroke(cx, cy, R * 0.26, 1, 160, 0, 0));
        }

        // C/Bは配置をやや偏らせて調和を下げ、確実に目標ランクへ着地させる
        if (list.length === 2) {
          const offsetY = rank === "C" ? R * 0.26 : rank === "B" ? R * 0.14 : 0;
          addRune(list[0], next, cx - R * 0.44, cy + offsetY, R * 0.16, rDur);
          addRune(list[1], next, cx + R * 0.44, cy + offsetY, R * 0.16, rDur);
        } else {
          const rad = R * 0.56;
          for (let k = 0; k < 4; k++) {
            const ang = -Math.PI / 2 + (k * Math.PI) / 2;
            const shift = rank === "C" ? R * 0.16 : 0;
            addRune(list[k], next, cx + Math.cos(ang) * rad + shift, cy + Math.sin(ang) * rad, R * 0.145, rDur);
          }
        }
      } else if (preset === "ERR_FWA") {
        // 火×水（属性反発→禁忌）
        next.push(makeCircleStroke(cx, cy, R, 0, 200, 0, 0));
        addRune("fire", next, cx - R * 0.44, cy, R * 0.17, 90);
        addRune("water", next, cx + R * 0.44, cy, R * 0.17, 90);
      } else if (preset === "ERR_WLI") {
        // 風×光（属性反発→禁忌）
        next.push(makeCircleStroke(cx, cy, R, 0, 200, 0, 0));
        addRune("wind", next, cx - R * 0.44, cy, R * 0.17, 90);
        addRune("light", next, cx + R * 0.44, cy, R * 0.17, 90);
      } else if (preset === "ERR_3MIX") {
        // 3種混在（過密混在→禁忌）
        next.push(makeCircleStroke(cx, cy, R, 0, 200, 0, 0));
        addRune("fire", next, cx, cy - R * 0.52, R * 0.16, 80);
        addRune("water", next, cx - R * 0.48, cy + R * 0.28, R * 0.16, 80);
        addRune("wind", next, cx + R * 0.48, cy + R * 0.28, R * 0.16, 80);
      } else if (preset === "ERR_4MIX") {
        // 4種混在（過密混在→禁忌）
        next.push(makeCircleStroke(cx, cy, R, 0, 200, 0, 0));
        addRune("fire", next, cx, cy - R * 0.56, R * 0.15, 70);
        addRune("water", next, cx - R * 0.56, cy, R * 0.15, 70);
        addRune("wind", next, cx, cy + R * 0.56, R * 0.15, 70);
        addRune("light", next, cx + R * 0.56, cy, R * 0.15, 70);
      } else if (preset === "TABOO") {
        next.push(makeCircleStroke(cx, cy, R, 0, 300, 0, 0));
        addRune("fire", next, cx + R * 1.15, cy - R * 0.2, R * 0.19, 200);
        const t0 = performance.now();
        next.push({
          points: [{ x: cx - 50, y: cy - 30, t: t0 }, { x: cx - 10, y: cy + 40, t: t0 + 100 }, { x: cx + 45, y: cy - 20, t: t0 + 200 }],
          order: next.length, startT: t0, endT: t0 + 200, length: 160, fixedWidth: 2.8,
        });
      }
      strokes = next;
      recognizeAll(); redrawBoard(); renderLabels();
      if (dbgAutoCast && dbgAutoCast.checked) triggerCast();
    }

    debugMenu.querySelectorAll(".dbg-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        AudioEngine.init();
        if (btn.dataset.el && btn.dataset.rank) loadSoloMatrix(btn.dataset.el, btn.dataset.rank);
        else if (btn.dataset.preset) loadSpecialPreset(btn.dataset.preset);
      });
    });
  }

  // =========================================================================
  // 英語化（JP/EN切替）＆ 魔導図鑑（Grimoire）＆ UIアイコン統合モジュール
  // =========================================================================
  const SIGIL_LANG_KEY = "sigil_atelier_lang_v1";
  const SIGIL_GRIMOIRE_KEY = "sigil_atelier_grimoire_v1";

  let currentLang = (() => {
    try {
      const saved = localStorage.getItem(SIGIL_LANG_KEY);
      if (saved === "ja" || saved === "en") return saved;
    } catch (_) {}
    return (navigator.language || "ja").toLowerCase().startsWith("ja") ? "ja" : "en";
  })();

  const RANK_ORDER = { "禁忌": 0, "C": 1, "B": 2, "A": 3, "S": 4, "SS": 5 };

  const GRIMOIRE_CATALOG = [
    // 基本属性（4種）
    { id: "solo:fire",  cat: "solo", ja: "火の術式", en: "Fire Sigil",  hintJa: "火の紋章のみで発動", hintEn: "Cast using only Fire runes" },
    { id: "solo:water", cat: "solo", ja: "水の術式", en: "Water Sigil", hintJa: "水の紋章のみで発動", hintEn: "Cast using only Water runes" },
    { id: "solo:wind",  cat: "solo", ja: "風の術式", en: "Wind Sigil",  hintJa: "風の紋章のみで発動", hintEn: "Cast using only Wind runes" },
    { id: "solo:light", cat: "solo", ja: "光の術式", en: "Light Sigil", hintJa: "光の紋章のみで発動", hintEn: "Cast using only Light runes" },
    // 複合・均衡（4種）
    { id: "combo:fire+wind:even",   cat: "combo", ja: "炎嵐", en: "Flame Tempest", hintJa: "火と風を同数で発動", hintEn: "Equal Fire & Wind runes" },
    { id: "combo:fire+light:even",  cat: "combo", ja: "陽炎", en: "Solar Flare",   hintJa: "火と光を同数で発動", hintEn: "Equal Fire & Light runes" },
    { id: "combo:water+wind:even",  cat: "combo", ja: "嵐霧", en: "Storm Mist",    hintJa: "水と風を同数で発動", hintEn: "Equal Water & Wind runes" },
    { id: "combo:light+water:even", cat: "combo", ja: "聖泉", en: "Sacred Spring", hintJa: "水と光を同数で発動", hintEn: "Equal Water & Light runes" },
    // 複合・偏重（8種）
    { id: "combo:fire+wind:fire",    cat: "bias", ja: "紅蓮旋風", en: "Crimson Cyclone",       hintJa: "火を風より多く描く（例 3:1）", hintEn: "More Fire than Wind (e.g. 3:1)" },
    { id: "combo:fire+wind:wind",    cat: "bias", ja: "烈火疾風", en: "Blazing Gale",          hintJa: "風を火より多く描く（例 3:1）", hintEn: "More Wind than Fire (e.g. 3:1)" },
    { id: "combo:fire+light:fire",   cat: "bias", ja: "灼陽爆炎", en: "Scorching Nova",        hintJa: "火を光より多く描く（例 3:1）", hintEn: "More Fire than Light (e.g. 3:1)" },
    { id: "combo:fire+light:light",  cat: "bias", ja: "白夜聖炎", en: "White Night Flame",     hintJa: "光を火より多く描く（例 3:1）", hintEn: "More Light than Fire (e.g. 3:1)" },
    { id: "combo:water+wind:water",  cat: "bias", ja: "豪雨大渦", en: "Deluge Maelstrom",      hintJa: "水を風より多く描く（例 3:1）", hintEn: "More Water than Wind (e.g. 3:1)" },
    { id: "combo:water+wind:wind",   cat: "bias", ja: "疾風氷霧", en: "Gale Frostmist",        hintJa: "風を水より多く描く（例 3:1）", hintEn: "More Wind than Water (e.g. 3:1)" },
    { id: "combo:light+water:water", cat: "bias", ja: "星海湧泉", en: "Starlit Wellspring",    hintJa: "水を光より多く描く（例 3:1）", hintEn: "More Water than Light (e.g. 3:1)" },
    { id: "combo:light+water:light", cat: "bias", ja: "天鏡光雨", en: "Celestial Mirror Rain", hintJa: "光を水より多く描く（例 3:1）", hintEn: "More Light than Water (e.g. 3:1)" },
    // 特殊（2種）
    { id: "special:secret", cat: "special", ja: "異端の傑作（SS）", en: "Heretic Masterpiece (SS)", hintJa: "特定の隠し構図を描く", hintEn: "Discover a hidden secret recipe" },
    { id: "special:taboo",  cat: "special", ja: "禁忌・術式破綻",   en: "Taboo Collapse",           hintJa: "反発属性や3種以上を混ぜる", hintEn: "Mix 3+ elements or clashing pairs" },
  ];

  // 完全一致辞書（ボタン・見出し・選択肢）
  const UI_EXACT_MAP = {
    "自由筆": "Freehand",
    "直線": "Line",
    "円": "Circle",
    "一画戻す": "Undo",
    "1画戻す": "Undo",
    "戻る": "Undo",
    "白紙に戻す": "Clear",
    "全消去": "Clear",
    "消去": "Clear",
    "やり直す": "Clear",
    "詠唱・発動": "Cast",
    "発動": "Cast",
    "詠唱": "Cast",
    "術式規則": "Rules",
    "閉じる": "Close",
    "もう一度描く": "Draw Again",
    "描き直す": "Draw Again",
    "Xに記録": "Post to X",
    "出力": "Output",
    "安定性": "Stability",
    "調和": "Harmony",
    "独創性": "Originality",
    "2属性複合（発動）": "2-Element Combos",
    "混在・反発（禁忌）": "Clashing / 3+ Mix (Taboo)",
    "即発動": "Auto-Cast",
    "均等(1:1)": "Even (1:1)",
    "左優勢(3:1)": "Left 3:1",
    "右優勢(1:3)": "Right 1:3",
    "禁忌": "Taboo",
    "異端SS": "Heretic SS",
    "炎嵐": "Flame Tempest",
    "陽炎": "Solar Flare",
    "嵐霧": "Storm Mist",
    "聖泉": "Sacred Spring",
    "火×風": "Fire×Wind",
    "火×光": "Fire×Light",
    "水×風": "Water×Wind",
    "水×光": "Water×Light",
    "火×水": "Fire×Water",
    "風×光": "Wind×Light",
    "3種混在": "3-Mix",
    "4種混在": "4-Mix",
  };

  // 部分置換辞書（記号付き凡例・動的認識ラベル・長文ガイド）
  const UI_PHRASE_PAIRS = [
    ["曲がり/閉じ不足", "Open / Crooked"],
    ["閉じ不足", "Unclosed"],
    ["未認識の線", "Unknown Stroke"],
    ["未認識", "Unknown"],
    ["紋章のはみ出し", "Rune Out of Bounds"],
    ["はみ出し", "Out of Bounds"],
    ["紋章の重なり", "Overlapping Runes"],
    ["重なり", "Overlap"],
    ["結界（閉じた円）", "Barrier (Closed Circle)"],
    ["結界", "Barrier"],
    ["火の紋章", "Fire Rune"],
    ["水の紋章", "Water Rune"],
    ["風の紋章", "Wind Rune"],
    ["光の紋章", "Light Rune"],
    ["火", "Fire"],
    ["水", "Water"],
    ["風", "Wind"],
    ["光", "Light"],
  ];

  // 下部ツールバー用アイコン対応表
  const TOOLBAR_ICON_MAP = {
    "自由筆":     { src: "assets/icon_pen.webp",    cls: "" },
    "直線":       { src: "assets/icon_line.webp",   cls: "" },
    "円":         { src: "assets/icon_circle.webp", cls: "" },
    "一画戻す":   { src: "assets/icon_undo.webp",   cls: "" },
    "1画戻す":    { src: "assets/icon_undo.webp",   cls: "" },
    "白紙に戻す": { src: "assets/icon_clear.webp",  cls: "" },
    "詠唱・発動": { src: "assets/icon_cast.webp",   cls: "ui-cast-btn" },
    "発動":       { src: "assets/icon_cast.webp",   cls: "ui-cast-btn" },
  };

  const SUB_EN_MAP = {
    "白紙": "Blank", "過密混在": "Overloaded Mix", "属性反発": "Elemental Clash",
    "閉じた目": "Collapsed", "要修正": "Rough", "合格": "Pass", "優秀": "Fine",
    "傑作": "Masterwork", "至高": "Supreme", "異端": "Heretic",
  };

  function loadGrimoireData() {
    try { return JSON.parse(localStorage.getItem(SIGIL_GRIMOIRE_KEY) || "{}"); }
    catch (_) { return {}; }
  }

  function saveGrimoireData(data) {
    try {
      localStorage.setItem(SIGIL_GRIMOIRE_KEY, JSON.stringify(data));
    } catch (_) {
      try {
        const slim = {};
        for (const k of Object.keys(data)) {
          const rec = data[k] || {};
          const slimRanks = {};
          if (rec.ranks) {
            for (const rk of Object.keys(rec.ranks)) {
              const { snapshot, ...rRest } = rec.ranks[rk] || {};
              slimRanks[rk] = rRest;
            }
          }
          const { snapshot, ...rest } = rec;
          slim[k] = { ...rest, ranks: slimRanks };
        }
        localStorage.setItem(SIGIL_GRIMOIRE_KEY, JSON.stringify(slim));
      } catch (__) {}
    }
  }

  let isGrimoireReplaying = false;
  let grimoireLiveToken = 0;
  let grimoireLiveRaf = 0;

  function stopGrimoireLivePlayback() {
    /* === GRIMOIRE_DIRECT_STOP_START === */
    if (isGrimoireReplaying) {
      if (typeof animFrameId !== "undefined" && animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      isCasting = false;
      isGrimoireReplaying = false;
      __restoreMainCanvasCtx();
    }
    const __liveCvs = document.getElementById("grimoireLiveCanvas");
    if (__liveCvs) {
      const __lctx = __liveCvs.getContext("2d");
      if (__lctx) {
        __lctx.setTransform(1, 0, 0, 1, 0, 0);
        __lctx.clearRect(0, 0, __liveCvs.width, __liveCvs.height);
      }
    }
    const __stageEl = document.getElementById("grimoireDetailStage");
    if (__stageEl) __stageEl.classList.remove("is-live-playing");
    /* === GRIMOIRE_DIRECT_STOP_END === */
    grimoireLiveToken++;
    if (grimoireLiveRaf) {
      cancelAnimationFrame(grimoireLiveRaf);
      grimoireLiveRaf = 0;
    }
    isGrimoireReplaying = false;
  }

  function getAllowedRanksForItem(item) {
    if (item.id === "special:secret") return ["SS"];
    if (item.id === "special:taboo") return ["禁忌"];
    return ["C", "B", "A", "S", "SS"];
  }

  function normalizeGrimoireRecord(rec) {
    if (!rec) return null;
    const ranks = (rec.ranks && typeof rec.ranks === "object") ? { ...rec.ranks } : {};
    if (rec.bestRank && !ranks[rec.bestRank]) {
      ranks[rec.bestRank] = {
        count: rec.count || 1,
        updatedAt: rec.updatedAt || Date.now(),
        savedResult: rec.savedResult || null,
        snapshot: rec.snapshot || null,
      };
    }
    return { ...rec, ranks };
  }

  function serializeResultForReplay(result) {
    try {
      return JSON.parse(JSON.stringify(result));
    } catch (_) {
      return {
        rank: result.rank,
        sub: result.sub,
        isTaboo: Boolean(result.isTaboo),
        isSecret: Boolean(result.isSecret),
        recipeName: result.recipeName || "",
        soloElement: result.soloElement || null,
        combo: result.combo ? { ...result.combo } : null,
        comment: result.comment || "",
      };
    }
  }

  function enforceSharpCanvasRendering() {
    const canvases = document.querySelectorAll("canvas");
    canvases.forEach((cvs) => {
      if (cvs.id === "grimoireLiveCanvas") return;
      const ctx = cvs.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
      }
    });
  }

  function getSourceCanvases() {
    return Array.from(document.querySelectorAll("canvas")).filter(
      c => c.id !== "grimoireLiveCanvas" && c.width > 0 && c.height > 0
    );
  }

  function captureGrimoireSnapshot() {
    const sources = getSourceCanvases();
    if (!sources.length) return null;
    try {
      const base = sources[0];
      const outW = 320, outH = 240;
      const srcAspect = base.width / base.height;
      const dstAspect = outW / outH;
      let sx = 0, sy = 0, sw = base.width, sh = base.height;
      if (srcAspect > dstAspect) {
        sw = Math.floor(base.height * dstAspect);
        sx = Math.floor((base.width - sw) / 2);
      } else {
        sh = Math.floor(base.width / dstAspect);
        sy = Math.floor((base.height - sh) / 2);
      }
      const out = document.createElement("canvas");
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext("2d");
      ctx.fillStyle = "#efe0be";
      ctx.fillRect(0, 0, outW, outH);
      for (const c of sources) {
        ctx.drawImage(c, sx, sy, sw, sh, 0, 0, outW, outH);
      }
      return out.toDataURL("image/jpeg", 0.74);
    } catch (_) {
      return null;
    }
  }

  function scheduleSnapshotRecord(entryId, rank) {
    setTimeout(() => {
      const snap = captureGrimoireSnapshot();
      if (!snap) return;
      const latest = loadGrimoireData();
      if (!latest[entryId]) return;
      const norm = normalizeGrimoireRecord(latest[entryId]);
      norm.snapshot = snap;
      if (rank && norm.ranks[rank]) {
        norm.ranks[rank].snapshot = snap;
      }
      latest[entryId] = norm;
      saveGrimoireData(latest);
    }, 520);
  }

  function buildReplayResultForRank(item, rank, rankRec) {
    if (rankRec && rankRec.savedResult) {
      const cloned = JSON.parse(JSON.stringify(rankRec.savedResult));
      cloned.rank = rank;
      return cloned;
    }
    const subMap = { "SS": "至高", "S": "傑作", "A": "優秀", "B": "合格", "C": "要修正", "禁忌": "属性反発" };
    if (item.id === "special:secret") {
      return { rank: "SS", sub: "異端", isSecret: true, isTaboo: false, recipeName: item.ja, soloElement: null, combo: null, comment: "" };
    }
    if (item.id === "special:taboo") {
      return { rank: "禁忌", sub: "属性反発", isSecret: false, isTaboo: true, soloElement: null, combo: null, comment: "" };
    }
    if (item.id.startsWith("solo:")) {
      const el = item.id.split(":")[1];
      return { rank, sub: subMap[rank] || "優秀", isSecret: false, isTaboo: false, soloElement: el, combo: null, comment: "" };
    }
    if (item.id.startsWith("combo:")) {
      const parts = item.id.split(":");
      const key = parts[1];
      const dominant = parts[2] || "even";
      const [a, b] = key.split("+");
      return {
        rank,
        sub: subMap[rank] || "優秀",
        isSecret: false,
        isTaboo: false,
        soloElement: null,
        combo: { key, name: item.ja, dominant, bias: dominant === "even" ? 0 : 0.65, elements: [a, b] },
        comment: "",
      };
    }
    return { rank, sub: "優秀", isSecret: false, isTaboo: false, soloElement: "fire", combo: null, comment: "" };
  }

  // 図鑑を閉じず、右ページの本の上（#grimoireLiveCanvas）に直接発動演出を投影再生
  function playGrimoireInlineOnBook(item, rank, rankRec) {
    stopGrimoireLivePlayback();
    const token = grimoireLiveToken;
    const liveCanvas = document.getElementById("grimoireLiveCanvas");
    const backdrop = document.getElementById("grimoireBackdrop");
    const stageEl = document.getElementById("grimoireDetailStage");
    if (!liveCanvas || !backdrop || !backdrop.classList.contains("open")) return;

    // 図鑑モーダルがどの経路で閉じられても即停止＆メインキャンバス環境を復元
    if (!backdrop._grimoireDirectCloseObserver) {
      const mo = new MutationObserver(() => {
        if (!backdrop.classList.contains("open") && isGrimoireReplaying) {
          stopGrimoireLivePlayback();
        }
      });
      mo.observe(backdrop, { attributes: true, attributeFilter: ["class"] });
      backdrop._grimoireDirectCloseObserver = mo;
    }

    const LW = 640;
    const LH = 480;
    const ldpr = Math.min(window.devicePixelRatio || 1, 2);
    liveCanvas.width = Math.round(LW * ldpr);
    liveCanvas.height = Math.round(LH * ldpr);

    const lctx = liveCanvas.getContext("2d");
    lctx.setTransform(ldpr, 0, 0, ldpr, 0, 0);
    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = "high";
    lctx.clearRect(0, 0, LW, LH);

    // 描画先を図鑑内キャンバス(#grimoireLiveCanvas)へ一時切替（書く場所には一切触れない）
    __grimoireSavedState = { W, H, strokes };
    ctx = lctx;
    W = LW;
    H = LH;
    strokes = [];
    isGrimoireReplaying = true;
    if (stageEl) stageEl.classList.add("is-live-playing");

    const replayResult = buildReplayResultForRank(item, rank, rankRec);
    replayResult.mainCircle = { cx: LW / 2, cy: LH / 2, r: Math.min(LW, LH) * 0.27 };
    replayResult.runes = [];
    replayResult.errorStrokeSet = new Set();
    if (replayResult.combo && !Number.isFinite(replayResult.combo.bias)) {
      replayResult.combo.bias = replayResult.combo.dominant === "even" ? 0 : 0.65;
    }
    if (!Array.isArray(replayResult.colors) || !replayResult.colors.length) {
      const fallbackCol = replayResult.isTaboo
        ? ELEMENT_COLORS.error
        : replayResult.isSecret
        ? ELEMENT_COLORS.secret
        : replayResult.soloElement
        ? ELEMENT_COLORS[replayResult.soloElement]
        : (replayResult.combo && replayResult.combo.elements && ELEMENT_COLORS[replayResult.combo.elements[0]]) || ELEMENT_COLORS.circle;
      replayResult.colors = [fallbackCol];
    }

    // 演出ピーク時に図鑑内キャンバスからエフェクトのみの透過スナップショットを保存
    const snapDelay = replayResult.isSecret ? 1550 : replayResult.isTaboo ? 1350 : 720;
    setTimeout(() => {
      if (token !== grimoireLiveToken || !isGrimoireReplaying) return;
      try {
        const out = document.createElement("canvas");
        out.width = 320;
        out.height = 240;
        const octx = out.getContext("2d");
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = "high";
        octx.drawImage(liveCanvas, 0, 0, liveCanvas.width, liveCanvas.height, 0, 0, 320, 240);
        const snap = out.toDataURL("image/webp", 0.78);
        const latest = loadGrimoireData();
        if (latest[item.id]) {
          const norm = normalizeGrimoireRecord(latest[item.id]);
          norm.snapshot = snap;
          if (rank && norm.ranks[rank]) {
            norm.ranks[rank].snapshot = snap;
          }
          latest[item.id] = norm;
          saveGrimoireData(latest);
        }
        const snapImgEl = stageEl ? stageEl.querySelector(".grimoire-detail-snapshot") : null;
        if (snapImgEl) {
          snapImgEl.src = snap;
        }
      } catch (_) {}
    }, snapDelay);

    try {
      playCastAnimation(replayResult, () => {
        if (token !== grimoireLiveToken) return;
        isCasting = false;
        isGrimoireReplaying = false;
        __restoreMainCanvasCtx();
        setTimeout(() => {
          if (token !== grimoireLiveToken) return;
          const st = document.getElementById("grimoireDetailStage");
          if (st) st.classList.remove("is-live-playing");
          const lc = document.getElementById("grimoireLiveCanvas");
          if (lc) {
            const c2 = lc.getContext("2d");
            if (c2) {
              c2.setTransform(1, 0, 0, 1, 0, 0);
              c2.clearRect(0, 0, lc.width, lc.height);
            }
          }
        }, 180);
      });
    } catch (err) {
      console.error("[GrimoireDirectReplay]", err);
      stopGrimoireLivePlayback();
    }
  }
  function getEntryIdFromResult(result) {
    if (result.isSecret) return "special:secret";
    if (result.isTaboo) return "special:taboo";
    if (result.soloElement) return `solo:${result.soloElement}`;
    if (result.combo) return `combo:${result.combo.key}:${result.combo.dominant || "even"}`;
    return null;
  }

  function showGrimoireToast(text) {
    let el = document.getElementById("grimoireToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "grimoireToast";
      el.className = "grimoire-toast";
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function formatCritiqueTitle(result) {
    if (currentLang !== "en") {
      return result.isSecret
        ? `異端の傑作：${result.recipeName}`
        : result.isTaboo
          ? `術式破綻・禁忌（${result.sub}）`
          : result.combo
            ? `【${result.combo.name}】${result.rank}（${result.sub}）`
            : `総合評価：${result.rank}（${result.sub}）`;
    }
    const subEn = SUB_EN_MAP[result.sub] || result.sub;
    if (result.isSecret) return `Heretic Masterpiece: SS`;
    if (result.isTaboo) return `Taboo Collapse (${subEn})`;
    if (result.combo) {
      const entry = GRIMOIRE_CATALOG.find(e => e.id === `combo:${result.combo.key}:${result.combo.dominant || "even"}`);
      const nameEn = entry ? entry.en : result.combo.name;
      return `[${nameEn}] Rank ${result.rank} (${subEn})`;
    }
    return `Verdict: Rank ${result.rank} (${subEn})`;
  }

  function buildEnglishComment(result) {
    if (result.isSecret) {
      return "Forbidden geometry awakened into a Heretic SS sigil! An extraordinary resonance beyond conventional rules.";
    }
    if (result.isTaboo) {
      if (result.sub === "過密混在") return "[Taboo] Too many elements mixed (max 2). The sigil lost control and collapsed.";
      if (result.sub === "属性反発") return "[Taboo] Clashing elements repelled each other and shattered the spell.";
      if (result.sub === "白紙") return "The parchment is still blank. Draw a circle and elemental runes.";
      return "[Taboo] The sigil structure failed. Keep the outer circle closed and runes cleanly inside.";
    }
    const rankLines = {
      SS: "Flawless circle and sublime harmony — a supreme masterpiece.",
      S:  "A striking, well-balanced sigil. Refine minor wobble to reach SS.",
      A:  "Stable and vivid invocation. Try double rings or symmetry for S/SS.",
      B:  "Solid fundamentals. Improve circle roundness and rune placement.",
      C:  "The spell held, though rough. Practice steadier strokes and balance.",
    };
    const base = rankLines[result.rank] || rankLines.A;
    if (result.combo) {
      const entry = GRIMOIRE_CATALOG.find(e => e.id === `combo:${result.combo.key}:${result.combo.dominant || "even"}`);
      const nameEn = entry ? entry.en : result.combo.name;
      return `[Combo: ${nameEn}] ${base}`;
    }
    return base;
  }

  function onSigilCastForGrimoireAndI18n(result) {
    if (isGrimoireReplaying) {
      if (currentLang === "en") result.comment = buildEnglishComment(result);
      return;
    }
    const id = getEntryIdFromResult(result);
    if (id) {
      const data = loadGrimoireData();
      const prev = normalizeGrimoireRecord(data[id]);
      const isNew = !prev;
      const rank = result.rank;
      const bestRank = prev && (RANK_ORDER[prev.bestRank] ?? -1) > (RANK_ORDER[rank] ?? -1)
        ? prev.bestRank
        : rank;
      const ranks = prev ? { ...prev.ranks } : {};
      const prevRankRec = ranks[rank];
      ranks[rank] = {
        count: (prevRankRec ? prevRankRec.count : 0) + 1,
        updatedAt: Date.now(),
        savedResult: serializeResultForReplay(result),
        snapshot: prevRankRec ? prevRankRec.snapshot : null,
      };
      data[id] = {
        bestRank,
        count: (prev ? prev.count : 0) + 1,
        updatedAt: Date.now(),
        savedResult: serializeResultForReplay(result),
        snapshot: prev ? prev.snapshot : null,
        ranks,
      };
      saveGrimoireData(data);
      scheduleSnapshotRecord(id, rank);
      updateTopToolsUI();
      if (isNew) {
        const entry = GRIMOIRE_CATALOG.find(e => e.id === id);
        if (entry) {
          showGrimoireToast(
            currentLang === "en"
              ? `NEW! Unlocked in Grimoire: ${entry.en}`
              : `NEW! 魔導図鑑に登録：「${entry.ja}」`
          );
        }
      }
    }
    if (currentLang === "en") {
      result.comment = buildEnglishComment(result);
    }
  }
  // 下部ツールバーのボタンにアンティーク水彩アイコンを自動装着
  function attachToolbarIcons() {
    const buttons = document.querySelectorAll("button");
    for (const btn of buttons) {
      if (btn.closest("#atelierTopTools") || btn.closest("#grimoireBackdrop") || btn.dataset.uiIconAttached) continue;
      const label = btn.textContent.trim();
      const spec = TOOLBAR_ICON_MAP[label];
      if (!spec) continue;

      btn.dataset.uiIconAttached = "1";
      btn.classList.add("ui-has-icon");
      if (spec.cls) btn.classList.add(spec.cls);

      const img = document.createElement("img");
      img.src = spec.src;
      img.alt = "";
      img.className = "ui-btn-icon";

      const span = document.createElement("span");
      span.className = "ui-btn-label";
      span.textContent = label;

      btn.textContent = "";
      btn.appendChild(img);
      const tray = btn.closest(".toolbar, .controls, footer") || btn.parentElement;
      if (tray && tray !== document.body) {
        tray.classList.add("atelier-wood-tray");
      }
      btn.appendChild(span);
    }
  }

  function translateTextString(jaText) {
    const trimmed = jaText.trim();
    if (!trimmed) return jaText;
    if (UI_EXACT_MAP[trimmed]) {
      return jaText.replace(trimmed, UI_EXACT_MAP[trimmed]);
    }
    let out = jaText;
    let changed = false;
    for (const [ja, en] of UI_PHRASE_PAIRS) {
      if (out.includes(ja)) {
        out = out.split(ja).join(en);
        changed = true;
      }
    }
    return changed ? out : jaText;
  }

  let isTranslatingDOM = false;
  function applyStaticUITranslation(root = document.body) {
    if (isTranslatingDOM) return;
    isTranslatingDOM = true;
    try {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);

      for (const node of nodes) {
        const parent = node.parentElement;
        if (!parent || parent.tagName === "SCRIPT" || parent.tagName === "STYLE") continue;
        if (parent.closest("#grimoireBackdrop") || parent.closest("#atelierTopTools")) continue;
        const val = node.nodeValue;
        if (!val || !val.trim()) continue;

        if (!node._origJa) {
          // 日本語が含まれるテキストノードを原文として記録
          if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(val)) {
            node._origJa = val;
          } else {
            continue;
          }
        }
        const nextVal = currentLang === "en" ? translateTextString(node._origJa) : node._origJa;
        if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
      }

      // select の option テキストも更新
      const opts = root.querySelectorAll ? root.querySelectorAll("option") : [];
      for (const opt of opts) {
        if (!opt._origJa && /[\u3040-\u30ff\u4e00-\u9faf]/.test(opt.textContent)) {
          opt._origJa = opt.textContent;
        }
        if (opt._origJa) {
          opt.textContent = currentLang === "en" ? translateTextString(opt._origJa) : opt._origJa;
        }
      }

      document.documentElement.lang = currentLang;
    } finally {
      isTranslatingDOM = false;
    }
  }

  const GRIMOIRE_LORE = {
    "solo:fire":             { ja: "純粋なる紅蓮の円環。鍛冶炉の火種のごとく、確かな意志を燃やす基本術式。", en: "A pure crimson ring that kindles raw arcane flame with focused will." },
    "solo:water":            { ja: "静謐な水面から湧き上がる蒼の術式。乱れなき筆致ほど清らかな渦を描く。", en: "An azure tide drawn from still ink; steadier strokes yield deeper clarity." },
    "solo:wind":             { ja: "大気を切り裂き循環させる翠の螺旋。軽やかな均衡が旋風を呼び覚ます。", en: "An emerald spiral that binds the air into swift, weightless currents." },
    "solo:light":            { ja: "天蓋より星光を招く黄金の聖輪。歪みなき幾何学ほど眩い輝きを放つ。", en: "A golden halo summoning starlight; pure geometry amplifies its brilliance." },
    "combo:fire+wind:even":  { ja: "炎と風が等しく絡み合い、渦巻く火柱となって天へ昇る均衡複合術。", en: "Flame and gale intertwined in balance, ascending as a roaring pillar." },
    "combo:fire+light:even": { ja: "熱と閃光が溶け合い、視界を揺らす白金の陽炎を生む均衡複合術。", en: "Heat and radiance fused in harmony, shimmering like a golden mirage." },
    "combo:water+wind:even": { ja: "飛沫と疾風が織りなす銀灰の嵐霧。空間を冷涼な霧雨で包み込む。", en: "Mist and tempest woven together, veiling the circle in silver rain." },
    "combo:light+water:even":{ ja: "清らかな水面に星光が宿る聖泉の陣。穏やかな祝福の波紋が広がる。", en: "Starlight reflected upon pure water, rippling outward with serene grace." },
    "combo:fire+wind:fire":  { ja: "優勢なる業火を風が煽り立て、すべてを焼き尽くす紅蓮の大旋風。", en: "Dominant fire fanned by fierce winds into an all-consuming crimson cyclone." },
    "combo:fire+wind:wind":  { ja: "疾風の刃が火の粉を纏い、戦場を駆け抜ける烈火の鎌鼬。", en: "Razor gales laced with blazing embers slicing swiftly through the air." },
    "combo:fire+light:fire": { ja: "太陽の核のごとき爆炎が光を呑み込み、眩く炸裂する灼熱の新星。", en: "A solar detonation of roaring fire erupting outward in blinding heat." },
    "combo:fire+light:light":{ ja: "聖なる白光が炎を浄化し、沈まぬ白夜のように照らし出す神聖炎。", en: "Sacred brilliance refining flame into the eternal glow of a white night." },
    "combo:water+wind:water":{ ja: "奔流の豪雨が嵐を従え、深海の渦潮を呼び寄せる圧巻の水嵐。", en: "A torrential deluge commanding the winds to summon an abyssal maelstrom." },
    "combo:water+wind:wind": { ja: "凍てつく疾風が水滴を霧氷へ変え、一瞬で白銀の渦を刻む寒風術。", en: "Biting gales crystallizing mist into a swirling veil of frost." },
    "combo:light+water:water":{ ja: "満天の星を映した深き泉が湧き上がり、静かに満ちていく星海の陣。", en: "A deep wellspring mirroring the cosmos, overflowing with starlit water." },
    "combo:light+water:light":{ ja: "天の鏡より幾筋もの光雨が降り注ぎ、万象を清める極彩の聖域。", en: "Beams of luminous rain descending from a celestial mirror to sanctify all." },
    "special:secret":        { ja: "古の定法を破り、禁じられた幾何学の果てに覚醒した異端の至宝。", en: "A forbidden masterpiece awakened beyond convention through heretic geometry." },
    "special:taboo":         { ja: "相容れぬ属性や過剰な魔力が反発し、結界ごと崩壊した禁忌の記録。", en: "A record of collapse where clashing elements shattered the barrier itself." },
  };

  const GRIMOIRE_SEAL_MAP = {
    "SS": "assets/seal_ss.png",
    "S":  "assets/seal_s.png",
    "A":  "assets/seal_a.png",
    "B":  "assets/seal_b.png",
    "C":  "assets/seal_c.png",
    "禁忌": "assets/seal_taboo.png",
  };

  const ELEMENT_STAMP_MAP = {
    fire:  "assets/stamp_fire.webp",
    water: "assets/stamp_water.webp",
    wind:  "assets/stamp_wind.webp",
    light: "assets/stamp_light.webp",
  };

  let selectedGrimoireId = null;
  let selectedGrimoireRank = null;

  function getItemStamps(item) {
    if (item.id.startsWith("solo:")) {
      const el = item.id.split(":")[1];
      return { main: ELEMENT_STAMP_MAP[el], sub: null, mode: "single" };
    }
    if (item.id === "special:secret") {
      return { main: "assets/いたん_01_覚醒眼.webp", sub: null, mode: "single" };
    }
    if (item.id === "special:taboo") {
      return { main: "assets/きんき_02_開眼.webp", sub: null, mode: "single" };
    }
    if (item.id.startsWith("combo:")) {
      const parts = item.id.split(":");
      const [eA, eB] = parts[1].split("+");
      const dom = parts[2];
      if (dom === "even") {
        return { main: ELEMENT_STAMP_MAP[eA], sub: ELEMENT_STAMP_MAP[eB], mode: "even" };
      }
      const other = dom === eA ? eB : eA;
      return { main: ELEMENT_STAMP_MAP[dom], sub: ELEMENT_STAMP_MAP[other], mode: "bias" };
    }
    return { main: null, sub: null, mode: "single" };
  }

  function renderGrimoireModal(autoPlayInline = true) {
    const rawData = loadGrimoireData();
    const data = {};
    for (const k of Object.keys(rawData)) {
      data[k] = normalizeGrimoireRecord(rawData[k]);
    }
    const unlockedCount = GRIMOIRE_CATALOG.filter(e => data[e.id]).length;
    const isComplete = unlockedCount === GRIMOIRE_CATALOG.length;
    const titleEl = document.getElementById("grimoireModalTitle");
    const bodyEl = document.getElementById("grimoireModalBody");
    const closeEl = document.getElementById("grimoireCloseBtn");
    const crestEl = document.getElementById("grimoireCompleteCrest");
    if (!bodyEl) return;

    if (!selectedGrimoireId || !GRIMOIRE_CATALOG.some(e => e.id === selectedGrimoireId)) {
      const firstUnlocked = GRIMOIRE_CATALOG.find(e => data[e.id]);
      selectedGrimoireId = firstUnlocked ? firstUnlocked.id : GRIMOIRE_CATALOG[0].id;
      selectedGrimoireRank = null;
    }

    if (titleEl) {
      titleEl.textContent = currentLang === "en"
        ? `Grimoire (${unlockedCount}/${GRIMOIRE_CATALOG.length})`
        : `魔導図鑑（${unlockedCount}/${GRIMOIRE_CATALOG.length}）`;
    }
    if (closeEl) {
      closeEl.setAttribute("aria-label", currentLang === "en" ? "Close" : "閉じる");
      closeEl.setAttribute("title", currentLang === "en" ? "Close" : "閉じる");
    }
    if (crestEl) {
      crestEl.classList.toggle("unlocked", isComplete);
    }

    const categories = [
      { key: "solo",    ja: "基本属性",       en: "Core Elements" },
      { key: "combo",   ja: "複合・均衡",     en: "Balanced Combos" },
      { key: "bias",    ja: "複合・属性偏重", en: "Dominant Combos" },
      { key: "special", ja: "特殊・異端",     en: "Special & Forbidden" },
    ];

    // 左ページ：高視認ランクバッジ付き18種スロット
    const leftHtml = categories.map(cat => {
      const items = GRIMOIRE_CATALOG.filter(e => e.cat === cat.key);
      const slots = items.map(item => {
        const rec = data[item.id];
        const unlocked = Boolean(rec);
        const isSel = item.id === selectedGrimoireId;
        const isSpecial = item.cat === "special";
        const stamps = getItemStamps(item);
        const label = unlocked ? (currentLang === "en" ? item.en : item.ja) : "？？？";
        const bestRank = unlocked ? rec.bestRank : "";
        const rankCoinMap = {
          "SS": "assets/rank_badge_ss.webp",
          "S":  "assets/rank_badge_s.webp",
          "A":  "assets/rank_badge_a.webp",
          "B":  "assets/rank_badge_b.webp",
          "C":  "assets/rank_badge_c.webp",
          "禁忌": "assets/rank_badge_taboo.webp",
        };
        const rankCoinSrc = unlocked ? (rankCoinMap[bestRank] || "") : "";

        return `
          <button type="button" class="grimoire-slot ${unlocked ? "unlocked" : ""} ${isSpecial ? "special" : ""} ${isSel ? "selected" : ""}" data-grimoire-id="${item.id}">
            <div class="grimoire-slot-icon-wrap">
              ${unlocked
                ? `<img class="grimoire-slot-stamp" src="${stamps.main}" alt="">${stamps.sub ? `<img class="grimoire-slot-stamp-sub" src="${stamps.sub}" alt="">` : ""}`
                : `<img class="grimoire-slot-lock" src="assets/grimoire_lock.webp" alt="">`}
              ${rankCoinSrc ? `<img class="grimoire-slot-rank-coin" src="${rankCoinSrc}" alt="${bestRank}">` : ""}
            </div>
            <span class="grimoire-slot-name">${label}</span>
          </button>`;
      }).join("");
      return `
        <div class="grimoire-cat-group">
          <div class="grimoire-cat-label">${currentLang === "en" ? cat.en : cat.ja}</div>
          <div class="grimoire-slot-grid">${slots}</div>
        </div>`;
    }).join("");

    // 右ページ：選択中術式＆選択中ランクの詳細
    /* === GRIMOIRE_82_COUNTER_START === */
    let totalRankSlots = 0;
    let unlockedRankSlots = 0;
    for (const __it of GRIMOIRE_CATALOG) {
      const __allowed = getAllowedRanksForItem(__it);
      totalRankSlots += __allowed.length;
      const __rec = data[__it.id];
      if (__rec && __rec.ranks) {
        for (const __rk of __allowed) {
          if (__rec.ranks[__rk]) unlockedRankSlots++;
        }
      }
    }
    const __unlockedSpecies = GRIMOIRE_CATALOG.filter(e => Boolean(data[e.id])).length;
    if (titleEl) {
      titleEl.innerHTML = currentLang === "en"
        ? `Grimoire <span class="grimoire-title-counts">Sigils ${__unlockedSpecies}/${GRIMOIRE_CATALOG.length} · Ranks ${unlockedRankSlots}/${totalRankSlots}</span>`
        : `魔導図鑑 <span class="grimoire-title-counts">術式 ${__unlockedSpecies}/${GRIMOIRE_CATALOG.length} ・ 階位 ${unlockedRankSlots}/${totalRankSlots}</span>`;
    }
    /* === GRIMOIRE_82_COUNTER_END === */

    const curItem = GRIMOIRE_CATALOG.find(e => e.id === selectedGrimoireId) || GRIMOIRE_CATALOG[0];
    const curRec = data[curItem.id];
    const curUnlocked = Boolean(curRec);
    const curSpecial = curItem.cat === "special";
    const curCat = categories.find(c => c.key === curItem.cat);
    const curTitle = curUnlocked ? (currentLang === "en" ? curItem.en : curItem.ja) : "？？？";
    const curHint = currentLang === "en" ? curItem.hintEn : curItem.hintJa;
    const curStamps = getItemStamps(curItem);

    const allowedRanks = getAllowedRanksForItem(curItem);
    const unlockedRanksMap = curUnlocked ? (curRec.ranks || {}) : {};
    if (curUnlocked) {
      if (!selectedGrimoireRank || !unlockedRanksMap[selectedGrimoireRank]) {
        selectedGrimoireRank = curRec.bestRank || Object.keys(unlockedRanksMap)[0] || allowedRanks[0];
      }
    } else {
      selectedGrimoireRank = null;
    }

    const activeRankRec = (curUnlocked && selectedGrimoireRank) ? unlockedRanksMap[selectedGrimoireRank] : null;
    const activeSnap = (activeRankRec && activeRankRec.snapshot) ? activeRankRec.snapshot : (curRec ? curRec.snapshot : null);
    const activeSeal = (curUnlocked && selectedGrimoireRank) ? GRIMOIRE_SEAL_MAP[selectedGrimoireRank] : "";

    let stageInner = `<img class="grimoire-detail-lock-big" src="assets/grimoire_lock.webp" alt="">`;
    if (curUnlocked) {
      let baseVisual = "";
      if (activeSnap) {
        baseVisual = `<img class="grimoire-detail-snapshot" src="${activeSnap}" alt="">`;
      } else if (curStamps.sub) {
        const clsA = curStamps.mode === "bias" ? "grimoire-detail-stamp-pair dominant" : "grimoire-detail-stamp-pair";
        const clsB = curStamps.mode === "bias" ? "grimoire-detail-stamp-pair sub" : "grimoire-detail-stamp-pair";
        baseVisual = `<div class="grimoire-detail-stamps"><img class="${clsA}" src="${curStamps.main}" alt=""><img class="${clsB}" src="${curStamps.sub}" alt=""></div>`;
      } else {
        baseVisual = `<img class="grimoire-detail-stamp-main" src="${curStamps.main}" alt="">`;
      }
      stageInner = `
        <div class="grimoire-detail-snapshot-wrap">
          ${baseVisual}
          <canvas id="grimoireLiveCanvas" class="grimoire-live-canvas" width="320" height="240"></canvas>
        </div>
        <div class="grimoire-detail-mini-stamps">
          ${curStamps.main ? `<img src="${curStamps.main}" alt="">` : ""}
          ${curStamps.sub ? `<img src="${curStamps.sub}" alt="">` : ""}
        </div>
        ${activeSeal ? `<img class="grimoire-detail-seal-big" src="${activeSeal}" alt="${selectedGrimoireRank}">` : ""}`;
    }

    // ランク切替ボタン群（発動済みのみ選択可能・最高ランクに★）
    const rankButtonsHtml = curUnlocked
      ? allowedRanks.map(rk => {
          const hasRk = Boolean(unlockedRanksMap[rk]);
          const isAct = rk === selectedGrimoireRank;
          const isBest = rk === curRec.bestRank;
          const disp = (rk === "禁忌" && currentLang === "en") ? "Taboo" : rk;
          return `<button type="button" class="grimoire-rank-btn ${isAct ? "active" : ""} ${isBest ? "is-best" : ""}" data-rank="${rk}" ${hasRk ? "" : "disabled"}>${disp}</button>`;
        }).join("")
      : "";

    const bestDisp = curUnlocked
      ? (curRec.bestRank === "禁忌" && currentLang === "en" ? "Taboo" : curRec.bestRank)
      : "--";
    const curRankDisp = (curUnlocked && selectedGrimoireRank)
      ? (selectedGrimoireRank === "禁忌" && currentLang === "en" ? "Taboo" : selectedGrimoireRank)
      : "--";
    const rankCastCount = activeRankRec ? (activeRankRec.count || 1) : 0;

    const metaHtml = curUnlocked
      ? `<span>${currentLang === "en" ? `Showing: ${curRankDisp} (${rankCastCount})` : `表示中：${curRankDisp}（${rankCastCount}回）`}</span><span>${currentLang === "en" ? `Total: ${curRec.count}` : `累計：${curRec.count}回`}</span>`
      : `<span>${currentLang === "en" ? "Undiscovered" : "未発見・封印中"}</span>`;

    const rightHtml = `
      <div class="grimoire-detail-top-meta">
        <span class="grimoire-detail-kicker">${currentLang === "en" ? curCat.en : curCat.ja}</span>
        ${curUnlocked ? `<span class="grimoire-detail-best-sep">—</span><span class="grimoire-detail-best-tag">${currentLang === "en" ? `BEST ✦ ${bestDisp}` : `最高位 ✦ ${bestDisp}`}</span>` : ""}
      </div>
      <h3 class="grimoire-detail-title ${curUnlocked ? "" : "locked"}">${curTitle}</h3>
      <img class="grimoire-detail-divider" src="assets/grimoire_divider.webp" alt="">
      <div id="grimoireDetailStage" class="grimoire-detail-stage ${curUnlocked ? "" : "locked"} ${curSpecial ? "special" : ""}">
        ${stageInner}
      </div>
      ${curUnlocked ? `
        <div class="grimoire-controls-row">
          <div class="grimoire-rank-selector">${rankButtonsHtml}</div>
          <button type="button" id="grimoireReplayBtn" class="grimoire-replay-btn">
            <img class="grimoire-replay-btn-icon" src="assets/icon_cast.webp" alt="">
            <span>${currentLang === "en" ? "Cast" : "再生"}</span>
          </button>
        </div>` : ""}
      <div class="grimoire-detail-box">
        <p class="grimoire-detail-lore">${curUnlocked ? (GRIMOIRE_LORE[curItem.id] ? (currentLang === "en" ? GRIMOIRE_LORE[curItem.id].en : GRIMOIRE_LORE[curItem.id].ja) : "") : (currentLang === "en" ? "This sigil remains sealed within the ink..." : "この術式の記録は、まだインクの奥に封印されている……")}</p>
        <p class="grimoire-detail-cond">${currentLang === "en" ? `Condition — ${curHint}` : `解放条件 — ${curHint}`}</p>
        <div class="grimoire-detail-meta">${metaHtml}</div>
      </div>`;

    bodyEl.innerHTML = `
      <div class="grimoire-spread">
        <div class="grimoire-page grimoire-page-left">${leftHtml}</div>
        <div class="grimoire-page grimoire-page-right">${rightHtml}</div>
      </div>`;

    // 左ページのスロット選択（伝播遮断）
bodyEl.querySelectorAll(".grimoire-slot").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        selectedGrimoireId = btn.dataset.grimoireId;
        selectedGrimoireRank = null;
        renderGrimoireModal(true);
      });
    });

    // ランク切替ボタン（伝播遮断）
    bodyEl.querySelectorAll(".grimoire-rank-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;
        selectedGrimoireRank = btn.dataset.rank;
        renderGrimoireModal(true);
      });
    });

    // 再生ボタン＆展示枠クリックで本の上にて何度でも再生（伝播遮断）
    const triggerInline = (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (curUnlocked && selectedGrimoireRank) {
        playGrimoireInlineOnBook(curItem, selectedGrimoireRank, activeRankRec);
      }
    };
    const replayBtn = document.getElementById("grimoireReplayBtn");
    if (replayBtn) replayBtn.addEventListener("click", triggerInline);
    const stageEl = document.getElementById("grimoireDetailStage");
    if (stageEl && curUnlocked) stageEl.addEventListener("click", triggerInline);

    // 解放済みの技・ランクを開いたときに自動で本の上で発動演出を再生
    if (autoPlayInline && curUnlocked && selectedGrimoireRank) {
      requestAnimationFrame(() => triggerInline());
    }
  }
  function updateTopToolsUI() {
    const data = loadGrimoireData();
    const count = GRIMOIRE_CATALOG.filter(e => data[e.id]).length;
    const langLabel = document.getElementById("atelierLangLabel");
    const grimLabel = document.getElementById("atelierGrimoireLabel");
    if (langLabel) langLabel.textContent = currentLang === "en" ? "EN / JP" : "JP / EN";
    if (grimLabel) grimLabel.textContent = currentLang === "en"
      ? `Grimoire ${count}/${GRIMOIRE_CATALOG.length}`
      : `図鑑 ${count}/${GRIMOIRE_CATALOG.length}`;
  }

  function initGrimoireAndI18nUI() {
    attachToolbarIcons();

    if (!document.getElementById("atelierTopTools")) {
      const bar = document.createElement("div");
      bar.id = "atelierTopTools";
      bar.className = "atelier-top-tools";
      bar.innerHTML = `
        <button id="atelierGrimoireBtn" class="atelier-tool-btn ui-has-icon" type="button">
          <img class="ui-btn-icon" src="assets/icon_grimoire.webp" alt="">
          <span id="atelierGrimoireLabel"></span>
        </button>
        <button id="atelierLangBtn" class="atelier-tool-btn ui-has-icon" type="button">
          <img class="ui-btn-icon" src="assets/icon_lang.webp" alt="">
          <span id="atelierLangLabel"></span>
        </button>
      `;
      document.body.appendChild(bar);

      const backdrop = document.createElement("div");
      backdrop.id = "grimoireBackdrop";
      backdrop.className = "grimoire-backdrop";
      backdrop.innerHTML = `
        <div class="grimoire-modal" role="dialog" aria-modal="true">
          <img class="grimoire-bookmark-deco" src="assets/grimoire_bookmark.webp" alt="">
          <div class="grimoire-header">
            <h2 id="grimoireModalTitle"></h2>
          </div>
          <button id="grimoireCloseBtn" class="grimoire-close-seal" type="button" aria-label="閉じる">
            <img src="assets/grimoire_close.webp" alt="">
          </button>
          <div id="grimoireModalBody" class="grimoire-body"></div>
          <img id="grimoireCompleteCrest" class="grimoire-complete-crest" src="assets/grimoire_complete.webp" alt="">
        </div>
      `;
      document.body.appendChild(backdrop);

      document.getElementById("atelierGrimoireBtn").addEventListener("click", () => {
        renderGrimoireModal();
        backdrop.classList.add("open");
      });
      document.getElementById("grimoireCloseBtn").addEventListener("click", () => {
        stopGrimoireLivePlayback();
        backdrop.classList.remove("open");
      });
      const modalEl = backdrop.querySelector(".grimoire-modal");
      if (modalEl) {
        modalEl.addEventListener("click", (e) => e.stopPropagation());
      }
      backdrop.addEventListener("click", (e) => {
        if (e.target !== backdrop) return;
        if (e.composedPath && e.composedPath().some(el => el && el.classList && el.classList.contains("grimoire-modal"))) return;
        stopGrimoireLivePlayback();
        backdrop.classList.remove("open");
      });
      document.getElementById("atelierLangBtn").addEventListener("click", () => {
        currentLang = currentLang === "ja" ? "en" : "ja";
        try { localStorage.setItem(SIGIL_LANG_KEY, currentLang); } catch (_) {}
        function relocateUtilityControls() {
      let dock = document.getElementById("atelierCornerDock");
      if (!dock) {
        dock = document.createElement("div");
        dock.id = "atelierCornerDock";
        dock.className = "atelier-corner-dock";
        document.body.appendChild(dock);
      }

      // 術式規則ボタンを右下ドックへ移動
      const allBtns = Array.from(document.querySelectorAll("button"));
      const rulesBtn = allBtns.find(b => {
        const t = b.textContent.trim();
        return t === "術式規則" || t === "Rules";
      });
      if (rulesBtn && !dock.contains(rulesBtn)) {
        rulesBtn.classList.add("atelier-corner-item");
        dock.appendChild(rulesBtn);
      }

      // DBG（親ラッパーごと）を右下ドックへ移動
      const dbgBtn = allBtns.find(b => b.textContent.trim() === "DBG");
      if (dbgBtn) {
        const dbgWrap = dbgBtn.closest('[class*="dbg"], [id*="dbg"], [id*="Dbg"]') || dbgBtn;
        if (dbgWrap && dbgWrap !== document.body && !dock.contains(dbgWrap)) {
          dbgWrap.classList.add("atelier-corner-item");
          dock.appendChild(dbgWrap);
        }
      }
    }
    relocateUtilityControls();

    function syncTopToolsOffset() {
      const topBar = document.querySelector("header, .topbar, .top-bar, .hud-top, .header");
      const bottom = topBar ? Math.ceil(topBar.getBoundingClientRect().bottom) : 48;
      document.documentElement.style.setProperty("--atelier-header-bottom", `${bottom + 8}px`);
    }
    syncTopToolsOffset();
    window.addEventListener("resize", syncTopToolsOffset);

    function syncCanvasResolutionObserver() {
      const triggerResize = () => window.dispatchEvent(new Event("resize"));
      requestAnimationFrame(triggerResize);
      setTimeout(triggerResize, 120);

      const cvs = document.querySelector("canvas");
      if (cvs && typeof ResizeObserver !== "undefined" && !window._sigilCanvasRO) {
        let lastW = 0, lastH = 0;
        window._sigilCanvasRO = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const rw = Math.round(entry.contentRect.width);
            const rh = Math.round(entry.contentRect.height);
            if (rw > 0 && rh > 0 && (rw !== lastW || rh !== lastH)) {
              lastW = rw; lastH = rh;
              triggerResize();
            }
          }
        });
        window._sigilCanvasRO.observe(cvs);
      }
    }
    syncCanvasResolutionObserver();
    enforceSharpCanvasRendering();
    window.addEventListener("resize", enforceSharpCanvasRendering);

    applyStaticUITranslation();
        updateTopToolsUI();
        if (backdrop.classList.contains("open")) renderGrimoireModal();
      });
    }

    // 描画後に動的に増える認識ラベル（? 曲がり/閉じ不足 等）も英語モード時に自動翻訳
    if (!window._sigilI18nObserver) {
      window._sigilI18nObserver = new MutationObserver((mutations) => {
        if (currentLang !== "en" || isTranslatingDOM) return;
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1 && !node.closest("#grimoireBackdrop") && !node.closest("#atelierTopTools")) {
              applyStaticUITranslation(node);
            }
          }
        }
      });
      window._sigilI18nObserver.observe(document.body, { childList: true, subtree: true });
    }

    function relocateUtilityControls() {
      let dock = document.getElementById("atelierCornerDock");
      if (!dock) {
        dock = document.createElement("div");
        dock.id = "atelierCornerDock";
        dock.className = "atelier-corner-dock";
        document.body.appendChild(dock);
      }

      // 術式規則ボタンを右下ドックへ移動
      const allBtns = Array.from(document.querySelectorAll("button"));
      const rulesBtn = allBtns.find(b => {
        const t = b.textContent.trim();
        return t === "術式規則" || t === "Rules";
      });
      if (rulesBtn && !dock.contains(rulesBtn)) {
        rulesBtn.classList.add("atelier-corner-item");
        dock.appendChild(rulesBtn);
      }

      // DBG（親ラッパーごと）を右下ドックへ移動
      const dbgBtn = allBtns.find(b => b.textContent.trim() === "DBG");
      if (dbgBtn) {
        const dbgWrap = dbgBtn.closest('[class*="dbg"], [id*="dbg"], [id*="Dbg"]') || dbgBtn;
        if (dbgWrap && dbgWrap !== document.body && !dock.contains(dbgWrap)) {
          dbgWrap.classList.add("atelier-corner-item");
          dock.appendChild(dbgWrap);
        }
      }
    }
    relocateUtilityControls();

    function syncTopToolsOffset() {
      const topBar = document.querySelector("header, .topbar, .top-bar, .hud-top, .header");
      const bottom = topBar ? Math.ceil(topBar.getBoundingClientRect().bottom) : 48;
      document.documentElement.style.setProperty("--atelier-header-bottom", `${bottom + 8}px`);
    }
    syncTopToolsOffset();
    window.addEventListener("resize", syncTopToolsOffset);

    function syncCanvasResolutionObserver() {
      const triggerResize = () => window.dispatchEvent(new Event("resize"));
      requestAnimationFrame(triggerResize);
      setTimeout(triggerResize, 120);

      const cvs = document.querySelector("canvas");
      if (cvs && typeof ResizeObserver !== "undefined" && !window._sigilCanvasRO) {
        let lastW = 0, lastH = 0;
        window._sigilCanvasRO = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const rw = Math.round(entry.contentRect.width);
            const rh = Math.round(entry.contentRect.height);
            if (rw > 0 && rh > 0 && (rw !== lastW || rh !== lastH)) {
              lastW = rw; lastH = rh;
              triggerResize();
            }
          }
        });
        window._sigilCanvasRO.observe(cvs);
      }
    }
    syncCanvasResolutionObserver();
    enforceSharpCanvasRendering();
    window.addEventListener("resize", enforceSharpCanvasRendering);

    applyStaticUITranslation();
    updateTopToolsUI();
  }

  initGrimoireAndI18nUI();
})();

/* === COMBO_12_OBSERVER_START === */
;(() => {
  const COMBO_BY_SLOT_INDEX = {
    4:  "assets/stamp_combo_fire_wind.webp",
    5:  "assets/stamp_combo_fire_light.webp",
    6:  "assets/stamp_combo_water_wind.webp",
    7:  "assets/stamp_combo_water_light.webp",
    8:  "assets/stamp_combo_fire_wind_fire.webp",
    9:  "assets/stamp_combo_fire_wind_wind.webp",
    10: "assets/stamp_combo_fire_light_fire.webp",
    11: "assets/stamp_combo_fire_light_light.webp",
    12: "assets/stamp_combo_water_wind_water.webp",
    13: "assets/stamp_combo_water_wind_wind.webp",
    14: "assets/stamp_combo_water_light_water.webp",
    15: "assets/stamp_combo_water_light_light.webp",
  };

  let applying = false;

  function replaceSingleImg(container, src) {
    if (!container) return;
    const imgs = container.querySelectorAll("img");
    if (!imgs.length) return;
    if (imgs[0].getAttribute("src") !== src) {
      imgs[0].setAttribute("src", src);
    }
    for (let i = 1; i < imgs.length; i++) {
      imgs[i].remove();
    }
  }

  function applyCombo12Icons() {
    if (applying) return;
    applying = true;
    try {
      const slots = document.querySelectorAll(".grimoire-slot");
      if (!slots.length) return;

      let selectedComboSrc = null;

      slots.forEach((slotEl, idx) => {
        const src = COMBO_BY_SLOT_INDEX[idx];
        if (!src) return;

        const mainImg = slotEl.querySelector(".grimoire-slot-stamp");
        if (mainImg && mainImg.getAttribute("src") !== src) {
          mainImg.setAttribute("src", src);
        }

        slotEl.querySelectorAll(".grimoire-slot-stamp-sub").forEach((el) => el.remove());

        if (slotEl.classList.contains("selected") && mainImg) {
          selectedComboSrc = src;
        }
      });

      if (selectedComboSrc) {
        replaceSingleImg(document.querySelector(".grimoire-detail-mini-stamps"), selectedComboSrc);
        replaceSingleImg(document.querySelector(".grimoire-detail-stamps"), selectedComboSrc);
      }
    } finally {
      applying = false;
    }
  }

  function startComboObserver() {
    applyCombo12Icons();
    const observer = new MutationObserver(() => {
      applyCombo12Icons();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startComboObserver);
  } else {
    startComboObserver();
  }
})();
/* === COMBO_12_OBSERVER_END === */

/* === CRITIQUE_SCREENSHOT_SHARE_START === */
(function initCritiqueShare() {
  const setup = () => {
    const oldBtn = document.getElementById("btnShare");
    if (!oldBtn) return;

    const btn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(btn, oldBtn);

    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const modal = document.getElementById("critiqueModal");
      if (!modal || modal.hidden) return;

      const target =
        modal.querySelector(".critique-card, .critique-sheet, .modal-card") || modal;

      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = "画像生成中...";

      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

      // 画像(Blob)を生成する処理
      const createBlobPromise = (async () => {
        const origCanvases = Array.from(target.querySelectorAll("canvas")).map((c) => ({
          w: c.width || c.clientWidth || 1,
          h: c.height || c.clientHeight || 1,
        }));

        const canvas = await html2canvas(target, {
          backgroundColor: null,
          scale: 2,
          useCORS: true,
          logging: false,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc) => {
            const clonedModal = clonedDoc.getElementById("critiqueModal");
            if (!clonedModal) return;
            const clonedTarget =
              clonedModal.querySelector(".critique-card, .critique-sheet, .modal-card") || clonedModal;

            clonedTarget.style.setProperty("max-height", "none", "important");
            clonedTarget.style.setProperty("height", "auto", "important");
            clonedTarget.style.setProperty("overflow", "visible", "important");

            const actions = clonedTarget.querySelector(".critique-actions, .modal-actions") ||
                            clonedDoc.getElementById("btnShare")?.parentElement;
            if (actions) actions.style.setProperty("display", "none", "important");

            const clonedCanvases = Array.from(clonedTarget.querySelectorAll("canvas"));
            const boxMaxW = Math.max(200, (clonedTarget.clientWidth || 340) - 48);
            const boxMaxH = 200;
            clonedCanvases.forEach((c, i) => {
              const info = origCanvases[i];
              if (!info || !info.w || !info.h) return;
              const ratio = info.w / info.h;
              let w = boxMaxW;
              let h = w / ratio;
              if (h > boxMaxH) {
                h = boxMaxH;
                w = h * ratio;
              }
              c.style.setProperty("width", `${Math.round(w)}px`, "important");
              c.style.setProperty("height", `${Math.round(h)}px`, "important");
              c.style.setProperty("max-width", "none", "important");
              c.style.setProperty("max-height", "none", "important");
              c.style.setProperty("margin", "0 auto", "important");
              c.style.setProperty("display", "block", "important");
            });

            clonedTarget.querySelectorAll("img").forEach((img) => {
              if (!img.naturalWidth || !img.naturalHeight) return;
              const rect = img.getBoundingClientRect();
              const ratio = img.naturalWidth / img.naturalHeight;
              const maxW = rect.width || img.naturalWidth;
              const maxH = rect.height || img.naturalHeight;
              let w = maxW;
              let h = w / ratio;
              if (h > maxH) {
                h = maxH;
                w = h * ratio;
              }
              img.style.setProperty("width", `${Math.round(w)}px`, "important");
              img.style.setProperty("height", `${Math.round(h)}px`, "important");
            });
          },
        });

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("PNGの生成に失敗しました");
        return blob;
      })();

      try {
        const titleEl = document.getElementById("critiqueTitle");
        const titleText = titleEl ? titleEl.textContent.trim() : "魔法陣評価";
        const shareText = `【魔陣アトリエ】${titleText}\n#魔陣アトリエ #SigilAtelier\nhttps://sigil-atelier.pages.dev`;

        // PC：クリック直後のタイミングで Promise を ClipboardItem に渡して確実にコピー
        let copied = false;
        let copyPromise = null;
        if (!isMobile && navigator.clipboard && window.ClipboardItem) {
          copyPromise = navigator.clipboard
            .write([new ClipboardItem({ "image/png": createBlobPromise })])
            .then(() => { copied = true; })
            .catch(() => { copied = false; });
        }

        const blob = await createBlobPromise;
        if (copyPromise) await copyPromise;

        // スマホのみ：OS標準の共有シートで画像＋テキストを直接Xへ渡す
        if (isMobile) {
          const file = new File([blob], "sigil_atelier_result.png", { type: "image/png" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], text: shareText });
            return;
          }
        }

        // PC（および共有API非対応端末）：フォールバックでダウンロードも実行
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "sigil_atelier_result.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);

        const tweetUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
        window.open(tweetUrl, "_blank", "noopener,noreferrer");

        if (copied) {
          alert("評価シートの画像をクリップボードにコピーしました！（保存も完了）\n開いたXの投稿画面で「Ctrl + V」を押すと画像が貼り付きます。");
        } else {
          alert("評価シートの画像をダウンロードフォルダに保存しました！\n開いたXの投稿画面に画像をドラッグ＆ドロップ（または選択）して投稿してください。");
        }
      } catch (err) {
        if (err && err.name !== "AbortError") {
          console.error(err);
          alert("画像の生成に失敗しました。もう一度お試しください。");
        }
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setup);
  } else {
    setup();
  }
})();
/* === CRITIQUE_SCREENSHOT_SHARE_END === */