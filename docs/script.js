(() => {
  'use strict';

  const root = document.documentElement;
  const stage = document.querySelector('.stage');
  const resume = document.querySelector('.resume');
  const track = document.querySelector('.track');
  const hint = document.querySelector('.hint');
  if (!stage || !resume || !track) return;

  // base: the sky, cloud: the clouds in it, ink: text on top of both.
  const THEMES = {
    white: { base: '#cfd8e1', cloud: '#ffffff', ink: '#101418' },
    orange: { base: '#f5751d', cloud: '#ffb469', ink: '#1c0b00' },
    pink: { base: '#f4649f', cloud: '#ffbdd8', ink: '#26040f' },
    black: { base: '#000000', cloud: '#34343a', ink: '#f6f6f6' },
    blue: { base: '#3f8ff2', cloud: '#9dcfff', ink: '#020f26' },
    yellow: { base: '#f6bb00', cloud: '#ffea7d', ink: '#1d1600' },
    red: { base: '#97080f', cloud: '#bd1a20', ink: '#ffffff' },
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const forcedColors = window.matchMedia('(forced-colors: active)');
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  const lerp = (from, to, amount) => from + (to - from) * amount;
  const smooth = (low, high, value) => {
    const t = clamp((value - low) / (high - low));
    return t * t * (3 - 2 * t);
  };
  const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const mixRgb = (from, to, amount) => from.map((channel, at) => lerp(channel, to[at], amount));
  const toCss = (rgb) => `rgb(${rgb.map(Math.round).join(' ')})`;

  const palettes = Object.fromEntries(Object.entries(THEMES).map(([name, theme]) => [
    name,
    { base: toRgb(theme.base), cloud: toRgb(theme.cloud), ink: toRgb(theme.ink) },
  ]));

  const items = [...resume.querySelectorAll('.item')].map((element) => ({
    element,
    head: element.querySelector('.item-head'),
    title: element.querySelector('.item-title'),
    meta: element.querySelector('.item-meta'),
    body: element.querySelector('.item-body'),
    inner: element.querySelector('.item-inner'),
    palette: palettes[element.dataset.theme] || palettes.white,
  }));

  // Group titles and items in reading order: the vertical stack that gets laid out.
  const stack = [];
  resume.querySelectorAll('.group').forEach((group) => {
    const title = group.querySelector('.group-title');
    const members = items.filter((item) => group.contains(item.element));
    stack.push({ title, first: items.indexOf(members[0]), last: items.indexOf(members.at(-1)) });
    members.forEach((item) => stack.push({ item }));
  });

  /* Clouds */

  const createClouds = () => {
    const canvas = document.querySelector('.fog-canvas');
    const gl = canvas?.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) {
      canvas?.remove();
      return null;
    }

    const vertexSource = `
      attribute vec2 position;
      varying vec2 uv;
      void main() {
        uv = position * 0.5 + 0.5;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;
    const fragmentSource = `
      precision highp float;
      varying vec2 uv;
      uniform vec2 resolution;
      uniform float time;
      uniform vec3 base;
      uniform vec3 cloud;

      float random(vec2 point) {
        return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 point) {
        vec2 cell = floor(point);
        vec2 local = fract(point);
        local = local * local * (3.0 - 2.0 * local);
        return mix(
          mix(random(cell), random(cell + vec2(1.0, 0.0)), local.x),
          mix(random(cell + vec2(0.0, 1.0)), random(cell + vec2(1.0, 1.0)), local.x),
          local.y
        );
      }

      float fbm(vec2 point) {
        float value = 0.0;
        float amplitude = 0.5;
        mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
        for (int octave = 0; octave < 5; octave++) {
          value += amplitude * noise(point);
          point = turn * point * 2.03 + 17.13;
          amplitude *= 0.5;
        }
        return value;
      }

      void main() {
        vec2 point = (uv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
        float drift = time * 0.05;
        vec2 current = vec2(
          fbm(point * 0.95 + vec2(drift, -drift * 0.45)),
          fbm(point * 0.95 + vec2(4.8 + drift * 0.55, 2.1 - drift * 0.3))
        );
        float body = fbm(point * vec2(1.5, 2.2) + current * 1.9 + vec2(-drift * 1.2, drift * 0.22));
        float wisps = fbm(vec2(point.x * 1.4 + body * 2.1 - drift * 1.6, point.y * 4.2 + current.y * 1.5));
        float clouds = smoothstep(0.34, 0.68, body * 0.72 + wisps * 0.3);
        float centre = exp(-dot(point, point) * 1.6);
        float density = clamp(clouds * 0.82 + centre * 0.3, 0.0, 1.0);
        gl_FragColor = vec4(mix(base, cloud, density), 1.0);
      }
    `;

    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('Cloud shader could not link:', gl.getProgramInfoLog(program));
      canvas.remove();
      return null;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const uniform = Object.fromEntries(['resolution', 'time', 'base', 'cloud']
      .map((name) => [name, gl.getUniformLocation(program, name)]));

    canvas.addEventListener('webglcontextlost', () => canvas.remove());

    return {
      resize() {
        const scale = Math.min(window.devicePixelRatio || 1, 1.25);
        canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
        canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
        gl.viewport(0, 0, canvas.width, canvas.height);
      },
      draw(seconds, base, cloud) {
        gl.uniform2f(uniform.resolution, canvas.width, canvas.height);
        gl.uniform1f(uniform.time, 30 + seconds);
        gl.uniform3fv(uniform.base, base.map((channel) => channel / 255));
        gl.uniform3fv(uniform.cloud, cloud.map((channel) => channel / 255));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  };

  const clouds = createClouds();
  let sky = palettes.white;
  let paintedKey = '';

  const paint = (from, to, amount) => {
    const blend = smooth(0.2, 0.8, amount);
    sky = {
      base: mixRgb(from.base, to.base, blend),
      cloud: mixRgb(from.cloud, to.cloud, blend),
      ink: mixRgb(from.ink, to.ink, smooth(0.46, 0.54, amount)),
    };
    const key = [sky.base, sky.cloud, sky.ink].map(toCss).join();
    if (key === paintedKey) return;
    paintedKey = key;
    root.style.setProperty('--base', toCss(sky.base));
    root.style.setProperty('--cloud', toCss(sky.cloud));
    root.style.setProperty('--ink', toCss(sky.ink));
    themeMeta?.setAttribute('content', toCss(sky.cloud));
  };

  /* Shapes in the clouds */

  const createIconFields = () => {
    const iconStage = document.querySelector('.icon-stage');
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const fields = new Map();
    const random = (low, high) => low + Math.random() * (high - low);
    const { innerWidth: width, innerHeight: height } = window;
    const count = Math.round(clamp((width * height) / 95000, 6, 15));
    const unit = clamp(Math.sqrt(width * height) / 1100, 0.6, 1.25);

    items.forEach(({ element }) => {
      const key = element.dataset.icons;
      if (!key || fields.has(key)) return;
      // Shuffled, so a different shape gets to be the biggest on each visit.
      const ids = key.split(' ').map((id) => [Math.random(), id]).sort((one, two) => one[0] - two[0]).map(([, id]) => id);
      const field = document.createElement('div');
      const placed = [];
      field.className = 'icon-field';
      for (let index = 0; index < count; index += 1) {
        // Mostly small, a few very large. The largest go first so the rest fit around them.
        const size = unit * (index < 2 ? random(210, 330) : index < 5 ? random(100, 180) : random(28, 85));
        let spot = null;
        for (let attempt = 0; attempt < 30; attempt += 1) {
          const x = random(-0.03, 1.03) * width;
          const y = random(-0.03, 1.03) * height;
          const room = Math.min(Infinity, ...placed.map((other) => Math.hypot(x - other.x, y - other.y) - (size + other.size) / 2));
          if (!spot || room > spot.room) spot = { x, y, size, room };
          if (room > 50) break;
        }
        placed.push(spot);

        const svg = document.createElementNS(svgNamespace, 'svg');
        const use = document.createElementNS(svgNamespace, 'use');
        svg.setAttribute('class', 'field-icon');
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.style.width = `${size}px`;
        svg.style.height = `${size}px`;
        svg.style.left = `${(spot.x / width) * 100}%`;
        svg.style.top = `${(spot.y / height) * 100}%`;
        svg.style.margin = `${-size / 2}px`;
        svg.style.opacity = (size / unit > 200 ? random(0.3, 0.5) : random(0.5, 0.9)).toFixed(2);
        svg.style.setProperty('--icon-duration', `${random(9, 18).toFixed(1)}s`);
        svg.style.setProperty('--icon-delay', `-${random(0, 18).toFixed(1)}s`);
        use.setAttribute('href', `#icon-${ids[index % ids.length]}`);
        // Turned inside the SVG: a CSS rotation would turn a bitmap of it and roughen the edges.
        use.setAttribute('transform', `rotate(${random(-35, 35).toFixed(0)} 50 50)`);
        svg.append(use);
        field.append(svg);
      }
      iconStage?.append(field);
      fields.set(key, field);
    });
    return fields;
  };

  const iconFields = createIconFields();
  let focused = -1;

  const setFocused = (index) => {
    if (index === focused) return;
    focused = index;
    items.forEach(({ element }, at) => element.classList.toggle('is-focused', at === index));
    iconFields.forEach((field, key) => field.classList.toggle('visible', key === items[index].element.dataset.icons));
  };

  /* Focus mode: scroll position decides which item is open and centred */

  let focusMode = false;
  let viewHeight = 0;
  let step = 0;
  let scroll = 0;

  const measure = () => {
    viewHeight = stage.clientHeight;
    step = Math.round(Math.max(320, viewHeight * 0.7));
    const rowSize = parseFloat(getComputedStyle(root).getPropertyValue('--row-title'))
      * parseFloat(getComputedStyle(root).fontSize);
    const metaInline = getComputedStyle(items[0].meta).position === 'absolute';
    const available = viewHeight - Math.min(150, viewHeight * 0.18);

    stack.forEach((entry) => {
      if (entry.title) entry.height = entry.title.offsetHeight;
    });

    let start = 0;
    items.forEach((item) => {
      // The head's explicit height is cleared so its natural size can be read.
      item.head.style.height = '';
      const titleHeight = item.title.offsetHeight;
      item.scale = rowSize / parseFloat(getComputedStyle(item.title).fontSize);
      item.headClosed = titleHeight * item.scale;
      item.headOpen = item.head.offsetHeight;
      item.bodyOpen = item.inner.offsetHeight;
      item.metaInline = metaInline;
      item.metaShift = metaInline ? (Math.min(titleHeight, parseFloat(getComputedStyle(item.title).lineHeight)) - item.meta.offsetHeight) / 2 : 0;
      item.padClosed = viewHeight < 620 ? 12 : 19;
      item.padOpen = viewHeight < 620 ? 20 : 44;
      item.available = available;
      const open = item.headOpen + item.bodyOpen + item.padOpen * 2 + 2;
      // Anything taller than the screen gets extra scroll to read through it.
      item.pan = Math.ceil(Math.max(0, open - available));
      item.start = start;
      start += item.pan + step;
    });

    const last = items.at(-1);
    track.style.height = `${last.start + last.pan + viewHeight}px`;
  };

  const locate = (position) => {
    let index = items.findLastIndex((item) => position >= item.start);
    index = Math.max(0, index);
    const item = items[index];
    const inside = position - item.start;
    const pan = clamp(inside, 0, item.pan);
    const travel = index < items.length - 1 ? clamp((inside - item.pan) / step) : 0;
    return { index, pan, travel };
  };

  const layout = (position) => {
    const { index, pan, travel } = locate(position);
    const eased = smooth(0, 1, travel);
    const focus = index + eased;
    const next = Math.min(index + 1, items.length - 1);

    let offset = 0;
    stack.forEach((entry) => {
      if (entry.title) {
        const distance = Math.max(entry.first - focus, focus - entry.last, 0);
        entry.title.style.opacity = lerp(1, 0.5, clamp(distance)).toFixed(3);
        entry.title.style.filter = distance > 0.02 ? `blur(${Math.min(distance * 1.4, 3).toFixed(1)}px)` : 'none';
        offset += entry.height;
        return;
      }

      const { item } = entry;
      const distance = Math.abs(items.indexOf(item) - focus);
      const open = clamp(1 - distance);
      const headHeight = lerp(item.headClosed, item.headOpen, open);
      const bodyHeight = item.bodyOpen * open;
      const pad = lerp(item.padClosed, item.padOpen, open);
      item.top = offset;
      item.height = headHeight + bodyHeight + pad * 2 + 2;
      offset += item.height;

      item.element.style.height = `${item.height}px`;
      item.element.style.paddingBlock = `${pad}px`;
      item.element.style.opacity = lerp(1, 0.42, clamp(distance / 3.5)).toFixed(3);
      item.element.style.filter = distance > 0.02 ? `blur(${Math.min(0.8 + distance * 1.2, 5).toFixed(1)}px)` : 'none';
      item.head.style.height = `${headHeight}px`;
      item.title.style.transform = `scale(${lerp(item.scale, 1, open)})`;
      item.meta.style.opacity = item.metaInline ? '1' : smooth(0.5, 1, open).toFixed(3);
      item.meta.style.transform = `translateY(${item.metaShift * open}px)`;
      item.body.style.height = `${bodyHeight}px`;
      item.body.style.opacity = smooth(0.35, 1, open).toFixed(3);
    });

    // Aim at the item's middle, or at the part being read when it is taller than the screen.
    const from = items[index];
    const to = items[next];
    const visible = (item) => Math.min(item.height, item.available) / 2;
    const leaving = from.pan && !travel
      ? from.top + visible(from) + pan
      : from.pan ? from.top + from.height - visible(from) : from.top + visible(from);
    const camera = lerp(leaving, to.top + visible(to), eased);
    resume.style.transform = `translate3d(0, ${(viewHeight / 2 - camera).toFixed(2)}px, 0)`;

    // A first item that runs off the screen already shows that there is more.
    if (hint) hint.style.opacity = items[0].pan > 60 ? 0 : clamp(1 - focus * 4);

    paint(from.palette, to.palette, travel);
    setFocused(Math.round(focus));
  };

  // The item a jump is heading for, so a resize halfway through doesn't cancel it.
  let goal = -1;
  const scrollToItem = (index, behavior = 'smooth') => {
    const item = items[index];
    if (!item) return;
    if (focusMode) {
      goal = index;
      window.scrollTo({ top: item.start, behavior });
    } else {
      item.element.scrollIntoView({ block: 'center' });
    }
  };

  // When scrolling stops between two items, finish the move in the direction it was going.
  // CSS scroll snap would pull a single mouse wheel notch back to where it started.
  let rest = 0;
  let touching = false;
  let settleTimer = 0;
  const settle = () => {
    if (!focusMode || touching) return;
    // A slow frame can look like a stop, so let a jump reach its item first.
    if (goal >= 0 && Math.abs(window.scrollY - items[goal].start) > 2) {
      scrollToItem(goal);
      return;
    }
    const { index, travel } = locate(window.scrollY);
    // Browsers may stop a fraction of a pixel short, which still counts as arrived.
    if (travel > 0.01 && travel < 0.99) {
      const forward = window.scrollY > rest ? travel > 0.1 : travel > 0.9;
      const item = items[index];
      window.scrollTo({ top: forward ? items[index + 1].start : item.start + item.pan, behavior: 'smooth' });
    } else {
      rest = window.scrollY;
      goal = -1;
    }
  };
  const settleSoon = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 120);
  };

  const paintNearest = () => {
    const middle = window.innerHeight / 2;
    const gaps = items.map(({ element }) => {
      const box = element.getBoundingClientRect();
      return Math.max(box.top - middle, middle - box.bottom, 0);
    });
    const index = gaps.indexOf(Math.min(...gaps));
    paint(items[index].palette, items[index].palette, 0);
    setFocused(index);
  };

  const clearInlineStyles = () => {
    [resume, ...resume.querySelectorAll('.group-title, .item, .item-head, .item-title, .item-meta, .item-body')]
      .forEach((element) => element.removeAttribute('style'));
  };

  const refresh = () => {
    clouds?.resize();
    if (focusMode) {
      // Keep the same item in focus when sizes change.
      const place = items[0].start === undefined ? null
        : goal >= 0 ? { index: goal, pan: 0, travel: 0 } : locate(window.scrollY);
      measure();
      if (place) {
        const item = items[place.index];
        window.scrollTo({ top: item.start + Math.min(place.pan, item.pan) + (place.travel ? item.pan + place.travel * step : 0), behavior: 'instant' });
      }
      scroll = window.scrollY;
      layout(scroll);
    } else {
      paintNearest();
    }
    clouds?.draw(0, sky.base, sky.cloud);
  };

  const setMode = () => {
    const wanted = !reduceMotion.matches && !forcedColors.matches;
    if (wanted === focusMode) return;
    const index = Math.max(0, focused);
    focusMode = wanted;
    root.classList.toggle('focus-mode', focusMode);
    clearInlineStyles();
    items.forEach((item) => { item.start = undefined; });
    refresh();
    if (index) scrollToItem(index, 'instant');
  };

  let previous = 0;
  let frameId = 0;
  const frame = (now) => {
    const elapsed = Math.min(0.1, (now - previous) / 1000);
    previous = now;
    if (focusMode) {
      const target = window.scrollY;
      if (scroll !== target) {
        // A short lag, like an eye settling on what it looks at.
        scroll = lerp(scroll, target, 1 - Math.exp(-elapsed * 14));
        if (Math.abs(scroll - target) < 0.4) scroll = target;
        layout(scroll);
      }
    }
    clouds?.draw(now / 1000, sky.base, sky.cloud);
    frameId = focusMode ? requestAnimationFrame(frame) : 0;
  };
  const run = () => {
    if (!frameId && focusMode && !document.hidden) {
      previous = performance.now();
      frameId = requestAnimationFrame(frame);
    }
  };

  const openFromHash = (behavior) => {
    const index = items.findIndex(({ element }) => `#${element.id}` === window.location.hash);
    if (index >= 0) scrollToItem(index, behavior);
  };

  resume.addEventListener('click', (event) => {
    if (!focusMode) return;
    const index = items.findIndex(({ element }) => element.contains(event.target));
    if (index >= 0 && index !== focused) {
      event.preventDefault();
      scrollToItem(index);
    }
  });

  // Tabbing to a link opens the item it belongs to.
  resume.addEventListener('focusin', (event) => {
    if (!focusMode) return;
    const index = items.findIndex(({ element }) => element.contains(event.target));
    if (index >= 0 && index !== locate(window.scrollY).index) scrollToItem(index);
  });

  window.addEventListener('keydown', (event) => {
    if (!focusMode || event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[event.key];
    goal = -1;
    if (!direction) return;
    const { index, pan, travel } = locate(window.scrollY);
    const item = items[index];
    event.preventDefault();
    // Read through an item taller than the screen before leaving it.
    const unread = direction > 0 ? item.pan - pan : travel ? 0 : pan;
    if (unread > viewHeight * 0.12) {
      window.scrollBy({ top: direction * Math.min(unread, viewHeight * 0.6), behavior: 'smooth' });
      return;
    }
    scrollToItem(clamp(index + (direction > 0 ? 1 : travel ? 0 : -1), 0, items.length - 1));
  });

  window.addEventListener('scroll', () => {
    if (focusMode) {
      settleSoon();
      return;
    }
    paintNearest();
    clouds?.draw(0, sky.base, sky.cloud);
  }, { passive: true });
  window.addEventListener('wheel', () => { goal = -1; }, { passive: true });
  window.addEventListener('touchstart', () => { touching = true; goal = -1; }, { passive: true });
  ['touchend', 'touchcancel'].forEach((type) => window.addEventListener(type, (event) => {
    touching = event.touches.length > 0;
    settleSoon();
  }, { passive: true }));
  window.addEventListener('hashchange', () => openFromHash('smooth'));
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
    run();
  });
  [reduceMotion, forcedColors].forEach((query) => query.addEventListener('change', () => { setMode(); run(); }));

  // The stage uses the small viewport height, so a phone's address bar doesn't trigger this.
  let size = '';
  new ResizeObserver(() => {
    const now = `${stage.clientWidth}x${focusMode ? stage.clientHeight : 0}`;
    if (now === size) return;
    size = now;
    refresh();
  }).observe(stage);

  setMode();
  if (!focusMode) refresh();
  openFromHash('instant');
  run();
  document.fonts?.ready.then(refresh);

  /* Glow under the cursor */

  const glow = document.querySelector('.cursor-glow');
  if (glow && window.matchMedia('(any-pointer: fine)').matches && !reduceMotion.matches) {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      glow.style.opacity = '0.55';
      glow.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
    }, { passive: true });
    document.documentElement.addEventListener('mouseleave', () => { glow.style.opacity = '0'; });
  }
})();
