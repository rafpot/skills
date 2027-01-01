// One clock per comparison. The review document never stores playback state.
async function loadMotion(view, signal) {
  const response = await fetch(view.data.animationUrl, { signal });
  if (!response.ok) throw new Error('Unable to load animation');
  const bytes = new Uint8Array(await response.arrayBuffer());
  signal.throwIfAborted();
  const end = bytes.indexOf(10);
  const frames = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
  let offset = end + 1, duration = 0;
  for (const f of frames) {
    f.start = duration;
    duration += f.delay;
    f.png = new Blob([bytes.subarray(offset, offset + f.size)], { type: 'image/png' });
    offset += f.size;
  }

  const canvas = document.createElement('canvas');
  canvas.width = view.image.naturalWidth;
  canvas.height = view.image.naturalHeight;
  canvas.setAttribute('aria-hidden', 'true');
  const visible = canvas.getContext('2d');
  const base = canvas.cloneNode().getContext('2d');
  let applied = 0;
  const cache = new Map();
  function decode(i) {
    if (!cache.has(i)) {
      const ready = createImageBitmap(frames[i].png);
      ready.catch(() => {}); // A speculative decode reports errors only when requested.
      cache.set(i, ready);
    }
    return cache.get(i);
  }
  function trim(from, to) {
    for (const [i, ready] of cache) {
      if ((i === 0 && !signal.aborted) || (i >= from && i <= to)) continue;
      cache.delete(i);
      ready.then(bitmap => bitmap.close(), () => {});
    }
  }
  signal.addEventListener('abort', () => trim(0, -1), { once: true });

  function draw(ctx, f, bitmap) {
    if (!f.blend) ctx.clearRect(f.x, f.y, f.w, f.h);
    ctx.drawImage(bitmap, f.x, f.y);
  }
  // Keep the real opening frame (which can differ from the poster) so a
  // loop never waits on the previous pass's last asynchronous decode.
  const opening = await decode(0);
  signal.throwIfAborted();
  function rewind() {
    visible.clearRect(0, 0, canvas.width, canvas.height);
    draw(visible, frames[0], opening);
    canvas.dataset.frame = '0';
    for (let i = 1; i <= 2 && i < frames.length; i++) decode(i);
  }
  async function prepare(time) {
    const i = frames.findLastIndex(f => f.start <= time);
    if (Number(canvas.dataset.frame) === i) return;
    const target = frames[i];
    // SOURCE replaces its entire rectangle. Jump over patches it completely
    // covers, even when scrubbing backwards through a long run of deltas.
    let prefix = i;
    while (!target.blend && prefix) {
      const f = frames[prefix - 1];
      if (f.x < target.x || f.y < target.y ||
          f.x + f.w > target.x + target.w || f.y + f.h > target.y + target.h) break;
      prefix--;
    }
    if (applied > prefix) {
      base.clearRect(0, 0, canvas.width, canvas.height);
      applied = 0;
    }
    // Build the canvas *after disposal* of each preceding frame. PREVIOUS
    // leaves that canvas alone. BACKGROUND clears just the patch rectangle.
    while (applied < prefix) {
      const f = frames[applied];
      if (f.dispose === 1) base.clearRect(f.x, f.y, f.w, f.h);
      if (f.dispose === 0) {
        const bitmap = await decode(applied);
        signal.throwIfAborted();
        draw(base, f, bitmap);
        trim(applied, applied + 2);
      }
      applied++;
    }
    const bitmap = await decode(i);
    signal.throwIfAborted();
    trim(i - 1, i + 2);
    for (let n = i + 1; n <= i + 2 && n < frames.length; n++) decode(n);
    return () => {
      visible.clearRect(0, 0, canvas.width, canvas.height);
      visible.drawImage(base.canvas, 0, 0);
      draw(visible, target, bitmap);
      canvas.dataset.frame = i;
    };
  }
  return { canvas, duration, starts: frames.map(f => f.start), prepare, rewind };
}

function createPlayback() {
  const bar = $('playback');
  bar.innerHTML =
    '<div class="transport row">' +
    ib('motion:replay', 'Replay', 'history', 'Shift K') +
    ib('motion:back', 'Previous frame', 'stepBack') +
    ib('motion:play', 'Play', 'play', 'K') +
    ib('motion:next', 'Next frame', 'stepNext') +
    '<input id="timeline" type="range" min="0" step="1" value="0" aria-label="Animation frame">' +
    '<span id="frame-count"></span><span id="elapsed"></span>' +
    '<button data-do="motion:speed" title="Change playback speed">1×</button>' +
    ib('motion:options', 'Playback options', 'sliders') + '</div>' +
    '<span class="motion-status" role="status"></span>';
  const range = $('timeline');
  const status = bar.querySelector('.motion-status');
  const controls = bar.querySelector('.transport');
  const toggle = bar.querySelector('[data-do="motion:play"]');
  const speed = bar.querySelector('[data-do="motion:speed"]');
  const rates = [1, 2, 4, 0.25, 0.5];
  let rate = 1, time = 0, playing = false, tickId, lastTick, screen, group;
  let resumeOnLoad = false;
  const idle = new Map();
  const autoplay = () => settings.autoplay ?? !matchMedia('(prefers-reduced-motion: reduce)').matches;

  function options() {
    modal('Playback options',
      '<label class="row playback-choice"><input type="checkbox" id="autoplay"' + (autoplay() ? ' checked' : '') +
      '><span class="grow">Autoplay on open</span>' + key('Shift A') + '</label>' +
      '<label class="row playback-choice"><input type="checkbox" id="looping"' + (settings.looping ? ' checked' : '') +
      '><span class="grow">Loop</span>' + key('Shift L') + '</label>');
    for (const name of ['autoplay','looping']) {
      $(name).onchange = () => action(name);
    }
  }

  function display() {
    const { starts, duration } = group;
    const index = starts.findLastIndex(t => t <= time);
    if (index !== group.index) {
      range.value = index;
      range.style.setProperty('--progress', 100 * index / (starts.length - 1) + '%');
      range.setAttribute('aria-valuetext', 'Frame ' + (index + 1) + ' of ' + starts.length);
      $('frame-count').textContent = (index + 1) + ' / ' + starts.length;
      group.index = index;
      if (index === 0) group.tracks.forEach(track => track.rewind());
      else paint(group);
    }
    $('elapsed').textContent = (time / 1000).toFixed(2) + ' / ' + (duration / 1000).toFixed(2) + 's';
  }
  function fail(current) {
    if (group !== current || current.controller.signal.aborted) return;
    pause();
    current.controller.abort();
    controls.hidden = true;
    status.textContent = 'Animation unavailable. Check the exported PNG.';
    for (const track of current.tracks || []) track.canvas.remove();
  }
  async function paint(current) {
    // Keep only the latest seek while decoding. Commit all panes together.
    if (current.painting) return;
    current.painting = true;
    try {
      let wanted;
      do {
        wanted = current.index;
        const draws = await Promise.all(current.tracks.map(t => t.prepare(current.starts[wanted])));
        if (group !== current || current.controller.signal.aborted) return;
        if (current.index === wanted || (playing && wanted < current.index)) draws.forEach(draw => draw?.());
      } while (wanted !== current.index);
    } catch {
      fail(current);
    } finally {
      current.painting = false;
    }
  }
  function position(ms, loop) {
    return loop && ms >= group.duration ? ms % group.duration : Math.min(group.duration, ms);
  }
  function tick(now) {
    time = position(time + Math.max(0, now - lastTick) * rate, settings.looping);
    lastTick = now;
    display();
    if (time >= group.duration) pause();
    else tickId = requestAnimationFrame(tick);
  }
  function schedule() {
    cancelAnimationFrame(tickId);
    if (playing && !document.hidden) {
      lastTick = performance.now();
      tickId = requestAnimationFrame(tick);
    }
  }
  document.addEventListener('visibilitychange', schedule);
  function setPlaying(on) {
    playing = on;
    toggle.innerHTML = icon(on ? 'pause' : 'play');
    toggle.setAttribute('aria-label', on ? 'Pause' : 'Play');
    toggle.title = (on ? 'Pause' : 'Play') + ' (K)';
    schedule();
  }
  function pause() {
    resumeOnLoad = false;
    if (playing) setPlaying(false);
  }
  function seek(index) {
    pause();
    time = group.starts[Math.max(0, Math.min(group.starts.length - 1, index))];
    display();
  }
  function action(name) {
    if (!group?.tracks || controls.hidden) return;
    if (name === 'options') return options();
    if (name === 'autoplay' || name === 'looping') {
      const enabled = name === 'autoplay' ? !autoplay() : !settings.looping;
      settings[name] = enabled;
      if ($(name)) $(name).checked = enabled;
      $('announce').textContent = (name === 'autoplay' ? 'Autoplay ' : 'Loop ') + (enabled ? 'on' : 'off');
      prefs();
    } else if (name === 'speed') {
      rate = rates[(rates.indexOf(rate) + 1) % rates.length];
      speed.textContent = rate + '×';
      speed.setAttribute('aria-label', 'Playback speed ' + rate + '×. Change speed');
    } else if (name === 'back' || name === 'next') {
      seek(group.index + (name === 'back' ? -1 : 1));
    } else if (name === 'replay' || (!playing && group.index === group.starts.length - 1)) {
      seek(0);
      setPlaying(true);
    } else setPlaying(!playing);
  }
  range.addEventListener('pointerdown', pause);
  range.addEventListener('input', () => seek(range.valueAsNumber));
  range.addEventListener('keydown', e => {
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) action('play');
    }
  });

  function attach(current) {
    current.tracks.forEach((track, i) => current.views[i].image.after(track.canvas));
  }
  function detach(sameScreen) {
    if (!sameScreen) {
      for (const entry of idle.values()) entry.controller.abort();
      idle.clear();
    }
    if (!group) return;
    // A paused view can return at exactly the same frame without another
    // fetch or decode. Never transfer a canvas while it is being written.
    if (sameScreen && group.tracks && !group.painting && !group.controller.signal.aborted) {
      for (let i = 0; i < group.tracks.length; i++) {
        const key = group.views[i].data.animationUrl;
        idle.set(key, { track:group.tracks[i], controller:group.decoders[i] });
      }
    } else group.controller.abort();
    group = null;
  }
  function mount(batch, id, hold) {
    const animated = batch.filter(v => v.data.animationUrl && v.image.isConnected);
    const sameScreen = id === screen;
    screen = id;
    if (hold) pause();
    if (sameScreen && group && group.views.length === animated.length &&
        animated.every((v, i) => v.data.animationUrl === group.views[i].data.animationUrl)) {
      group.views = animated;
      if (group.tracks && !controls.hidden) attach(group);
      return;
    }
    const resume = sameScreen ? playing || resumeOnLoad : autoplay();
    pause();
    resumeOnLoad = resume && !hold;
    detach(sameScreen);
    if (!sameScreen) time = 0;
    bar.hidden = !animated.length;
    if (!animated.length) return;
    controls.hidden = true;
    status.textContent = 'Loading animation…';
    const current = group = { controller: new AbortController(), views: animated, decoders: [] };
    current.controller.signal.addEventListener('abort', () => {
      for (const d of current.decoders) d.abort();
    }, {once:true});
    const pending = animated.map(v => {
      const key = v.data.animationUrl, cached = idle.get(key);
      idle.delete(key);
      const d = cached?.controller ?? new AbortController();
      current.decoders.push(d);
      return cached?.track ?? loadMotion(v,d.signal);
    });
    while (idle.size + animated.length > 4 && idle.size) {
      const oldest = idle.keys().next().value;
      idle.get(oldest).controller.abort();
      idle.delete(oldest);
    }
    Promise.all(pending).then(tracks => {
      if (current !== group) return;
      current.tracks = tracks;
      current.starts = [...new Set(tracks.flatMap(t => t.starts))].sort((a, b) => a - b);
      current.duration = Math.max(...tracks.map(t => t.duration));
      range.max = current.starts.length - 1;
      time = position(time, resumeOnLoad && settings.looping);
      status.textContent = '';
      controls.hidden = false;
      attach(current);
      display();
      if (resumeOnLoad && time < current.duration) setPlaying(true);
      resumeOnLoad = false;
    }).catch(() => fail(current));
  }
  return { mount, action, pause, available: () => !!group?.tracks && !controls.hidden };
}
