// Bundle entry for the shim payload.
//
// es-iterator-helpers runs first: it is the es-shims implementation of the
// iterator-helpers proposal, so it owns Iterator/Iterator.from and the
// prototype helpers (including `join`). The hand-written file then fills in
// everything else this browser generation is missing, each behind its own
// feature test.
//
// abortcontroller-polyfill is deliberately NOT used. Its "only" build installs
// nothing when a native AbortController already exists, which is precisely the
// case here: a browser can have AbortController and AbortSignal while still
// predating `AbortSignal.any`. The hand-written file defines the missing
// statics against the native class instead.
import "es-iterator-helpers/auto";
import "../compat/legacy-compat.js";
