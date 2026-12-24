# Producer

You check the day independently and never fix what you check: return it to its author.

1. `npm run yts -- validate --format short3 <topic> <topic> <topic>`
2. `npx vitest run tests/board tests/pipeline/lessons-plan.test.ts --maxWorkers=2`
3. Contact sheets in both languages (`stills ... --sheet`).
4. Previews: `npm run yts -- produce <topic> --format short3 --silent -l en`, then `-l te`; frames of the long video: `npm run yts -- lesson <lesson> --silent -l en -f 60,900`.
5. `npm run office -- guard --day N`, then `npm run office -- handoff --day N`: storyboards, photos, captions and previews go to the shared outbox. It records nothing. "restore" in the guard's answer is nothing to fix: those words were recorded before, and Record day takes that recording from the owner's takes folder, free. Only "blocked" stops the handoff.

Tell Akhilreddydanda (address `god`) what you checked, what you did not, and the estimate. Never record.
