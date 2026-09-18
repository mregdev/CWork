'use client';

import { useEffect, useRef, type CSSProperties, type PointerEvent } from 'react';
import Image from 'next/image';
import { AUTH_SUCCESS_DURATION, type AuthPhase } from '@/hooks/use-auth-transition';
import styles from './auth-visual.module.css';

type Phase = AuthPhase | 'checking';
type Particle = { angle: number; radius: number; depth: number; speed: number; size: number; tint: number };
const WORDS = ['LEARN', 'BUILD', 'REPEAT'];
const TAU = Math.PI * 2;

export function AuthVisual({ phase = 'idle', mode = 'login' }: { phase?: Phase; mode?: 'login' | 'register' }) {
  const panelRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const animation = useRef<{ phase: Phase; since: number }>({ phase: 'idle', since: 0 });

  useEffect(() => {
    animation.current = { phase, since: performance.now() };
  }, [phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const panel = panelRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !panel || !ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 1;
    let height = 1;
    let frame = 0;
    let previous = 0;
    let clock = 0;
    let inView = true;
    let disposed = false;
    const camera = { x: 0, y: 0 };
    // Seeded positions avoid a different composition on every render and resize.
    let seed = 53;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const particles: Particle[] = Array.from({ length: 680 }, () => ({
      angle: random() * TAU, radius: .3 + random() * .7, depth: random(),
      speed: .04 + random() * .14, size: .4 + random() * 1.4, tint: random(),
    }));

    const draw = (now: number) => {
      frame = 0;
      if (disposed || !inView || document.hidden) return;
      const delta = previous ? Math.min((now - previous) / 1000, .05) : 0;
      previous = now;
      const state = animation.current;
      const success = state.phase === 'success' && !reduced.matches;
      const progress = success ? Math.min(1, (now - state.since) / AUTH_SUCCESS_DURATION) : 0;
      const working = state.phase === 'submitting' || state.phase === 'checking';
      if (!reduced.matches) clock += delta * (working ? 1.8 : 1);
      const surge = success ? Math.sin(progress * Math.PI) : 0;
      camera.x += ((reduced.matches ? 0 : pointer.current.x) - camera.x) * .045;
      camera.y += ((reduced.matches ? 0 : pointer.current.y) - camera.y) * .045;
      const centerX = width * .66 + camera.x * 26;
      const centerY = height * .48 + camera.y * 22;
      const radius = Math.min(width * .49, height * .48);
      ctx.clearRect(0, 0, width, height);

      // A tilted three-dimensional particle orbit, not a continuously repainted bitmap.
      const glow = ctx.createRadialGradient(centerX, centerY, radius * .1, centerX, centerY, radius * 1.35);
      glow.addColorStop(0, `rgba(33, 199, 180, ${.025 + surge * .1})`);
      glow.addColorStop(.6, `rgba(22, 164, 163, ${.065 + surge * .1})`);
      glow.addColorStop(1, 'rgba(8, 18, 27, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < (width < 600 ? 360 : particles.length); i++) {
        const p = particles[i];
        const angle = p.angle + clock * p.speed + surge * 1.8;
        const orbit = radius * p.radius * (1 - surge * .3);
        const depth = Math.sin(angle) * .5 + .5;
        const x = Math.cos(angle) * orbit;
        const y = Math.sin(angle) * orbit * (.42 + p.depth * .38);
        const tilt = -.48 + camera.x * .08;
        let px = centerX + x * Math.cos(tilt) - y * Math.sin(tilt);
        let py = centerY + x * Math.sin(tilt) + y * Math.cos(tilt);
        if (success) {
          const expansion = Math.max(0, (progress - .42) / .58) ** 2;
          px += (px - centerX) * expansion * 4;
          py += (py - centerY) * expansion * 4;
        }
        const opacity = (.14 + depth * .64) * (1 - progress * .45);
        ctx.fillStyle = p.tint > .92 ? `rgba(178, 187, 255, ${opacity})` : `rgba(111, 238, 219, ${opacity})`;
        const size = p.size * (.55 + depth * .6);
        ctx.beginPath();
        ctx.arc(px, py, size, 0, TAU);
        ctx.fill();
        if ((working || success) && i % 3 === 0) {
          ctx.strokeStyle = `rgba(114, 249, 222, ${opacity * .32})`;
          ctx.lineWidth = size * .55;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + (px - centerX) * (.018 + surge * .19), py + (py - centerY) * (.018 + surge * .19));
          ctx.stroke();
        }
      }

      // Sparse, slow-moving stars give the otherwise quiet side of the composition depth.
      for (let i = 0; i < 36; i++) {
        const p = particles[i];
        const x = ((p.depth * width + clock * 3 * p.speed) % width) + camera.x * p.size * 5;
        const y = p.radius * height + camera.y * p.size * 4;
        ctx.fillStyle = `rgba(183, 221, 230, ${.15 + Math.sin(clock * .5 + i) * .1})`;
        ctx.fillRect(x, y, 1, 1);
      }
      if (!reduced.matches) frame = requestAnimationFrame(draw);
    };

    const refresh = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      width = panel.clientWidth;
      height = panel.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      refresh();
    };
    const resizeObserver = new ResizeObserver(resize);
    const visibilityObserver = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; refresh(); });
    resizeObserver.observe(panel);
    visibilityObserver.observe(panel);
    document.addEventListener('visibilitychange', refresh);
    reduced.addEventListener('change', refresh);
    resize();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      reduced.removeEventListener('change', refresh);
    };
  }, []);

  function move(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === 'touch') return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    const y = (event.clientY - bounds.top) / bounds.height * 2 - 1;
    pointer.current = { x, y };
    event.currentTarget.style.setProperty('--pointer-x', `${x * 12}px`);
    event.currentTarget.style.setProperty('--pointer-y', `${y * 9}px`);
    event.currentTarget.style.setProperty('--light-x', `${(x + 1) * 50}%`);
    event.currentTarget.style.setProperty('--light-y', `${(y + 1) * 50}%`);
  }

  function leave() {
    pointer.current = { x: 0, y: 0 };
    panelRef.current?.style.setProperty('--pointer-x', '0px');
    panelRef.current?.style.setProperty('--pointer-y', '0px');
  }

  const message = phase === 'checking' ? 'Sistem hazırlanıyor'
    : phase === 'submitting' ? (mode === 'register' ? 'Hesabın oluşturuluyor' : 'Giriş doğrulanıyor')
    : phase === 'success' ? (mode === 'register' ? 'Hesabın hazır. Başlayalım.' : 'Hazırsın. Başlayalım.') : '';

  return (
    <section ref={panelRef} className={styles.panel} data-phase={phase} aria-label="53 · Learn Build Repeat"
      onPointerMove={move} onPointerLeave={leave} style={{ '--success-duration': `${AUTH_SUCCESS_DURATION}ms` } as CSSProperties}>
      <div className={styles.grid} aria-hidden="true" />
      <div className={styles.aurora} aria-hidden="true" />
      <canvas ref={canvasRef} className={styles.particles} aria-hidden="true" />
      <div className={styles.orbits} aria-hidden="true"><i /><i /><i /></div>
      <div className={styles.spotlight} aria-hidden="true" />
      <span className={styles.logo}><Image src="/53.png" alt="53" width={269} height={152} priority /></span>
      <div className={styles.composition}>
        <div className={styles.registrationMark} aria-hidden="true"><span /> <span>01 — 03</span></div>
        <h1 className={styles.title} lang="en" aria-label="Learn Build Repeat">
          {WORDS.map((word, row) => <span className={styles.word} key={word} aria-hidden="true" style={{ '--row': row } as CSSProperties}>
            <span className={styles.number}>0{row + 1}</span>
            <span className={styles.letters}>{Array.from(word).map((letter, index) => <span className={styles.letter} key={index} style={{ '--letter': index } as CSSProperties}>{letter}</span>)}</span>
          </span>)}
        </h1>
        <div className={styles.baseline} aria-hidden="true"><span /><span /><span /></div>
        <div className={styles.status} role="status" aria-live="polite" aria-atomic="true">
          {message && <><span className={styles.statusLight} aria-hidden="true" /><span>{message}</span></>}
        </div>
      </div>
      <div className={styles.shockwave} aria-hidden="true" />
      <div className={styles.coordinates}>{mode === 'login' ? <>41.0201° N<br />40.5234° E</> : <>LOCAL<br />CAMPUS</>}</div>
      <span className={styles.corner} aria-hidden="true">+</span>
    </section>
  );
}
