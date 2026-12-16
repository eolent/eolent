# Plan: a running page learns that a new version was deployed

- **Status:** Proposed
- **Date:** 2026-12-15
- **Decides:** how the web project of an Eolent application makes sure that a person with the page open, or with a copy of it in the browser's cache, gets the version that is deployed, without losing work in progress.
- **Builds on:** [ADR 0010](../adr/0010-frontend-interface-conventions.md) (the frontend conventions), the web template of `@eolent/web` and the shell of `@eolent/shell`.

## Why now

A single page application is downloaded once and then runs for hours or days. After a deployment the open tab still runs the old code against the new API, and a normal reload may reuse a cached `index.html`. This happened on the first deployment of the Branchyard application: the new screens were live and the tab showed the old ones until a hard reload. Every Eolent application has the same exposure, and the fix is the same for all of them, so it belongs in the kit and the template, not in each application.

## What is the problem, exactly

1. **Cache policy.** The template's Caddyfile sends no `Cache-Control`. A browser may then reuse `index.html` heuristically, and `index.html` names the hashed bundle, so a stale one pins the old build.
2. **Open tabs.** Nothing tells a running page that its build is no longer the deployed one.
3. **Lazy chunks.** After a deployment the hashed files of the old build are gone; a route that loads a chunk late fails with a network error that reads as a defect.

## Decisions

1. **Cache headers are the base.** The template's Caddyfile serves `index.html` and `version.json` with `Cache-Control: no-cache` (revalidate every time) and everything under `/assets/` (hashed names) with `public, max-age=31536000, immutable`. The headers are set for the static handler only, never for `/api/*`.
2. **A build id, written at build time.** The Vite configuration of the template defines the build id from `EOLENT_BUILD_ID`, then the commit (`GITHUB_SHA`, or `git rev-parse HEAD`), then the build time, bakes it into the bundle and writes the same value to `version.json` (`{ "version": "<id>" }`) in the output. Two builds of the same commit may share an id; that is correct, they are the same code.
3. **The shell compares and prompts.** `Shell` takes an optional `versionCheck` prop `{ current, url?, intervalSeconds? }`. The shell fetches `url` (default `/version.json`, `cache: "no-store"`, same origin only) when the tab becomes visible again and every 10 minutes while it is visible, and compares it with `current`. A failed fetch, a non-JSON answer or a missing file is ignored: the check never shows an error. On a difference the shell shows a notice, not a modal: "A new version is available." with a _Reload_ button.
4. **The prompt never forces a reload.** _Reload_ calls `location.reload()`. A page with unsaved changes has told the shell through `useUnsavedChanges`, which installs a `beforeunload` listener that asks the browser to confirm leaving (the same hook that guards closing the tab today); `location.reload()` triggers that listener, so the reload asks first. V1 does not add a guard of its own, and its test reloads with a dirty form registered and checks that the listener is asked. The notice is shown once per new version and can be dismissed; it returns for the next version.
5. **A failed lazy chunk is the same prompt, and it never unmounts a dirty form.** The shell listens for Vite's `vite:preloadError` event and shows the same notice, outside any error boundary, so the page that holds a form stays mounted. A lazy route loads under its own boundary around the incoming route only (the move to it already asked "Leave without saving?"), and a lazy part inside a page (a dialog) fails inside that part with the boundary's own "reload the page" message, not by replacing the page. Because the form stays mounted, its `beforeunload` listener is still installed when _Reload_ is pressed (decision 4). V1's test mounts a dirty form, fails a lazy dialog chunk, and checks that the form is still there, the notice shows, and the reload asks.
6. **No service worker, no API header.** A service worker adds its own cache to reason about for a problem that a notice solves. An `X-App-Version` header on the API would couple the version of the host to the version of the web image, which deploy separately.
7. **The template wires it.** `App.tsx` of the template passes `versionCheck={{ current: __EOLENT_BUILD_ID__ }}`; an application made before this change gets it through `eolent-web upgrade` (the template files that were not edited move, the others are listed, the existing rule of that command).
8. **Texts.** `shell.version.available`, `shell.version.reload` and `shell.version.dismiss`, English and Czech, in the shell's messages (the kit has no strings of its own in `@eolent/ui`; the notice is the `@eolent/ui` `Notice` part).

## Steps

| Step | Where | Content |
| --- | --- | --- |
| V1 | eolent-react, `@eolent/shell` | `versionCheck` prop and the check (visibility and interval, ignores failures, once per version), the chunk-error path, the texts, README of the package, tests with a fake `fetch` and fake timers (a change shows the notice, the same id and a failed fetch show nothing, a dismissed version stays dismissed, the interval stops while hidden), plus the two tests of decisions 4 and 5: a reload with a dirty form registered asks through `beforeunload`, and a failed lazy dialog chunk leaves the dirty form mounted, shows the notice, and the reload still asks. Changeset. |
| V2 | eolent-react, `@eolent/web` template | Vite `define` and `version.json` plugin, Caddyfile headers (and a test of the template output: the generated Caddyfile has the three header rules, `version.json` exists in a build), `App.tsx` wiring, golden files, `eolent-web upgrade` knows the new files. |
| V3 | eolent-dotnet, eolent-kotlin | One paragraph each in the deployment guide and the changelog's upgrade notes: the notice, the Caddyfile headers an application with its own proxy must send, and that `eolent-web upgrade` moves the files. Nothing is built. |
| V4 | after the next kit release | Branchyard: take the release (the update script of the repository), run the web upgrade, check in a browser that a second deployment prompts an open tab. |

V1 and V2 are two pull requests in order (V2 uses the prop). V3 is documentation and can follow V2 at once. V4 needs a release, which the maintainer approves.

## Risks

- **A proxy or CDN in front of the application caches `index.html`.** `no-store` on the request only controls the browser's own cache, so a shared cache that holds `index.html` will usually hold `version.json` too and serve the old id to everyone: the notice is then not a fallback. The proxy must pass the `Cache-Control` of the origin or revalidate both `index.html` and `version.json` (never cache them), and V3 lists that requirement next to the header rules. The shell also appends a changing query (`?t=<time>`) to the `version.json` request, which defeats a cache that ignores headers but keys on the full URL.
- **The check hits the server often.** One tiny file per ten minutes per visible tab, not per request of the API, and none while hidden.
- **A prompt in the middle of work.** It is a notice, not a modal, and the reload asks first when a form has unsaved changes.

## Out of scope

- Reloading the page by itself, a service worker, an offline mode, and a version header on the API.
- Telling a person that the API has a newer version than the page: the page already fails with problem details when the contract changed.
