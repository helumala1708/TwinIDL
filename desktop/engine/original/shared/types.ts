// Types shared by the main process, the preload bridge and the renderer.

export type AppMode = 'companion' | 'viewer' | 'inspect';   // 'inspect' = EXPERIMENTAL character inspector (--inspect)

export interface Rect { x: number; y: number; w: number; h: number }

export interface BootConfig {
  mode: AppMode;
  /** QA backdrop behind her for screenshots: none, a dark editor or a light page. */
  qa: 'none' | 'dark' | 'light';
  /** sprite = 2D pictures (default); vrm/glb = the 3D character, kept for later. */
  characterKind: 'sprite' | 'vrm' | 'glb';
  characterUrl: string;
  /** Her height as a fraction of the window height (user setting, 0.45–0.5). */
  sizeFraction: number;
  /** Voice off (tray toggle later; --mute now). */
  muted: boolean;
  /** Used only in the default lines; the brain's words already contain the name. */
  userName: string;
}

/** One reminder the brain wants her to ask about. */
export interface Reminder {
  alarmId: number;
  headline: string;   // 1–5 words, e.g. "Hey Harshini!"
  line: string;       // one sentence, max ~18 words
  task: { title: string; link?: string | null };
}

/** Her three buttons. Poke is local only and never goes to the brain. */
export type Answer = 'done' | 'not_yet' | 'forgot';

export interface ReplyLine { headline: string; line: string }

/** What she says after an answer. Missing follow-up lines are filled with defaults in the scene. */
export interface Reply {
  lines: ReplyLine[];
  /** Forgot completely: the page she opens for the user. */
  link?: string | null;
}

/** Brain → scene. Any command interrupts whatever she is doing. */
export type Command =
  | { type: 'show'; reminder: Reminder }
  | { type: 'hide'; reason: 'paused' | 'handled' | 'quiet' };

export type SceneState = 'hidden' | 'entering' | 'asking' | 'waiting' | 'reacting' | 'leaving';

/** Everything the preload script exposes on window.kannamma. */
export interface Bridge {
  config(): Promise<BootConfig>;
  /** Areas (window CSS px) that should catch the mouse; everything else clicks through. */
  setHitRects(rects: Rect[]): void;
  /** Cursor position in window CSS px, sent ~30×/s while she is visible. */
  onCursor(cb: (p: { x: number; y: number }) => void): void;
  /** Ask main to show (inactive) or hide the window. */
  setVisible(on: boolean): void;
  /** Brain commands for the scene. Call ready() once the scene is listening. */
  onCommand(cb: (c: Command) => void): void;
  ready(): void;
  /** Report a button press; resolves with her reply words. */
  respond(alarmId: number, answer: Answer): Promise<Reply>;
  /** Open a task link in the default browser (http/https only). */
  openLink(url: string): void;
  /** Scene state changes, for logging and (later) the tray. */
  sceneState(state: SceneState): void;
  log(...args: unknown[]): void;
}
