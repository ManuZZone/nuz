// One animation per surface. A new interaction cancels the previous transition
// instead of leaving conflicting classes/timers attached to a modal.
const active = new WeakMap();
export async function animateElement(node, effect, duration = 160) {
  if (!node) return;
  active.get(node)?.cancel();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const leaving = effect.startsWith('fadeOut');
  const offset = effect.endsWith('Down') ? -5 : 0;
  const hidden = { opacity: 0, transform: `translateY(${offset}px) scale(.985)` };
  const shown = { opacity: 1, transform: 'translateY(0) scale(1)' };
  const animation = node.animate(leaving ? [shown, hidden] : [hidden, shown], {
    duration, easing: 'cubic-bezier(.2,.8,.2,1)'
  });
  active.set(node, animation);
  try { await animation.finished; } catch { /* Superseded by a newer interaction. */ }
  finally { if (active.get(node) === animation) active.delete(node); }
}
