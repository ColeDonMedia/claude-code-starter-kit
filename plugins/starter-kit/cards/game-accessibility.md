# Card: game accessibility

**When:** a game feature adds controls, menus, settings, text, sound cues, flashing or fast motion, or difficulty.

## Rules
1. **Controls can be remapped** for keyboard and gamepad, saved between sessions, and the game is playable with keyboard alone
   and with touch on a phone (targets at least 44 px, no precise multi-finger gestures required).
2. **Menus are keyboard and gamepad navigable** with a visible focus, and HTML menus (outside the canvas) use real buttons and
   labels so screen readers can use them.
3. **Dialogue and important sounds have subtitles or captions** with adjustable size and a background behind the text.
4. **Never rely on colour alone:** enemies, teams, keys and warnings also differ by shape, icon or pattern.
5. **Respect reduced motion:** screen shake, flashes and camera bobbing can be turned off, and are off by default when the
   system's reduced-motion setting is on. Nothing flashes more than three times a second.
6. **Separate volume sliders** for music, effects and voice, and a mute; no sound before the player's first input.
7. **The player can pause at any time** (except in online play), and there is no fail state from time pressure alone without an
   option (slower game speed, an assist mode, or more time).
8. **Settings are reachable from the title screen and the pause menu,** and saved.

## Prove it with tests
- Remapping "jump" to another key makes that key jump and the old one not, and the choice survives a reload.
- With reduced motion set in the browser (Playwright's `reducedMotion: 'reduce'`), screen shake is off.
- The title and pause menus can be operated with Tab, arrows and Enter only, and axe finds no violations in the HTML menus.
- Subtitles appear for a voiced line when turned on.
- At phone size, every touch control is at least 44 px and inside the screen.

## Common mistakes
Fixed WASD with no remapping; red-versus-green as the only team signal; unskippable flashing effects; text over a busy
background; a pause key that doesn't pause timers; settings only on the title screen.
