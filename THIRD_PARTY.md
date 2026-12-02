# UI component sources

The checked-in UI components are source-distributed components from these projects, locally adapted for HistoCodec Studio:

- `src/components/ui/{button,tabs,dialog,progress,input,badge}.tsx`: [shadcn/ui](https://github.com/shadcn-ui/ui), retrieved from the official `new-york` registry on 2026-09-26. MIT license in `licenses/shadcn-ui.txt`. Radix primitives provide accessible tabs and dialogs; Tailwind provides the original component utilities.
- `src/components/ui/liquid-glass.tsx`: rounded-rectangle displacement-map technique locally adapted from [Liqui Design](https://github.com/leefanv/liqui-design/blob/main/packages/glass/src/LiquiGlass.tsx), retrieved 2026-09-26. Copyright (c) 2026 Fan Li; MIT license in `licenses/liqui-design.txt`. This smaller local implementation separates backdrop refraction from foreground content and retains frosted or opaque fallbacks. The pearly surface CSS is authored locally.
- `src/components/motion-primitives/transition-panel.tsx`: [Motion Primitives TransitionPanel](https://github.com/ibelick/motion-primitives/blob/main/components/core/transition-panel.tsx), retrieved 2026-09-26. MIT license in `licenses/motion-primitives.txt`. Used for independent workspace/method navigation; Motion also animates the active pipeline marker and the first artifact appearance. Reduced motion is respected.

All application JS/CSS is built locally by Vite. The deployed browser does not fetch UI libraries or fonts from a CDN. Standard npm dependency licenses remain with the installed packages.

## Whole-slide deep zoom

`src/components/wsi-deepzoom-viewer.tsx` uses [OpenSeadragon](https://github.com/openseadragon/openseadragon) 5.x, bundled locally from npm, to request image pyramid tiles and align original/reconstructed views. Its BSD-3-Clause license is preserved in `licenses/openseadragon.txt`. Viewer controls and task integration are authored locally. No CDN, external tile service, or third-party upload is used.

## Homepage motion patterns

The homepage motion in `src/components/home-motion.tsx` and `home-page.tsx/.css` is locally authored, informed by [Motion Primitives](https://github.com/ibelick/motion-primitives)' [TextEffect](https://github.com/ibelick/motion-primitives/blob/main/components/core/text-effect.tsx), [AnimatedGroup](https://github.com/ibelick/motion-primitives/blob/main/components/core/animated-group.tsx), [Magnetic](https://github.com/ibelick/motion-primitives/blob/main/components/core/magnetic.tsx), [Spotlight](https://github.com/ibelick/motion-primitives/blob/main/components/core/spotlight.tsx), and [Tilt](https://github.com/ibelick/motion-primitives/blob/main/components/core/tilt.tsx), reviewed 2026-09-27. These adaptations use local pointer events, capped spring offsets, viewport visibility, and a shared pause/reduced-motion policy. No additional runtime dependency or external asset request is introduced. The WSI shader and decorative SVG/CSS artwork are authored locally; the original bundled whole-slide photograph is retained.

## Workspace motion patterns

The workspace uses the existing Motion runtime and Motion Primitives patterns (AnimatedGroup, TransitionPanel and AnimatedBackground-style shared layout), adapted locally in `workspace-motion.tsx`, `workspace-flow-motion.css`, and the input/pipeline/result components. Entry, selection and progress feedback follow actual task data; scientific images remain geometrically stable and measured values are never interpolated. The homepage and workspace share an explicit playback preference with system-reduced-motion fallback. No new runtime dependency was added.

## Method motion patterns

The method page uses locally authored AnimatedGroup/InView, Spotlight and border-trail patterns inspired by Motion Primitives, implemented with the existing Motion runtime in `method-motion.tsx`, `method-motion.css` and `method-flow.tsx`. SVG traces follow responsive layout measurements to illustrate the conceptual input → encoding → reconstruction/representation paths. Viewport and document visibility gate loops; scientific images and values stay unchanged. The sole playback control on the homepage now governs the homepage, workbench and method page with one persistent preference. No new dependency or external resource is requested.

## Interface typography

Instrument Sans is distributed under the SIL Open Font License 1.1. The bundled Latin variable font comes from Fontsource 5.3.0. The full license is in `public/assets/InstrumentSans-OFL.txt`.
