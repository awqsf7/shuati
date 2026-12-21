// 60/120fps Canvas confetti burst overlay (1:1 port of ConfettiBurstOverlay in DuoComponents.kt)
window.Confetti = (() => {
  const PALETTE = ['#58CC02', '#1CB0F6', '#FF9600', '#FFC800', '#CE82FF', '#FF4B4B'];
  const DURATION_MS = 1050;
  let rafId = null;

  function burst() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const originX = width * 0.5;
    const originY = height * 0.38;
    const gravity = 900;

    const particles = Array.from({ length: 38 }, () => ({
      angleRad: Math.random() * Math.PI * 2,
      speed: 240 + Math.random() * 520,
      size: 10 + Math.random() * 14,
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      isCircle: Math.random() < 0.5,
      spinSpeed: (Math.random() - 0.5) * 720
    }));

    if (rafId) cancelAnimationFrame(rafId);
    const startTime = performance.now();

    function frame(now) {
      const rawT = Math.min((now - startTime) / DURATION_MS, 1);
      // FastOutSlowIn-like ease
      const t = 1 - Math.pow(1 - rawT, 2.2);
      ctx.clearRect(0, 0, width, height);

      const alpha = Math.max(0, Math.min(1, 1 - Math.max(0, t - 0.55) / 0.45));

      for (const p of particles) {
        const x = originX + Math.cos(p.angleRad) * p.speed * t;
        const y = originY + Math.sin(p.angleRad) * p.speed * t + 0.5 * gravity * t * t;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.isCircle) {
          ctx.beginPath();
          ctx.arc(x, y, p.size * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.translate(x, y);
          ctx.rotate((p.spinSpeed * t * Math.PI) / 180);
          ctx.beginPath();
          ctx.roundRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7, 3);
          ctx.fill();
        }
        ctx.restore();
      }

      if (rawT < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        rafId = null;
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  return { burst };
})();
