# Card: game assets and their licenses

**When:** a game feature adds or changes art, sprites, models, animations, tile sets, sound, music or fonts.

## Rules
1. **Every asset file is listed in ASSETS.md** with its path, author, source URL, license and any credit line the license asks
   for. No entry, no merge. Credits the license requires also appear in the game's credits screen.
2. **Licenses allowed without asking:** CC0, CC-BY (credit given), MIT, BSD, Apache-2.0 and the SIL Open Font License.
   Kenney, Poly Haven and ambientCG are CC0. **Ask the owner first** for anything else: GPL or CC-BY-SA art (it can force the
   game's own license), "non-commercial" or "personal use" assets, and store or pack licenses.
3. **Quaternius and similar free packs may be used inside the game, not repackaged:** never ship them as a downloadable
   asset pack or put the raw files in a public repo folder meant for reuse.
4. **Never use art, music, characters or logos from an existing game, film or brand,** even "as a placeholder"; placeholders
   are plain shapes or CC0 assets.
5. **AI-generated assets are marked as such in ASSETS.md** (tool and date), and the store page discloses them where the store
   asks (Steam and itch.io do).
6. **Sizes are budgeted:** sprites in atlases (sprite sheets), textures at the smallest size that looks right and in powers of
   two for 3D, 3D models as GLB compressed with glTF-Transform or gltfpack (KTX2 textures, Draco or meshopt geometry), audio as
   OGG or M4A at game quality. The project's speed budget includes models and audio.
7. **Loading shows progress** and failures show a message with a retry, never a silent blank scene.

## Prove it with tests
- A check fails the build when a file in the assets folder has no ASSETS.md entry, or an entry has no license.
- Every asset the game loads exists in the build output (a test loads each key from the asset list).
- The speed budget for models, images and audio passes on the production build.
- A missing asset file shows the error message with a retry, not a frozen screen (Playwright, with the request blocked).

## Common mistakes
"Found it on Google" art; a GPL sprite pack in a closed game; credits missing for CC-BY assets; 4K textures on a phone game;
uncompressed WAV music; models exported with unused animations and hidden meshes; no record of which assets were AI-generated.
