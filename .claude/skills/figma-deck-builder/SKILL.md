---
name: figma-deck-builder
description: Build the 12-slide SOS Animal deck in Figma Slides from docs/presentation/figma-slides-spec.json, or regenerate the HTML fallback.
---
Source of truth: `docs/presentation/figma-slides-spec.json`.

HTML / PDF: `node scripts/build-deck.mjs` writes `docs/presentation/index.html`. Print to PDF from the browser (landscape, background graphics on).

Figma (only when a Figma MCP server is connected and authenticated):
1. Load the figma-create-new-file skill; create a Slides file named as `title` in the spec.
2. Load figma-use and figma-use-slides.
3. One slide per `slides[]` entry at 1920x1080, using `theme` colours and fonts: title, lead, bullets, mono footer.
4. Screenshot each slide and fix overflow. Keep the ui-unslop-bulgaria rules.
