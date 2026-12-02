## Project

`somos-cardoso` is the frontend for the Somos Cardoso family website. 

Next.js App Router, React, and TypeScript.

- **App Router pages and layouts** live in `app/`.
- **Shared UI and session components** live in `components/`.
- **API clients, types, and helpers** live in `lib/`.
- **Automated tests** live in `tests/`.


## Project Setup and Management

- Use the Node.js version configured in `.github/workflows/ci-main.yaml` (Node.js
  22) and the versions pinned in `package-lock.json`.
- Install dependencies with `npm ci`.
- Start local development with `npm run dev`.
- Add dependencies through `package.json` and update `package-lock.json` with
  npm.
- Run the available project checks with `npm run lint`, `npm test`,
  `npx tsc --noEmit`, and `npm run build`.
- Read the relevant installed Next.js guide under
  `node_modules/next/dist/docs/` before changing Next.js APIs or conventions.
  Follow that installed version's documentation and heed deprecation notices.
- Next.js environment variables are loaded from root-level `.env*` files. Keep
  provider secrets server-side; never expose them through `NEXT_PUBLIC_*`.

CI runs on pushes to `main` — see `.github/workflows/ci-main.yaml`.

## When testing

- Tests use Node's built-in test runner and are located under `tests/`.
- Run them with `npm test` (the package script runs `node --experimental-strip-types --test tests/*.test.mjs`).
- Keep existing tests intact and update or add tests when behavior changes.
- Mock external API or browser-dependent behavior where needed; tests should
  not require a live backend, database, or broker unless the test explicitly
  covers an integration boundary.
- No coverage threshold is configured in this repository. Do not claim a
  coverage target unless the project configuration is changed to define one.

## API and environment

- Frontend API requests use the same-origin session and CSRF flow. Preserve the
  API contract and cookie behavior when editing `lib/api.ts` or auth flows.
- The API rewrite target is configured with `API_INTERNAL_URL`; it is captured
  during the Next.js build. See `README.md` for local and deployment setup.
- Never commit secrets or local environment files. Keep provider credentials
  out of client bundles and public environment variables.

## Workflow

- Keep changes focused and follow the existing TypeScript, React, and CSS
  conventions.
- Preserve the PT-BR and EN experience, including labels, dates, accessibility
  text, and translated known API errors.
- Do not edit generated output or vendored dependencies.

## Definition of Done

A change is complete when the applicable checks pass:

1. `npm run lint` reports no errors.
2. `npm test` passes.
3. `npx tsc --noEmit` reports no type errors.
4. `npm run build` succeeds.

## When Blocked

- If a check fails, inspect the full output and fix the underlying issue; do not
  delete tests or weaken checks to make it pass.
- If a dependency is missing, check `package.json` and `package-lock.json` first.
- If you encounter merge conflicts, stop and identify the conflicting files.
- Never force push or skip relevant checks.

## Ignore

Treat everything listed in `.gitignore` as off-limits to read or edit. Also
never open secrets or `.env*` files, unrelated large data files, generated
output, or vendored code.
