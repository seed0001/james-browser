import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dialog, nativeTheme } from 'electron';
import { DIR } from './data.js';

// How the browser looks. Twenty themes; every setting of every theme can be
// changed, and each theme keeps its own changes. Layers, merged in this order: the theme as it ships, your changes to
// it, then the site in front (its own accent, if it has one). Saved in the profile (browser/looks.json).
// The header (ui/theme.js) is sent the whole thing and paints it; James changes it through look() (owner only).

// ---- Colour sums ----
const rgb = (h) => { const n = parseInt(String(h).replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export function toHsl(h) {
  let [r, g, b] = rgb(h).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l * 100];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, s * 100, l * 100];
}
export function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return hex([f(0) * 255, f(8) * 255, f(4) * 255]);
}
const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a, b, k) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * k));

// No orange, purple or pink, anywhere (the owner's standing rule). A colour in those hues is moved to the nearest one
// that's allowed; greys pass. Red stays for real problems; amber only as a muted warning.
const BANNED = [[15, 45], [255, 345]];
export function guard(h) {
  if (!/^#[0-9a-f]{6}$/i.test(String(h))) return null;
  const [hu, s, l] = toHsl(h);
  if (s < 14) return h.toLowerCase();
  for (const [a, b] of BANNED) if (hu >= a && hu <= b) {
    const to = a === 15 ? (hu < 27 ? 8 : 50) : (hu < 300 ? 248 : 2);
    return fromHsl(to, s, l);
  }
  return h.toLowerCase();
}

// ---- The twenty themes ----
// Fonts that need nothing fetched: three come with James (ui/fonts), three with Windows.
export const FONTS = { segoe: 'Segoe UI Variable', inter: 'Inter', grotesk: 'Space Grotesk', mono: 'JetBrains Mono', bahnschrift: 'Bahnschrift', cascadia: 'Cascadia Code' };
const P = (o) => o; // a theme's own values, over COMMON below
const DAY = [
  P({ id: 'daylight', name: 'Daylight', note: 'Clean navy and blue on white. Calm and precise.', mode: 'light', kind: 'clean',
    bg: '#f5f7fb', panel: '#ffffff', line: '#d9e0ea', text: '#1c2433', text2: '#5f6a7c', accent: '#2460d8', accent2: '#0f7c8a', good: '#1b8a5d', bad: '#c93a3a',
    texture: 'dotgrid', motion: 'drift', frame: 'plain', tabShape: 'folder', headFont: 'segoe', corners: 8, glow: 0.1, texStrength: 0.25, glass: 0.15, speed: 0.6, amount: 0.6 }),
  P({ id: 'aluminum', name: 'Machined Aluminum', note: 'Light machined metal with swirl marks, navy steel, rivets.', mode: 'light', kind: 'industrial',
    bg: '#d7dbe0', panel: '#eceef1', line: '#c1c7cf', text: '#1c2128', text2: '#56606b', accent: '#2f4f6f', accent2: '#5c7fa3', good: '#2e7d4f', bad: '#c0392b',
    texture: 'machined', motion: 'network', frame: 'bevel', tabShape: 'plate', headFont: 'grotesk', corners: 5, glow: 0.2, texStrength: 0.7, glass: 0.3, speed: 0.8, rivets: true }),
  P({ id: 'titanium', name: 'Titanium', note: 'Light hull plating with seams and bolts, deep teal, signals on the routes.', mode: 'light', kind: 'industrial',
    bg: '#d9dcde', panel: '#eef0f1', line: '#c2c7ca', text: '#1a1f22', text2: '#565f66', accent: '#0f766e', accent2: '#2aa198', good: '#2e7d4f', bad: '#c0392b',
    texture: 'hull', motion: 'traffic', frame: 'rails', tabShape: 'plate', headFont: 'grotesk', corners: 4, glow: 0.2, texStrength: 0.75, glass: 0.3, speed: 0.9, rivets: true, stencils: true }),
  P({ id: 'survey', name: 'Survey', note: 'A paper survey map: contour lines, spot heights and grid crosses, deep green.', mode: 'light', kind: 'clean',
    bg: '#e3e7e1', panel: '#f3f5f1', line: '#c3cac1', text: '#1d2622', text2: '#55635b', accent: '#1f6f5c', accent2: '#3f9c86', good: '#2e7d4f', bad: '#c0392b',
    texture: 'topo', motion: 'flow', frame: 'brackets', tabShape: 'flat', headFont: 'mono', corners: 3, glow: 0.2, texStrength: 0.85, glass: 0.3, speed: 0.8, flourish: 'scale', labelSpacing: 0.06 }),
  P({ id: 'arctic', name: 'Arctic', note: 'Ice white and glacier blue over a crystal lattice, slow snowfall.', mode: 'light', kind: 'space',
    bg: '#dde8f1', panel: '#f1f6fb', line: '#bdcfdf', text: '#142333', text2: '#4d6278', accent: '#0b6fb8', accent2: '#4aa3df', good: '#2e7d4f', bad: '#c0392b',
    texture: 'hex', motion: 'snow', frame: 'hud', tabShape: 'folder', headFont: 'inter', corners: 10, glow: 0.3, texStrength: 0.75, glass: 0.4, speed: 0.8, frost: 14 }),
  P({ id: 'drafting', name: 'Drafting Table', note: 'White drafting film, navy ink linework, dimension lines and a title block.', mode: 'light', kind: 'clean',
    bg: '#eef2f6', panel: '#fbfcfd', line: '#c9d3de', text: '#13233b', text2: '#4f5f76', accent: '#1d4f91', accent2: '#3a7bd5', good: '#2e7d4f', bad: '#c0392b',
    texture: 'drafting', motion: 'scan', frame: 'brackets', tabShape: 'flat', headFont: 'mono', corners: 2, glow: 0.15, texStrength: 0.9, glass: 0.2, speed: 0.8, flourish: 'titleblock', labelSpacing: 0.08, smallCaps: true }),
  P({ id: 'harbor', name: 'Harbor', note: 'Pale sea-wall concrete, signal teal, swells running along the wall.', mode: 'light', kind: 'sea',
    bg: '#e1e7e8', panel: '#f4f7f7', line: '#c4cfd1', text: '#16252a', text2: '#526368', accent: '#0e6f7c', accent2: '#2d9cab', good: '#2e7d4f', bad: '#c0392b',
    texture: 'concrete', motion: 'tide', frame: 'rails', tabShape: 'folder', headFont: 'inter', corners: 6, glow: 0.2, texStrength: 0.6, glass: 0.3, speed: 0.7 }),
];
const NIGHT = [
  P({ id: 'midnight', name: 'Midnight', note: 'Daylight\'s dark twin: deep navy, soft blue light.', mode: 'dark', kind: 'clean',
    bg: '#0d1526', panel: '#131e33', line: '#22314d', text: '#e6ebf3', text2: '#93a1b8', accent: '#5b8cff', accent2: '#3fb6c4', good: '#3fbf8a', bad: '#ff6b6b',
    texture: 'dotgrid', motion: 'drift', frame: 'plain', tabShape: 'folder', headFont: 'segoe', corners: 8, glow: 0.3, texStrength: 0.25, glass: 0.3, speed: 0.6, amount: 0.7 }),
  P({ id: 'gunmetal', name: 'Gunmetal', note: 'Dark hull plating with seams, bolts and stencils; steel-blue light.', mode: 'dark', kind: 'industrial',
    bg: '#16191d', panel: '#20242a', line: '#353b44', text: '#e7e9ec', text2: '#9aa3ae', accent: '#5b8db8', accent2: '#9db9d3', good: '#4caf7a', bad: '#e05252',
    texture: 'hull', motion: 'network', frame: 'bevel', tabShape: 'plate', headFont: 'grotesk', corners: 6, glow: 0.35, texStrength: 0.85, glass: 0.35, speed: 1, rivets: true, stencils: true }),
  P({ id: 'blueprint', name: 'Blueprint', note: 'A drafting sheet: dimensioned parts, centre lines, a title block. White-cyan lines.', mode: 'dark', kind: 'clean',
    bg: '#0a1830', panel: '#0f2240', line: '#21406a', text: '#e2eefc', text2: '#8eaacb', accent: '#4fb3ff', accent2: '#bfe3ff', good: '#4fd1a5', bad: '#ff6b7a',
    texture: 'drafting', motion: 'scan', frame: 'brackets', tabShape: 'flat', headFont: 'mono', corners: 2, glow: 0.45, texStrength: 0.9, glass: 0.3, speed: 1, flourish: 'titleblock', labelSpacing: 0.08, smallCaps: true }),
  P({ id: 'reactor', name: 'Reactor', note: 'A honeycomb core in reactor-pool blue; rings of light pass through the cells.', mode: 'dark', kind: 'industrial',
    bg: '#060b10', panel: '#0d151d', line: '#1e3040', text: '#e6f6fb', text2: '#8aa6b5', accent: '#22d3ee', accent2: '#a5f3fc', good: '#4ade80', bad: '#ff6b6b',
    texture: 'hex', motion: 'hexpulse', frame: 'cut', tabShape: 'cut', headFont: 'grotesk', corners: 4, glow: 0.6, texStrength: 0.85, glass: 0.3, speed: 1, flourish: 'core', bloom: 0.5 }),
  P({ id: 'circuit', name: 'Circuit', note: 'A circuit board: traces, pads and chips, signals running the routes.', mode: 'dark', kind: 'industrial',
    bg: '#07110d', panel: '#0d1b15', line: '#1d3a2c', text: '#e3f6ea', text2: '#8bb09b', accent: '#34d399', accent2: '#a7f3d0', good: '#4ade80', bad: '#ff6b6b',
    texture: 'circuit', motion: 'traffic', frame: 'brackets', tabShape: 'flat', headFont: 'mono', corners: 3, glow: 0.45, texStrength: 0.9, glass: 0.3, speed: 1 }),
  P({ id: 'deepsea', name: 'Deep Sea', note: 'Sea-floor isolines in teal; swells cross and lights rise through the water.', mode: 'dark', kind: 'sea',
    bg: '#04121a', panel: '#0a1f2b', line: '#17384a', text: '#dff3f5', text2: '#86aab3', accent: '#19c3b1', accent2: '#8fe9df', good: '#4ade80', bad: '#ff6b6b',
    texture: 'waves', motion: 'tide', frame: 'rails', tabShape: 'folder', headFont: 'grotesk', corners: 10, glow: 0.5, texStrength: 0.85, glass: 0.4, speed: 0.9 }),
  P({ id: 'orbital', name: 'Orbital', note: 'Deep space: thousands of stars and thin gas drifting past; a shooting star for each thing done.', mode: 'dark', kind: 'space',
    bg: '#04060c', panel: '#0b101b', line: '#1f2a40', text: '#eaf0fb', text2: '#8f9db6', accent: '#7fb2ff', accent2: '#d6e6ff', good: '#4ade80', bad: '#ff6b6b',
    texture: 'stars', motion: 'warp', frame: 'hud', tabShape: 'folder', headFont: 'grotesk', corners: 12, glow: 0.5, texStrength: 1, glass: 0.45, speed: 1, flourish: 'planet', frost: 16 }),
  P({ id: 'sonar', name: 'Sonar', note: 'A radar scope in phosphor green: range rings, bearings, a sweeping arm and contacts.', mode: 'dark', kind: 'industrial',
    bg: '#070c07', panel: '#0e160d', line: '#233420', text: '#e6f5d9', text2: '#93ad85', accent: '#7fd65a', accent2: '#c6efb0', good: '#4ade80', bad: '#ff6b6b',
    texture: 'radar', motion: 'radar', frame: 'hud', tabShape: 'flat', headFont: 'mono', corners: 2, glow: 0.5, texStrength: 0.85, glass: 0.25, speed: 1, scanlines: true, flourish: 'scope', tabLoading: 'blip' }),
  P({ id: 'mainframe', name: 'Mainframe', note: 'A machine-room grille in electric blue, data falling down the screen, scan lines.', mode: 'dark', kind: 'industrial',
    bg: '#05070e', panel: '#0b1020', line: '#1c2748', text: '#e4ebff', text2: '#8b98c0', accent: '#4f8cff', accent2: '#a9c5ff', good: '#4ade80', bad: '#ff6b6b',
    texture: 'grille', motion: 'rain', frame: 'brackets', tabShape: 'flat', headFont: 'mono', corners: 0, glow: 0.45, texStrength: 0.8, glass: 0.3, speed: 1, scanlines: true }),
  P({ id: 'stealth', name: 'Stealth', note: 'Matte black machined metal with silver light; currents of fine lines.', mode: 'dark', kind: 'industrial',
    bg: '#0a0a0b', panel: '#141416', line: '#2a2a2e', text: '#f1f1f2', text2: '#9a9aa0', accent: '#c9ced6', accent2: '#ffffff', good: '#5cb85c', bad: '#ff5252',
    texture: 'machined', motion: 'flow', frame: 'bevel', tabShape: 'plate', headFont: 'inter', corners: 2, glow: 0.2, texStrength: 0.8, glass: 0.2, speed: 0.9, frameColour: 'accent' }),
  P({ id: 'carbon', name: 'Carbon', note: 'Woven carbon fibre under clear coat, ice-blue light, cut corners.', mode: 'dark', kind: 'industrial',
    bg: '#0c0d0e', panel: '#16181a', line: '#2b2e32', text: '#efefef', text2: '#9b9ea3', accent: '#6fb7ff', accent2: '#cfe6ff', good: '#43a047', bad: '#ff5252',
    texture: 'weave', motion: 'sparks', frame: 'cut', tabShape: 'cut', headFont: 'grotesk', corners: 4, glow: 0.4, texStrength: 0.8, glass: 0.25, speed: 1 }),
  P({ id: 'evergreen', name: 'Evergreen', note: 'Dark forest-green steel under pine needles, quiet and still.', mode: 'dark', kind: 'clean',
    bg: '#0b1410', panel: '#121f19', line: '#24392e', text: '#e4f1ea', text2: '#8fa99b', accent: '#3fae7c', accent2: '#9fdcbf', good: '#4ade80', bad: '#ff6b6b',
    texture: 'pine', motion: 'needles', frame: 'rails', tabShape: 'folder', headFont: 'inter', corners: 6, glow: 0.3, texStrength: 0.7, glass: 0.35, speed: 0.7 }),
  P({ id: 'storm', name: 'Storm', note: 'Slate blue-grey, rain on glass, a far-off flash now and then.', mode: 'dark', kind: 'sea',
    bg: '#10151c', panel: '#18202a', line: '#2b3644', text: '#e6ebf1', text2: '#95a2b2', accent: '#6f9fd8', accent2: '#b7d0ee', good: '#4caf7a', bad: '#e05252',
    texture: 'rainglass', motion: 'storm', frame: 'bevel', tabShape: 'folder', headFont: 'inter', corners: 6, glow: 0.35, texStrength: 0.75, glass: 0.4, speed: 0.8, frost: 12 }),
];
const SHIPPED = [...DAY, ...NIGHT];
export const KINDS = { clean: 'Clean', industrial: 'Industrial', space: 'Space and sea', sea: 'Space and sea' };

// ---- Every setting (the Look page draws itself from this; James's look tool checks against it) ----
const pick = (label, values, more = {}) => ({ type: 'pick', label, values, ...more });
const range = (label, min, max, step, more = {}) => ({ type: 'range', label, min, max, step, ...more });
const toggle = (label, more = {}) => ({ type: 'toggle', label, ...more });
const color = (label, more = {}) => ({ type: 'color', label, ...more });
const many = (label, values, more = {}) => ({ type: 'many', label, values, ...more });
const AREAS = { tabs: 'Tabs', address: 'Address bar', marks: 'Bookmarks bar', newtab: 'New tab page', james: 'James\'s pages', history: 'History', downloads: 'Downloads', passwords: 'Passwords', settings: 'Settings', menus: 'Menus' };
const TEXTURES = { machined: 'Machined metal', weave: 'Carbon weave', tread: 'Tread plate', grille: 'Grille', hull: 'Hull plating', drafting: 'Drafting sheet', circuit: 'Circuit board', hex: 'Honeycomb', topo: 'Survey contours', stars: 'Starfield', radar: 'Radar scope', waves: 'Sea-floor lines', pine: 'Pine needles', rainglass: 'Rain on glass', concrete: 'Concrete', linen: 'Linen paper', dotgrid: 'Dot grid', linegrid: 'Line grid', perforated: 'Perforated steel', knurled: 'Knurled steel', none: 'Plain' };
const MOTIONS = { network: 'Signal network', scan: 'Scanner sweep', sparks: 'Sparks', drift: 'Slow drift', rain: 'Data rain', radar: 'Radar arm', flow: 'Currents', traffic: 'Signals on routes', warp: 'Star drift', tide: 'Swells', hexpulse: 'Cell rings', snow: 'Snowfall', needles: 'Falling needles', storm: 'Rain and far lightning', aurora: 'Aurora (blue and green)', current: 'Current lines', none: 'Still' };

export const GROUPS = [
  ['colours', 'Colours', {
    bg: color('Background', { hint: 'The frame and the backdrop under everything' }), panel: color('Panels', { hint: 'Toolbar, cards and panels' }), line: color('Lines', { hint: 'Borders and dividers' }),
    text: color('Text', { text: true }), text2: color('Second text', { hint: 'Muted labels', text: true }), accent: color('Accent', { hint: 'Focus, progress, main buttons, the front tab' }),
    accent2: color('Second accent', { hint: 'Highlights and glows' }), james: color('James\'s colour', { hint: 'Everything James does' }), you: color('Your colour', { hint: 'Your voice and your highlights' }),
    good: color('Good', { hint: 'Secure, done, on' }), bad: color('Problem', { hint: 'Errors only' }), warn: color('Warning', { hint: 'Muted amber only' }),
    selection: color('Selection', { hint: 'Selected text on the browser\'s own pages' }), link: color('Links', { hint: 'Links on James\'s pages and panels' }),
  }],
  ['areas', 'Each part its own colour', {
    areaColours: toggle('Each part its own colour'), ...Object.fromEntries(Object.entries(AREAS).map(([k, v]) => [`area_${k}`, color(v, { needs: 'areaColours' })])),
    tabFromSite: toggle('Each tab tinted from its site', { hint: 'From the site\'s icon, kept to the allowed colours' }),
  }],
  ['texture', 'Texture', {
    texture: pick('Texture', TEXTURES), texStrength: range('Strength', 0, 1, 0.05), texScale: range('Scale', 0.5, 2, 0.05, { unit: '×' }), texAngle: range('Angle', 0, 180, 1, { unit: '°' }),
    texTint: pick('Tint', { bg: 'Background', accent: 'Accent', accent2: 'Second accent' }), texWhere: many('Where', { strip: 'Tab strip', toolbar: 'Toolbar', newtab: 'New tab page', james: 'James\'s pages', panels: 'Panels' }),
    vignette: range('Darker toward the edges', 0, 1, 0.05), filmGrain: range('Fine grain', 0, 0.3, 0.01),
  }],
  ['motion', 'Moving background', {
    motion: pick('Motion', MOTIONS), speed: range('Speed', 0.2, 2.5, 0.1, { unit: '×' }), amount: range('Amount', 0.2, 2, 0.1, { unit: '×' }),
    motionWhere: many('Where', { strip: 'Tab strip', newtab: 'New tab page', james: 'James\'s pages', panels: 'Panels', errors: 'Error pages' }),
    reactLoad: toggle('A pulse when a page finishes loading'), reactJames: toggle('Livelier while James thinks or speaks'), reactSound: toggle('Livelier while a tab plays sound'),
    reactMouse: toggle('Moves aside for the mouse'), pauseUnfocused: toggle('Stops when the window isn\'t in front'), batterySaver: toggle('Calmer on battery'),
  }],
  ['light', 'Light and glow', {
    glow: range('Glow', 0, 1, 0.05), focusGlow: range('Glow on focus', 0, 1, 0.05), glowColour: pick('Glow colour', { accent: 'Accent', accent2: 'Second accent', james: 'James\'s colour' }),
    edgeLight: toggle('A light line along the toolbar'), edgeMotion: pick('Edge light', { still: 'Still', pass: 'A slow pass', progress: 'Follows page loading' }, { needs: 'edgeLight' }),
    bloom: range('Bloom', 0, 1, 0.05), cursorLight: toggle('A soft light follows the mouse'), ambient: toggle('Tab strip tinted by the page in front'),
  }],
  ['frames', 'Frames', {
    frame: pick('Frame', { brackets: 'Corner brackets', hud: 'Four corners and ticks', cut: 'Cut corners', rails: 'Lit rail', bevel: 'Bevelled plate', hairline: 'Hairline', double: 'Double line', notched: 'Notched', plain: 'Plain' }),
    frameColour: pick('Frame colour', { line: 'Lines', accent: 'Accent', accent2: 'Second accent' }), frameWeight: range('Weight', 1, 3, 0.5, { unit: 'px' }),
    frameOn: many('On', { cards: 'Cards', panels: 'Panels', menus: 'Menus', popups: 'Pop-ups', tiles: 'New tab tiles' }), rivets: toggle('Rivets on card corners'), stencils: toggle('Stencilled labels on panels'), scanlines: toggle('Scan lines'),
  }],
  ['tabs', 'Tabs', {
    tabShape: pick('Shape', { folder: 'Folder', plate: 'Plate', cut: 'Cut corners', flat: 'Flat', pill: 'Pill', trapezoid: 'Trapezoid' }), tabHeight: range('Height', 28, 42, 1, { unit: 'px' }),
    tabMax: range('Widest', 160, 300, 4, { unit: 'px' }), tabMin: range('Narrowest', 44, 120, 2, { unit: 'px' }),
    frontTab: pick('Front tab', { solid: 'Solid', glass: 'Glass', fill: 'Accent fill', underline: 'Accent underline', topbar: 'Accent top bar' }), markerWeight: range('Marker weight', 1, 4, 0.5, { unit: 'px' }),
    backTabs: pick('Other tabs', { none: 'No fill', faint: 'Faint fill', outlined: 'Outlined' }), tabDividers: toggle('Lines between tabs'),
    tabLoading: pick('Loading', { ring: 'Ring', bar: 'Bar under the tab', pulse: 'The tab pulses', blip: 'Radar blip', dots: 'Dots' }), tabLoadLine: toggle('Progress line along the tab'),
    tabClose: pick('Close button', { always: 'Always', hover: 'On hover', front: 'Front tab only' }), tabIcon: pick('Site icons', { normal: 'As they are', tinted: 'Tinted to the theme', mono: 'One colour' }),
    tabSound: pick('Sound playing', { bars: 'Moving bars', icon: 'Speaker', wave: 'Wave' }), jamesTabs: pick('James\'s tabs', { edge: 'Top edge', glow: 'Glow', tag: 'Name tag', all: 'All three' }),
    vertical: toggle('Tabs down the left side'), verticalWidth: range('Side width', 200, 320, 4, { unit: 'px', needs: 'vertical' }), tabPreviews: toggle('A picture of the page on hover'),
  }],
  ['toolbar', 'Toolbar and address bar', {
    barHeight: range('Toolbar height', 38, 52, 1, { unit: 'px' }), barStyle: pick('Toolbar', { solid: 'Solid', glass: 'Glass', joined: 'Joined to the tabs', floating: 'Floating' }),
    addrShape: pick('Address bar shape', { rounded: 'Rounded', square: 'Square', pill: 'Pill', underline: 'Underline' }), addrRest: pick('At rest', { filled: 'Filled', outlined: 'Outlined', invisible: 'Hidden until hover' }),
    addrFocus: pick('When typing', { glow: 'Glow', border: 'Border', lift: 'Lift and shadow', all: 'All three' }), addrWidth: pick('Width', { full: 'Full', centred: 'Centred, 720 px at most' }),
    fullAddress: toggle('Show the whole address'), domainHighlight: toggle('The site\'s name stands out'), security: pick('Security', { padlock: 'Padlock', word: 'Padlock and "Secure"', edge: 'Coloured edge' }),
    progress: pick('Page loading', { line: 'Line under the toolbar', fill: 'Fill in the address bar', edge: 'Edge light', none: 'None' }), progressJames: toggle('In James\'s colour when he loaded it'),
    iconStyle: pick('Icons', { thin: 'Outline, thin', bold: 'Outline, bold', filled: 'Filled', duotone: 'Two-tone' }), iconSize: range('Icon size', 16, 20, 1, { unit: 'px' }),
    buttons: many('Buttons', { back: 'Back', forward: 'Forward', reload: 'Reload', home: 'Home', star: 'Bookmark star', key: 'Sign-in key', zoom: 'Zoom', chip: 'James\'s chip', downloads: 'Downloads' }),
  }],
  ['type', 'Type', {
    uiFont: pick('Interface font', FONTS), headFont: pick('Heading font', FONTS), numFont: pick('Number font', { same: 'Same as the interface', ...FONTS }),
    uiSize: range('Interface size', 12, 15, 0.5, { unit: 'px' }), headWeight: range('Heading weight', 500, 750, 50), labelSpacing: range('Letter spacing on labels', 0, 0.12, 0.01, { unit: 'em' }),
    smallCaps: toggle('Section labels in small capitals'), smoothing: pick('Font smoothing', { auto: 'Windows default', grey: 'Greyscale' }),
  }],
  ['shape', 'Shape and depth', {
    corners: range('Corner rounding', 0, 16, 1, { unit: 'px' }), controlCorners: range('Button and field rounding', 0, 12, 1, { unit: 'px' }), glass: range('See-through panels', 0, 1, 0.05),
    frost: range('Frost behind glass', 0, 24, 1, { unit: 'px' }), shadow: range('Shadow depth', 0, 1, 0.05), shadowTint: pick('Shadow tint', { navy: 'Navy', black: 'Black', accent: 'Accent' }),
    density: pick('Spacing', { compact: 'Compact', normal: 'Normal', roomy: 'Roomy' }), tilt: toggle('Cards lean toward the mouse'),
  }],
  ['scroll', 'Scrollbars and selection', {
    scrollWidth: pick('Scrollbar width', { thin: 'Thin', normal: 'Normal', hidden: 'Hidden until scrolling' }), scrollThumb: pick('Scrollbar colour', { line: 'Lines', accent: 'Accent' }),
    pageScroll: toggle('Web pages\' scrollbars in the theme too'), selectionStyle: pick('Selected text', { soft: 'Soft accent', solid: 'Solid accent' }),
  }],
  ['feel', 'Motion and feel', {
    animLevel: pick('Animation', { full: 'Full', calm: 'Calm', minimal: 'Fades only', off: 'Off' }), pageTransition: pick('James\'s pages change', { slide: 'Slide', fade: 'Fade', rise: 'Rise', none: 'At once' }),
    ripple: toggle('A ripple where you click'), rollingNumbers: toggle('Numbers roll to new values'), tabOpen: pick('New tabs', { grow: 'Grow', slide: 'Slide in', fade: 'Fade', none: 'At once' }),
    menuOpen: pick('Menus open', { scale: 'Scale', drop: 'Drop', fade: 'Fade' }), hoverLift: range('Lift on hover', 0, 3, 0.5, { unit: 'px' }), pressDepth: range('Press depth', 0.9, 1, 0.01),
    easing: pick('Easing', { crisp: 'Crisp', smooth: 'Smooth', springy: 'Springy' }),
  }],
  ['newtab', 'New tab page', {
    ntLayout: pick('Layout', { centred: 'Centred', left: 'Left column', dashboard: 'Dashboard', minimal: 'Search only' }), ntBackdrop: pick('Backdrop', { theme: 'The theme\'s', picture: 'A picture', solid: 'Plain colour' }),
    ntPicture: { type: 'picture', label: 'Picture', needs: 'ntBackdrop=picture' }, ntDim: range('Picture dimming', 0, 0.8, 0.05, { needs: 'ntBackdrop=picture' }),
    ntClock: pick('Clock', { off: 'Off', digital: 'Digital', seconds: 'Digital with seconds', analog: 'Analog', mission: 'Mission timer' }), ntDate: toggle('Date'), ntGreeting: toggle('Greeting'),
    ntSearch: pick('Search field', { large: 'Large, centred', bar: 'Address bar only' }), ntShortcuts: pick('Shortcuts', { tiles: 'Tiles', list: 'List', off: 'Off' }),
    ntRows: range('Shortcut rows', 1, 3, 1), ntCols: range('Shortcuts across', 4, 8, 1), ntTile: pick('Tile style', { tinted: 'Icon on a tinted square', icon: 'Icon only', framed: 'In the theme\'s frame' }),
    ntRecent: range('Recent pages', 0, 8, 1), ntDownloads: toggle('Last downloads'), ntJames: pick('James card', { off: 'Off', compact: 'Compact', full: 'Full' }),
    ntReadout: toggle('Weather and PC readout'), ntFlourish: toggle('The theme\'s centrepiece'),
  }],
  ['james', 'James', {
    chipStyle: pick('His chip', { dotword: 'Dot and word', word: 'Word only', mark: 'Moving mark' }), thinking: pick('Thinking', { pulse: 'Pulse', ring: 'Turning ring', scan: 'Scan line', dots: 'Dots' }),
    speaking: pick('Speaking', { bars: 'Wave bars', ripple: 'Ring ripple', glow: 'Glow pulse' }), workFrame: pick('When he works in a tab', { frame: 'A frame round the page', edge: 'A glowing edge', off: 'Nothing' }),
    clickMarks: toggle('A ripple where he clicks'), typingGlow: toggle('A glow on the field he types in'), actionTrail: toggle('Numbered marks of his last clicks'),
    workLabel: pick('Label', { plain: '"James is working here"', step: 'What he is doing, in words', off: 'Off' }), handBack: toggle('A short flash when he hands the tab back'),
  }],
];
export const OPTIONS = Object.fromEntries(GROUPS.flatMap(([, , o]) => Object.entries(o)));

// What every theme has, unless it says otherwise.
const COMMON = {
  warn: null, james: null, you: null, selection: null, link: null,
  areaColours: false, area_tabs: '#2f5d9e', area_address: '#2460d8', area_marks: '#3b6e8f', area_newtab: '#0f7c8a', area_james: '#0f7c8a', area_history: '#3a6ea5', area_downloads: '#1b8a5d', area_passwords: '#2e7d6f', area_settings: '#4a6382', area_menus: '#2f4f6f', tabFromSite: false,
  texScale: 1, texAngle: 0, texTint: 'bg', texWhere: ['strip', 'toolbar', 'newtab', 'james', 'panels'], vignette: 0.25, filmGrain: 0.04,
  amount: 1, motionWhere: ['strip', 'newtab', 'james', 'panels', 'errors'], reactLoad: true, reactJames: true, reactSound: true, reactMouse: true, pauseUnfocused: true, batterySaver: true,
  focusGlow: 0.5, glowColour: 'accent', edgeLight: false, edgeMotion: 'pass', bloom: 0.2, cursorLight: true, ambient: false,
  frameColour: 'line', frameWeight: 1, frameOn: ['cards', 'panels', 'tiles'], rivets: false, stencils: false, scanlines: false,
  tabHeight: 34, tabMax: 236, tabMin: 72, frontTab: 'solid', markerWeight: 2, backTabs: 'none', tabDividers: true, tabLoading: 'ring', tabLoadLine: true, tabClose: 'hover', tabIcon: 'normal', tabSound: 'bars', jamesTabs: 'all',
  vertical: false, verticalWidth: 240, tabPreviews: true,
  barHeight: 46, barStyle: 'solid', addrShape: 'rounded', addrRest: 'filled', addrFocus: 'all', addrWidth: 'full', fullAddress: false, domainHighlight: true, security: 'padlock', progress: 'line', progressJames: true,
  iconStyle: 'thin', iconSize: 18, buttons: ['back', 'forward', 'reload', 'home', 'star', 'key', 'zoom', 'chip', 'downloads'],
  uiFont: 'segoe', numFont: 'same', uiSize: 13, headWeight: 650, labelSpacing: 0, smallCaps: false, smoothing: 'auto',
  controlCorners: 6, frost: 10, shadow: 0.5, shadowTint: 'navy', density: 'normal', tilt: true,
  scrollWidth: 'thin', scrollThumb: 'line', pageScroll: false, selectionStyle: 'soft',
  animLevel: 'full', pageTransition: 'rise', ripple: true, rollingNumbers: true, tabOpen: 'grow', menuOpen: 'scale', hoverLift: 1, pressDepth: 0.96, easing: 'crisp',
  ntLayout: 'centred', ntBackdrop: 'theme', ntPicture: '', ntDim: 0.35, ntClock: 'digital', ntDate: true, ntGreeting: true, ntSearch: 'large', ntShortcuts: 'tiles', ntRows: 1, ntCols: 6, ntTile: 'tinted',
  ntRecent: 4, ntDownloads: true, ntJames: 'compact', ntReadout: false, ntFlourish: true,
  chipStyle: 'dotword', thinking: 'pulse', speaking: 'bars', workFrame: 'frame', clickMarks: true, typingGlow: true, actionTrail: false, workLabel: 'step', handBack: true,
  flourish: 'none', kind: 'clean',
};
// The colours a theme doesn't set come from its others.
function filled(t) {
  const s = { ...COMMON, ...t };
  s.warn ??= s.mode === 'light' ? '#8a6d1a' : '#d6b24a';
  s.james ??= s.accent2; s.you ??= s.accent; s.selection ??= s.accent; s.link ??= s.accent;
  if (s.mode === 'dark') for (const k of Object.keys(AREAS)) s[`area_${k}`] = mix(s[`area_${k}`], '#ffffff', 0.32);
  return s;
}

// ---- What's saved ----
const FILE = path.join(DIR, 'looks.json');
const DEFAULT = { current: 'daylight', custom: {}, mine: [], favs: ['daylight', 'midnight'], recent: [], schedule: { mode: 'off', day: 'daylight', night: 'midnight', dayAt: '07:00', nightAt: '19:30' }, location: null, sites: {}, autoSite: false, darkPages: false };
let saved = (() => { try { return { ...DEFAULT, ...JSON.parse(readFileSync(FILE, 'utf8')) }; } catch { return structuredClone(DEFAULT); } })();
const save = () => { try { writeFileSync(FILE, JSON.stringify(saved, null, 1)); } catch (err) { console.error('looks', err.message); } };

const mineOf = (id) => saved.mine.find((m) => m.id === id);
const shipped = (id) => SHIPPED.find((t) => t.id === id);
const exists = (id) => Boolean(shipped(id) || mineOf(id));
const own = (id) => { const m = mineOf(id); return m ? { ...filled(shipped(m.base) ?? SHIPPED[0]), ...m.values, id: m.id, name: m.name, note: m.note ?? `Yours, made from ${shipped(m.base)?.name ?? 'a theme'}.`, kind: 'mine', mine: true } : filled(shipped(id) ?? SHIPPED[0]); };
export const settings = (id = saved.current) => ({ ...own(id), ...(saved.custom[id] ?? {}) });
const all = () => [...SHIPPED.map((t) => t.id), ...saved.mine.map((m) => m.id)];

// Which theme is showing: the one picked, or the day or night one when the time of day decides.
function sunTimes(lat, lon, d = new Date()) {
  const rad = Math.PI / 180, day = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);
  const g = ((2 * Math.PI) / 365) * (day - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const c = (Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec))) - Math.tan(lat * rad) * Math.tan(dec);
  if (c > 1) return null; if (c < -1) return null; // no sunrise or no sunset today: polar
  const ha = Math.acos(c) / rad, noonUtc = 720 - 4 * lon - eq, off = -d.getTimezoneOffset();
  return { rise: noonUtc - ha * 4 + off, set: noonUtc + ha * 4 + off }; // minutes after local midnight
}
const minutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function isDay(now = new Date()) {
  const s = saved.schedule, at = now.getHours() * 60 + now.getMinutes();
  if (s.mode === 'windows') return !nativeTheme.shouldUseDarkColors;
  if (s.mode === 'sun' && saved.location) { const t = sunTimes(saved.location.lat, saved.location.lon, now); if (t) return at >= t.rise && at < t.set; }
  const a = minutes(s.dayAt), b = minutes(s.nightAt);
  return a < b ? at >= a && at < b : at >= a || at < b;
}
export const showing = () => { const s = saved.schedule; if (s.mode === 'off') return saved.current; const id = isDay() ? s.day : s.night; return exists(id) ? id : saved.current; };

// ---- Telling the header ----
let tellHeader = () => {}, onChange = () => {}, lastShown = null;
export function start({ tell, changed }) {
  tellHeader = tell; onChange = changed;
  nativeTheme.on('updated', () => { if (saved.schedule.mode === 'windows') send(true); });
  setInterval(() => { if (showing() !== lastShown) send(true); }, 30_000).unref?.();
  send();
}
export function state() {
  const id = showing();
  return {
    showing: id, current: saved.current, favs: saved.favs, recent: saved.recent, schedule: saved.schedule, location: saved.location, sites: saved.sites, autoSite: saved.autoSite, darkPages: saved.darkPages,
    themes: all().map((t) => ({ ...settings(t), changed: Object.keys(saved.custom[t] ?? {}) })),
    own: Object.fromEntries(all().map((t) => [t, own(t)])), groups: GROUPS, fonts: FONTS, kinds: KINDS,
    sun: saved.location ? sunTimes(saved.location.lat, saved.location.lon) : null, day: isDay(),
  };
}
function send(slow = false) {
  const id = showing(), was = lastShown; lastShown = id;
  tellHeader('looks', { ...state(), fade: slow && was && was !== id ? 240_000 : 420 });
  onChange(settings(id));
}

// ---- Changing it (the header, the Look page and James all come through here) ----
function checked(key, value, base) {
  const o = OPTIONS[key];
  if (!o) throw new Error(`there is no setting called ${key}`);
  if (o.type === 'color') { const g = guard(value); if (!g) throw new Error(`${o.label} needs a colour like #2460d8`); return g; }
  if (o.type === 'toggle') return value === true || value === 'true' || value === 'on' || value === 1;
  if (o.type === 'range') { const n = Number(value); if (!Number.isFinite(n)) throw new Error(`${o.label} needs a number from ${o.min} to ${o.max}`); return Math.max(o.min, Math.min(o.max, +(Math.round(n / o.step) * o.step).toFixed(6))); }
  if (o.type === 'pick') { if (!(value in o.values)) { const by = Object.entries(o.values).find(([, l]) => l.toLowerCase() === String(value).toLowerCase()); if (!by) throw new Error(`${o.label} can be: ${Object.values(o.values).join(', ')}`); return by[0]; } return value; }
  if (o.type === 'many') { const v = [].concat(value).filter((x) => x in o.values); return v; }
  if (o.type === 'picture') return /^data:image\/(png|jpe?g|webp);base64,/.test(String(value)) || value === '' ? String(value) : base;
  return base;
}
export const does = {
  pick(id) { if (!exists(id)) throw new Error(`there is no theme called ${id}`); saved.current = id; if (saved.schedule.mode !== 'off') saved.schedule[isDay() ? 'day' : 'night'] = id; saved.recent = [id, ...saved.recent.filter((r) => r !== id)].slice(0, 3); save(); send(); },
  set(key, value, id = showing()) {
    if (!exists(id)) throw new Error(`there is no theme called ${id}`);
    const base = own(id)[key], v = checked(key, value, base), c = (saved.custom[id] ??= {});
    if (JSON.stringify(v) === JSON.stringify(base)) delete c[key]; else c[key] = v;
    if (!Object.keys(c).length) delete saved.custom[id];
    save(); send(); return v;
  },
  undo(key, id = showing()) { delete saved.custom[id]?.[key]; if (saved.custom[id] && !Object.keys(saved.custom[id]).length) delete saved.custom[id]; save(); send(); },
  reset(id = showing(), group) { if (group) { const keys = Object.keys(GROUPS.find(([g]) => g === group)?.[2] ?? {}); for (const k of keys) delete saved.custom[id]?.[k]; } else delete saved.custom[id]; save(); send(); },
  fav(id) { saved.favs = saved.favs.includes(id) ? saved.favs.filter((f) => f !== id) : [...saved.favs, id]; save(); send(); },
  cycle() { const list = saved.favs.filter(exists); if (!list.length) return; does.pick(list[(list.indexOf(showing()) + 1) % list.length]); return settings(showing()).name; },
  duplicate(id = showing()) {
    const s = settings(id), n = saved.mine.length + 1, nid = `mine-${Date.now().toString(36)}`;
    const base = mineOf(id)?.base ?? id, values = Object.fromEntries(Object.entries(s).filter(([k, v]) => k in OPTIONS && JSON.stringify(v) !== JSON.stringify(filled(shipped(base))[k])));
    saved.mine.push({ id: nid, name: `${s.name} (mine${n > 1 ? ` ${n}` : ''})`, base, values }); saved.current = nid; save(); send(); return nid;
  },
  rename(id, name) { const m = mineOf(id); if (m && String(name).trim()) { m.name = String(name).trim().slice(0, 40); save(); send(); } },
  remove(id) { if (!mineOf(id)) return; saved.mine = saved.mine.filter((m) => m.id !== id); delete saved.custom[id]; saved.favs = saved.favs.filter((f) => f !== id); if (saved.current === id) saved.current = 'daylight'; save(); send(); },
  schedule(changes) {
    const s = { ...saved.schedule, ...changes };
    if (!['off', 'windows', 'sun', 'times'].includes(s.mode)) s.mode = 'off';
    for (const k of ['day', 'night']) if (!exists(s[k])) s[k] = saved.schedule[k];
    for (const k of ['dayAt', 'nightAt']) if (!/^\d{1,2}:\d{2}$/.test(s[k])) s[k] = saved.schedule[k];
    saved.schedule = s; save(); send(true);
  },
  location(lat, lon) { lat = Number(lat); lon = Number(lon); saved.location = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null; save(); send(true); },
  site(host, changes) {
    host = String(host).toLowerCase(); if (!host) return;
    const cur = { ...(saved.sites[host] ?? {}), ...changes };
    if (cur.accent && cur.accent !== 'auto') cur.accent = guard(cur.accent);
    for (const k of Object.keys(cur)) if (cur[k] === null || cur[k] === undefined || cur[k] === '') delete cur[k];
    if (Object.keys(cur).length) saved.sites[host] = cur; else delete saved.sites[host];
    save(); send();
  },
  autoSite(on) { saved.autoSite = Boolean(on); save(); send(); },
  darkPages(on) { saved.darkPages = Boolean(on); save(); send(); },
  randomise() {
    const R = Math.random, dark = R() < 0.55, fam = [[212, 60], [200, 30], [182, 65], [165, 55], [148, 45], [222, 70]][Math.floor(R() * 6)];
    const [h, sat] = fam, h2 = h + (R() - 0.5) * 24;
    const t = dark
      ? { mode: 'dark', bg: fromHsl(h, sat * 0.45, 5 + R() * 4), panel: fromHsl(h, sat * 0.4, 10 + R() * 3), line: fromHsl(h, sat * 0.35, 20 + R() * 4), text: fromHsl(h, 25, 92), text2: fromHsl(h, 15, 64), accent: fromHsl(h2, sat + 10, 62), accent2: fromHsl(h2 + 8, sat, 80) }
      : { mode: 'light', bg: fromHsl(h, sat * 0.3, 90 + R() * 4), panel: fromHsl(h, sat * 0.3, 97), line: fromHsl(h, sat * 0.25, 82), text: fromHsl(h, 35, 13), text2: fromHsl(h, 15, 38), accent: fromHsl(h2, sat + 15, 36), accent2: fromHsl(h2 + 8, sat, 44) };
    const sets = [['hull', 'network', 'bevel', 'plate'], ['drafting', 'scan', 'brackets', 'flat'], ['hex', 'hexpulse', 'cut', 'cut'], ['circuit', 'traffic', 'brackets', 'flat'], ['waves', 'tide', 'rails', 'folder'], ['stars', 'warp', 'hud', 'folder'], ['machined', 'flow', 'bevel', 'plate'], ['topo', 'flow', 'brackets', 'flat'], ['dotgrid', 'drift', 'plain', 'folder'], ['perforated', 'current', 'notched', 'trapezoid'], ['knurled', 'aurora', 'double', 'pill'], ['linegrid', 'scan', 'hairline', 'flat']];
    const [texture, motion, frame, tabShape] = sets[Math.floor(R() * sets.length)];
    for (const k of Object.keys(t)) if (OPTIONS[k]?.type === 'color') t[k] = guard(t[k]);
    if (contrast(t.text, t.bg) < 7 || contrast(t.text2, t.panel) < 4.5 || contrast(t.accent, t.panel) < 3) return does.randomise();
    const was = settings(showing()), id = showing();
    saved.custom[id] = { ...(saved.custom[id] ?? {}), ...t, texture, motion, frame, tabShape, corners: Math.round(R() * 12), glow: Math.round(R() * 12) / 20, glass: Math.round(R() * 10) / 20, james: t.accent2, you: t.accent, selection: t.accent, link: t.accent };
    save(); send(); return was.name;
  },
  async export(win, id = showing()) {
    const s = settings(id), values = Object.fromEntries(Object.entries(s).filter(([k]) => k in OPTIONS));
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save the theme', defaultPath: `${s.name.replace(/[^\w ()-]/g, '')}.james-theme`, filters: [{ name: 'James theme', extensions: ['james-theme'] }] });
    if (canceled || !filePath) return '';
    writeFileSync(filePath, JSON.stringify({ james: 'theme', version: 1, name: s.name, mode: s.mode, base: mineOf(id)?.base ?? (shipped(id) ? id : 'daylight'), values }, null, 1));
    return `Saved to ${filePath}`;
  },
  async import(win) {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Open a theme', filters: [{ name: 'James theme', extensions: ['james-theme', 'json'] }], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return '';
    return does.importText(readFileSync(filePaths[0], 'utf8'));
  },
  // Values only: anything that isn't a setting is dropped, every value is checked and colours go through the guard.
  importText(text) {
    let f; try { f = JSON.parse(text); } catch { throw new Error('that file isn\'t a theme'); }
    if (f?.james !== 'theme' || typeof f.values !== 'object') throw new Error('that file isn\'t a theme');
    const base = shipped(f.base) ? f.base : f.mode === 'dark' ? 'midnight' : 'daylight', b = filled(shipped(base)), values = {};
    for (const [k, v] of Object.entries(f.values)) if (k in OPTIONS) { try { const c = checked(k, v, b[k]); if (JSON.stringify(c) !== JSON.stringify(b[k])) values[k] = c; } catch { /* left at the base's */ } }
    const id = `mine-${Date.now().toString(36)}`;
    saved.mine.push({ id, name: String(f.name ?? 'Imported').slice(0, 40), base, values }); saved.current = id; save(); send();
    return `Opened "${f.name ?? 'Imported'}".`;
  },
};

// ---- James's look tool: "switch to Blueprint", "more glow", "dark theme at night" ----
const findTheme = (name) => { const n = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return all().find((id) => id.replace(/[^a-z0-9]/g, '') === n || settings(id).name.toLowerCase().replace(/[^a-z0-9]/g, '') === n); };
const findSetting = (name) => { const n = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return Object.keys(OPTIONS).find((k) => k.toLowerCase() === n || OPTIONS[k].label.toLowerCase().replace(/[^a-z0-9]/g, '') === n); };
export function describe() {
  const s = settings(showing());
  return `Showing ${s.name} (${s.mode}). Themes: ${all().map((id) => settings(id).name).join(', ')}. Time of day: ${saved.schedule.mode}${saved.schedule.mode !== 'off' ? `, day ${settings(saved.schedule.day).name}, night ${settings(saved.schedule.night).name}` : ''}. Settings, by name: ${Object.entries(OPTIONS).map(([k, o]) => `${k} (${o.label}${o.type === 'range' ? ` ${o.min}-${o.max}` : o.type === 'pick' ? `: ${Object.keys(o.values).join('/')}` : o.type === 'toggle' ? ' on/off' : o.type === 'color' ? ' #rrggbb' : ''}) = ${JSON.stringify(s[k])}`).join('; ')}.`;
}
export function look({ action, theme, setting, value }) {
  if (action === 'list' || action === 'describe') return describe();
  if (action === 'pick') { const id = findTheme(theme ?? value); if (!id) throw new Error(`there is no theme called ${theme ?? value}. There are: ${all().map((i) => settings(i).name).join(', ')}`); does.pick(id); return `Switched to ${settings(id).name}.`; }
  if (action === 'set') { const k = findSetting(setting); if (!k) throw new Error(`there is no setting called ${setting}`); const v = does.set(k, value); return `${OPTIONS[k].label} is now ${JSON.stringify(v)} on ${settings(showing()).name}.`; }
  if (action === 'reset') { does.reset(); return `${settings(showing()).name} is back to its own settings.`; }
  if (action === 'random') { does.randomise(); return 'Made up a new look within the rules (it can be undone with reset).'; }
  if (action === 'schedule') {
    const v = typeof value === 'object' && value ? value : {}; const m = String(value ?? '').match(/(off|windows|sun|times)/i);
    does.schedule({ ...v, ...(m && { mode: m[1].toLowerCase() }), ...(theme && { [isDay() ? 'day' : 'night']: findTheme(theme) }) });
    return `Time of day: ${saved.schedule.mode}, day ${settings(saved.schedule.day).name}, night ${settings(saved.schedule.night).name}.`;
  }
  if (action === 'day' || action === 'night') { const id = findTheme(theme ?? value); if (!id) throw new Error(`there is no theme called ${theme ?? value}`); does.schedule({ [action]: id, mode: saved.schedule.mode === 'off' ? 'times' : saved.schedule.mode }); return `${action === 'day' ? 'Day' : 'Night'} theme: ${settings(id).name}.`; }
  throw new Error('action is one of: list, pick, set, reset, random, schedule, day, night');
}
