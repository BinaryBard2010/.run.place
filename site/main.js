"use strict";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Size a canvas to its box, in CSS pixels, and return its context. */
function fit(canvas) {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

/** Call draw(seconds since last frame, time) on each frame while el is on screen. */
function whileVisible(el, draw) {
  let frame = 0;
  let last = 0;
  const tick = (now) => {
    draw(Math.min((now - last) / 1000, 0.05), now / 1000);
    last = now;
    frame = requestAnimationFrame(tick);
  };
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }).observe(el);
}

/* ---------- Sky: clouds in a shader, sinking to sunset as you scroll ---------- */

function startSky() {
  const canvas = $("sky");
  const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  if (!gl) return canvas.remove();

  const vertex = "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }";
  const fragment = `
    precision highp float;
    uniform vec2 size;
    uniform float time, fall;
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 345.45));
      p += dot(p, p + 34.345);
      return fract(p.x * p.y);
    }
    vec3 random(vec2 p) {
      return fract(sin(vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)))) * 43758.5453);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                 mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p) {
      float v = 0., a = .5;
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = mat2(1.6, 1.2, -1.2, 1.6) * p;
        a *= .5;
      }
      return v;
    }
    void main() {
      vec2 uv = gl_FragCoord.xy / size;
      vec2 p = vec2(uv.x * size.x / size.y, uv.y);
      vec3 zenith = mix(vec3(.045, .085, .29), vec3(.15, .17, .42), fall);
      vec3 horizon = mix(vec3(.16, .36, .68), vec3(.93, .45, .33), fall * fall);
      vec3 sky = mix(zenith, horizon, pow(1. - uv.y, 1.8));

      /* At most one star per tile, at a random spot inside it. */
      vec2 tile = floor(gl_FragCoord.xy / 34.);
      vec3 r = random(tile);
      float gap = length(gl_FragCoord.xy - (tile + .1 + .8 * r.xy) * 34.);
      float star = smoothstep(.5 + r.z * .6, 0., gap) * step(.35, r.z);
      star *= smoothstep(.4, 1., uv.y) * (1. - fall);
      sky += star * (.65 + .35 * sin(time * 1.5 + r.x * 40.));

      vec2 q = p * vec2(1.5, 2.6) + vec2(time * .018, -fall * 7.);
      float warp = fbm(q * 1.3 + 4.);
      float d = fbm(q + warp * .7);
      float lit = clamp((d - fbm(q + warp * .7 + vec2(.05, .16))) * 3.5 + .5, 0., 1.);
      float cover = smoothstep(.5, .78, d);
      vec3 cloud = mix(mix(vec3(.2, .29, .58), vec3(.72, .8, 1.), lit),
                       mix(vec3(.33, .24, .47), vec3(1., .66, .52), lit), fall);
      /* Thick clouds only in the opening view; thin behind the text below. */
      float strength = mix(.62, .2, smoothstep(0., .12, fall));
      /* A little grain hides colour banding. */
      float grain = (random(gl_FragCoord.xy).x - .5) / 128.;
      gl_FragColor = vec4(mix(sky, cloud, cover * strength) + grain, 1.);
    }`;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return canvas.remove();
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const [size, time, fall] = [uniform("size"), uniform("time"), uniform("fall")];

  const resize = () => {
    // Clouds are soft, so half resolution looks the same and costs a quarter.
    canvas.width = Math.ceil(innerWidth / 2);
    canvas.height = Math.ceil(innerHeight / 2);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(size, canvas.width, canvas.height);
  };
  let eased = -1;
  const draw = (seconds) => {
    const goal = clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight), 0, 1);
    eased = eased < 0 || still ? goal : eased + (goal - eased) * 0.12;
    gl.uniform1f(time, seconds);
    gl.uniform1f(fall, eased);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  resize();
  if (still) {
    const redraw = () => requestAnimationFrame(() => draw(20));
    addEventListener("resize", () => { resize(); redraw(); });
    addEventListener("scroll", redraw, { passive: true });
    redraw();
  } else {
    addEventListener("resize", resize);
    let skip = false;
    whileVisible(canvas, (_, now) => {
      skip = !skip;
      if (!skip) draw(now + 20);
    });
  }
}

/* ---------- Hand: the 21 MediaPipe landmarks, posed ---------- */

const OPEN = [
  [0, 0], [-0.2, -0.12], [-0.38, -0.3], [-0.52, -0.46], [-0.64, -0.6],
  [-0.2, -0.62], [-0.25, -0.86], [-0.28, -1.02], [-0.3, -1.16],
  [-0.02, -0.66], [-0.02, -0.94], [-0.02, -1.12], [-0.02, -1.28],
  [0.14, -0.61], [0.18, -0.86], [0.2, -1.02], [0.22, -1.17],
  [0.28, -0.52], [0.35, -0.7], [0.39, -0.82], [0.43, -0.94],
];

/** Landmarks with only some of the four fingers up; thumb goes from 0 (tucked) to 1 (out). */
function pose(up, thumb) {
  const points = OPEN.map((p) => [...p]);
  [5, 9, 13, 17].forEach((base, finger) => {
    if (up.includes(finger)) return;
    const [x, y] = OPEN[base];
    points[base + 1] = [x, y - 0.13];
    points[base + 2] = [x - 0.01, y + 0.03];
    points[base + 3] = [x - 0.01, y + 0.15];
  });
  const tucked = [[-0.2, -0.12], [-0.31, -0.28], [-0.24, -0.4], [-0.08, -0.43]];
  tucked.forEach(([x, y], i) => {
    const [ox, oy] = OPEN[i + 1];
    points[i + 1] = [x + (ox - x) * thumb, y + (oy - y) * thumb];
  });
  return points;
}

const POSES = {
  draw: (thumb) => pose([0], thumb),
  colour: (thumb) => pose([0, 3], thumb),
  erase: () => pose([0, 1, 2, 3], 1),
  // The skywriting hand in the hero uses its middle finger.
  skywrite: (thumb) => pose([1], thumb),
  skycolour: (thumb) => pose([1, 3], thumb),
};

class Hand {
  /** tip is the landmark that draws: 8 for the index finger, 12 for the middle one. */
  constructor(start = POSES.draw, tip = 8) {
    this.points = start(0.35);
    this.tip = tip;
    this.tilt = 0;
  }

  /** Move part of the way to a pose, so that changes look like movement. */
  ease(target, amount) {
    this.points.forEach((p, i) => {
      p[0] += (target[i][0] - p[0]) * amount;
      p[1] += (target[i][1] - p[1]) * amount;
    });
  }

  /** Draw with the drawing fingertip at x, y. */
  draw(ctx, x, y, scale, colour) {
    const pts = this.points;
    const [tx, ty] = pts[this.tip];
    const line = (...ids) => {
      ctx.beginPath();
      ids.forEach((i) => ctx.lineTo(pts[i][0], pts[i][1]));
      ctx.stroke();
    };
    const fingers = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.tilt - 0.35);
    ctx.scale(scale, scale);
    ctx.translate(-tx, -ty);
    ctx.lineJoin = ctx.lineCap = "round";

    const glove = (grow, fill) => {
      ctx.strokeStyle = ctx.fillStyle = fill;
      ctx.lineWidth = 0.2 + grow;
      ctx.beginPath();
      [0, 1, 5, 9, 13, 17].forEach((i) => ctx.lineTo(pts[i][0], pts[i][1]));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 0.15 + grow;
      // Little finger first, so that the thumb ends up on top.
      for (const f of [...fingers].reverse()) line(...f);
    };
    glove(0.05, "#14235c");
    glove(0, "#ffffff");

    ctx.strokeStyle = "#ff7a5c";
    ctx.lineWidth = 0.018;
    fingers.forEach((f) => line(...f));
    line(0, 1);
    line(0, 5, 9, 13, 17, 0);
    pts.forEach(([px, py], i) => {
      ctx.fillStyle = i === this.tip ? colour : "#14235c";
      ctx.beginPath();
      ctx.arc(px, py, i === this.tip ? 0.055 : 0.028, 0, 7);
      ctx.fill();
    });
    ctx.restore();
  }
}

/* ---------- Hero: skywriting ---------- */

const HELLO = "M0 95C20 85 42 40 42 14C42-4 28-4 26 16C24 40 24 75 22 100C26 70 36 52 48 52C60 52 58 70 57 84" +
  "C56 98 64 102 74 96C90 86 106 72 104 60C102 48 86 50 84 70C82 92 94 102 108 98C128 90 146 40 144 14" +
  "C143-4 130-4 128 18C126 50 124 100 142 100C160 98 180 40 178 14C177-4 164-4 162 18C160 50 158 100 176 100" +
  "C188 100 192 88 196 74C200 54 218 48 228 56C242 68 234 100 214 100C194 100 192 72 206 58C218 48 236 62 262 56";

function startSmoke() {
  const hero = $("hero");
  const canvas = $("smoke");
  const colours = ["#ffffff", "#8cc6ff", "#8fe3a8", "#ff9a80", "#f2b84b"];
  const puffs = colours.map((colour) => {
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    const c = sprite.getContext("2d");
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, colour);
    g.addColorStop(0.35, colour + "aa");
    g.addColorStop(1, colour + "00");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    return sprite;
  });
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", HELLO);
  const length = path.getTotalLength();
  const LIFE = 13;
  const WRITE = 6;

  const hand = new Hand(POSES.skywrite, 12);
  let ctx, width, height, scale, left, top;
  let trail = [];
  let tip = null;
  let pointer = null;
  let colour = 0;
  let clock = 0;
  let idle = 0;
  let written = 0;

  const resize = () => {
    ctx = fit(canvas);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const room = height - hero.querySelector(".hero-text").offsetHeight - 40;
    scale = Math.min((width * 0.74) / 262, (room * 0.62) / 100);
    left = (width - 262 * scale) / 2;
    top = Math.max(30, (room - 100 * scale) * 0.45);
  };
  const helloAt = (t) => {
    const p = path.getPointAtLength(t * length);
    return { x: left + p.x * scale, y: top + p.y * scale };
  };
  const size = () => clamp(scale * 3.4, 4, 15);

  const moveTo = (x, y, drawing) => {
    if (tip && drawing) {
      const distance = Math.hypot(x - tip.x, y - tip.y);
      const steps = Math.min(200, Math.ceil(distance / 4));
      for (let i = 1; i <= steps; i++) {
        trail.push({
          x: tip.x + ((x - tip.x) * i) / steps,
          y: tip.y + ((y - tip.y) * i) / steps,
          age: 0, colour, drift: Math.random() - 0.5,
        });
      }
      if (trail.length > 1600) trail.splice(0, trail.length - 1600);
    }
    if (tip) hand.tilt += (clamp((x - tip.x) * 0.02, -0.35, 0.35) - hand.tilt) * 0.1;
    tip = { x, y };
  };

  const paint = (dt) => {
    ctx.clearRect(0, 0, width, height);
    for (const p of trail) {
      p.age += dt;
      const t = p.age / LIFE;
      const r = size() * (1 + t * 1.6);
      ctx.globalAlpha = 0.6 * Math.max(0, 1 - t) ** 1.5;
      ctx.drawImage(puffs[p.colour], p.x + (p.drift * 3 + 1.2) * t * size() - r, p.y + p.drift * 2 * t * size() - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    trail = trail.filter((p) => p.age < LIFE);
    if (tip) hand.draw(ctx, tip.x, tip.y, clamp(width * 0.1, 64, 125), colours[colour]);
  };

  resize();
  if (still) {
    const poster = () => {
      resize();
      trail = [];
      tip = null;
      for (let i = 0; i <= 200; i++) {
        const p = helloAt(i / 200);
        moveTo(p.x, p.y, true);
      }
      hand.tilt = 0;
      paint(0);
    };
    poster();
    document.fonts.ready.then(poster);
    addEventListener("resize", poster);
    return;
  }

  document.fonts.ready.then(resize);
  addEventListener("resize", resize);
  $("hint").hidden = false;
  hero.addEventListener("pointermove", (e) => {
    const box = canvas.getBoundingClientRect();
    if (!pointer) tip = null;
    pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    idle = 0;
  });
  const release = () => {
    if (pointer) clock = 0;
    pointer = null;
  };
  hero.addEventListener("pointerleave", release);
  hero.addEventListener("pointercancel", release);
  hero.addEventListener("click", () => {
    colour = (colour + 1) % colours.length;
    hand.points = POSES.skycolour(0.35);
  });

  whileVisible(hero, (dt) => {
    hand.ease(POSES.skywrite(0.35), 0.06);
    idle += dt;
    if (idle > 4) release();
    if (pointer) {
      if (!tip) tip = { ...pointer };
      moveTo(tip.x + (pointer.x - tip.x) * 0.35, tip.y + (pointer.y - tip.y) * 0.35, true);
    } else {
      clock += dt;
      if (clock < 0.8) {
        // Glide to the start of the word without drawing.
        written = 0;
        const start = helloAt(0);
        const from = tip || { x: -80, y: start.y + 60 };
        moveTo(from.x + (start.x - from.x) * 0.12, from.y + (start.y - from.y) * 0.12, false);
      } else if (clock < 0.8 + WRITE) {
        // Small steps, so that a slow frame doesn't cut the corners.
        const goal = (clock - 0.8) / WRITE;
        for (let t = written; t < goal; t += 0.004) {
          const p = helloAt(t);
          moveTo(p.x, p.y, t > 0);
        }
        written = goal;
      } else if (clock > WRITE + LIFE) {
        clock = 0;
      }
    }
    paint(dt);
  });
}

/* ---------- Board: the Cam-drawer gestures ---------- */

function startBoard() {
  const canvas = $("board");
  const controls = $("controls");
  const thumb = $("thumb");
  // The five colours that Cam-drawer cycles through.
  const colours = ["#2447e8", "#1b9e4b", "#e0342b", "#ffffff", "#111111"];
  const ERASE = 60;
  const hand = new Hand();
  let ctx, width, height;
  let dots = [];
  let tip = null;
  let mode = "draw";
  let colour = 0;
  let flash = 0;
  let queued = false;

  const radius = () => 3 + thumb.value * 0.17;
  const target = () => POSES[flash > 0 ? "colour" : mode](thumb.value / 100);

  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    for (const d of dots) {
      ctx.fillStyle = colours[d.colour];
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, 7);
      ctx.fill();
    }
    if (mode === "erase") {
      ctx.strokeStyle = "#14235c";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, ERASE, 0, 7);
      ctx.stroke();
    }
    hand.draw(ctx, tip.x, tip.y, clamp(width * 0.2, 90, 135), colours[colour]);
  };
  const refresh = () => {
    if (!still || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      hand.ease(target(), 1);
      paint();
    });
  };

  const use = (x, y) => {
    if (mode === "erase") {
      dots = dots.filter((d) => Math.hypot(d.x - x, d.y - y) > ERASE);
    } else {
      const steps = Math.max(1, Math.ceil(Math.hypot(x - tip.x, y - tip.y) / 3));
      for (let i = 1; i <= steps; i++) {
        dots.push({ x: tip.x + ((x - tip.x) * i) / steps, y: tip.y + ((y - tip.y) * i) / steps, r: radius(), colour });
      }
      if (dots.length > 5000) dots.splice(0, dots.length - 5000);
    }
    tip = { x, y };
    refresh();
  };

  const resize = () => {
    ctx = fit(canvas);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    tip = { x: clamp(tip ? tip.x : width * 0.68, 0, width), y: clamp(tip ? tip.y : height * 0.36, 0, height) };
    refresh();
  };
  resize();
  // Start with a loop already on the board.
  for (let t = 0; t <= 1; t += 0.004) {
    const a = t * Math.PI * 4;
    dots.push({
      x: width * (0.12 + 0.56 * t) - Math.sin(a) * width * 0.07,
      y: height * (0.36 + 0.13 * (1 - Math.cos(a))),
      r: radius(), colour: 0,
    });
  }
  addEventListener("resize", resize);

  const place = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const jump = (e) => {
    const [x, y] = place(e);
    tip = { x, y };
  };
  canvas.addEventListener("pointerenter", jump);
  canvas.addEventListener("pointerdown", jump);
  canvas.addEventListener("pointermove", (e) => use(...place(e)));
  canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
    if (!step) return;
    e.preventDefault();
    use(clamp(tip.x + step[0], 0, width), clamp(tip.y + step[1], 0, height));
  });

  controls.hidden = false;
  controls.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.dataset.pose === "colour") {
      colour = (colour + 1) % colours.length;
      flash = 0.7;
      mode = "draw";
      if (still) setTimeout(() => { flash = 0; refresh(); }, 700);
    } else {
      mode = button.dataset.pose;
    }
    controls.querySelectorAll("[aria-pressed]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.pose === mode));
    });
    refresh();
  });
  thumb.addEventListener("input", refresh);

  if (!still) {
    whileVisible(canvas, (dt) => {
      flash -= dt;
      hand.ease(target(), 0.16);
      paint();
    });
  }
}

/* ---------- Airship: one crate per mod ---------- */

function startAirship() {
  const envelope = $("envelope");
  const label = $("crate-name");
  const names = [...$("mods").children].map((li) => li.textContent);
  // Spread the Create mods through the balloon instead of leaving them in one block.
  const order = names.map((_, i) => names[(i * 50) % names.length]);
  const rows = [13, 18, 21, 22, 23, 22, 21, 18, 13];
  let next = 0;
  rows.forEach((count, r) => {
    const row = document.createElement("div");
    row.className = "row";
    for (let c = 0; c < count; c++) {
      const name = order[next++];
      const crate = document.createElement("div");
      crate.className = /\bCreate\b/.test(name) ? "crate create" : "crate";
      crate.dataset.name = name;
      crate.style.setProperty("--x", `${(Math.random() - 0.5) * 500}px`);
      crate.style.setProperty("--y", `${200 + Math.random() * 400}px`);
      crate.style.setProperty("--r", `${(Math.random() - 0.5) * 300}deg`);
      crate.style.setProperty("--d", `${(rows.length - r) * 70 + Math.random() * 250}ms`);
      row.append(crate);
    }
    envelope.append(row);
  });

  let current = null;
  const show = (crate) => {
    if (!crate) return;
    if (current) current.classList.remove("on");
    current = crate;
    crate.classList.add("on");
    label.textContent = crate.dataset.name;
  };
  show([...envelope.querySelectorAll(".crate")].find((c) => c.dataset.name === "Create Aeronautics"));
  const pick = (e) => show(e.target.closest(".crate"));
  envelope.addEventListener("pointerover", pick);
  envelope.addEventListener("click", pick);

  if (still) return;
  envelope.classList.add("waiting");
  new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    envelope.classList.remove("waiting");
    observer.disconnect();
  }, { threshold: 0.25 }).observe(envelope);
}

startSky();
startSmoke();
startBoard();
startAirship();
