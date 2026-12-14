import type { Answer, ReplyLine } from '../../shared/types';

/**
 * Default words, used when the brain's reply leaves a line out (the brain may send only the first
 * line of a reaction) or doesn't answer in time. The brain's own words always win.
 */
export function defaultReply(answer: Answer, name: string): ReplyLine[] {
  switch (answer) {
    case 'done': return [
      { headline: 'Yay, you did it!', line: "I'm so proud of you." },
      { headline: 'No more reminders for this one.', line: '' },
    ];
    case 'not_yet': return [
      { headline: 'Oh... not yet?', line: `That's okay, ${name}.` },
      { headline: "I'll come back in an hour.", line: 'Please try to finish it, okay?' },
    ];
    case 'forgot': return [
      { headline: 'You forgot?!', line: "Let's fix that right now." },
      { headline: "I'm opening it for you.", line: "Start with the first step. I'll check on you in 30 minutes." },
    ];
  }
}

export const GOODBYE_SAD: ReplyLine = { headline: "I'll come back!", line: '' };

/** Poke lines: while she's waiting for an answer, and otherwise. */
export const POKE_WAITING: ReplyLine = { headline: 'Eek!', line: 'Answer me first. Did you do it or not?' };
export const POKES: ReplyLine[] = [
  { headline: 'Eek!', line: 'That tickles!' },
  { headline: 'Hey!', line: 'I only come when it matters.' },
  { headline: 'Hehe.', line: 'Poke me again and I add a task.' },
];
