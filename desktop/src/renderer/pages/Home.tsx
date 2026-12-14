/** The approved mirror artwork (references/twinidl_mirror.*), or '' while there is none: then the page has no picture, never a stand-in for it. */
declare const __MIRROR_ART__: string;
import { useState } from 'react';
import { THEME_IDS, THEMES, type ThemeId } from '../../shared/theme';
import { Logo, Profiles } from '../Brand';
import { WorldView } from '../WorldView';

export const ABOUT: Record<ThemeId, string> = {
  rebel: 'An urban loft in black and crimson. Exposed brick, bold and direct.', noir: 'A luxury apartment above the night skyline. Charcoal and silver.', muse: 'A creative studio in earthy neutrals, wood and warm light.',
  bloom: 'A cozy bedroom in lavender, sage and cream, full of plants.', dream: 'Ivory, blush and soft pastels. Elegant and restful.',
};
/** One real room at a time, to look around in. Nobody has to have an account for that. */
function Preview({ id, onClose, onStart, onChange }: { id: ThemeId; onClose(): void; onStart(): void; onChange(t: ThemeId): void }) {
  const i = THEME_IDS.indexOf(id);
  return <div className="worldpreview" role="dialog" aria-label={`${THEMES[id].label} preview`} data-preview={id} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
    <WorldView themeId={id} record={null} inset={0} />
    <div className="worldinfo"><h2>{THEMES[id].label}</h2><p>{ABOUT[id]}</p><p className="status">Drag to look around, scroll to move closer.</p></div>
    <div className="bottombar"><button id="preview-close" autoFocus onClick={onClose}>Back</button><p><button id="preview-prev" onClick={() => onChange(THEME_IDS[(i + 4) % 5]!)}>Previous world</button> <button id="preview-next" onClick={() => onChange(THEME_IDS[(i + 1) % 5]!)}>Next world</button></p><button className="primary" id="preview-start" onClick={onStart}>Create your twin here →</button></div>
  </div>;
}
export function WorldCards({ onOpen, value, large = false }: { onOpen(t: ThemeId): void; value?: ThemeId; large?: boolean }) {
  return <div className={large ? 'worldcards large' : 'worldcards'}>{THEME_IDS.map((id) => <button key={id} data-world={id} aria-pressed={value ? value === id : undefined} onClick={() => onOpen(id)}>
    <img src={`previews/${id}.jpg`} alt={`The ${THEMES[id].label} room`} loading="lazy" /><span><strong>{THEMES[id].label}</strong><small>{large ? ABOUT[id] : THEMES[id].tagline}</small></span></button>)}</div>;
}
/** The first page of TwinIDL. No 3D runs here until a world is opened. */
export function Home({ onStart, onSignIn }: { onStart(): void; onSignIn(): void }) {
  const [open, setOpen] = useState<ThemeId | null>(null), [all, setAll] = useState(false);
  if (open) return <Preview id={open} onClose={() => setOpen(null)} onChange={setOpen} onStart={() => { void window.kannamma.setTheme(open); onStart(); }} />;
  return <div className="home" id="welcome">
    <div className="homebar"><Logo full size={46} /><span className="grow" />{all && <button id="all-back" onClick={() => setAll(false)}>Home</button>}<button id="go-login" onClick={onSignIn}>Sign in</button></div>
    {all ? <section className="worlds"><h1>Explore Our Worlds</h1><p className="lead">Five places to live in. Open one to look around.</p><WorldCards large onOpen={setOpen} /><button className="cta" id="go-signup" onClick={onStart}><b><Profiles /></b><span>Create Your Twin</span><i>→</i></button></section> : <>
      <section className={__MIRROR_ART__ ? 'herosec' : 'herosec noart'}>
        <div className="herotext"><h1>Meet Your<br />Digital <em>Twin</em></h1><p className="lead">Create, customize and live with your AI twin across unique worlds.</p>
          <button className="cta" id="go-signup" onClick={onStart}><b><Profiles /></b><span>Create Your Twin</span><i>→</i></button></div>
        {__MIRROR_ART__ && <div className="heroart"><img src={`brand/${__MIRROR_ART__}`} alt="A woman looks into a mirror and sees her digital twin" /></div>}
      </section>
      <section className="worlds"><div className="worldshead"><h2>Explore Our Worlds</h2><button id="view-all" onClick={() => setAll(true)}>View All →</button></div><WorldCards onOpen={setOpen} /></section></>}
  </div>;
}
