# Eolent brand sheet

How the name, colours, type, voice and logo of Eolent are used, so that the README, the website, package pages and social images look and sound like one project. This is a short sheet, not a design system.

> **Status:** option A (the tile) was chosen on 2026-12-01; the sheet and the assets are the identity for the first alpha. Options B and C stay in [`options/`](options/) as the record of what was considered.

## Name

- The name is **Eolent**, written with a capital E and no other capitals. Not "EOLENT", not "EolEnt", not "Eolent™".
- Say "Eolent, by Eolentis Labs" the first time on a page, then "Eolent".
- **Do not use ™ or ®.** There is no registration to refer to, and the sheet makes no statement about trademarks.
- Package ids and command names keep their technical spelling and are written in code font: `Eolent.Kernel`, `@eolent/core`, `eolent new`. Prose says "the Eolent kernel" or "the core package".
- Write "an open-source framework for multi-tenant business applications" when a description is needed. Do not describe Eolent as a "platform", "solution" or "ecosystem".
- The status word is **alpha** while the packages carry an `-alpha.N` version. Say it plainly and early on any page a stranger can reach (the README of each repository, the website). The large images (link preview, GitHub social, X header) carry no status word on purpose: a picture cannot be corrected after it has been shared, and the page it links to states the status.
- Do not suggest endorsement or partnership by any other company or product. Name other products only where it is a fact that helps the reader (for example "built with Claude Code" in a report of an agent run), and check that company's brand rules before using its logo.

## Voice

Same rule as [AGENTS.md](../../AGENTS.md): neutral and factual.

- Short sentences, plain words, the verb first when giving steps.
- No superlatives and no promises about the future. Say what exists and what does not.
- Numbers come with their source and date. A number that cannot be sourced is left out.
- Limitations are stated next to the feature, not on a separate page nobody opens.
- Claims that are not yet true are not written, even as "soon". Which claims are allowed at which stage is decided in the project's release notes and stability page, not in this sheet.

## Colour

The palette is the dark neutral style that [eolentislabs.com](https://www.eolentislabs.com) already uses (Tailwind CSS `zinc` scale) with one accent gradient. Hex values are listed so that nothing depends on Tailwind.

| Role | Name | Hex | Use |
|---|---|---|---|
| Background, dark | zinc 950 | `#09090b` | Page and image background |
| Surface, dark | zinc 900 | `#18181b` | Cards, the mark tile |
| Border, dark | zinc 700 | `#3f3f46` | Hairlines, the mark outline |
| Text, muted | zinc 400 | `#a1a1aa` | Secondary text on dark |
| Text, faint | zinc 500 | `#71717a` | Tertiary text on dark |
| Text, main | zinc 100 | `#f4f4f5` | Primary text on dark, the letter in the mark |
| Ink, light pages | zinc 900 | `#18181b` | Text on a light background |
| Accent start | indigo 500 | `#6366f1` | Gradient start |
| Accent middle | fuchsia 500 | `#d946ef` | Gradient middle |
| Accent end | cyan 500 | `#06b6d4` | Gradient end |

Rules:

- The accent gradient (indigo to fuchsia to cyan, diagonal) is used in **one** small place per image or screen: the middle bar of the mark, a rule, a highlight. It is never a background fill of a whole area.
- Text on dark backgrounds must keep a contrast ratio of at least 4.5:1 (zinc 400 on zinc 950 passes; zinc 500 is for large or decorative text only).
- Light pages use the same palette inverted: white or zinc 50 background, zinc 900 ink, the same accent.

## Typeface

**The system UI sans-serif stack**, no web font:

```css
font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
```

- This is what the existing site uses by default. It costs no download, has no licence to track and looks native on every platform.
- Monospace for code and commands: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`.
- Weights: 600 for the wordmark and headings, 400 for text.
- The wordmark is **plain text** in this stack, not a drawn lettering. The SVG files therefore render with the viewer's system font; the PNG files in [`png/`](png/) were rendered on one machine and are the same everywhere. Outlining the text in a chosen typeface is a later step, only if a maintainer decides that a fixed lettering is wanted.

## The mark: option A, and the two alternatives considered

All three are 64 by 64 units and use only the palette above.

| Option | Idea | File |
|---|---|---|
| **A. Tile (chosen)** | A rounded dark tile with a letter E drawn from three bars; the middle bar carries the accent gradient. It continues the "E" tile in the header of the [eolentislabs.com](https://www.eolentislabs.com) front page (checked against its `index.html` on 2026-12-01) | [`assets/mark.svg`](assets/mark.svg), [`options/a-tile.svg`](options/a-tile.svg) |
| B. Modules | Three stacked bars in the three accent colours, the shorter middle bar suggesting a module that is smaller than the frame around it | [`options/b-modules.svg`](options/b-modules.svg) |
| C. Bracket | A square-cornered E drawn as one stroke inside an outline, the middle bar in cyan | [`options/c-bracket.svg`](options/c-bracket.svg) |

Why A was chosen: it is a recognisable shape at 16 pixels (favicon) and at 1200 pixels (social image), it works on light and dark pages because it carries its own dark tile, and it needs no font. B has no tile, so it has no edge on a light page; C reads as a bracket more than as a letter at small sizes.

**What the mark must survive.** A project name can change, and the identity should not depend on it. The mark is an abstract tile plus a letter shape, and the name appears only as plain text beside it, so a new name replaces one word in the lockup (and, at most, the letter in the tile); it does not replace the identity.

### Using the logo

- **Lockup:** mark on the left, "Eolent" on the right, in weight 600. Use the proportions of [`assets/wordmark.svg`](assets/wordmark.svg): the mark 64 units tall, the text 40 units, the gap between them about one quarter of the mark's width. [`assets/wordmark.svg`](assets/wordmark.svg) is for dark backgrounds; [`assets/wordmark-on-light.svg`](assets/wordmark-on-light.svg) has dark text for light ones.
- **Clear space:** keep a margin around the mark equal to one quarter of its width.
- **Minimum size:** the mark alone down to 16 pixels; the lockup down to 24 pixels tall.
- **Do not** stretch or rotate it, recolour the tile, put the gradient on the letter, add a shadow or glow around the mark itself, or set the wordmark in another typeface.

## Assets

Sources are SVG in [`assets/`](assets/); the PNG renderings that sites and registries need are in [`png/`](png/). Regenerate the PNGs after any change with [`render.sh`](render.sh) (needs Chrome or Chromium).

| Use | Source | Rendering | Size |
|---|---|---|---|
| The mark | [`assets/mark.svg`](assets/mark.svg) | — | vector |
| Lockup, dark and light | [`assets/wordmark.svg`](assets/wordmark.svg), [`assets/wordmark-on-light.svg`](assets/wordmark-on-light.svg) | — | vector |
| Favicon | [`assets/favicon.svg`](assets/favicon.svg) | [`png/favicon-16.png`](png/favicon-16.png), [`png/favicon-32.png`](png/favicon-32.png), [`png/favicon-64.png`](png/favicon-64.png), [`png/apple-touch-icon.png`](png/apple-touch-icon.png) | 16, 32, 64, 180 px |
| Package icon (NuGet) | [`assets/mark.svg`](assets/mark.svg) | [`png/package-icon.png`](png/package-icon.png) | 128 px |
| Avatar (social accounts, GitHub organisation) | [`assets/avatar.svg`](assets/avatar.svg) | [`png/avatar.png`](png/avatar.png) | 400 px |
| X header | [`assets/x-banner.svg`](assets/x-banner.svg) | [`png/x-banner.png`](png/x-banner.png) | 1500 x 500 |
| Open Graph and link previews | [`assets/og-image.svg`](assets/og-image.svg) | [`png/og-image.png`](png/og-image.png) | 1200 x 630 |
| GitHub social preview | [`assets/github-social.svg`](assets/github-social.svg) | [`png/github-social.png`](png/github-social.png) | 1280 x 640 |

- The text in the large images is "Open-source framework for multi-tenant business applications" and "by Eolentis Labs · Apache-2.0". The images carry no status word, so they stay true when the status changes; the status is stated in the README of each repository.
- Keep important content inside the middle 80 percent of the X header (x 150 to 1350 of 1500): apps crop its edges. The banner text ends inside that zone.
- [`assets/favicon.svg`](assets/favicon.svg) is the mark redrawn for small sizes, not the same drawing: the tile fills the whole square (no outline or margin), and the letter is slightly heavier (6 units a bar instead of 5), so that it stays legible at 16 to 32 pixels. The app-icon PNGs (`apple-touch-icon.png`) come from it.
- Set the repository social preview of each Eolent repository to the GitHub social preview image (a repository setting, done by a maintainer).
- The package icon in `eolent-dotnet` (`build/package-icon.png`) is replaced by this sheet's mark (`png/package-icon.png`) before the first publish. A package icon is stored in every published version, so replace it **before** the first publish, not after.

## Screenshots

- Show generated sample screens from the tutorial application, not mock-ups.
- Dark and light, English and Czech, taken at 1440 by 900 pixels, with no real personal data.
- Name each file for what it shows (`tickets-list-dark-en.png`), and keep the application version in the caption.
