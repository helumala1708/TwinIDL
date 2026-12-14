import type { Answer, Command, Reply } from '../shared/types';

/**
 * Where her reminders come from. The app has no reminder logic of its own: a brain decides when she
 * appears and what she says, and gets told which button was pressed.
 * Milestone 3: FakeBrain (demo mode). Milestone 4: the real Python brain over /api/companion/*.
 */
export interface BrainSource {
  start(send: (c: Command) => void): void;
  respond(alarmId: number, answer: Answer): Promise<Reply>;
  stop(): void;
}
