const fs = require('fs');
const path = require('path');
const vm = require('vm');

const lameSource = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'node_modules', 'lamejs', 'lame.all.js'), 'utf8');
const lameContext = { Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, Math };
vm.runInNewContext(lameSource, lameContext);
const lamejs = lameContext.lamejs;

const SAMPLE_RATE = 22050;
const MUSIC_SECONDS = 128;
const OUTPUT_DIR = path.join(__dirname, '..', 'frontend', 'public', 'audio');
const TAU = Math.PI * 2;

const NOTE = {
  C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.0, A2: 110.0, B2: 123.47,
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99,
};

const THEMES = {
  'main-theme': {
    chords: [['D2','A2','D3','F3'], ['B2','F3','A3','D4'], ['C3','G3','C4','E4'], ['A2','E3','A3','C4']],
    melody: ['A4','F4','D4','E4','A4','G4','E4','D4'], bell: true, piano: 0.72, wind: 0.12, drums: 0.05,
  },
  'world-map': {
    chords: [['C2','G2','C3','E3'], ['A2','E3','A3','C4'], ['F2','C3','F3','A3'], ['G2','D3','G3','B3']],
    melody: ['E4','G4','A4','G4','D5','C5','G4','E4'], flute: true, piano: 0.38, wind: 0.28, drums: 0.03,
  },
  'battle-theme': {
    chords: [['D2','A2','D3','F3'], ['F2','C3','F3','A3'], ['C2','G2','C3','E3'], ['A2','E3','A3','C4']],
    melody: ['D4','F4','A4','G4','F4','E4','D4','A3'], piano: 0.26, wind: 0.08, drums: 0.55, pulse: true,
  },
  'tower-theme': {
    chords: [['E2','B2','E3','G3'], ['C2','G2','C3','E3'], ['D2','A2','D3','F3'], ['B2','F3','B3','D4']],
    melody: ['B4','G4','E4','D4','G4','F4','D4','B3'], bell: true, piano: 0.28, wind: 0.22, drums: 0.08, echo: true,
  },
  'arena-theme': {
    chords: [['A2','E3','A3','C4'], ['F2','C3','F3','A3'], ['C2','G2','C3','E3'], ['G2','D3','G3','B3']],
    melody: ['A4','C5','E5','D5','C5','A4','G4','E4'], piano: 0.35, wind: 0.06, drums: 0.68, pulse: true,
  },
};

function hashNoise(i, seed) {
  let x = Math.sin((i + seed * 1013) * 12.9898) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function quantizedFrequency(freq, duration = MUSIC_SECONDS) {
  return Math.round(freq * duration) / duration;
}

function tone(freq, t, warmth = 0.22) {
  const f = quantizedFrequency(freq);
  return Math.sin(TAU * f * t) + warmth * Math.sin(TAU * f * 2 * t + 0.4) + warmth * 0.22 * Math.sin(TAU * f * 3 * t);
}

function smoothPulse(local, length, attack = 0.12, release = 0.8) {
  if (local < 0 || local >= length) return 0;
  const a = Math.min(1, local / attack);
  return a * Math.exp(-local / release) * Math.min(1, (length - local) / 0.08);
}

function renderTheme(config, seed) {
  const count = SAMPLE_RATE * MUSIC_SECONDS;
  const pcm = new Int16Array(count);
  const chordSeconds = 8;
  let windState = 0;

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const cycleT = t % 32;
    const chordPos = cycleT / chordSeconds;
    const chordIndex = Math.floor(chordPos) % config.chords.length;
    const nextChord = (chordIndex + 1) % config.chords.length;
    const localChord = cycleT % chordSeconds;
    const fade = localChord > 6.4 ? (localChord - 6.4) / 1.6 : 0;
    let sample = 0;

    const addChord = (notes, gain) => {
      for (let n = 0; n < notes.length; n += 1) {
        sample += tone(NOTE[notes[n]], t, 0.16) * gain * (n === 0 ? 1.12 : 0.72);
      }
    };
    addChord(config.chords[chordIndex], 0.036 * (1 - fade));
    if (fade > 0) addChord(config.chords[nextChord], 0.036 * fade);

    const phraseStep = 4;
    const noteIndex = Math.floor(t / phraseStep) % config.melody.length;
    const noteLocal = t % phraseStep;
    const melodyEnv = smoothPulse(noteLocal, phraseStep, config.flute ? 0.45 : 0.08, config.flute ? 2.4 : 1.15);
    const melodyFreq = NOTE[config.melody[noteIndex]];
    if (config.flute) {
      const vibrato = 1 + Math.sin(TAU * 4.7 * t) * 0.002;
      sample += tone(melodyFreq * vibrato, t, 0.07) * melodyEnv * 0.052;
    } else {
      sample += tone(melodyFreq, t, 0.3) * melodyEnv * 0.045 * (config.piano || 0.4);
    }

    if (config.bell) {
      const bellLocal = t % 16;
      const bellEnv = smoothPulse(bellLocal, 6, 0.01, 2.8);
      const bellFreq = NOTE[config.melody[(Math.floor(t / 16) * 2) % config.melody.length]] * 1.5;
      sample += (Math.sin(TAU * quantizedFrequency(bellFreq) * t) + 0.38 * Math.sin(TAU * quantizedFrequency(bellFreq * 2.41) * t)) * bellEnv * 0.035;
    }

    if (config.drums > 0) {
      const beat = t % 2;
      const kickEnv = smoothPulse(beat, 0.42, 0.008, 0.13);
      sample += Math.sin(TAU * (55 - Math.min(22, beat * 80)) * beat) * kickEnv * 0.085 * config.drums;
      if (config.pulse) {
        const pulseLocal = t % 1;
        sample += tone(NOTE.D2, t, 0.05) * smoothPulse(pulseLocal, 0.3, 0.02, 0.11) * 0.025 * config.drums;
      }
    }

    if (config.wind > 0) {
      windState = windState * 0.996 + hashNoise(i, seed) * 0.004;
      const windSwell = 0.45 + 0.55 * Math.sin(TAU * t / 16 + seed);
      sample += windState * windSwell * config.wind * 0.16;
    }

    const masterSwell = 0.88 + 0.12 * Math.sin(TAU * t / 32);
    sample = Math.tanh(sample * masterSwell * 1.65) * 0.72;
    pcm[i] = Math.max(-32767, Math.min(32767, Math.round(sample * 32767)));
  }
  return pcm;
}

function encodeMp3(pcm, kbps = 64) {
  const encoder = new lamejs.Mp3Encoder(1, SAMPLE_RATE, kbps);
  const chunks = [];
  const block = 1152;
  for (let i = 0; i < pcm.length; i += block) {
    const encoded = encoder.encodeBuffer(pcm.subarray(i, i + block));
    if (encoded.length) chunks.push(Buffer.from(encoded));
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(Buffer.from(tail));
  return Buffer.concat(chunks);
}

function renderSfx(kind) {
  const seconds = { 'ui-click': 0.16, reward: 0.9, 'chest-open': 1.25, claim: 1.15, error: 0.42, 'level-up': 1.35, 'battle-start': 1.1, victory: 1.8, defeat: 1.5 }[kind];
  const pcm = new Int16Array(Math.floor(SAMPLE_RATE * seconds));
  const notes = {
    'ui-click': [440, 660], reward: [392, 523, 659], 'chest-open': [196, 392, 587], claim: [330, 494, 659],
    error: [220, 185], 'level-up': [262, 392, 523, 784], 'battle-start': [110, 165, 220],
    victory: [262, 330, 392, 523], defeat: [294, 247, 196, 147],
  }[kind];
  for (let i = 0; i < pcm.length; i += 1) {
    const t = i / SAMPLE_RATE;
    let s = 0;
    notes.forEach((freq, index) => {
      const start = index * (seconds / (notes.length + 1)) * 0.65;
      const local = t - start;
      if (local >= 0) s += tone(freq, local, 0.18) * Math.exp(-local * (kind === 'defeat' ? 2.1 : 4.2)) * 0.12;
    });
    pcm[i] = Math.max(-32767, Math.min(32767, Math.round(Math.tanh(s * 1.8) * 32767)));
  }
  return pcm;
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
Object.entries(THEMES).forEach(([name, config], index) => {
  const file = path.join(OUTPUT_DIR, `${name}.mp3`);
  fs.writeFileSync(file, encodeMp3(renderTheme(config, index + 1), 64));
  console.log(`generated ${path.basename(file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
});

['ui-click', 'reward', 'chest-open', 'claim', 'error', 'level-up', 'battle-start', 'victory', 'defeat'].forEach((name) => {
  const file = path.join(OUTPUT_DIR, `${name}.mp3`);
  fs.writeFileSync(file, encodeMp3(renderSfx(name), 48));
  console.log(`generated ${path.basename(file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
});
