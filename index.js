/**
 * dsh-legacy-shims - let the web UI boot on a browser that predates ES2025.
 *
 * The problem: `@deepseek-ai/dsh-client-ui-sidebar-documentpreview` bundles
 * pdf.js 6.x, whose module body starts with
 *
 *   if (typeof Iterator.prototype.join !== "function") Iterator.prototype.join = ...
 *
 * On a browser without the `Iterator` global that line throws
 * `ReferenceError: Iterator is not defined`, the loader entry fails, and the
 * document preview never arrives. Defining a bare `Iterator` is not enough:
 * pdf.js also calls `.join()` on *native* iterators (a real
 * `map.values().join(...)` call site), so the helpers have to be reachable
 * from the built-in iterator prototypes as well.
 *
 * What this does: registers one exact route for a prebuilt classic-script
 * bundle (es-iterator-helpers/auto + abortcontroller-polyfill, bundled by
 * esbuild into a single IIFE), and injects that route as the FIRST <script>
 * in <head>. Being first in the head-injection table means it is a
 * parser-blocking classic script that runs before the client-modules boot
 * queue, before the app entry module, and before the boot-readiness tail that
 * calls `Promise.withResolvers()`.
 *
 * Scope, deliberately: this is the minimal pair. It covers the Iterator
 * helpers and the AbortSignal statics - the two APIs missing across the whole
 * window of browsers that can parse the rest of the app but predate those
 * additions.
 */

import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis plugin name (matches the loader entry id). */
export const name = 'dsh-legacy-shims'

/** The webserver is the only hard dependency: route + index injection. */
export const inject = ['webServer']

/** Path the shim bundle is served from. */
const BUNDLE_PATH = '/legacy-shims.min.js'

/** Say something an operator can find in the journal. */
function say(message) {
  try {
    console.log(`[dsh-legacy-shims] ${message}`)
  } catch {
    // Nothing left to report to.
  }
}

/**
 * Register the bundle route and answer every index-injection collection with
 * our head-first script row.
 *
 * @param ctx - plugin context carrying the webServer service.
 */
export function apply(ctx) {
  const bundleFile = join(dirname(fileURLToPath(import.meta.url)), 'vendor', 'legacy-shims.min.js')

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'exact',
        path: BUNDLE_PATH,
        handler: async (req, res) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405)
            res.end()
            return
          }
          const body = await readFile(bundleFile)
          res.writeHead(200, {
            'content-type': 'text/javascript; charset=utf-8',
            'content-length': body.byteLength,
            // Revalidate every load: the file is tiny, and a stale copy would
            // be indistinguishable from a broken one.
            'cache-control': 'no-cache'
          })
          res.end(req.method === 'HEAD' ? undefined : body)
        }
      }),
    'legacy-shims: bundle route'
  )

  ctx.on('webserver/index-inject', (table) => {
    table.unshift({ kind: 'script-src', placement: 'head', src: BUNDLE_PATH })
  })

  say(`active - serving ${BUNDLE_PATH} and injecting it head-first`)
}
