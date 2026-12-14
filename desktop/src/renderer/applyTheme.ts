import '../shared/ipc';
import { THEMES, type ThemeId } from '../shared/theme';

export function applyTheme(id: ThemeId, brand = false) {
  const t = THEMES[id], el = document.documentElement;
  for (const [k, v] of Object.entries(t.ui)) el.style.setProperty(`--${k}`, typeof v === 'number' ? `${v}px` : v);
  el.style.colorScheme = t.ui.scheme;
  el.dataset.theme = brand ? 'twinidl' : id; if (brand) el.style.colorScheme = 'dark';
  el.dataset.notification = t.notification.shape;
  el.dataset.motion = t.notification.motion;
}
