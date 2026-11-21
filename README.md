# React + TypeScript + Vite + Tailwind CSS

A minimal React 19 app built with Vite and styled with Tailwind CSS v4.

- Tailwind is wired through the `@tailwindcss/vite` plugin and configured CSS-first in `src/index.css` (theme tokens live in `:root` / `.dark` and are exposed to utilities via `@theme inline`). There is no `tailwind.config.js` or PostCSS config.
- Animations come from `tw-animate-css` (the Tailwind v4 replacement for `tailwindcss-animate`).
- Linting and formatting use Biome (`biome.json`); type checking uses `tsc`.

## Scripts

- `bun run dev` – start the dev server
- `bun run build` – type-check and build to `dist`
- `bun run lint` – type-check and lint
- `bun run format` – format with Biome
- `bun run preview` – preview the production build
