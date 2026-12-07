/*
 * 驚喜的背景音樂與音效：全部在電視上用 Web Audio 當場合成，不需要音樂檔、沒有版權問題。
 * 生日快樂歌用的是公有領域的旋律，其他都是原創短旋律。
 * 也支援 NAS data/music 裡自己的 MP3（mp3:<檔名>，由播放器給網址）。
 *
 * SurpriseSound.set(key, url)  換這一頁的音樂；同一首循環音樂跨頁不會重來
 * SurpriseSound.duck(true)     家人的錄音在播時把音樂調小
 * SurpriseSound.pause()/resume()/stop()
 */
(function () {
  const LOOPS = new Set(['birthday', 'musicbox', 'piano', 'upbeat']);
  const ONESHOT = new Set(['drumroll', 'applause', 'chime']);
  const VOL = 0.55; // 正常音量
  const DUCK = 0.12; // 錄音播放時

  let ctx = null;
  let master = null;
  let current = 'none';
  let seq = null; // 循環音樂的排程器
  let bgm = null; // 自己的 MP3
  let ducked = false;
  let noiseBuf = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = VOL;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // 音名 → MIDI：C4 = 60
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const m = (s) => {
    const r = /^([A-G])(#|b)?(-?\d)$/.exec(s);
    return 12 * (Number(r[3]) + 1) + NOTE[r[1]] + (r[2] === '#' ? 1 : r[2] === 'b' ? -1 : 0);
  };

  // ---------- 樂器 ----------

  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function tone(t, freq, { type = 'sine', peak = 0.3, attack = 0.005, decay = 1, partials = [], filter = 0, dest = master }) {
    const g = ctx.createGain();
    env(g, t, peak, attack, decay);
    let out = g;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      g.connect(f);
      out = f;
    }
    out.connect(dest);
    const end = t + attack + decay + 0.05;
    [[1, 1, type], ...partials].forEach(([mul, gain, ty]) => {
      const o = ctx.createOscillator();
      o.type = ty || 'sine';
      o.frequency.value = freq * mul;
      if (gain === 1) o.connect(g);
      else {
        const pg = ctx.createGain();
        pg.gain.value = gain;
        o.connect(pg);
        pg.connect(g);
      }
      o.start(t);
      o.stop(end);
    });
  }

  function noise(t, { dur = 0.1, peak = 0.3, decay = 0.1, type = 'highpass', freq = 6000, q = 0.7, dest = master }) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, 0.002, decay);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + decay + 0.05);
  }

  const INST = {
    box: (t, f, d) => tone(t, f, { peak: 0.22, decay: 1.4, partials: [[2, 0.25], [3.01, 0.08]] }),
    piano: (t, f, d) => tone(t, f, { type: 'triangle', peak: 0.22, decay: Math.max(0.8, d * 1.6), partials: [[2, 0.18], [4, 0.04]], filter: 2600 }),
    soft: (t, f, d) => tone(t, f, { type: 'triangle', peak: 0.12, decay: Math.max(0.6, d * 1.2), filter: 1200 }),
    pluck: (t, f, d) => tone(t, f, { type: 'square', peak: 0.08, decay: 0.28, filter: 1800 }),
    bass: (t, f, d) => tone(t, f, { type: 'triangle', peak: 0.3, decay: Math.min(0.6, d), filter: 600 }),
    kick: (t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(130, t);
      o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
      env(g, t, 0.5, 0.003, 0.3);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 0.4);
    },
    hat: (t) => noise(t, { dur: 0.02, peak: 0.06, decay: 0.05, freq: 8000 }),
  };

  // ---------- 曲子：[拍, 長度, 樂器, 音] ----------

  function song(bpm, beats, events) {
    return { spb: 60 / bpm, beats, events };
  }

  function melody(inst, notes, start = 0) {
    // notes: [['G4', 0.75], ...]，依序排下去；'-' 為休止
    const out = [];
    let b = start;
    for (const [n, len] of notes) {
      if (n !== '-') out.push([b, len, inst, m(n)]);
      b += len;
    }
    return out;
  }

  const SONGS = {
    // 生日快樂歌（公有領域旋律）＋簡單低音
    birthday: (() => {
      const mel = melody('box', [
        ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['C5', 1], ['B4', 2],
        ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['D5', 1], ['C5', 2],
        ['G4', 0.75], ['G4', 0.25], ['G5', 1], ['E5', 1], ['C5', 1], ['B4', 1], ['A4', 2],
        ['F5', 0.75], ['F5', 0.25], ['E5', 1], ['C5', 1], ['D5', 1], ['C5', 3],
      ], 2);
      const bass = [[2, 'C3'], [5, 'G2'], [8, 'G2'], [11, 'C3'], [14, 'C3'], [17, 'F2'], [20, 'C3'], [23, 'G2'], [26, 'C3']].map(([b, n]) => [b, 2.5, 'soft', m(n)]);
      return song(104, 30, [...mel, ...bass]);
    })(),
    // 原創：音樂盒小品
    musicbox: (() => {
      const mel = melody('box', [
        ['C6', 1], ['E6', 1], ['G6', 1], ['E6', 1], ['F6', 1], ['A6', 1], ['G6', 1], ['E6', 1],
        ['D6', 1], ['F6', 1], ['E6', 1], ['C6', 1], ['D6', 1], ['B5', 1], ['C6', 2],
      ]);
      const arp = [];
      const chords = [['C4', 'G4', 'E5'], ['F4', 'C5', 'A5'], ['G4', 'D5', 'B5'], ['C4', 'G4', 'E5']];
      chords.forEach((c, i) => [0, 1, 2, 3].forEach((k) => arp.push([i * 4 + k + 0.5, 0.5, 'soft', m(c[k % 3])])));
      return song(84, 16, [...mel, ...arp]);
    })(),
    // 原創：溫馨鋼琴分解和弦
    piano: (() => {
      const ev = [];
      const prog = [['C3', 'G3', 'C4', 'E4', 'E5'], ['A2', 'E3', 'A3', 'C4', 'C5'], ['F2', 'C3', 'F3', 'A3', 'A4'], ['G2', 'D3', 'G3', 'B3', 'B4']];
      prog.forEach((c, i) => {
        const b = i * 4;
        [0, 1, 2, 3, 2, 3, 2, 1].forEach((k, j) => ev.push([b + j * 0.5, 0.5, 'piano', m(c[k])]));
        ev.push([b, 4, 'piano', m(c[4])]);
      });
      return song(72, 16, ev);
    })(),
    // 原創：輕快節奏
    upbeat: (() => {
      const ev = [];
      const roots = ['C2', 'A1', 'F1', 'G1'];
      roots.forEach((r, i) => {
        const b = i * 4;
        [0, 1.5, 2, 3.5].forEach((o) => ev.push([b + o, 0.5, 'bass', m(r) + (o === 1.5 ? 7 : 0)]));
        [0, 2].forEach((o) => ev.push([b + o, 0, 'kick', 0]));
        for (let h = 0; h < 8; h++) ev.push([b + h * 0.5, 0, 'hat', 0]);
      });
      ev.push(...melody('pluck', [
        ['E5', 0.5], ['G5', 0.5], ['C6', 1], ['G5', 0.5], ['E5', 1.5],
        ['C5', 0.5], ['E5', 0.5], ['A5', 1], ['E5', 0.5], ['C5', 1.5],
        ['A4', 0.5], ['C5', 0.5], ['F5', 1], ['C5', 0.5], ['A4', 1.5],
        ['B4', 0.5], ['D5', 0.5], ['G5', 1], ['F5', 0.5], ['D5', 1.5],
      ]));
      return song(116, 16, ev);
    })(),
  };

  /** 循環播放：每 100ms 往前排 0.4 秒的音符 */
  function startLoop(key) {
    const s = SONGS[key];
    const loopLen = s.beats * s.spb;
    let base = ctx.currentTime + 0.1;
    let cursor = 0; // 已排到這一輪的第幾個音符
    const events = [...s.events].sort((a, b) => a[0] - b[0]);
    const timer = setInterval(() => {
      const horizon = ctx.currentTime + 0.4;
      while (true) {
        if (cursor >= events.length) {
          cursor = 0;
          base += loopLen;
        }
        const [beat, len, inst, note] = events[cursor];
        const t = base + beat * s.spb;
        if (t > horizon) break;
        if (t >= ctx.currentTime - 0.02) INST[inst](t, hz(note), len * s.spb);
        cursor++;
      }
    }, 100);
    return { stop: () => clearInterval(timer) };
  }

  // ---------- 單次音效 ----------

  const SHOTS = {
    // 鼓聲懸念：小鼓越打越快、越來越大聲，最後一聲鈸
    drumroll: (t0) => {
      let t = t0;
      let gap = 0.13;
      while (t < t0 + 3.1) {
        const k = (t - t0) / 3.1;
        noise(t, { dur: 0.03, peak: 0.08 + 0.25 * k, decay: 0.07, type: 'bandpass', freq: 1800, q: 0.8 });
        t += gap;
        gap = Math.max(0.028, gap * 0.94);
      }
      INST.kick(t0 + 3.25);
      noise(t0 + 3.25, { dur: 0.6, peak: 0.35, decay: 1.6, freq: 5000 });
    },
    // 掌聲歡呼：很多隨機的拍手聲，先變大再慢慢變小
    applause: (t0) => {
      const dur = 4.5;
      for (let i = 0; i < 160; i++) {
        const t = t0 + Math.random() * dur;
        const k = (t - t0) / dur;
        const level = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
        noise(t, { dur: 0.01, peak: 0.05 + 0.18 * level * Math.random(), decay: 0.04, type: 'bandpass', freq: 900 + Math.random() * 1800, q: 1.2 });
      }
    },
    // 叮咚
    chime: (t0) => {
      const bell = (t, n) => tone(t, hz(m(n)), { peak: 0.3, decay: 1.8, partials: [[2.76, 0.3], [5.4, 0.1]] });
      bell(t0, 'E6');
      bell(t0 + 0.45, 'C6');
    },
  };

  // ---------- 對外 ----------

  function stopAll() {
    if (seq) seq.stop();
    seq = null;
    if (bgm) {
      bgm.pause();
      bgm = null;
    }
    current = 'none';
  }

  function applyVolume() {
    const v = ducked ? DUCK : VOL;
    if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.25);
    if (bgm) bgm.volume = Math.min(1, v * 1.4);
  }

  window.SurpriseSound = {
    set(key, url) {
      key = key || 'none';
      if (key === current && (LOOPS.has(key) || key.startsWith('mp3:'))) return; // 同一首跨頁接著放
      if (key === 'none') return stopAll();
      if (!ensure()) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (ONESHOT.has(key)) {
        // 叮咚疊在原本的音樂上；鼓聲、掌聲先把音樂停掉，才聽得出氣氛
        if (key !== 'chime') stopAll();
        SHOTS[key](ctx.currentTime + 0.05);
        return;
      }
      stopAll();
      current = key;
      if (key.startsWith('mp3:') && url) {
        bgm = new Audio(url);
        bgm.loop = true;
        applyVolume();
        bgm.play().catch(() => {});
      } else if (SONGS[key]) {
        seq = startLoop(key);
      }
    },
    duck(on) {
      ducked = !!on;
      applyVolume();
    },
    pause() {
      if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
      if (bgm) bgm.pause();
    },
    resume() {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (bgm) bgm.play().catch(() => {});
    },
    stop: stopAll,
    /** 按 OK 時呼叫：有些瀏覽器要使用者操作後才允許出聲 */
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
  };
})();
