const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $$ = (s) => document.querySelectorAll(s);

// ظاهر شدن کارت‌ها هنگام اسکرول
document.documentElement.classList.add('js');
const seen = new IntersectionObserver((list) => list.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add('show'); seen.unobserve(e.target); }
}));
$$('.reveal').forEach((el) => seen.observe(el));

// نمایش رمز و نوار قدرت رمز
$$('.eye').forEach((b) => b.addEventListener('click', () => {
  const i = b.previousElementSibling;
  i.type = i.type === 'password' ? 'text' : 'password';
  b.classList.toggle('on');
}));
const bar = document.querySelector('.meter i');
if (bar) document.querySelector('[name=password]').addEventListener('input', (e) => {
  const v = e.target.value;
  const score = [v.length >= 8, v.length >= 12, /[A-Z]/.test(v) && /[a-z]/.test(v), /\d/.test(v), /[^A-Za-z0-9]/.test(v)].filter(Boolean).length;
  bar.style.width = score * 20 + '%';
  bar.style.background = ['#ff5470', '#ff5470', '#ffb020', '#ffd83d', '#7ee081', '#00e0c6'][score];
});

if (!calm) {
  // کج شدن سه‌بعدی و دکمه‌های آهنربایی (فقط با موس)
  if (matchMedia('(hover: hover)').matches) {
    const follow = (sel, fn) => $$(sel).forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = fn((e.clientX - r.left) / r.width - .5, (e.clientY - r.top) / r.height - .5);
      });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
    follow('.tilt', (x, y) => `perspective(800px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg)`);
    follow('.magnet', (x, y) => `translate(${x * 12}px, ${y * 8}px)`);
  }

  // تایپ خودکار
  const t = document.querySelector('.typing');
  if (t) {
    const words = t.dataset.words.split('|');
    let w = 0, n = words[0].length, dir = -1;
    t.classList.add('live');
    const tick = () => {
      n += dir;
      t.textContent = words[w].slice(0, n);
      let wait = dir > 0 ? 70 : 35;
      if (n <= 0) { dir = 1; w = (w + 1) % words.length; }
      else if (n >= words[w].length) { dir = -1; wait = 1800; }
      setTimeout(tick, wait);
    };
    setTimeout(tick, 2000);
  }

  // شبکهٔ ذرات متحرک
  const c = document.getElementById('net'), x = c.getContext('2d');
  let W, H, dots;
  const size = () => {
    W = c.width = innerWidth; H = c.height = innerHeight;
    dots = Array.from({ length: Math.min(90, Math.floor(W / 14)) }, () => ({
      x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .5, vy: (Math.random() - .5) * .5,
    }));
  };
  const line = (a, b, max) => {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < max) {
      x.strokeStyle = `rgba(201,168,98,${(1 - d / max) * .35})`;
      x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
    }
  };
  const draw = () => {
    x.clearRect(0, 0, W, H);
    dots.forEach((p, i) => {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > W) p.vx *= -1;
      if (p.y < 0 || p.y > H) p.vy *= -1;
      x.fillStyle = 'rgba(232,212,165,.45)';
      x.fillRect(p.x, p.y, 2, 2);
      for (let j = i + 1; j < dots.length; j++) line(p, dots[j], 110);
    });
    requestAnimationFrame(draw);
  };
  addEventListener('resize', size);
  size(); draw();
}

// نوار پیشرفت اسکرول
const prog = document.querySelector('.progress');
addEventListener('scroll', () => {
  prog.style.transform = `scaleX(${scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)})`;
}, { passive: true });

// نور روی کارت‌ها
addEventListener('pointermove', (e) => {
  $$('.feature').forEach((el) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty('--x', e.clientX - r.left + 'px');
    el.style.setProperty('--y', e.clientY - r.top + 'px');
  });
});

// کپی و تأیید
addEventListener('click', (e) => {
  const c = e.target.closest('[data-copy]');
  if (c) navigator.clipboard.writeText(c.dataset.copy).then(() => {
    const old = c.dataset.old ??= c.innerHTML;
    c.textContent = 'کپی شد ✓';
    setTimeout(() => { c.innerHTML = old; }, 1600);
  });
  const q = e.target.closest('[data-confirm]');
  if (q && !confirm(q.dataset.confirm)) e.preventDefault();
});

// کرهٔ نقطه‌ای چرخان
const globe = document.getElementById('globe');
if (globe) {
  const g = globe.getContext('2d');
  const N = 900, golden = Math.PI * (3 - Math.sqrt(5));
  const pts = Array.from({ length: N }, (_, i) => {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y);
    return [Math.cos(golden * i) * r, y, Math.sin(golden * i) * r];
  });
  const hubs = [40, 160, 290, 410, 530, 660, 790].map((i) => pts[i]);
  let S = 0;
  const fit = () => {
    const d = Math.min(devicePixelRatio || 1, 2);
    S = globe.clientWidth;
    globe.width = globe.height = S * d;
    g.setTransform(d, 0, 0, d, 0, 0);
  };
  const project = ([x, y, z], a, lift = 1) => {
    const c = Math.cos(a), s = Math.sin(a), X = x * c - z * s, Z = x * s + z * c;
    const tilt = .35, Y = y * Math.cos(tilt) - Z * Math.sin(tilt), D = y * Math.sin(tilt) + Z * Math.cos(tilt);
    return [S / 2 + X * S * .38 * lift, S / 2 + Y * S * .38 * lift, D];
  };
  const frame = (t) => {
    const a = t / 6000;
    g.clearRect(0, 0, S, S);
    const halo = g.createRadialGradient(S / 2, S / 2, S * .2, S / 2, S / 2, S * .5);
    halo.addColorStop(0, 'rgba(201,168,98,.16)');
    halo.addColorStop(1, 'rgba(201,168,98,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, S, S);
    pts.forEach((p) => {
      const [x, y, d] = project(p, a);
      g.fillStyle = `rgba(232,206,146,${.12 + (d + 1) * .36})`;
      g.fillRect(x, y, 1 + (d + 1) * .6, 1 + (d + 1) * .6);
    });
    // مسیرهای نورانی بین سرورها
    hubs.forEach((from, i) => {
      const to = hubs[(i + 3) % hubs.length], head = (t / 2600 + i * .31) % 1.4;
      for (let k = 0; k <= 40; k++) {
        const u = k / 40, m = from.map((v, j) => v * (1 - u) + to[j] * u), len = Math.hypot(...m) || 1;
        const [x, y, d] = project(m.map((v) => v / len), a, 1 + Math.sin(Math.PI * u) * .22);
        const near = u < head && head - u < .35 ? 1 - (head - u) / .35 : 0;
        if (d > -.2) { g.fillStyle = `rgba(255,236,190,${.08 + near * .9})`; g.fillRect(x, y, 1.2 + near * 1.8, 1.2 + near * 1.8); }
      }
      const [x, y, d] = project(from, a);
      if (d > 0) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fillStyle = '#f6e3b4'; g.fill(); }
    });
    if (!calm) requestAnimationFrame(frame);
  };
  addEventListener('resize', fit);
  fit();
  requestAnimationFrame(frame);
}

// پر کردن سریع فیلدها (مبلغ و پاسخ آماده)
$$('[data-fill]').forEach((b) => b.addEventListener('click', () => {
  const f = document.querySelector(`[name="${b.dataset.to}"]`);
  f.value = b.dataset.fill;
  f.focus();
}));
