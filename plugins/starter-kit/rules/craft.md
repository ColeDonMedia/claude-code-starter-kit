# Craft

A rule sheet for the builder, read only when the work touches this area (so other features don't carry it). Read it after
`screens.md`, before building anything a person sees. `screens.md` makes a screen work; this sheet makes it look finished.
Follow all of it; where a rule is wrong for this project, say so in your report with the reason instead of working around it.
DESIGN.md always wins: when it chooses something this sheet calls a default, that is a choice, not a mistake.

## How to work (four passes)
1. **Plan before code.** In your notes, write the screen's plan from DESIGN.md: its 4 to 6 colours by role, which type sizes
   do which job, a one-line layout idea with a small ASCII sketch, the alignment (one left edge unless the content says
   otherwise), and the ONE thing on this screen that should be memorable. Everything else stays quiet.
2. **Check the plan for defaults.** Compare it with the "generic tells" below. If a part of it is what you would produce for
   any similar app, change that part and say why in one line. Then build from the revised plan.
3. **Build from tokens only.** Colours, sizes, spacing, corners, shadows and timing come from the project's design tokens
   (the CSS variables `style-library.mjs --css` wrote, or the project's theme); never a raw hex or a one-off pixel value in a
   component. Build every state of every control (see "States").
4. **Look, then take one thing away.** Open the checkpoint screenshots (`.claude/screens/`) at phone and desktop size, light
   and dark. Check them against this sheet as a picky designer would: alignment, spacing rhythm, hierarchy, the generic tells.
   Fix what you find, then remove one decoration that does not help a person. Run
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/craft-check.mjs" --project .` and fix or answer each Later line in your report.

## Rules from published guidance (source in brackets)
- Text contrast 4.5:1, large text (18 pt, about 24 px, or 14 pt bold, about 18.7 px) 3:1; control borders and focus rings 3:1. [WCAG 2.2]
- A visible focus ring on everything focusable, with `:focus-visible`, never covered. Touch targets 44 px on phones; inputs
  at least 16 px text on phones so the page does not zoom. Set `color-scheme` for dark themes. [Vercel Web Interface Guidelines]
- Numbers that are compared (tables, prices, counters) use tabular figures. Use the real ellipsis character (…). Keep a number
  and its unit together with a non-breaking space. Errors sit next to their field and focus moves to the first one. [Vercel]
- Colour scales by role: the lightest steps for backgrounds, the middle steps for component fills and their hover and pressed
  states, then borders, then solid fills, the darkest two for text. Never colour alone as the signal. [Radix Colors; WCAG]
- Motion: under 300 ms for interface responses; ease-out for things that answer a person; animate only `transform` and
  `opacity`; never `transition: all`; no animation on actions done often or by keyboard; motion can be interrupted. Respect
  "reduce motion" with a still or gentler version. [Emil Kowalski; Vercel]
- One orchestrated moment beats many effects: fade-and-slide on every section and a hover animation on every card read as
  generated. Motion that shows what changed after an action is welcome. [Anthropic frontend-design skill, Apache-2.0]
- Type carries the personality: one or two families, clearly different if two; chosen for this product, not the usual
  default. Lines of body text under about 75 characters. [Anthropic frontend-design skill; common typographic practice]

## The kit's own choices (good defaults, not standards)
- **Type:** the `--text-*` scale with its `--leading-*` and `--tracking-*`: big headings tighter (line height 1.1 to 1.2, slightly
  negative tracking), body 1.5 and 0. Hierarchy by size and weight first, colour second; at most 3 weights.
- **Space:** only the `--space-*` steps. More space between groups than inside them, so grouping shows without boxes. Align
  everything to a few edges; when something looks off by a pixel, it is (fix the alignment, not the padding).
- **Corners:** the radius scale, larger for bigger surfaces. Nested corners: inner radius = outer radius minus the padding
  between them (never below 0), so curves stay parallel.
- **Depth:** the `--shadow-*` scale (a tight contact layer plus a soft ambient one); a 1 px border at low contrast beside or
  instead of a shadow. In dark mode, raised surfaces get lighter instead of getting bigger shadows.
- **Colour:** neutrals tinted slightly toward the brand hue; one accent used for the primary action and little else; the dark
  theme is designed (dark tinted background, lighter surfaces, softer text), never an inversion.
- **Detail:** real content in every screenshot (no lorem ipsum); icons from the one set DESIGN.md names, at one stroke and size;
  images with a fixed aspect ratio; long text truncates with a tooltip or wraps, never overflows.

## States (every interactive component)
Rest, hover (pointer only), pressed, focus-visible, disabled (with the reason nearby), loading (keeps its size; the label
says what is happening), and where it applies selected, error and success. Screens: a skeleton that matches the final layout,
an empty state that says what to do next with the action on it, an error that says what happened and how to fix it.

## Generic tells (avoid unless DESIGN.md chose them)
- The SaaS card kit: everything in identical rounded cards with one radius and the same soft grey shadow; gradient washes as
  decoration; the indigo-to-violet gradient; a big number with a small label and a gradient accent as the hero.
- Template chrome: a spaced ALL-CAPS label above every heading; one word of a headline in another colour or italic; numbered
  markers (01 / 02 / 03) on things that are not steps; an arrow added to every link and button; middle dots joining metadata.
- Default looks reused for every subject: a cream background with a serif and a clay accent; near-black with one acid-green
  accent; newspaper hairlines with no corners. Each is right for some products and wrong as a habit.
- Everything centred; every section the same height and layout; emoji used as icons.
- Pill badges on every label and status; cards inside cards (a bordered box in a bordered box); the 50/50 hero with text on
  the left and a picture on the right, on every page.

## Words are design
Name things the way the person would ("Notifications", not "Webhook config"). Buttons say what happens ("Save recipe", not
"Submit") and the result uses the same word ("Published" after "Publish"). Sentence case. Errors never apologise and are never
vague; empty screens invite the next action.
