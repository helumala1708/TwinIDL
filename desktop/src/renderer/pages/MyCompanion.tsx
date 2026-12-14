import { useEffect, useState } from 'react';
import { isAvatarRecord, isOriginal, originalRecord, type AvatarRecord } from '../../shared/avatarRecord';

/** Two companions that never mix: the original Kannamma, and the one made by the user. Changing between them touches appearance only. */
export function MyCompanion({ record, onRecord, onCreate, onWardrobe }: { onWardrobe(): void; record: AvatarRecord; onRecord(r: AvatarRecord): void; onCreate(): void }) {
  const [own, setOwn] = useState<AvatarRecord | null>(null), [note, setNote] = useState(''), orig = isOriginal(record);
  useEffect(() => { void window.kannamma.loadPrefs('personal').then((r) => setOwn(isAvatarRecord(r) ? r : null)); }, [record]);
  const use = (r: AvatarRecord, msg: string) => void window.kannamma.saveAvatar(r).then(() => { onRecord(r); setNote(msg); void window.kannamma.matchOutfit(); }, () => setNote('That could not be saved. Please try again.'));
  return <><h1>My Companion</h1>
    <section className="tile" data-mode="original" data-active={orig || undefined}><h2>Kannamma</h2><p>The original. Her face and her curls are always exactly hers. She dresses for the world, if you like, and in Bloom she wears her own clothes.</p>{orig ? <p className="status">With you now.</p> : <button id="use-original" onClick={() => use(originalRecord(), 'Kannamma is with you.')}>Use original Kannamma</button>}</section>
    <section className="tile" data-mode="personal" data-active={!orig || undefined}><h2>Your personalized companion</h2><p>{own ? 'Made by you, and kept for you even while Kannamma is here.' : 'Make someone of your own, from a photograph or by hand.'}</p>
      <div className="row">{own && orig && <button id="use-personal" onClick={() => use(own, 'Your own companion is back.')}>Use my companion</button>}<button id="create-personal" className={own ? '' : 'primary'} onClick={onCreate}>{own ? 'Change how they look' : 'Create personalized companion'}</button>{!orig && <button onClick={onWardrobe}>Wardrobe</button>}{!orig && <button id="reset-original" onClick={() => use(originalRecord(), 'Back to the original Kannamma. Your reminders, conversations and settings are untouched, and your companion is kept.')}>Reset to original Kannamma</button>}</div></section>
    {!orig && <section className="tile"><h2>Movement</h2><label className="inline">How they move<select id="movement" value={record.movement ?? record.base} onChange={(e) => use({ ...record, movement: e.target.value as 'feminine' }, 'Saved.')}><option value="feminine">Feminine</option><option value="masculine">Masculine</option></select></label><p className="status">Only how they walk, stand and gesture. Feelings and reactions are the same for everyone.</p></section>}
    {note && <p role="status">{note}</p>}</>;
}
