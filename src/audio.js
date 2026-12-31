// Audio: plays the BGM / SFX files found from the manifest through WebAudio (BGM looped seamlessly at
// assets/audio/loops.json points), else a chiptune stand-in so every hook point is audible.
const PENTA = [0, 2, 4, 7, 9];
const THEMES = {
  'bgm-strategy': { root: 57, tempo: 0.28, wave: 'triangle', pattern: [0, 2, 4, 2, 3, 4, 2, 1, 0, 1, 2, 4, 3, 2, 1, 0] },
  'bgm-battle': { root: 52, tempo: 0.17, wave: 'square', pattern: [0, 0, 2, 3, 4, 3, 2, 0, 1, 1, 3, 4, 5, 4, 3, 1] },
  'bgm-skirmish': { root: 50, tempo: 0.12, wave: 'sawtooth', pattern: [0, 3, 0, 4, 0, 3, 5, 4] },
};

// Music sets the player can pick, told apart by folder; missing tracks fall back to the original.
const SETS = [['remix', 'Remix', /\/audio\/remix\//], ['original', '原版', /\/audio\/original\//], ['san6', '三国志6', /\/audio\/san6\//]];
const SAN6_SCENE_TRACKS = {
  map: {
    洛阳: 7, 建业: 8, 荆州: 8, 江陵: 23, 成都: 9,
    长沙: 32, 襄阳: 32, 江夏: 46, 吕宋: 33, 夷州: 34,
    滇池: 35, 永昌: 35, 建宁: 35, 云南: 35,
    北平: 36, 幽州: 36,     长安: 37, 冀州: 58, 邺: 58, 银月城: 62, 幽暗城: 65, 暴风城: 68,
    狗奴: 27, 邪马台: 27, 筑紫: 57, 投马: 14, 伊都: 14,
    乐浪: 30, 带方: 30, 辽东: 30, 丸都山: 56, 沃沮: 56, 国内城: 56, 国内: 56, 襄平: 30,
    凉州: 31, 武都: 31, 西凉: 31, 天水: 31, 西安阳: 31,
    单于庭: 39, 乌丸山: 54, 河湟: 40,
    仇池: 41, 许昌: 42, 山越墟: 43, 山越虚: 43, 那霸: 44,
  },
  battle: {
    长安: 59, 银月城: 60, 幽暗城: 61, 暴风城: 69,
    狗奴: 28, 邪马台: 28, 筑紫: 28, 投马: 55, 伊都: 55,
    乐浪: 38, 带方: 38, 丸都山: 22, 沃沮: 22, 国内城: 22, 国内: 22,
    山越墟: 45, 山越虚: 45, 滇池: 47, 仇池: 48, 河湟: 49, 夷州: 50, 乌丸山: 51, 单于庭: 52, 那霸: 53,
  },
  wallSiege: { 银月城: 64, 幽暗城: 67, 暴风城: 70 },
  skirmish: { 狗奴: 29, 邪马台: 29, 筑紫: 29, 银月城: 63, 幽暗城: 66, 暴风城: 71 },
  duel: { 狗奴: 29, 邪马台: 29, 筑紫: 29, 投马: 29, 伊都: 29, 银月城: 63, 幽暗城: 66 },
};
export function san6SceneTrack(scene, city) { return SAN6_SCENE_TRACKS[scene]?.[city] ?? null; }
export function citySceneTrack(city, scene) {
  return san6SceneTrack(scene, city.name) ?? city.bgm ?? null;
}
const LOOPS_WAIT = 2000;  // ms a decoded track waits for loops.json before playing without it
// A slider's 0–1 as gain: squared, so its travel is heard evenly (loudness goes about with the log of the gain;
// a linear slider changes little over most of its range and drops away at the bottom).
const level = (v) => v * v;
// Hits and steps come again and again: each plays a shade higher or lower and louder or softer (±3%, ±1.5 dB)
// so a run of them does not sound like one sample on repeat.
const VARIED = new Set(['sfx-clash', 'sfx-step', 'sfx-duel-ride', 'sfx-duel-swing', 'sfx-volley-land']);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };

export class Audio {
  constructor(files, music = {}) {
    this.files = files; this.music = music; this.ctx = null; this.bgm = null; this.bgmKey = null; this.bgmTrack = null; this.bgmSet = null; this.bgmCityTrack = null; this.cityBgmTrack = null; this.ambient = null; this.ambientKey = null; this.muted = store('hd2d-muted') === '1'; this.cache = {}; this.bufs = new Map();
    this.sets = SETS.filter(([, , re]) => (music['bgm-strategy'] || []).some((u) => re.test(u))).map(([id, label]) => ({ id, label }));
    this.set = this.sets.find((t) => t.id === store('hd2d-music'))?.id ?? this.sets[0]?.id;
    this.volume = Math.min(1, Math.max(0, Number(store('hd2d-music-volume') ?? 1)));
    this.sfxVolume = Math.min(1, Math.max(0, Number(store('hd2d-sfx-volume') ?? 1)));
    const ambientVolume = Number(store('hd2d-ambient-volume') ?? 0.5);
    this.ambientVolume = Number.isFinite(ambientVolume) ? Math.min(1, Math.max(0, ambientVolume)) : 1;
    // Loop points per file from tools/bgm_loops.py: the songs fade out and the NSF renders stop mid-phrase.
    // Never let this metadata hold the music back: a track that is ready before it plays whole-file looped.
    this.loopData = null;
    this.loops = fetch('assets/audio/loops.json').then((r) => r.json()).catch(() => ({})).then((d) => (this.loopData = d));
  }

  // The context is made as soon as music is asked for: it runs at once where autoplay is allowed (desktop),
  // else it waits suspended (and the music with it) until the first gesture calls unlock.
  ensureCtx() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -4;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;
    this.limiter.connect(this.ctx.destination);
    this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.5; this.master.connect(this.limiter);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0.9 * level(this.volume); this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = level(this.sfxVolume); this.sfxGain.connect(this.master); // every sound effect, under its own slider
    this.ambientGain = this.ctx.createGain(); this.ambientGain.gain.value = level(this.ambientVolume); this.ambientGain.connect(this.master);
  }

  // Start the context again when it is not running, whatever the browser calls why: 'suspended' (autoplay, the page hidden),
  // or iOS Safari's 'interrupted', where a page back from the background stays until it is resumed from a touch; a check for
  // 'suspended' alone left it silent until the game was restarted (我还在线@bilibili, 2026-11-16).
  wake() { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {}); }

  unlock() {
    this.ensureCtx();
    this.wake();
    if (this.bgmKey && !this.bgm) {
      const k = this.bgmKey, track = this.bgmTrack, musicSet = this.bgmSet, cityBgmTrack = this.bgmCityTrack;
      this.bgmKey = null; this.playBgm(k, track, { musicSet, cityBgmTrack });
    }
  }

  // 声音 开／关 is the player's and outlives a reload (读取记录 reloads the page), as the volume and the music set do. keep: false
  // (?mute, for tools and tests) silences this page only.
  setMuted(m, { keep = true } = {}) { this.muted = m; if (keep) store('hd2d-muted', m ? '1' : '0'); if (this.master) this.master.gain.value = m ? 0 : 0.5; }
  setVolume(v) { this.volume = v; store('hd2d-music-volume', String(v)); if (this.musicGain) this.musicGain.gain.setTargetAtTime(0.9 * level(v), this.ctx.currentTime, 0.03); }
  setSfxVolume(v) { this.sfxVolume = v; store('hd2d-sfx-volume', String(v)); if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(level(v), this.ctx.currentTime, 0.03); }
  setAmbientVolume(v) {
    this.ambientVolume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : this.ambientVolume));
    store('hd2d-ambient-volume', String(this.ambientVolume));
    if (this.ambientGain) this.ambientGain.gain.setTargetAtTime(level(this.ambientVolume), this.ctx.currentTime, 0.03);
    if (this.ambientVolume === 0) this.stopAmbient();
  }
  setCityBgmTrack(track) {
    if (track != null && (!Number.isInteger(track) || track < 1 || track > 99)) throw new RangeError(`invalid city BGM track: ${track}`);
    this.cityBgmTrack = track ?? null;
  }
  setMusicSet(id) {
    this.set = id; store('hd2d-music', id);
    if (this.bgmKey) {
      const k = this.bgmKey, track = this.bgmTrack, cityBgmTrack = this.bgmCityTrack;
      this.stopBgm(); this.playBgm(k, track, { cityBgmTrack });
    } // versions differ in form: start over
  }

  url(key, san6Track = null, musicSet = this.set, cityBgmTrack = this.cityBgmTrack) {
    if (cityBgmTrack != null) return `assets/audio/san6/${String(cityBgmTrack).padStart(2, '0')}.mp3`;
    if (musicSet === 'san6' && san6Track != null) return `assets/audio/san6/${String(san6Track).padStart(2, '0')}.mp3`;
    const re = SETS.find(([id]) => id === musicSet)?.[2];
    const tracks = this.music[key] || [];
    const original = SETS.find(([id]) => id === 'original')[2];
    return (re && tracks.find((u) => re.test(u))) || tracks.find((u) => original.test(u)) || this.files[key];
  }

  playBgm(key, san6Track = null, { fadeOut = 0.25, musicSet = this.set, cityBgmTrack = this.cityBgmTrack } = {}) {
    const url = this.url(key, san6Track, musicSet, cityBgmTrack);
    if (this.bgmKey === key && this.bgm && this.bgm.url === url) {
      this.bgmTrack = san6Track; this.bgmSet = musicSet; this.bgmCityTrack = cityBgmTrack; return;
    }
    this.stopCue(); this.stopBgm(fadeOut);
    this.bgmKey = key; this.bgmTrack = san6Track; this.bgmSet = musicSet; this.bgmCityTrack = cityBgmTrack;
    if (url) {
      this.ensureCtx();
      this.wake();
      const bgm = this.bgm = { key, url };
      // The chosen version first, then any other that exists. If none loads, the slot is left empty with the
      // key kept, so the next gesture (unlock) or the next playBgm of this key tries again.
      const tries = [url, ...(this.music[key] || []).filter((u) => u !== url)];
      const load = (n) => this.loopBuffer(tries[n]).catch((e) => {
        console.warn(`BGM ${tries[n]}: ${e?.message || e}`);
        if (this.bgm === bgm && n + 1 < tries.length) return load(n + 1);
        throw e;
      });
      load(0).then((buf) => {
        if (this.bgm !== bgm) return;
        bgm.buf = buf;
        this.startBgm(bgm, 0);
      }).catch(() => { if (this.bgm === bgm) this.bgm = null; });
      return;
    }
    const th = THEMES[key]; if (!th || !this.ctx) return;
    let i = 0;
    const tick = () => {
      const deg = th.pattern[i % th.pattern.length]; i++;
      const midi = th.root + 12 * Math.floor(deg / 5) + PENTA[deg % 5];
      this.tone(midi, th.tempo * 0.9, th.wave, 0.07);
      if (i % 4 === 1) this.tone(th.root - 12, th.tempo * 3.5, 'triangle', 0.09);
    };
    this.bgm = { timer: setInterval(tick, th.tempo * 1000) };
  }

  // Intro, body and the blend that closes the loop, laid out once so the source loops sample-exact:
  // x[0:B] then x[B:B+X] fading out over x[A:A+X] fading in ('head' loops keep the opening at full level),
  // looping [A+X, B+X]. Files without loop points loop whole, as before. A few decoded tracks are kept.
  async loopBuffer(url) {
    if (this.bufs.has(url)) { const b = this.bufs.get(url); this.bufs.delete(url); this.bufs.set(url, b); return b; }
    const data = await fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); });
    const loops = this.loopData ?? (await Promise.race([this.loops, new Promise((r) => setTimeout(r, LOOPS_WAIT))])) ?? null;
    const x = await this.ctx.decodeAudioData(data), sr = x.sampleRate, L = loops?.[url];
    let out = { buf: x, start: 0, end: x.duration };
    if (L) {
      const A = Math.round(L.start * sr), B = Math.round(L.end * sr), X = Math.round(L.xfade * sr);
      if (B + X <= x.length && A + X <= B) {
        const y = this.ctx.createBuffer(x.numberOfChannels, B + X, sr);
        for (let c = 0; c < x.numberOfChannels; c++) {
          const src = x.getChannelData(c), dst = y.getChannelData(c);
          dst.set(src.subarray(0, B));
          for (let i = 0; i < X; i++) { const t = (i / X) * Math.PI / 2; dst[B + i] = src[B + i] * Math.cos(t) + src[A + i] * (L.head ? 1 : Math.sin(t)); }
        }
        out = { buf: y, start: (A + X) / sr, end: (B + X) / sr };
      }
    }
    if (loops) this.bufs.set(url, out);  // built without loop points: not kept, so a later play picks them up
    while (this.bufs.size > 3) this.bufs.delete(this.bufs.keys().next().value);
    return out;
  }

  startBgm(bgm, at) {
    const { buf, start, end } = bgm.buf, src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = buf; src.loop = true; src.loopStart = start; src.loopEnd = end;
    src.connect(gain).connect(this.musicGain); src.start(0, Math.min(at, end - 0.01));
    Object.assign(bgm, { src, gain, t0: this.ctx.currentTime, offset: at });
  }

  // Seconds into the track (folded into the loop), or null while it is not sounding yet.
  bgmTime() {
    const b = this.bgm; if (!b?.src) return null;
    const p = b.offset + this.ctx.currentTime - b.t0, { start, end } = b.buf;
    return p < end ? p : start + ((p - start) % (end - start));
  }
  bgmPlaying() { return this.ctx?.state === 'running' && this.bgmTime() != null; }
  // What the music is doing now: 'blocked' (no running context yet: autoplay refused until a gesture),
  // 'loading' (fetching or decoding), 'playing', or 'none' (no file, or every candidate failed to load).
  bgmState() {
    if (this.ctx?.state !== 'running') return 'blocked';
    const b = this.bgm;
    if (!b) return 'none';
    return b.timer || b.src ? 'playing' : 'loading';
  }

  stopBgm(fadeOut = 0.25) {
    const b = this.bgm;
    if (b?.timer) clearInterval(b.timer);
    if (b?.src) {
      // A short fade, so a scene change never clicks or cuts a chord mid-note.
      const t = this.ctx.currentTime;
      if (fadeOut > 0) { b.gain.gain.setValueAtTime(1, t); b.gain.gain.linearRampToValueAtTime(0, t + fadeOut); b.src.stop(t + fadeOut + 0.01); }
      else b.src.stop(t);
    }
    this.bgm = null; this.bgmKey = null; this.bgmSet = null; this.bgmCityTrack = null;
  }

  playAmbient(key) {
    if (!key || this.ambientVolume === 0) { this.stopAmbient(); return; }
    if (this.ambientKey === key && this.ambient) return;
    const url = this.files[key];
    if (!url) { this.stopAmbient(); return; }
    this.stopAmbient();
    this.ensureCtx();
    this.wake();
    const ambient = this.ambient = { key };
    this.ambientKey = key;
    this.preload(key).then((buf) => {
      if (this.ambient !== ambient || this.ambientVolume === 0 || !buf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true; src.connect(this.ambientGain); src.start();
      ambient.src = src;
    }).catch((error) => {
      if (this.ambient !== ambient) return;
      console.warn(`Ambient sound ${key}: ${error?.message || error}`);
      this.ambient = null; this.ambientKey = null;
    });
  }
  stopAmbient() {
    const ambient = this.ambient;
    this.ambient = null; this.ambientKey = null;
    if (ambient?.src) { ambient.src.onended = null; try { ambient.src.stop(); } catch {} }
  }

  // A command's or an event's phrase (the original's $04D6 cues and the 计略 phrases, research/music-cues-evidence.md
  // §5): the theme stops, the phrase plays once, then the theme starts again from its first bar, as the original
  // starts its streams over after every cue rather than resuming (playtest of 2026-10-30, T13). The phrase is the
  // music set's own, else another set's. Returns false when there is no phrase; wait:true resolves when it ends.
  cue(key, { resume = true, wait = false } = {}) {
    const url = this.url(key, null, this.set, null) || this.music[key]?.[0];
    if (!url) return wait ? Promise.resolve(false) : false;
    this.ensureCtx();
    const previousCue = this.cueing;
    const theme = resume ? previousCue?.theme ?? this.bgmKey : null;
    const san6Track = previousCue?.san6Track ?? this.bgmTrack;
    const musicSet = previousCue?.musicSet ?? this.bgmSet ?? this.set;
    const cityBgmTrack = previousCue?.cityBgmTrack ?? this.bgmCityTrack ?? this.cityBgmTrack;
    let resolveDone;
    const done = wait ? new Promise((resolve) => { resolveDone = resolve; }) : null;
    this.stopCue(); this.stopBgm();
    const cue = this.cueing = { theme, san6Track, musicSet, cityBgmTrack, resolveDone };
    (this.cache[url] ||= fetch(url).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b))).then((buf) => {
      if (this.cueing !== cue) return;
      const s = cue.src = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.musicGain);
      s.onended = () => this.cueEnded(cue); s.start();
    }).catch(() => this.cueEnded(cue, false));
    return done ?? true;
  }
  cueEnded(cue, played = true) {
    if (this.cueing !== cue) return;
    this.cueing = null;
    if (cue.theme && !this.bgmKey) this.playBgm(cue.theme, cue.san6Track, { musicSet: cue.musicSet, cityBgmTrack: cue.cityBgmTrack });
    cue.resolveDone?.(played);
  }
  stopCue() {
    const c = this.cueing; this.cueing = null;
    if (c?.src) { c.src.onended = null; try { c.src.stop(); } catch {} }
    c?.resolveDone?.(false);
  }

  sfx(key) {
    if (!this.ctx) return;
    const url = this.files[key];
    if (url) {
      this.preload(key).then((b) => {
        const s = this.ctx.createBufferSource(); s.buffer = b;
        if (!VARIED.has(key)) { s.connect(this.sfxGain); s.start(); return; }
        const gv = this.ctx.createGain(); gv.gain.value = 10 ** ((Math.random() * 3 - 1.5) / 20); s.playbackRate.value = 0.97 + Math.random() * 0.06;
        s.connect(gv).connect(this.sfxGain); s.start();
      }).catch(() => {});
      return;
    }
    // sfx-select is the original's sound 90, which the ROM plays only for the 白兵 archers' volley (and, as sfx-arrow, the
    // title arrow): menu and map clicks are silent, as in the original (feedback F05, 2026-11-02: the 呲呲 on every click).
    const S = {
      'sfx-select': () => this.tone(84, 0.06, 'square', 0.08),
      'sfx-step': () => this.noise(0.05, 900, 0.12),
      'sfx-clash': () => { this.noise(0.25, 2500, 0.3); this.tone(40, 0.2, 'sawtooth', 0.1); },
      'sfx-horn': () => { this.tone(50, 0.6, 'sawtooth', 0.08); this.tone(57, 0.6, 'sawtooth', 0.05); },
      'sfx-victory': () => [0, 4, 7, 12].forEach((d, i) => setTimeout(() => this.tone(72 + d, 0.3, 'square', 0.08), i * 140)),
      'sfx-cancel': () => this.tone(60, 0.08, 'square', 0.06),
      // 升级 with no phrase file: a rising major arpeggio that rings out on the octave.
      'sfx-levelup': () => [[69, 0], [73, 110], [76, 220], [81, 330], [85, 520]].forEach(([m, t]) => setTimeout(() => this.tone(m, m === 85 ? 0.9 : 0.22, 'triangle', 0.09), t)),
      'sfx-income': () => [[67, 0], [72, 160], [76, 320], [79, 480], [84, 700]].forEach(([m, t]) => setTimeout(() => this.tone(m, m === 84 ? 0.7 : 0.18, 'triangle', 0.09), t)),
      // The title arrow: a falling whoosh like the original's slot 30, then the thud of the head in stone.
      'sfx-arrow': () => { this.sweep(2600, 420, 0.45, 'square', 0.05); this.noise(0.4, 3000, 0.06); },
      'sfx-arrow-hit': () => { this.sweep(140, 42, 0.3, 'sine', 0.45); this.noise(0.09, 1800, 0.35); },
      // 白兵 and 单挑 sounds with no original file (a build without it, --generated-music): rough stand-ins for the original's
      // 93 (arrows land), 96 (a gallop's hoofbeat), 97 (a swing), 98×3 (牵制's clash, the 秘技 chime), 104 (舍身's strike), 105 (攻击's slash).
      'sfx-volley-land': () => this.noise(0.06, 1300, 0.18),
      'sfx-duel-ride': () => { this.noise(0.04, 500, 0.16); setTimeout(() => this.noise(0.04, 420, 0.12), 90); },
      'sfx-duel-swing': () => { this.sweep(1800, 520, 0.18, 'square', 0.03); this.noise(0.14, 2600, 0.08); },
      'sfx-chime': () => { this.tone(88, 0.12, 'square', 0.05); this.tone(95, 0.1, 'square', 0.03); this.noise(0.08, 4000, 0.12); },
      'sfx-duel-desperate': () => { this.noise(0.35, 1800, 0.3); this.sweep(300, 60, 0.3, 'sawtooth', 0.1); },
      'sfx-duel-blow': () => { this.noise(0.22, 3000, 0.26); this.tone(45, 0.15, 'sawtooth', 0.08); },
    };
    S[key]?.();
  }

  // A decoded effect started at a time on the context's clock, for a sound a picture must land on (the boot splash's
  // chime, src/bootsplash.js); returns the source so a skip can stop it before it is heard.
  sfxAt(buf, when) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.sfxGain); s.start(Math.max(when, this.ctx.currentTime));
    return s;
  }

  // Decoded buffers so rapid repeats (clash, steps) overlap instead of restarting one element; also
  // fetched ahead of a cue that must land on time (the title arrow).
  preload(key) {
    const url = this.files[key];
    if (!this.ctx || !url) return Promise.resolve(null);
    return this.cache[key] ||= fetch(url).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b));
  }

  sweep(f0, f1, dur, wave, vol) {
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = wave; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxGain); o.start(t); o.stop(t + dur);
  }

  tone(midi, dur, wave, vol) {
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = wave; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxGain); o.start(t); o.stop(t + dur);
  }

  noise(dur, freq, vol) {
    const t = this.ctx.currentTime, n = this.ctx.sampleRate * dur, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.sfxGain); s.start(t);
  }
}