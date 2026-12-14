import { THEME_IDS, THEMES, type ThemeId } from '../shared/theme';

/** Pictures of the real rooms, rendered from the app's own scenes (tools/room_previews.py). */
export function ThemePicker({ value, onChoose, large = false }: { value: ThemeId; onChoose(id: ThemeId): void; large?: boolean }) {
  return <div className={large ? 'themecards large' : 'themecards'} role="radiogroup" aria-label="Theme">{THEME_IDS.map((id) =>
    <button key={id} role="radio" aria-checked={id === value} data-theme-choice={id} onClick={() => onChoose(id)}>
      <img src={`previews/${id}.jpg`} alt="" /><strong>{THEMES[id].label}</strong><small>{THEMES[id].tagline}</small></button>)}</div>;
}
