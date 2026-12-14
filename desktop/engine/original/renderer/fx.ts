/** Screen effects over the stage (DOM, not WebGL): confetti for Done, a "!" pop for Forgot. */

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLORS = ['#FFC24B', '#B994E8', '#6CC5A0', '#F07A5F', '#FFFFFF'];

/** Burst of confetti from a point (window px), e.g. above her head. */
export function confetti(x: number, y: number, count = 50) {
  if (reduced) return;
  for (let i = 0; i < count; i++) {
    const d = document.createElement('div');
    Object.assign(d.style, {
      position: 'fixed', left: `${x}px`, top: `${y}px`, width: '9px', height: '14px', borderRadius: '2px',
      background: COLORS[i % COLORS.length], pointerEvents: 'none', zIndex: '8',
    });
    document.body.appendChild(d);
    const dx = (Math.random() - 0.5) * 560, up = 120 + Math.random() * 200, fall = 300 + Math.random() * 260, rot = (Math.random() - 0.5) * 1080;
    d.animate([
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx * 0.6}px,${-up}px) rotate(${rot * 0.4}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${dx}px,${fall}px) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 2300 + Math.random() * 900, easing: 'cubic-bezier(.2,.7,.4,1)' }).onfinish = () => d.remove();
  }
}

/** A gold "!" that pops next to her head. */
export function bang(x: number, y: number) {
  const d = document.createElement('div');
  d.textContent = '!';
  Object.assign(d.style, {
    position: 'fixed', left: `${x}px`, top: `${y}px`, zIndex: '8', pointerEvents: 'none',
    font: "700 44px Georgia, 'Times New Roman', serif", color: '#FFC24B', textShadow: '0 2px 0 #5A2A00',
  });
  document.body.appendChild(d);
  d.animate([
    { transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.3)', opacity: 1, offset: 0.25 },
    { transform: 'scale(1)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 0 },
  ], { duration: 1700, easing: 'ease-out' }).onfinish = () => d.remove();
}
