import unittest

from backend.server import llm, small, think


class Small(unittest.TestCase):
    def test_never_said(self):
        for s, k in (("I'm so glad to hear that your grandmother is gone!", 'sad'), ('That sounds amazing!', 'bad'), ("I'll keep it in my mind for the exam!", 'plain'), ('I will remind you.', 'plain'), ('As an AI, I understand.', 'plain'), ("A huge owl? ", 'plain'), ('Let me know if you want to talk.', 'sad')):
            self.assertFalse(small.allowed(small.tidy(s), k, []), s)
        for s, k in (("I'm so sorry for your loss.", 'sad'), ('He blamed you? That is unfair.', 'bad'), ('What was the movie about?', 'plain')):
            self.assertTrue(small.allowed(s, k, []), s)

    def test_no_repeats(self):
        self.assertFalse(small.allowed("Aww, I'm so glad you came!", 'plain', [dict(you='x', me="Aww, I'm so happy today.")]))

    def test_kinds(self):
        for s, k in (("You're wrong", 'argue'), ('My grandmother died', 'sad'), ('I got the job!', 'good'), ("Ugh, I'm so sick of my boss", 'bad'), ('Why is the sky blue?', 'ask'), ('I painted a wall', 'plain')):
            self.assertEqual(small.kind(s), k, s)

    def test_low_memory_closes_the_model_not_the_app(self):
        keep, L = (llm.free_mb, llm.models, llm.post_stream), llm.Local()
        try:
            llm.models = lambda: [dict(id='qwen3:0.6b', need=1)]
            llm.post_stream = lambda *a, **k: iter(['Hello', ' there.'])
            L.start = lambda need: None
            llm.free_mb = lambda: 5000
            self.assertEqual(L.ask('qwen3:0.6b', '', []), 'Hello there.')
            llm.free_mb = lambda: 250
            with self.assertRaises(llm.Unavailable):
                L.ask('qwen3:0.6b', '', [])
        finally:
            llm.free_mb, llm.models, llm.post_stream = keep


if __name__ == '__main__':
    unittest.main()
