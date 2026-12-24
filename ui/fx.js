// Visual effects shared by the setup page and the popup. Every effect is skipped
// when the system asks for reduced motion.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Night sky: twinkling stars and the occasional shooting star, drawn on a canvas. */
export function startSky({ stars = 140, shooting = true } = {}) {
  const c = document.createElement('canvas');
  c.className = 'sky';
  c.setAttribute('aria-hidden', 'true');
  document.body.prepend(c);
  const ctx = c.getContext('2d');
  let w, h, dpr, pts, shots = [];
  const resize = () => {
    dpr = Math.min(1.5, devicePixelRatio || 1);
    w = c.width = innerWidth * dpr;
    h = c.height = innerHeight * dpr;
    pts = Array.from({ length: stars }, () => ({
      x: Math.random() * w,
      y: Math.random() * h * 0.85,
      r: (Math.random() * 1.2 + 0.2) * dpr,
      p: Math.random() * Math.PI * 2,
      s: 0.6 + Math.random() * 1.6,
      color: `hsl(${Math.random() < 0.15 ? 330 : Math.random() < 0.3 ? 190 : 260}, 100%, 92%)`,
    }));
  };
  resize();
  addEventListener('resize', resize);
  let lastFrame = 0;
  const draw = (t) => {
    if (!reduce) requestAnimationFrame(draw);
    // 30 fps is plenty for twinkling stars and halves the work.
    if (t - lastFrame < 33) return;
    lastFrame = t;
    ctx.clearRect(0, 0, w, h);
    for (const s of pts) {
      ctx.globalAlpha = reduce ? 0.7 : 0.35 + 0.65 * Math.abs(Math.sin(s.p + (t / 1000) * s.s));
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (shooting && !reduce) {
      if (Math.random() < 0.008 && shots.length < 2) {
        shots.push({ x: Math.random() * w * 0.7 + w * 0.2, y: Math.random() * h * 0.3, vx: -(12 + Math.random() * 12) * dpr, vy: (5 + Math.random() * 4) * dpr, life: 1 });
      }
      shots = shots.filter((s) => s.life > 0);
      for (const s of shots) {
        const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 14, s.y - s.vy * 14);
        g.addColorStop(0, `rgba(255,255,255,${s.life})`);
        g.addColorStop(0.3, `rgba(255,150,210,${s.life * 0.6})`);
        g.addColorStop(1, 'rgba(255,79,163,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 14, s.y - s.vy * 14);
        ctx.stroke();
        s.x += s.vx;
        s.y += s.vy;
        s.life -= 0.024;
      }
    }
  };
  requestAnimationFrame(draw);
}

/** Moon, drifting clouds, a shrine-and-mountains skyline, film grain and vignette. */
export function addScenery({ skyline = true } = {}) {
  const frag = document.createDocumentFragment();
  const mk = (cls) => {
    const d = document.createElement('div');
    d.className = cls;
    d.setAttribute('aria-hidden', 'true');
    frag.appendChild(d);
    return d;
  };
  mk('moon');
  mk('cloud c1');
  mk('cloud c2');
  if (skyline) {
    const s = mk('skyline');
    s.innerHTML = `
<svg viewBox="0 0 1440 200" preserveAspectRatio="xMidYMax slice" width="100%" height="100%">
  <defs>
    <linearGradient id="sk-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".55"/><stop offset=".08" stop-color="#ff4fa3" stop-opacity="0"/></linearGradient>
    <linearGradient id="sk-fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9b5cff" stop-opacity="0"/><stop offset="1" stop-color="#9b5cff" stop-opacity=".18"/></linearGradient>
  </defs>
  <path d="M0 120 L120 70 L210 105 L330 40 L470 110 L560 80 L700 120 L820 60 L960 115 L1080 75 L1200 112 L1320 55 L1440 100 V200 H0Z" fill="#120822"/>
  <path d="M0 120 L120 70 L210 105 L330 40 L470 110 L560 80 L700 120 L820 60 L960 115 L1080 75 L1200 112 L1320 55 L1440 100" fill="none" stroke="url(#sk-rim)" stroke-width="2"/>
  <rect y="100" width="1440" height="100" fill="url(#sk-fog)"/>
  <path d="M0 160 Q200 130 380 150 T760 145 T1120 150 T1440 140 V200 H0Z" fill="#07030f"/>
  <!-- torii gate -->
  <g fill="#07030f" transform="translate(1060 78)">
    <path d="M-8 4 Q60 -8 128 4 L124 14 Q60 4 -4 14Z"/>
    <rect x="6" y="22" width="108" height="8"/>
    <rect x="20" y="10" width="9" height="80"/>
    <rect x="91" y="10" width="9" height="80"/>
    <rect x="55" y="18" width="10" height="14"/>
  </g>
  <!-- pagoda -->
  <g fill="#07030f" transform="translate(250 60)">
    <rect x="28" y="0" width="4" height="16"/>
    <path d="M6 22 L30 12 L54 22 Z"/><rect x="16" y="22" width="28" height="12"/>
    <path d="M0 40 L30 28 L60 40 Z"/><rect x="12" y="40" width="36" height="14"/>
    <path d="M-6 60 L30 46 L66 60 Z"/><rect x="8" y="60" width="44" height="40"/>
  </g>
  <!-- cherry tree -->
  <g transform="translate(130 120)">
    <path d="M18 60 Q20 30 10 12 M18 40 Q32 26 44 20" stroke="#07030f" stroke-width="6" fill="none" stroke-linecap="round"/>
    <g fill="#ff4fa3" opacity=".55"><circle cx="8" cy="10" r="16"/><circle cx="30" cy="4" r="14"/><circle cx="46" cy="18" r="13"/><circle cx="-6" cy="22" r="10"/></g>
  </g>
  <!-- lanterns -->
  <g fill="#ffcf5a"><circle cx="1020" cy="150" r="3"/><circle cx="1210" cy="152" r="3"/><circle cx="640" cy="158" r="2.5"/></g>
</svg>`;
  }
  mk('vignette');
  mk('grain');
  document.body.prepend(frag);
}

/** Sakura petals in three depth layers (far ones small and blurred, near ones big). */
export function startPetals(count = 22) {
  if (reduce) return;
  const layer = document.createElement('div');
  layer.className = 'petals';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const depth = i % 3; // 0 far, 1 mid, 2 near
    const p = document.createElement('i');
    const size = [7, 11, 17][depth] + Math.random() * 4;
    p.className = 'd' + depth;
    p.style.left = Math.random() * 100 + '%';
    p.style.width = size + 'px';
    p.style.height = size * 0.78 + 'px';
    p.style.animationDuration = `${[22, 15, 10][depth] + Math.random() * 6}s, ${3 + Math.random() * 3}s`;
    p.style.animationDelay = `${-Math.random() * 24}s, 0s`;
    layer.appendChild(p);
  }
  document.body.prepend(layer);
}

/** Cards slide and unblur into view as you scroll. */
export function revealOnScroll(selector = '.card, .reveal') {
  const els = document.querySelectorAll(selector);
  if (reduce || !('IntersectionObserver' in window)) return els.forEach((e) => e.classList.add('in'));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.08 }
  );
  els.forEach((e, i) => {
    e.style.setProperty('--d', `${Math.min(i, 6) * 60}ms`);
    io.observe(e);
  });
}

/** Ink-splash ripple on every button press. */
export function ripples() {
  document.addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled || reduce) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement('span');
    s.className = 'ripple';
    const size = Math.max(r.width, r.height) * 2.2;
    s.style.width = s.style.height = size + 'px';
    s.style.left = ev.clientX - r.left - size / 2 + 'px';
    s.style.top = ev.clientY - r.top - size / 2 + 'px';
    b.appendChild(s);
    setTimeout(() => s.remove(), 650);
  });
}

/** Typewriter text for speech bubbles; only retypes when the text actually changes. */
export function typeInto(el, text) {
  if (el.dataset.full === text) return;
  el.dataset.full = text;
  clearInterval(el._tw);
  if (reduce) {
    el.textContent = text;
    return;
  }
  let i = 0;
  el.textContent = '';
  el.classList.add('typing');
  el._tw = setInterval(() => {
    i += 2;
    el.textContent = text.slice(0, i);
    if (i >= text.length) {
      clearInterval(el._tw);
      el.classList.remove('typing');
    }
  }, 18);
}
