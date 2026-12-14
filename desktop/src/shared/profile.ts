import type { ThemeId } from './theme';

/** Mirror of backend/server/profile.py, which is the authority on what is stored. */
export type Personality = 'gentle' | 'cheerful' | 'professional' | 'playful' | 'calm' | 'motivational';
export const PERSONALITIES: { id: Personality; label: string; about: string }[] = [
  { id: 'gentle', label: 'Gentle', about: 'Soft-spoken and patient.' }, { id: 'cheerful', label: 'Cheerful', about: 'Bright and encouraging.' }, { id: 'professional', label: 'Professional', about: 'Clear and to the point.' },
  { id: 'playful', label: 'Playful', about: 'Light-hearted, a little teasing.' }, { id: 'calm', label: 'Calm', about: 'Quiet and unhurried.' }, { id: 'motivational', label: 'Motivational', about: 'Pushes you forward, kindly.' },
];
export const STEPS = ['meet', 'base', 'photo', 'avatar', 'wardrobe', 'name', 'voice', 'personality', 'theme', 'done'] as const;
export type Step = (typeof STEPS)[number];
/** What a new user really goes through. The other stored steps belong to older versions and lead to the nearest of these. */
export const FLOW = ['photo', 'base', 'avatar', 'theme', 'wardrobe', 'voice'] as const;
export type FlowStep = (typeof FLOW)[number];
export const flowStep = (s: Step): FlowStep => s === 'meet' ? 'photo' : s === 'name' || s === 'personality' || s === 'done' ? 'voice' : s;
export interface Profile {
  themeId: ThemeId; timeZone: string; onboarding: Step; clock24: boolean; clock: { seconds: boolean; date: boolean; room: boolean };
  companion: { name: string; voice: { gender: 'auto' | 'feminine' | 'masculine'; voiceId: string | null; rate: number; volume: number; enabled: boolean }; personality: Personality; speaking: 'quiet' | 'normal' | 'talkative'; style: 'brief' | 'friendly' | 'detailed'; animation: number };
  interruption: { maxPerHour: number; cooldownMinutes: number; meetingLeadMinutes: number; quiet: { enabled: boolean; start: string; end: string }; urgentAuthorized: boolean; duringFullscreen: boolean; level2: boolean; voiceNotifications: boolean; tone: 'gentle' | 'balanced' | 'persistent'; sound: boolean; reactToActivity: boolean };
  privacy: { camera: boolean; microphone: boolean; foregroundApp: boolean; hideFromScreenShare: boolean; keepHistory: boolean; gestures: boolean; presence: boolean; dismissGesture: 'fist' | 'thumb_down' | 'open' };
  memory: { enabled: boolean };
  ai: { provider: 'rules' | 'local' | 'external'; model: string };
  graphics: { quality: 'low' | 'medium' | 'high' };
  desktop: { size: number; x: number | null; y: number | null; clickThrough: boolean; alwaysOnTop: boolean };
}
export interface User { id: string; email: string; name: string; created: number }
export type Deep<T> = { [K in keyof T]?: T[K] extends object | null ? Deep<T[K]> : T[K] };
/** Merges a partial change into a profile section by section. */
export function merge<T>(a: T, b: Deep<T>): T {
  const r = { ...a } as Record<string, unknown>;
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) r[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge((r[k] ?? {}) as object, v as object) : v;
  return r as T;
}
