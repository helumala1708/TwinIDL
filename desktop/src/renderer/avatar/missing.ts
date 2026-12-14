/** The public version ships without the 3D avatar files (privacy and licensing). Asked only after a figure failed to load, so a full install never notices this. */
export const AVATAR_NOTICE = 'The original 3D avatar is not included in this version because of privacy and licensing restrictions. Reminders, decisions, chat and demo mode still work.';
const FILES = ['avatar/master.glb', 'avatar/neutral/neutral_base.glb', 'avatar/masculine/neutral_base.glb'];
export async function avatarMissing(): Promise<boolean> {
  for (const f of FILES) { const r = await fetch(f, { method: 'HEAD' }).catch(() => null); if (r?.status === 404) return true; }
  return false;
}
