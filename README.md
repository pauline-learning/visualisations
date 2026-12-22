# Visualisations

Small interactive explainers, built with TypeScript and [Vite](https://vite.dev).

## Commands

- `pnpm install`: install dependencies
- `pnpm run dev`: start a dev server with live reload
- `pnpm run build`: type-check and build minified files into `dist/`
- `pnpm run preview`: serve the built `dist/` locally

## Adding a visualisation

1. Create `<slug>/index.html` (and its `.ts` / `.css` files). The build picks up the folder automatically.
2. In its `<head>`, link the stylesheets (`../src/base.css` and your own) and the script. Importing CSS from the script makes the page flash unstyled in dev.
3. Link back to the index page with `<a class="back-link" href="%BASE_URL%">`. Vite fills in the site's root path.
4. Add an entry to `src/visualisations.ts` so it appears on the index page.

## Deploying

`.github/workflows/deploy.yml` builds and deploys to GitHub Pages on every push to `main`.
The site's root path (`/<repo>/`) is detected automatically, so renaming the repository only needs a new deploy.
In the repository settings, set **Pages → Source** to **GitHub Actions**.
