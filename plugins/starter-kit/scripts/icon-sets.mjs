// The kit's list of free icon sets, animated icons and animation players: what each is for, its license, what credit it needs
// and its npm packages. Nothing here is bundled; projects install the set they pick. Read by icon-check.mjs and style-library.mjs.
// credit: "visible" = shown to people in the app (CC BY), "notice" = the license text kept with the code (a third-party
// notices file or the bundle's comments), "none" = nothing needed. source: where the license was read on `checked`.
// Every package name was looked up on the npm registry on 2026-11-28. Re-check a row's license on its project's own site before relying on it for a launch; Iconify's listing can lag a change.

const s = (id, name, role, license, credit, packages, extra = {}) => ({ id, name, role, license, credit, packages, checked: "2026-11-28", source: "Iconify collections API", ...extra });
const FIRST = "the project's own license file";

export const SETS = [
  // ---- UI icon sets: pick ONE per app ----
  s("lucide", "Lucide", "ui", "ISC (icons from Feather: MIT)", "notice", ["lucide", "lucide-react", "lucide-vue-next", "lucide-svelte", "@lucide/svelte", "lucide-angular", "lucide-static", "lucide-solid", "lucide-react-native"], { icons: 2140, style: "outline, 24 px grid, 2 px stroke", companion: "lucide-animated (MIT, about 469 animated Lucide icons for React with Motion)", source: FIRST }),
  s("ph", "Phosphor", "ui", "MIT", "notice", ["@phosphor-icons/react", "@phosphor-icons/vue", "@phosphor-icons/web", "@phosphor-icons/core", "phosphor-react", "phosphor-svelte"], { icons: 9072, style: "six weights (thin to fill, duotone)" }),
  s("tabler", "Tabler Icons", "ui", "MIT", "notice", ["@tabler/icons", "@tabler/icons-react", "@tabler/icons-vue", "@tabler/icons-svelte", "@tabler/icons-webfont"], { icons: 6563, style: "outline and filled, 24 px, 2 px stroke" }),
  s("heroicons", "Heroicons", "ui", "MIT", "notice", ["heroicons", "@heroicons/react", "@heroicons/vue"], { icons: 1288, style: "outline, solid, mini, micro (Tailwind's set)" }),
  s("material-symbols", "Material Symbols", "ui", "Apache-2.0", "notice", ["material-symbols", "@material-symbols/svg-400", "@material-symbols/font-400", "@mui/icons-material", "@material-design-icons/svg"], { icons: 15806, style: "outlined, rounded, sharp; variable weight and fill", notes: "Google states attribution is not required.", source: FIRST }),
  s("mdi", "Material Design Icons (Pictogrammers)", "ui", "Pictogrammers Free License (icons Apache-2.0, code MIT)", "notice", ["@mdi/js", "@mdi/font", "@mdi/svg", "@mdi/react"], { icons: 7447, style: "filled, community-made", source: FIRST }),
  s("fluent", "Fluent UI System Icons", "ui", "MIT", "notice", ["@fluentui/react-icons", "@fluentui/svg-icons"], { icons: 20015, style: "regular and filled, Microsoft's set" }),
  s("bi", "Bootstrap Icons", "ui", "MIT", "notice", ["bootstrap-icons", "react-bootstrap-icons"], { icons: 2078, style: "outline and fill" }),
  s("carbon", "Carbon Icons", "ui", "Apache-2.0", "notice", ["@carbon/icons", "@carbon/icons-react", "@carbon/icons-vue"], { icons: 2644, style: "IBM's set, 16 and 32 px" }),
  s("mingcute", "MingCute", "ui", "Apache-2.0", "notice", ["mingcute_icon"], { icons: 4526, style: "rounded line and fill" }),
  s("hugeicons", "Hugeicons (free)", "ui", "MIT (free set)", "notice", ["@hugeicons/react", "@hugeicons/core-free-icons", "@hugeicons/vue"], { icons: 6114, style: "stroke rounded", notes: "Only the free set is MIT; Pro files may not be shared or committed to a public repo.", source: FIRST }),
  s("ri", "Remix Icon", "ui", "Remix Icon License v1.0", "none", ["remixicon", "@remixicon/react", "@remixicon/vue"], { style: "line and fill", notes: "Custom license since January 2026: free in apps, credit optional, the icons may not be sold as icons. Iconify still lists Apache-2.0.", source: FIRST }),
  s("solar", "Solar", "ui", "CC BY 4.0", "visible", ["@iconify-json/solar"], { icons: 9576, style: "six styles (linear, bold, broken, duotone ...)", credit_text: "Solar icons by 480 Design, CC BY 4.0", notes: "The npm package solar-icon-set is someone else's GPL-3.0 copy: use Iconify's.", source: FIRST }),
  s("boxicons", "Boxicons", "ui", "CC BY 4.0 (v3 icons)", "visible", ["boxicons", "@iconify-json/bx", "@iconify-json/bxs", "@iconify-json/bxl"], { prefix: "bx", style: "regular, solid, logos", credit_text: "Boxicons, CC BY 4.0", notes: "Iconify lists MIT, which was the old license; npm's boxicons is still v2.", source: FIRST }),
  s("fa", "Font Awesome Free", "ui", "CC BY 4.0 (icons), OFL (fonts), MIT (code)", "notice", ["@fortawesome/fontawesome-free", "@fortawesome/free-solid-svg-icons", "@fortawesome/free-regular-svg-icons", "@fortawesome/react-fontawesome", "@fortawesome/vue-fontawesome"], { style: "solid and regular", notes: "Font Awesome says the comments inside its files are enough credit: keep them (do not strip them when minifying).", source: FIRST }),
  s("feather", "Feather", "ui", "MIT", "notice", ["feather-icons", "react-feather", "vue-feather"], { unmaintained: "Lucide (its maintained continuation)" }),
  s("eva", "Eva Icons", "ui", "MIT", "notice", ["eva-icons", "react-eva-icons"], { unmaintained: "Lucide or Phosphor" }),
  s("la", "Line Awesome", "ui", "MIT and CC BY 4.0", "visible", ["line-awesome"], { unmaintained: "Lucide or Phosphor", credit_text: "Line Awesome by Icons8" }),
  // ---- brand logos, emoji and pictures: alongside the UI set, never instead of it ----
  s("simple-icons", "Simple Icons", "brands", "CC0-1.0", "none", ["simple-icons", "@icons-pack/react-simple-icons"], { icons: 3472, notes: "Brand logos are free of copyright here but still trademarks: use them only to point at that brand." }),
  s("noto", "Noto Emoji", "emoji", "Apache-2.0", "notice", ["@iconify-json/noto"], { icons: 3729 }),
  s("twemoji", "Twemoji", "emoji", "CC BY 4.0", "visible", ["twemoji", "@twemoji/api", "@twemoji/svg"], { credit_text: "Twemoji graphics, CC BY 4.0", notes: "The code is MIT; the pictures are CC BY 4.0 and need the credit." }),
  s("openmoji", "OpenMoji", "emoji", "CC BY-SA 4.0", "visible", ["openmoji"], { credit_text: "OpenMoji, CC BY-SA 4.0", notes: "Share-alike: changed OpenMoji images must keep the same license." }),
  s("fluent-emoji", "Fluent Emoji", "emoji", "MIT", "notice", ["fluentui-emoji", "@lobehub/fluent-emoji"]),
  s("game-icons", "Game-icons.net", "illustration", "CC BY 3.0", "visible", ["@iconify-json/game-icons"], { credit_text: "Icons from game-icons.net, CC BY 3.0" }),
  // ---- animated icons: the motion companion of a UI set ----
  s("lucide-animated", "lucide-animated", "animated", "MIT", "notice", ["lucide-animated"], { notes: "Copy-in React components (Motion); the same shapes as Lucide." }),
  s("line-md", "Material Line Icons (animated)", "animated", "MIT", "notice", ["@iconify-json/line-md"], { icons: 1218, notes: "SVG with built-in SMIL/CSS animation, no JavaScript." }),
  s("useanimations", "useAnimations", "animated", "MIT", "notice", ["react-useanimations"], { notes: "Small Lottie icons with a React wrapper." }),
  s("lordicon", "Lordicon (free)", "animated", "Lordicon free license", "visible", ["@lordicon/element", "lord-icon-element", "@lordicon/react"], { credit_text: "Animated icons by Lordicon.com", notes: "The free plan needs a visible credit; check the current terms before launch.", source: FIRST }),
  s("svg-spinners", "SVG Spinners", "spinner", "MIT", "notice", ["@iconify-json/svg-spinners"], { icons: 46 }),
  s("meteocons", "Meteocons", "animated", "MIT", "notice", ["@iconify-json/meteocons", "@meteocons/svg"], { notes: "Animated weather icons." }),
  // ---- animation players: for a few big moments (welcome, success), never for every icon ----
  s("lottie", "Lottie player", "player", "MIT (players); LottieFiles free animations: Lottie Simple License", "none", ["lottie-web", "lottie-react", "@lottiefiles/dotlottie-web", "@lottiefiles/dotlottie-react", "@lottiefiles/react-lottie-player", "react-lottie"], { notes: "Unpacked size: lottie-web 25 MB, dotlottie-web 7 MB. Lottie Simple License animations may be used commercially without credit.", source: FIRST }),
  s("rive", "Rive runtime", "player", "MIT (runtimes)", "notice", ["@rive-app/canvas", "@rive-app/react-canvas", "@rive-app/webgl2"], { notes: "Interactive animations made in the Rive editor; check each file's own license." }),
];

export const DEFAULT_SET = "lucide";

const BY_PACKAGE = new Map(SETS.flatMap((x) => x.packages.map((p) => [p, x])));
const BY_PREFIX = new Map(SETS.map((x) => [x.prefix ?? x.id, x]));

// Which set an npm package belongs to; Iconify's per-set packages (@iconify-json/<prefix>, @iconify/icons-<prefix>) too.
export function setForPackage(name) {
  if (BY_PACKAGE.has(name)) return BY_PACKAGE.get(name);
  const m = /^@iconify(?:-json\/|\/icons-)([a-z0-9-]+)$/.exec(name);
  return m ? BY_PREFIX.get(m[1]) ?? null : null;
}
