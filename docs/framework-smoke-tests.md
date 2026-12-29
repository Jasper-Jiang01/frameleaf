# Testing writeback in upstream applications

These checks ran in Chrome on macOS against local development servers. Run them in disposable checkouts because they write to real source files. Use the project's locked dependencies and its own Vite configuration. Load the local uitune Vite plugin before the framework plugins. External analytics and advertising requests were blocked during the run.

| Application and revision | Runtime | Open |
| --- | --- | --- |
| [Excalidraw](https://github.com/excalidraw/excalidraw/tree/65d0ecd9010eb5aaba3e504ca7c5bf851e36489e) | React 19.0.0, Vite 5.4.21 | Start from `excalidraw-app` with `uitune({ sourceRoot: '..' })` and open the welcome screen |
| [IT-Tools](https://github.com/CorentinTh/it-tools/tree/d505845f918e946ec300af7b36efc107e2f66e9e) | Vue 3.3.4, Vite 4.4.9, UnoCSS 0.65.1 | Open `/`, `/json-viewer` and `/chmod-calculator` |
| [Flowbite Svelte](https://github.com/themesberg/flowbite-svelte/tree/85f20a048ec51598e2be099bd57b5f555fe7a5b4) | Svelte 5.55.1, SvelteKit 2.56.1, Tailwind 4.2.2, Vite 7.3.2 | Set `FATHOM_ID` to an empty string for local testing and open `/docs/components/progress` |

## v1.2.0 scope checks

Run `npm ci` and `npm pack` in the uitune checkout. Load the extracted plugin from `package/scripts/vite-plugin.mjs` with each upstream application's own Vite configuration. In Chrome at 1440 × 970, select the indicated element, choose a scope, edit, wait for **Verified**, then reset. For every successful edit compare computed values on all mounted instances of the source location and check the original source bytes after undo.

| Application and target | Scope | Observed result |
| --- | --- | --- |
| IT-Tools first card title | Instance | A 19px radius affected 1 of 86 titles. The menu uses the same link, so the stable selector combines `[href="/token-generator"]` with `div.truncat`. |
| IT-Tools same card title | Component | All 86 titles received the 19px radius from `ToolCard.vue`. |
| IT-Tools menu arrows | Component | All 10 instances updated and toggling the category still changed the rotation class. |
| IT-Tools chmod result | Auto | The 19px radius applied with the theme binding intact. |
| Excalidraw welcome text | Component | All four occurrences at the same JSX position changed. |
| Flowbite Svelte progress bar | Component | The inner bar's radius changed while its dynamic width remained 50%. |
| Flowbite Svelte progress color | Global | The draft left disk unchanged. Confirmation changed only `--color-primary-600` in `src/app.css` from `#ef562f` to `#123456`. The selected iframe and root variable reflected the new value. |

Four protected writes returned 422 without changing the target file. These covered Excalidraw's spread styles and spread props in Component mode, the Vue bound color in Auto and the Svelte interpolated width in Component. The last two used the bridge directly. The automated tests also cover an ambiguous selector, a changed identity during preview, confirmation, repeated edits, differently styled frames, and unrelated consumers of the same CSS class.

### Inspector screenshots from these runs

| IT-Tools · One card title | Flowbite Svelte · Shared theme color |
| --- | --- |
| ![Instance target with one unique selector for 86 mounted titles](instance-scope.png) | ![Global target with the current brand color and manual confirmation](global-scope.png) |

## v1.1.0 inspection and verification

Run `npm ci` and `npm pack` in uitune. In each disposable application, load the plugin from the extracted tarball's `package/scripts/vite-plugin.mjs`. These checks used the application's own Vite version, a 1440 × 970 browser viewport and the English panel.

Before each edit, open the property badge. Compare the source anchor with the target file and check the impact summary in the selected document.

| Selection | Observed in Chrome |
| --- | --- |
| Excalidraw welcome menu text | 4 instances of the same JSX location. The surrounding button's radius comes from `var(--border-radius-md)`. |
| IT-Tools home | 86 instances of the card title and 10 of the collapsible menu arrow. |
| IT-Tools chmod result | 1 template location, 2 selector matches. The radius has no direct declaration. The possible insertion warning identifies the shared rule. The color trace resolves to the scoped `.octal-result` declaration on line 74 with `v-bind('themeVars.primaryColor')`. |
| Flowbite progress example | 1 instance of the inner bar in its frame. The radius trace shows `.rounded-full` with 2 selector matches. |

Each successful edit reached **Verified** after the preview attribute was removed. The negative cases in `tests/live.spec.ts` also exercise a disabled HMR connection and a higher-priority CSS override. Both must report **Saved, not verified** despite the source file changing. Removing the override and rechecking must issue no additional write.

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

The progress width check used the bridge directly. The other three used the panel. The browser checks used Playwright with Alt-click or a targeted click event for nested elements. These checks cover the listed routes and properties only. The repository's automated suite in `tests/` exercises smaller regression cases without fetching these projects.
