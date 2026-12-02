# dsh-legacy-shims

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) plugin that lets the web UI boot on browsers that predate ES2025.

## The problem

`@deepseek-ai/dsh-client-ui-sidebar-documentpreview` bundles pdf.js 6.x, whose module body starts with:

```js
if (typeof Iterator.prototype.join !== "function") Iterator.prototype.join = ...
```

On a browser without the `Iterator` global that line throws `ReferenceError: Iterator is not defined`, the loader entry fails, and the document preview never arrives. Defining a bare `Iterator` is not enough: pdf.js also calls `.join()` on *native* iterators (a real `map.values().join(...)` call site), so the helpers have to be reachable from the built-in iterator prototypes as well.

## What this does

- Registers one exact route, `/legacy-shims.min.js`, serving a prebuilt classic-script bundle (es-iterator-helpers/auto + hand-written compat, bundled by esbuild into a single IIFE, ~110 KB).
- Injects that route as the **first** `<script>` in `<head>` via the `webserver/index-inject` event. Being first in the head-injection table means it is a parser-blocking classic script that runs before the client-modules boot queue, before the app entry module, and before the boot-readiness tail that calls `Promise.withResolvers()`.

## Scope

Deliberately minimal: the Iterator helpers, the `AbortSignal` statics (`any`, `timeout`), and `URL.canParse` — the APIs missing across the whole window of browsers that can parse the rest of the app but predate those additions.

`URL.canParse` (Chrome 120) is required by the DSH 0.2.x client's chat-node render path; without it the `conversation.chat.node` slot throws `TypeError: URL.canParse is not a function` and agent output stops rendering. The shim mirrors the spec: it returns a boolean and never throws.

`abortcontroller-polyfill` is deliberately NOT used: its "only" build installs nothing when a native `AbortController` already exists, which is precisely the case here — a browser can have `AbortController`/`AbortSignal` while still predating `AbortSignal.any`. The hand-written compat file defines the missing statics against the native class instead.

## Compatibility

- DSH `>=0.1.5-rc.3` (verified on 0.1.5-rc.3 and 0.2.2-rc.5)
- Node `>=22`

## Install

From the DSH **Plugins** page (local directory), or through a plugin index entry:

```json
{
  "source": {
    "type": "git",
    "url": "https://github.com/slopization/dsh-legacy-shims",
    "commit": "<sha>"
  }
}
```

## How it works

The plugin injects the `webServer` Cordis service:

```js
export const inject = ['webServer']

export function apply(ctx) {
  // exact route serving the prebuilt bundle (no-cache)
  ctx.webServer.register({ kind: 'exact', path: '/legacy-shims.min.js', handler })
  // head-first injection
  ctx.on('webserver/index-inject', (table) => {
    table.unshift({ kind: 'script-src', placement: 'head', src: '/legacy-shims.min.js' })
  })
}
```

## Rebuilding the bundle

`vendor/legacy-shims.min.js` is a prebuilt classic-script IIFE (esbuild) bundling `es-iterator-helpers/auto` plus the hand-written `compat/legacy-compat.js`. To rebuild after editing the compat file:

```sh
npm install        # installs esbuild + es-iterator-helpers (devDependencies)
npm run build      # esbuild src/entry.js --bundle --format=iife --minify --platform=browser --target=es2022
```

The `es2022` target is the highest syntax Chromium 112 fully supports, so esbuild transforms anything newer down to it while leaving the polyfill logic intact.

## License

MIT
