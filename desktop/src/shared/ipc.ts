import type { AvatarRecord, Base } from './avatarRecord';
import type { Notice } from './items';
import type { Deep, Profile, User } from './profile';
import type { ThemeId } from './theme';

export interface Reply { status: number; data: unknown }
export interface AppState { ready: boolean; problem: string | null; user: User | null; profile: Profile | null; themeId: ThemeId; companionVisible: boolean; companionPinned: boolean; camera: 'off' | 'starting' | 'on'; cameraProblem: string | null; windowVisible: boolean }
type RGB = [number, number, number];
export interface PersonResult {
  identity: { weights: Record<string, number>; residual: number[] };
  materials: { skin: RGB; lips: RGB; iris: RGB; brow: RGB; lash: RGB; beard?: number; flush: number; freckles: number; blush: number };
  hair: { visible: boolean; style: string | null; confidence: number; certainty?: 'likely' | 'uncertain' | 'guess'; alternatives?: { style: string; p: number }[]; fine?: { part?: number; volumeScale?: number; lengthScale?: number }; notMeasured?: string[]; root?: RGB; color?: RGB; highlight?: RGB; highlightAmount?: number };
  proportions: { name: string; label: string; photo: number; avatar: number; reliability: 'good' | 'fair' | 'not reliable'; matched: boolean }[];
  warnings: string[]; cannotEstimate: string[];
}
export type PhotoResult = { ok: true; person: PersonResult } | { ok: false; error: string };
export interface Bridge {
  analysePhoto(bytes: Uint8Array, base: Base): Promise<PhotoResult>;
  /** Dresses the companion for the current world, if the user wants that. */
  matchOutfit(): Promise<boolean>;
  onAvatar(cb: (r: import('./avatarRecord').AvatarRecord) => void): () => void;
  loadPrefs(key: string): Promise<unknown>;
  savePrefs(key: string, value: unknown): Promise<boolean>;
  loadAvatar(): Promise<AvatarRecord | null>;
  saveAvatar(r: AvatarRecord): Promise<boolean>;
  deleteAvatar(): Promise<boolean>;
  register(b: { email: string; password: string; name: string; timeZone: string }): Promise<Reply>;
  login(b: { email: string; password: string }): Promise<Reply>;
  logout(): Promise<boolean>;
  changePassword(b: { old: string; new: string }): Promise<Reply>;
  deleteAccount(b: { password: string }): Promise<Reply>;
  saveProfile(p: Deep<Profile>): Promise<boolean>;
  exportData(): Promise<string | null>;
  api(method: string, path: string, body?: unknown): Promise<Reply>;
  recognise(pcm: Uint8Array): Promise<{ ok: true; text: string; confidence: number } | { ok: false; error: string }>;
  connectAccount(provider: string): Promise<Reply>;
  listVoices(): Promise<import('./voice').VoiceInfo[]>;
  sayVoice(text: string, id: string, rate: number, tail?: number, low?: boolean, emo?: string): Promise<import('./voice').Said>;
  /** What is being made is no longer wanted. */
  cancelVoice(): void;
  warmVoice(id: string, rate: number): Promise<boolean>;
  speechReady(): Promise<boolean>;
  speechStart(): void;
  speechFeed(pcm: Uint8Array): void;
  speechCancel(): void;
  speechEnd(): Promise<Heard>;
  /** One message of the conversation. `part` is called for each sentence a language model has finished. */
  chat(text: string, part: (p: { part: string; emotion: string; style?: string; intensity?: number }) => void): Promise<{ status: number; data: unknown }>;
  setCamera(on: boolean, preview?: boolean): Promise<boolean>;
  onFrame(cb: (frame: unknown) => void): () => void;
  startDemo(): Promise<boolean>;
  endDemo(): Promise<boolean>;
  look(): Promise<string | null>;
  onCamera(cb: (event: string) => void): () => void;
  companionNotices(): Promise<Notice[]>;
  notices(): Promise<Notice[]>;
  noticeDone(id: string): Promise<void>;
  companionPlace(fraction: number): Promise<void>;
  brainRespond(alarmId: number, answer: string): Promise<import('../../engine/original/shared/types').Reply>;
  sceneReady(): void;
  stageVisible(on: boolean): void;
  sceneState(s: string): void;
  hitRects(r: import('../../engine/original/shared/types').Rect[]): void;
  roomReady(on: boolean): void;
  onCommand(cb: (c: import('./brain').PlatformCommand) => void): () => void;
  onMind(cb: (m: { focus: boolean; quiet: boolean }) => void): () => void;
  onCursor(cb: (p: { x: number; y: number }) => void): () => void;
  openLink(url: string): Promise<boolean>;
  onNotice(cb: (n: Notice[]) => void): () => void;
  onChanged(cb: () => void): () => void;
  getState(): Promise<AppState>;
  setTheme(id: ThemeId): Promise<AppState>;
  setCompanionVisible(on: boolean): Promise<AppState>;
  openApp(): Promise<AppState>;
  onState(cb: (s: AppState) => void): () => void;
}
declare global { interface Window { kannamma: Bridge } }

export type Heard = { ok: true; text: string; confidence: number } | { ok: false; error: string };
