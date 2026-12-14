import { createContext } from 'react';
import type { Profile } from '../../shared/profile';
import { LifeBubble } from './bubble';
import type { LivingCharacter } from './character';
import { PlatformDirector, type Mind } from './director';
import { NaturalVoice } from './voice';

/** Builds a Director for whoever is shown, wherever. There is one kind. */
export class Host {
  profile: Profile | null = null; userName = ''; focus = false; quiet = false; onProblem: ((s: string) => void) | null = null;
  /** Reminders are spoken aloud only if the user asked for that; conversation always is. */
  aloud = true;
  readonly mind: Mind = { intensity: () => this.profile?.companion.animation ?? 0.6, focus: () => this.focus, quiet: () => this.quiet };
  direct(ch: LivingCharacter, stage: unknown): PlatformDirector {
    let root = document.getElementById('lifebubble');
    if (!root) { root = document.createElement('div'); root.id = 'lifebubble'; root.setAttribute('aria-live', 'polite'); document.body.append(root); }
    const voice = new NaturalVoice(ch, () => this.profile, () => this.aloud), b = window.kannamma;
    voice.onProblem = (s) => this.onProblem?.(s);
    const bridge = {
      respond: (id: number, a: string) => b.brainRespond(id, a), ignored: (id: number) => b.brainRespond(id, 'ignored'), openLink: (u: string) => void b.openLink(u).catch(() => false),
      setVisible: (on: boolean) => b.stageVisible(on), sceneState: (s: string) => { document.documentElement.dataset.scene_ = s; b.sceneState(s); },
    };
    return new PlatformDirector(ch, stage, new LifeBubble(root), voice, bridge, this.userName, this.mind);
  }
}
export const host = new Host();
export const HostContext = createContext<Host>(host);
