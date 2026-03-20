/** Read CSS variables for Chart.js (theme-aware). */
export function chartAxisColors(): { tick: string; grid: string } {
  const root = document.documentElement;
  const tick =
    getComputedStyle(root).getPropertyValue('--color-text-muted').trim() ||
    '#64748b';
  const grid =
    getComputedStyle(root).getPropertyValue('--color-border').trim() ||
    'rgba(0,0,0,0.08)';
  return { tick, grid };
}
