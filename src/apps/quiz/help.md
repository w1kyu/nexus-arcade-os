# Quiz Arena

Challenge your knowledge in Computer Science, software engineering, logic puzzles, and general trivia!

## Game Mechanics

- **Timer:** You have 15 seconds to answer each question. Answering faster earns bonus speed points!
- **Streak Multipliers:** Consecutive correct answers award increasing multipliers (up to 3.0x)!
- **50:50 Lifeline:** Eliminate two incorrect options once per game session.
- **Detailed Explanations:** Every question provides an educational explanation for why the answer is correct.
- **Custom Quiz Packs:** Import your own JSON trivia packs anytime! `correct` is the number of the right option, from 0 to 3; `explanation` is optional. The pack stays until you load another one or press **Import Pack → Delete Pack**:

```json
{
  "title": "My pack",
  "questions": [{ "text": "What is 2 + 2?", "options": ["1", "2", "3", "4"], "correct": 3, "explanation": "2 + 2 = 4" }]
}
```
