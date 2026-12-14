export interface SpeakOptions {
  /** Slower and lower, for the sad lines. */
  sad?: boolean;
  /** Stops speaking (resolves at once) when aborted. */
  signal?: AbortSignal;
  /** Mouth level 0..1 while speaking (word boundaries, later audio loudness). */
  onLevel?: (level: number) => void;
}

/**
 * Her voice. Web Speech for now (webSpeech.ts); a better TTS can replace it behind this interface.
 * speak() never blocks the animation loop and always resolves: at the end of speech, on cancel,
 * or after a word-count timer when speech is muted or fails.
 */
export interface Voice {
  speak(text: string, opts?: SpeakOptions): Promise<void>;
  cancel(): void;
  muted: boolean;
}

/** How long a line takes to say, for the silent fallback (≈ 2.8 words a second). */
export function estimateMs(text: string, sad = false) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return (650 + words * 360) * (sad ? 1.15 : 1);
}
