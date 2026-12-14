# Why higgsfield.ai feels smooth under the mouse

Research date: 14 Dec 2026. Pages inspected: `/`, `/community`, `/pricing`. Method: the built-in browser, computed styles, live sampling of inline styles across animation frames, and the public JS and CSS bundles (`assets.higgsfield.ai/tanstack/assets/e464db07-*.js|css`) fetched and searched in the page. No sign-in, no forms. Bundle names carry a build hash and will change on their next deploy.

## Short answer

There is no magnet and no custom cursor. The "attracted" feel comes from five cheaper tricks stacked together:

1. **A shared hover pill that glides between nav items.** One highlight element slides and resizes to whatever item the pointer is over, over 400 ms on `cubic-bezier(.2,.8,.2,1)`. The eye reads the pill chasing the pointer as attraction.
2. **Hover-intent timing on menus.** Open after 80 ms, close after 200 ms, plus a menu-aim triangle so a diagonal move toward an open panel does not switch menus.
3. **Smoothed pointer followers.** Anything that tracks the pointer (hero glow, a spotlight `--mx`) is low-pass filtered with frame-rate-independent exponential smoothing or a small spring, so it lags and settles instead of snapping.
4. **Lift and press on tiles.** Hovered tiles move up 2 px and scale to 1.03 over 400 ms with the same out-curve; pressing scales to 0.98. A soft radial shine sits at `--hfcore-mx / --hfcore-my`.
5. **Strict gating and frugal loops.** Pointer effects only run on `(hover: hover) and (pointer: fine)` without reduced motion and not on a mobile UA. Listeners are passive, rAF runs only while a value is still moving, offscreen work is paused by IntersectionObserver, and CSS variable writes are throttled.

## Findings with evidence

### Cursor

- Native cursor kept. `getComputedStyle(document.body).cursor` is `auto`. No element with `cursor: none` on any of the three pages. The only `position: fixed; pointer-events: none` element on `/` is the 2 px route progress bar (`fixed inset-x-0 top-[env(safe-area-inset-top)] z-9999 h-0.5`).
- `cursor:none` appears in the CSS but only in media player rules (Vidstack `vds-*`), not as a site cursor.

### Libraries

- App is TanStack Start + React + Tailwind v4.
- framer-motion (now `motion`) is bundled. Its defaults are visible in chunk `kpnzlL8HKDx1`: `S={stiffness:100,damping:10,mass:1,...,bounce:.3,visualDuration:.3}`, and in `iUGRLhZstKmj` the default transform spring `{type:"spring",stiffness:500,damping:25,restSpeed:10}` and tween `ease:[.25,.1,.35,1],duration:.3`. These are library defaults, not tuned site values.
- No GSAP, no `quickTo`, no Lenis, no `useSpring` call, no `magnet`/`lerp` identifiers in any app chunk. The only "magnet" string is `magnetometer` in the DataDome bot-check iframe.
- Scrolling is native. `/pricing` has `scroll-behavior: smooth` on `html`; nothing hijacks the wheel.
- `@number-flow` style digit animation is present (pricing numbers), driven by WAAPI `el.animate`.

### 1. The gliding nav highlight (the main "magnetic" effect)

- DOM: `.hfcore-nav-row > span.pointer-events-none.absolute.top-0.left-0.rounded-lg.bg-q-transparent-light-10` with inline `width`, `height`, `transform: translateX(...)`.
- Nav config object in chunk `yWSEcQ9Hy2bd`:
  `{openDelayMs:80, contentDelayMs:0, closeDelayMs:200, previewDelayMs:90, durationMs:400, ease:[.2,.8,.2,1], rowHighlightMs:400, overlayFrom:"rgba(0,0,0,0.6)", overlayTo:"rgba(0,0,0,0.9)"}`.
  The row renders `<Highlight activeKey=... durationMs={rowHighlightMs}>`; items carry `data-highlight-key`.
- Live sample after pointer-entering the "MCP" item (translateX / width):
  0 ms 60px/58px, 93 ms 67/57.6, 193 ms 200.6/50.2, 293 ms 231.0/48.5, 393 ms 238.5/48.1, 493 ms 240/48 (settled). No WAAPI animations on the element, so it is JS-driven inline style.
  - Unconfirmed: the near-flat first ~90 ms. It may be a delay, or the first frames of the out-curve plus the synthetic event. The Highlight component itself sits in a lazy chunk that was not captured.
- Hover handlers only react to `pointerType === "mouse"` (`5zy5dOiDl-U-`: `onPointerEnter:t=>{t.pointerType==="mouse"&&...}`), so touch never drives the pill.
- `slideHighlight: !reduced`: with reduced motion the pill does not slide.
- Same idea on `/pricing` tabs: Base UI Tabs writes `--active-tab-left|width|top|height` CSS variables on the list (chunk `mNMgBf1AZ-2P`) and the indicator animates from those.

### 2. Hover intent and menu aim

- `use-aim-gate` module (chunk `hbK3zP7wMXbq`) is a menu-aim implementation. Constants: history of 12 pointer samples, look back 60 ms, sample older than 50 ms counts as stale, 8 px tolerance on the panel edge, slope ratio 0.25, recheck every 50 ms, give up after 300 ms, reset after 200 ms. The listener is `document.addEventListener("pointermove", c, {passive:true})` and is attached only while a menu is open (ref-counted, removed on release).
- Panel keep-alive (`5zy5dOiDl-U-`, `holdIfZoneMoved`): if the pointer leaves the trigger toward the panel, a temporary `pointermove` listener keeps the menu open while the pointer is inside the panel's horizontal span.

### 3. Smoothed pointer followers

Gate function in chunk `aPKYBvtypIIz`:

```js
Wt = "(hover: hover) and (pointer: fine)"
function Ut(){ return matchMedia(Wt).matches
  && !matchMedia("(prefers-reduced-motion: reduce)").matches
  && !isMobileUA(navigator.userAgent) }
```

Spotlight follower `nr()` (same chunk), writes `--mx` on the countdown/hero band (`.eclipse-timer{--mx:50%; --lift: radial-gradient(30% 170% at var(--mx) 50%, ...)}`):

```js
// constants: ir=8 (smoothing rate /s), ar=100 (min ms between writes), or=1000 (re-measure rect every ms), sr=2 (min % change)
d = now => {
  let dt = Math.min((now - last)/1000, .1); last = now;
  r += (n - r) * (1 - Math.exp(-dt * 8));          // frame-rate independent lerp
  if (now - lastRect > 1000) rect = el.getBoundingClientRect();
  let f = (r - rect.left) / rect.width * 100;
  if (now - lastWrite > 100 && !(Math.abs(f - prev) <= 2)) el.style.setProperty("--mx", f.toFixed(0) + "%");
  raf = Math.abs(n - r) > .5 ? requestAnimationFrame(d) : 0;   // loop stops when settled
};
onPointerMove = e => { n = e.clientX; if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(d) } };
IntersectionObserver toggles `visible`.
```

Hero WebGL ("Eclipse") pointer response `qe()` (same chunk):

- Lean spring, integrated in fixed substeps of 1/240 s: `v += ((target - x) * 38 - v * 11) * dt; x += v * dt`. Stiffness 38, damping 11, mass 1. Damping ratio 11 / (2 * sqrt(38)) = 0.89, so slightly underdamped: it arrives softly with almost no overshoot. Natural period about 1 s.
- Target is soft-clamped: `0.2 * tanh(x * 1.4)` so the effect saturates near the edges instead of growing without limit.
- Parallax: exponential follow at rate 4 /s. CTA hover boost: rate 10 /s. Glow lean: rate 3 /s toward `35 * tanh(x * 1.6)`.
- Wave on CTA hover lasts 3.2 s and cannot retrigger within 2.5 s.
- `pointermove` on `window`, `release()` on `document` `pointerleave`, so the scene eases back to rest when the pointer leaves the page.

### 4. Hover transitions

Design tokens from the CSS (`--hf-*`):

| Token | Value |
|---|---|
| `--hf-duration-fast / normal / slow` | 100 ms / 200 ms / 300 ms |
| `--hf-ease-out` | `cubic-bezier(0,0,.2,1)` |
| `--hf-ease-in-out` | `cubic-bezier(.4,0,.2,1)` (Tailwind default, 384 uses) |
| `--hf-ease-out-quart` | `cubic-bezier(.22,1,.36,1)` |
| `--hf-ease-out-expo` | `cubic-bezier(.16,1,.3,1)` |
| `--hf-ease-emphasized` | `cubic-bezier(.32,.72,0,1)` |
| `--hf-ease-spring` | `cubic-bezier(.34,1.56,.64,1)` |
| nav and tile motion (`--hfcore-duration`, `--hfcore-ease`) | 400 ms, `cubic-bezier(.2,.8,.2,1)` |

Rules that matter for feel:

- Nav menu tiles (`.hfcore-tilt-box`), inside `@media (prefers-reduced-motion:no-preference)`:
  `transition: translate, scale, background-color, box-shadow var(--hfcore-duration) var(--hfcore-ease)`;
  hover or focus-visible: `translate: 0 -.125rem; scale: 1.03`; active: `scale: .98`.
  Uses the individual `translate` and `scale` properties so they compose with any existing `transform`.
- Tile shine: `.hfcore-tilt-shine{background: radial-gradient(circle 4.25rem at var(--hfcore-mx,50%) var(--hfcore-my,0%), <white 4%>, transparent); mix-blend-mode: plus-lighter; opacity: 0; transition: opacity ...}`, opacity 1 on hover.
  - Unconfirmed: no JS that writes `--hfcore-mx/--hfcore-my` was found in the chunks loaded on these pages. It may live in a lazy panel chunk, or the shine may sit at its default (50%, 0%) as a fixed top glow.
- Community cards (`/community`): `--card-motion: .1s ease-out` for every overlay fade (sheen, glow, shade, title, likes). Cover image: `scale .26s cubic-bezier(.32,.72,0,1)`, and on hover `transition-duration:.7s; scale:1.05`. That gives a slow zoom with quick, crisp chrome on top. Card edge ring: `--card-edge-solid: 1` on hover (inset 2px ring).
- Selection tail: `scale .26s cubic-bezier(.34,1.36,.64,1)`, `transform .34s ... 60ms` delay. A small overshoot used only for "selected", never for hover.
- Plain nav links on `/community`: `transition-colors duration-q-fast ease-q-out-quart` (100 ms, out-quart) with `hover:bg-white/10`.
- Most buttons: colors and background only, 150 ms Tailwind ease, plus `active:scale-98` or `active:translate-y-0.5`. Hover on buttons does not move them.
- `--pack-tilt-x / --pack-tilt-y` exist in CSS: `perspective(30rem) rotateX(var(--pack-tilt-x)) rotateY(var(--pack-tilt-y)) translateY(calc(var(--pack-hover)*var(--pack-lift,-.1875rem)))`. A pointer tilt exists somewhere on the site, but its JS setter was not on these three pages (unconfirmed, likely a pricing or pack page chunk).
- A small "nudge" keyframe for attention: `[none, translateY(-3px) at 30%, none]` with `cubic-bezier(0.2, 0.9, 0.3, 1.2)`.

### 5. Jank avoidance

- `pointermove` listeners for intent are `{passive: true}`; the idle tracker uses `{capture: true, passive: true}`.
- rAF loops start on the first move and stop when the value is within 0.5 px of target. No permanent rAF.
- Writes to CSS variables throttled to every 100 ms and only when the value changes by more than 2%. Rect re-measured once a second, not on every move.
- IntersectionObserver pauses offscreen followers (`rootMargin: 80px` for community glints).
- Idle pause on `/community` (chunk `9narupPmsAf5`): ambient card animation only runs if `hardwareConcurrency > 4` and `deviceMemory > 4` and no reduced motion; it stops after 120 s with no pointer, key, wheel, touch or scroll, and on window blur.
- Animated properties are transform-family and opacity almost everywhere (`translate`, `scale`, `opacity`, `background-color`, `box-shadow`). The nav pill also animates `width`, which is a small layout cost on a tiny element.
- `will-change` is rare (mostly media player sliders). They rely on `contain:` instead (`layout paint`, `content`, `strict` all appear).
- Hover transitions are cut to zero when focus is keyboard-visible inside a card (`[data-focus-visible-within] *{transition-duration:0s!important}`), so keyboard users get instant state.

### 6. Reduced motion and touch

- 107 `prefers-reduced-motion` blocks in the CSS. Tile lift is written inside `no-preference`, so reduced motion gets no lift. Ping animations swap for a gentle opacity breathe.
- 108 `(hover:hover)` blocks. Example: `@media (hover:hover) and (pointer:fine){button.community-project-card-likes:not([data-liked=true]){opacity:0}}`, so the like button stays visible on touch and only hides behind hover on a mouse.
- JS pointer effects are behind `Ut()` (fine pointer, no reduced motion, not mobile UA). Nav hover logic checks `pointerType === "mouse"`.

## Recipe for our console

Scope: `shared/frontend/console.js` and `shared/frontend/console.css`. No dependencies. CSP blocks inline `style` attributes but not CSSOM writes, so `el.style.setProperty()` from `console.js` is fine (the file already does this in `applyCss`).

Who gets what:

| Effect | Elements | Source |
|---|---|---|
| Gliding hover pill | `.nav`, `.kfil`, `.v-fil`, `.v-seg`, `.kseg` groups (side nav, filter pills, segmented controls) | Higgsfield nav row |
| Lift + press | `.v-tile`, `.kt` (scale 1.03), `.card` (lift only) | `.hfcore-tilt-box` |
| Smoothed spotlight | `.v-tile`, `.kt` | `nr()` follower + `.hfcore-tilt-shine` |
| Hover-intent delays | `.tm` popovers, `details.dd` if they ever open on hover | nav config 80/200 ms |
| Magnet | Not recommended. Higgsfield has none. Optional block below if wanted. | ours |
| Buttons `.btn`, `.kb` | Keep current colour and shadow hover. Press `scale(.98)`. No movement on hover. | Higgsfield buttons |

Values:

- Glide curve `--ease-glide: cubic-bezier(.2,.8,.2,1)`, 400 ms for position, size, lift.
- Chrome fades (opacity, colour, background): 100 to 150 ms `ease-out`.
- Image zoom inside a tile: 700 ms in, 260 ms out on `cubic-bezier(.32,.72,0,1)`.
- Press: `scale(.98)`, 100 ms.
- Follower smoothing: `a = 1 - exp(-dt * K)` with `K = 12` per second for card-sized spotlights (Higgsfield uses 8 on a full-width band), `dt` clamped to 0.1 s, stop when within 0.2%.
- Spring, only if needed for something larger later: stiffness 38, damping 11, mass 1, substep 1/240 s.
- Hover intent: open 80 ms, close 200 ms.

### CSS (append to console.css)

Remove or override the existing `.kt:hover`, `.v-tile:hover` `transform` rules (lines 278, 666) so they do not fight `translate`/`scale`, and drop item hover backgrounds inside pill groups (line 23 `.nav a:hover`, line 321 `.kfil button:hover`) since the pill replaces them on a mouse.

```css
:root{--ease-glide:cubic-bezier(.2,.8,.2,1)}

/* Press works everywhere, including touch */
:is(.v-tile,.kt,.btn,.kb):active{scale:.98}

@media (hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference){
  /* 1. Gliding hover pill. JS inserts .hpill and sets --hx --hy --hw --hh --hr */
  .has-hpill{position:relative;isolation:isolate}
  .has-hpill :is(a,button):hover{background:transparent}
  .hpill{position:absolute;left:0;top:0;z-index:-1;pointer-events:none;
    width:var(--hw,0);height:var(--hh,0);border-radius:var(--hr,999px);
    transform:translate(var(--hx,0),var(--hy,0));background:rgba(255,255,255,.06);opacity:0;
    transition:transform .4s var(--ease-glide),width .4s var(--ease-glide),height .4s var(--ease-glide),opacity .15s ease-out}
  .hpill.snap{transition:opacity .15s ease-out}
  .hpill.on{opacity:1}

  /* 2. Lift */
  .v-tile,.kt,.card{transition:translate .4s var(--ease-glide),scale .4s var(--ease-glide),box-shadow .4s var(--ease-glide),border-color .15s ease-out}
  .v-tile:hover,.kt:hover{translate:0 -2px;scale:1.03}
  .card:hover{translate:0 -2px}

  /* 3. Spotlight that follows the pointer. ::before is unused on .kt and .v-tile */
  .v-tile::before,.kt::before{content:"";position:absolute;inset:0;z-index:2;border-radius:inherit;pointer-events:none;
    background:radial-gradient(circle 120px at var(--mx,50%) var(--my,0%),rgba(255,255,255,.08),transparent);
    mix-blend-mode:plus-lighter;opacity:0;transition:opacity .4s var(--ease-glide)}
  .v-tile:hover::before,.kt:hover::before{opacity:1}
}
```

### JS (append inside the IIFE in console.js)

```js
// Pointer feel, modelled on higgsfield.ai: gliding hover pill, smoothed spotlight on tiles.
// Fine pointer with motion allowed only; touch and reduced motion keep plain CSS states.
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  // 1. One pill per group slides to the hovered item.
  $$('.nav, .kfil, .v-fil, .v-seg, .kseg').forEach(g => {
    const pill = document.createElement('span'); pill.className = 'hpill'; pill.setAttribute('aria-hidden', 'true');
    g.classList.add('has-hpill'); g.prepend(pill);
    let shown = false, hide;
    g.addEventListener('pointerover', e => {
      const it = e.pointerType === 'mouse' && e.target.closest('a, button'); if (!it || !g.contains(it)) return;
      clearTimeout(hide); pill.classList.toggle('snap', !shown); // first hover appears in place, later hovers glide
      const s = pill.style;
      s.setProperty('--hx', it.offsetLeft + 'px'); s.setProperty('--hy', it.offsetTop + 'px');
      s.setProperty('--hw', it.offsetWidth + 'px'); s.setProperty('--hh', it.offsetHeight + 'px');
      s.setProperty('--hr', getComputedStyle(it).borderRadius);
      pill.classList.add('on'); shown = true;
    });
    g.addEventListener('pointerleave', () => { hide = setTimeout(() => { pill.classList.remove('on'); shown = false; }, 200); });
  });

  // 2. Spotlight: exponential follow, rAF only while moving, passive listener.
  const K = 12; let cur = null, tx = 50, ty = 0, x = 50, y = 0, raf = 0, last = 0;
  const step = now => {
    if (!cur) { raf = 0; return; }
    const a = 1 - Math.exp(-Math.min((now - last) / 1000, .1) * K); last = now;
    x += (tx - x) * a; y += (ty - y) * a;
    cur.style.setProperty('--mx', x.toFixed(1) + '%'); cur.style.setProperty('--my', y.toFixed(1) + '%');
    raf = Math.abs(tx - x) + Math.abs(ty - y) > .2 ? requestAnimationFrame(step) : 0;
  };
  document.addEventListener('pointermove', e => {
    const t = e.target.closest?.('.v-tile, .kt') || null;
    if (!t) { cur = null; return; }
    const r = t.getBoundingClientRect();
    tx = (e.clientX - r.left) / r.width * 100; ty = (e.clientY - r.top) / r.height * 100;
    if (t !== cur) { cur = t; x = tx; y = ty; } // new tile starts under the pointer, no sweep in from the last one
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  }, { passive: true });
}
```

Notes on the snippet:

- `offsetLeft/offsetTop` are measured against the group because `.has-hpill` is `position: relative`. If an item sits inside another positioned wrapper, the pill will be offset; check `.nav` markup once.
- Width and height animate (layout). On 30 to 40 px tall pills this is cheap and matches Higgsfield. Do not reuse the pill on large elements.
- The current item's `.on` background stays; the pill sits under it at `z-index: -1`.

### Optional magnet (not something Higgsfield does)

If a true pull on primary buttons is still wanted, keep it small or it reads as a gimmick:

- Elements: `.btn-p`, `.kb-p` only. Never rows, tiles or nav items.
- Radius: the button box plus 24 px. Strength: 0.2 of the pointer offset from centre, capped at 6 px x and 4 px y.
- Write `translate` via `--gx/--gy` with `transition: translate .4s var(--ease-glide)` so the release back to 0 uses the same glide.
- Same gate as above. Off for touch and reduced motion.

### Fallbacks

- Reduced motion: no pill slide, no lift, no spotlight; press scale stays at 0.98 because it gives feedback without travel. Add `.hpill` to the existing reduced-motion block on line 638 only if the pill is ever enabled outside the media query.
- Touch and pen: JS block does not run; CSS hover rules are inside `(hover:hover) and (pointer:fine)`, so taps never leave sticky hover lifts. `:active` press still works.
- Keyboard: the pill ignores focus. Keep the existing `:focus-visible` rings. Higgsfield also drops hover transitions to 0 ms during keyboard focus inside cards.
