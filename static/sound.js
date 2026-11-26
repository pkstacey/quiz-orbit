/* Quiz Orbit original synthesized audio. No external music or copyrighted samples.
   Audio plays on HOST only, and is activated via a lecturer click. */
const quizAudio = (() => {
  let context = null;
  let enabled = localStorage.getItem('orbit-host-sound') !== 'off';
  let lastTick = '';
  function getContext() {
    if (!enabled) return null;
    try {
      if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
      if (context.state === 'suspended') context.resume().catch(() => {});
      return context;
    } catch (err) {
      console.warn('Audio unavailable', err);
      return null;
    }
  }
  function toggle() {
    enabled = !enabled;
    localStorage.setItem('orbit-host-sound', enabled ? 'on' : 'off');
    if (enabled) getContext();
    return enabled;
  }
  function note(freq, when, duration = .095, volume = .08, wave = 'sine') {
    const c = context;
    if (!enabled || !c || c.state === 'closed') return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, when);
    g.gain.setValueAtTime(.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(volume, .0002), when + .007);
    g.gain.exponentialRampToValueAtTime(.0001, when + duration);
    o.connect(g).connect(c.destination);
    o.start(when); o.stop(when + duration + .015);
  }
  function tick(seconds, questionIndex) {
    if (!enabled) return;
    if (seconds <= 0) return;
    const key = questionIndex + ':' + seconds;
    if (lastTick === key) return;
    lastTick = key;
    const c = getContext(); if (!c) return;
    const n = c.currentTime + .01;
    const quick = seconds <= 5;
    const pattern = [392, 523.25, 440, 659.25, 523.25, 440, 392, 329.63];
    note(quick ? 880 : (seconds % 2 ? 440 : 330), n, quick ? .11 : .055, quick ? .095 : .052, quick ? 'triangle' : 'sine');
    if (!quick) note(pattern[(20 - seconds + 80) % pattern.length], n + .27, .095, .033, 'triangle');
    else note(1174.66, n + .23, .075, .042, 'sine');
  }
  function noise(when, length, volume) {
    const c = context; if (!c || !enabled) return;
    const len = Math.ceil(c.sampleRate * .13), buffer = c.createBuffer(1, len, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const source = c.createBufferSource(); source.buffer = buffer;
    const filter = c.createBiquadFilter(); filter.type = 'highpass'; filter.frequency.value = 650;
    const g = c.createGain();
    g.gain.setValueAtTime(.001, when);
    g.gain.linearRampToValueAtTime(volume, when + .006);
    g.gain.exponentialRampToValueAtTime(.001, when + length);
    source.connect(filter).connect(g).connect(c.destination);
    source.start(when); source.stop(when + length + .01);
  }
  function drumroll() {
    const c = getContext(); if (!c || !enabled) return;
    const start = c.currentTime + .025;
    // Increasingly rapid original percussion, ending in a short triumphant motif.
    let elapsed = 0, i = 0;
    while (elapsed < 2.22) {
      noise(start + elapsed, .075, .023 + elapsed / 80 + (i % 4 === 0 ? .018 : 0));
      if (i % 4 === 0) note(110, start + elapsed, .055, .033, 'triangle');
      elapsed += Math.max(.065, .185 - elapsed * .047);
      i++;
    }
    note(523.25, start + 2.30, .18, .08, 'triangle');
    note(659.25, start + 2.46, .18, .08, 'triangle');
    note(783.99, start + 2.62, .29, .085, 'triangle');
    note(1046.50, start + 2.76, .35, .07, 'sine');
  }
  function finish() {
    const c = getContext(); if (!c || !enabled) return;
    const t = c.currentTime + .03;
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((n, i) => note(n, t + i * .13, .4, .07, 'triangle'));
  }
  return { toggle, getContext, tick, drumroll, finish, get enabled() { return enabled; }, resetTicks() { lastTick = ''; } };
})();
