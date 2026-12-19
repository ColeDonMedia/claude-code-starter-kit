# Design and accessibility

[← Back to the README](../README.md) · [All documentation](README.md)

## The style library

"High end" starts from a real library instead of the generic look.

- The kit ships a vetted design dataset: **89 UI styles, 194 colour palettes by product type, 74 font pairings, 194 product types**
  with the styles that suit them, and **141 UX rules** with their sources.
- It comes from the MIT-licensed [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) project, after vetting.
  Only the data was taken, never its instructions, scripts or other skills ([vetting record](vetted.md)). The kit reads it with its
  own `scripts/style-library.mjs`.
- Every palette is contrast-checked before it is offered. Colours that fail are nudged (same hue, only as far as needed), and you
  are told which.

## Picking a look (`/starter-kit:design`)

1. Claude asks which two or three apps you like the look of, and one you dislike, and looks at them.
2. It finds three directions (a style, a palette and a font pairing that fit together) for your product.
3. It shows them side by side on one page, so you pick by looking, not by reading.
4. It writes your choice as `DESIGN.md` (feel, colours, type, spacing, components, icons, speed feel, accessibility, references,
   quality bar) and as CSS variables with a visible focus ring and "reduce motion" rules.
5. Every later screen follows it; the UI reviewer scores each screen against it, and acceptance asks what feels off.
6. No screen is built before this: while `DESIGN.md` is missing, a feature with a screen stops and asks for the look first.

## Icons and motion

- The kit keeps a checked list of about 30 free icon sets, animated icons and animation players, with each one's license, the
  credit it needs and its npm packages (`scripts/icon-sets.mjs`). Nothing is bundled: your app installs the one set it uses.
  `node scripts/icon-check.mjs --list` prints it.
- `DESIGN.md` names **one** set for the whole app. The default is Lucide (ISC), with lucide-animated (MIT) when an icon should move.
- Icons move with CSS or SVG. Lottie is kept for a few big moments (welcome, success, an empty state), since even its light player adds
  about 40 KB to the download.
- Under "reduce motion" every animation shows a still frame. Anything that moves for more than 5 seconds gets a pause button (WCAG 2.2.2).
- `icon-check.mjs --project .` reads `package.json`:
  - It **blocks shipping** when a set that needs a visible credit (CC BY: Solar, Boxicons, Twemoji, Lordicon free...) has none.
  - It lists as "later": a second icon set, an unmaintained set (Feather, Eva), a set that differs from `DESIGN.md`, and
    animation libraries with no reduce-motion code.
- The UI reviewer runs it on every screen change, and the pre-ship scan runs it before every push.

## Craft: making it look finished

- **The design tokens.** `style-library.mjs --css` writes the app's design tokens:
  - a light theme and a designed dark theme, each contrast-checked on its own;
  - hover and pressed colours;
  - a type scale with line heights and letter spacing;
  - radius, shadow and spacing scales;
  - motion timings and easing curves.

  Screens built from these tokens stay consistent.
- **The craft sheet.** The builder follows `rules/craft.md` for every screen, in four passes:
  1. Plan the screen from DESIGN.md.
  2. Check the plan for the usual generated-looking defaults.
  3. Build with tokens only.
  4. Look at the screenshots in light and dark, then remove one decoration.

  The sheet keeps rules from published guidance (WCAG, Vercel's Web Interface Guidelines, Radix Colors, Emil Kowalski on motion,
  Anthropic's frontend-design skill) apart from the kit's own choices, and labels each.
- **The craft check.** `craft-check.mjs --project .` lists spots that look generic or unfinished:
  - `transition: all`;
  - the default indigo-to-violet gradient;
  - fonts that differ from DESIGN.md;
  - too many corner radii, or one shadow everywhere;
  - hard-coded colours;
  - ALL-CAPS labels over every heading;
  - no dark theme;
  - inputs under 16 px;
  - focus outlines removed.

  These are taste, so the check never blocks. When DESIGN.md chose one of them, it is ignored.
- **Who uses it.** The UI reviewer runs the check, looks at the screenshots against the craft sheet, and names the one change that
  would most improve each screen.

## Usability: the UI checklist

Looks are only half of a good screen. Every screen is also checked against the kit's UI checklist. Does an inner page have a way
back? Does a popup have an X and close on Escape? Does a list the plan says will hold 500 items have search, filters, sort and
paging? Do two buttons do the same job? Does any button label wrap onto two lines? Is anything typed lost after a failed save? It
is measured in a real browser at every state and answered by eye by the UI reviewer, using the 141 UX rules above for the details.
How it works: [Quality, the UI checklist](quality.md#the-ui-checklist).

## Apps in more than one language

| Piece | What it does |
|---|---|
| Planning | Asks which languages the app is for and whether any is written right to left; the gap check has a Languages line. |
| `cards/i18n.md` | Handed to the builder when a feature talks about translation or several languages: text in catalogs, plurals and formats from the library, `<html lang dir>`, start/end instead of left/right, a font for every script. |
| Every screen | The checkpoint records the page's language and direction. No `lang` is for later; a right-to-left language laid out left to right blocks. |
| `UI_DATA=rtl` | Runs the screen tests with each page laid out right to left and lists text still pinned to the left or right. |
| `UI_DATA=pseudo` | `scripts/pseudo-locale.mjs` turns the app's JSON catalog into a fake, accented and 40% longer language (en-XA). Run in it, the check lists every visible label still in plain English: text that never went through the catalog. The screenshots show where longer words break the layout. |

Both runs are asked for only when `.claude/ui.json` lists more than one language (and a right-to-left one, for the second).
The pseudo-locale needs the app's own translation setup to switch to it; the kit makes the catalog, the app loads it.

## Accessibility (WCAG 2.2 AA)

| Piece | What it does |
|---|---|
| `templates/a11y.spec.js` | A browser test (copied in by setup) that runs the axe-core engine on every page at phone and desktop size, plus the kit's own checks: a keyboard walk (focus always visible, never hidden behind sticky headers, never stuck), reflow at 320 px, about 200% zoom, tap-target size, and "reduce motion". |
| `scripts/a11y-check.mjs` | Sorts the results into what blocks shipping and what is advice; `--manual` lists what a person must check. |
| `scripts/wcag.mjs` | All 55 WCAG 2.2 A and AA criteria in plain words, with how each is checked (the engine, the kit's checks, or a person). |
| Builder and reviewer | Follow the same rules; the pre-ship scan blocks on any blocking accessibility finding. |
| Acceptance | Claude does the checks a person must do (keyboard only, zoom, narrow screens, error messages, sign-in) and asks you to try the new screens with the keyboard. |

Limits: automated tools find roughly half of real accessibility problems, so screen-reader testing still needs a person, and a
public service should get a professional review before launch; a style is a starting point, and your taste decides the result.
