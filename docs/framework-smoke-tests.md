# Testing writeback in upstream applications

These checks ran in Chrome on macOS against local development servers. Run them in disposable checkouts because they write to real source files. Use the project's locked dependencies and its own Vite configuration. Load the local uitune Vite plugin before the framework plugins. External analytics and advertising requests were blocked during the run.

| Application and revision | Runtime | Open |
| --- | --- | --- |
| [Excalidraw](https://github.com/excalidraw/excalidraw/tree/65d0ecd9010eb5aaba3e504ca7c5bf851e36489e) | React 19.0.0, Vite 5.4.21 | Start from `excalidraw-app` with `uitune({ sourceRoot: '..' })` and open the welcome screen |
| [IT-Tools](https://github.com/CorentinTh/it-tools/tree/d505845f918e946ec300af7b36efc107e2f66e9e) | Vue 3.3.4, Vite 4.4.9, UnoCSS 0.65.1 | Open `/`, `/json-viewer` and `/chmod-calculator` |
| [Flowbite Svelte](https://github.com/themesberg/flowbite-svelte/tree/85f20a048ec51598e2be099bd57b5f555fe7a5b4) | Svelte 5.55.1, SvelteKit 2.56.1, Tailwind 4.2.2, Vite 7.3.2 | Set `FATHOM_ID` to an empty string for local testing and open `/docs/components/progress` |

## Six writes and resets

For each target, select the element, change the radius to 19px, then wait for HMR and removal of the temporary preview. Verify the reported path, the changed file and the computed style. Reset and compare both the original file bytes and the original computed radius. All six passed.

| Target | Additional check |
| --- | --- |
| Excalidraw welcome menu text | The source is `packages/excalidraw/components/welcome-screen/WelcomeScreen.Center.tsx` outside the Vite app. Keep the default root for apps that do not need sibling directories. |
| IT-Tools card title | Edit the shared `ToolCard.vue` template. All instances use that template. |
| IT-Tools collapsible menu arrow | Toggle the category after editing. Its rotation class must change while the new radius stays in effect. |
| IT-Tools JSON viewer controls | Preserve existing layout declarations in the inline style. |
| IT-Tools chmod result | Preserve the scoped Less rule's `v-bind('themeVars.primaryColor')` expression. |
| Flowbite default progress bar | Pick the inner bar in the same-origin example iframe. Keep the live width at 50% and the original Svelte interpolation intact. |

## Four protected writes

The bridge returned HTTP 422 and left the file unchanged for each of these attempts.

- Edit the Excalidraw horizontal stack with a spread in its style object.
- Inject a style on the Excalidraw welcome button with spread props.
- Replace the bound IT-Tools result color via `/quick-patch`.
- Replace the interpolated progress width via `/quick-patch`.

The last two checks used the bridge directly. The browser checks used Playwright with Alt-click or a targeted click event for nested elements. These checks cover the listed routes and properties only. The repository's automated suite in `tests/` exercises smaller regression cases without fetching these projects.
