# Card: the game loop, rules and state

**When:** a game feature changes how the game plays: movement, physics, collisions, enemies, scoring, levels, timers, saving,
pausing, turns.

## Rules
1. **Game rules are plain functions over plain state,** outside the engine's scenes or components: `step(state, input, dt)`
   returns the next state. The engine draws the state; it doesn't own it.
2. **Time comes from the frame's delta, and physics from a fixed step** (for example 60 steps a second, with an accumulator),
   never a fixed amount per frame. Clamp a huge delta (after a hidden tab) so the game doesn't jump or tunnel through walls.
3. **One seeded random generator** owned by the game, never `Math.random()` in the rules, so a seed replays the same game.
4. **Input is read into a small input state** (left, jump, fire) each frame, so keyboard, touch and gamepad drive the same rules
   and tests can feed input directly.
5. **Pause when the tab is hidden** (`visibilitychange`) and on focus loss; a paused game doesn't advance timers or physics.
6. **Saves are versioned data** (a `version` field and a migration for older saves), written to `localStorage` or IndexedDB,
   and a broken or old save never crashes the game: it is migrated or reset with a message.
7. **Nothing is created every frame that could be reused:** pool bullets, particles and enemies; remove listeners and
   timers when a scene ends.
8. **A test hook in development and test builds only:** `window.__game` exposes the current scene and state for Playwright,
   and is absent from the production build.

## Prove it with tests
- `step()` with the same seed and inputs gives the same state after 1,000 steps.
- The same 1 second of play gives the same position at 30, 60 and 144 frames a second (within a small tolerance).
- A delta of 5 seconds is clamped: the player doesn't pass through a wall.
- Each scoring rule, damage rule and win or lose condition has its own unit test.
- A save from the previous version loads; a corrupted save resets with a message instead of crashing.
- In Playwright: start the game, send key presses, and check `window.__game` state (not pixels) changed as expected.
- The production build has no `__game` hook.

## Common mistakes
Speed that depends on frame rate; game state spread across scene objects so nothing can be tested; `Math.random()` making bugs
impossible to replay; timers that keep running while paused; a new object per bullet per frame; saves with no version.
