# Brand

**Design with Machines Lab** teaches Go, system design and production engineering with animated isometric
diagrams. The brand is the app's own style: calm neutral surfaces, one teal accent, and flat-coloured
shapes with a dark ink outline, like the scene glyphs.

## Mascot: Nibble

Nibble is a mouse engineer. The name is a pun: a nibble is 4 bits, and mice nibble things. Nibble wears a
yellow hard hat, teal overalls with a `</>` on the bib, and a tool belt. The tail ends in a small power
plug. All the art is hand-written SVG in `web/src/components/brand/Mascot.tsx`.

```tsx
<Mascot pose="hello" size={96} />                 // decorative: aria-hidden
<Mascot pose="fixing" title="Nibble fixing a server" />  // announced as an image
```

| Pose | Expression | Use it for |
|---|---|---|
| `hello` | waving, open smile | dashboard hero (shown from `sm` up), welcome and empty states, og image |
| `thinking` | eyes up, hand on chin, `?` bubble | Thinking toolkit, "predict before you run" prompts |
| `fixing` | focused eyes, tongue out, wrench, server block with a fault light | 404, error and failure states |
| `celebrate` | eyes closed in a smile, arms up, confetti | finishing a lesson, level or project |

Sizes: poses read well from 64px up; 88 to 160px is the usual range. Under 48px, use the logo mark instead.

## Logo

`web/src/components/brand/Logo.tsx`:

- `<Logo variant="full" />` is the mark plus the wordmark **Design with Machines Lab**: Inter semibold,
  tracking -0.02em, `text-ink`, with **Lab** in `text-accent-ink`.
- `<Logo variant="mark" />` (or `<LogoMark size={n} />`) is Nibble's head on a rounded accent tile
  (radius 15/64). Under 28px it switches to the simplified cut: no whiskers, muzzle, blush or hat
  stripe, a single outline round the hat, larger eyes and a heavier outline. That cut is `favicon.svg`.
- Both are decorative by default. Pass `title` when the logo is not inside an already-labelled link.
  `wordmarkClassName` hides the words responsively. The header shows the full logo from `md` up and only
  the mark on small screens.

Light and dark: the tile follows `--accent` and the wordmark follows the ink tokens. Nibble's own colours
stay the same in both themes. The overalls follow the accent, and the `</>` on the bib follows
`--on-accent`, so it stays legible on the lighter dark-mode teal.

## Colours

| Part | Value | Variable to override |
|---|---|---|
| Outline (ink) | `#1f2026` | `--mascot-ink` |
| Fur / fur shade (tail) | `#d3cdc3` / `#aaa398` | `--mascot-fur`, `--mascot-fur-shade` |
| Muzzle | `#f1ede6` | `--mascot-muzzle` |
| Inner ears, feet, blush / nose | `#f2a5b0` / `#e2788a` | `--mascot-pink`, `--mascot-nose` |
| Hard hat / hat stripe | `#f4b93a` / `#fbd77e` | `--mascot-hat`, `--mascot-hat-shade` |
| Overalls | `var(--accent)` (`#0a7691` light, `#45b9d4` dark) | `--mascot-suit` |
| Belt / metal (plug, wrench) | `#5a4532` / `#a4aab5` | `--mascot-belt`, `--mascot-metal` |
| Logo tile | `var(--accent)` | `--logo-tile` |

## Files

| File | What it is | How it is made |
|---|---|---|
| `web/public/favicon.svg` | simplified mark, 64-unit grid | rendered from `LogoMark simple`, with CSS variables replaced by their fallback colours |
| `web/public/apple-touch-icon.png` | 180×180, detailed mark on a square accent field (iOS rounds the corners) | rendered with Playwright |
| `web/public/og.png` | 1200×630: mark, wordmark, tagline, Nibble waving on the scene-floor grid | rendered with Playwright |

If you change the art, render these three files again from the components, so they never drift from the
app.

## Do

- Keep the flat colours and the dark ink outline. No gradients, glows or drop shadows on Nibble (the soft
  floor shadow is part of the pose).
- Keep the silhouette: the ears are different sizes and poke out either side of the hard hat, and the
  snout points right.
- Give Nibble real space: one mascot per screen, on a calm surface.
- Pair every pose with text. Nibble adds warmth and never carries meaning alone (DESIGN.md: colour and
  pictures are never the only signal).

## Don't

- Don't draw Nibble facing front with two equal round ears and no hat. That three-circle head reads as
  another company's character.
- Don't use the Go gopher or any other trademarked character, or mix them in with Nibble.
- Don't recolour the fur or the hat to match a page. Only the overalls follow the accent.
- Don't stretch, rotate or outline the logo tile. Don't set the wordmark in another font. Don't put "Lab"
  in anything but `accent-ink`.
- Don't animate Nibble in ways that ignore *Reduce motion*.
