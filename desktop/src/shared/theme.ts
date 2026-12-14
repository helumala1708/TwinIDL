import rebel from '../../../contracts/themes/rebel.json' with { type: 'json' };
import noir from '../../../contracts/themes/noir.json' with { type: 'json' };
import muse from '../../../contracts/themes/muse.json' with { type: 'json' };
import bloom from '../../../contracts/themes/bloom.json' with { type: 'json' };
import dream from '../../../contracts/themes/dream.json' with { type: 'json' };

export const THEME_IDS = ['rebel', 'noir', 'muse', 'bloom', 'dream'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export type Theme = typeof rebel;
export const THEMES = { rebel, noir, muse, bloom, dream } as Record<ThemeId, Theme>;
export const isThemeId = (v: unknown): v is ThemeId => THEME_IDS.includes(v as ThemeId);
