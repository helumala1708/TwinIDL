import { app } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isThemeId, type ThemeId } from '../shared/theme';

// Device-level shell settings only. The user profile belongs to the backend (Phase 2).
const file = () => path.join(app.getPath('userData'), 'shell-settings.json');

export function loadTheme(): ThemeId {
  try {
    const v = JSON.parse(readFileSync(file(), 'utf8')).themeId;
    if (isThemeId(v)) return v;
  } catch { /* first run or unreadable file: default */ }
  return 'muse';
}

export function saveTheme(themeId: ThemeId) {
  try {
    writeFileSync(file() + '.tmp', JSON.stringify({ themeId }));
    renameSync(file() + '.tmp', file());
  } catch (e) { console.error('[settings] could not save theme:', e); }
}
