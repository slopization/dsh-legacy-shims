/*!
 * dsh-legacy-compat.js — browser-side shims for the modern globals that DSH's
 * client bundles touch directly.
 *
 * Why: the web UI ships pdf.js (6.x) inside
 *   @deepseek-ai/dsh-client-ui-sidebar-documentpreview
 * and that code does, at module top level:
 *   if (typeof Iterator.prototype.join !== "function") Iterator.prototype.join = ...
 * On a browser without the `Iterator` global that line throws
 *   ReferenceError: Iterator is not defined
 * which aborts the whole loader entry, so the document preview never arrives.
 *
 * It is not enough to define a bare `Iterator`: pdf.js also calls `.join()` on
 * *native* iterators (e.g. `map.values().join(...)`), and in a browser without
 * `%Iterator.prototype%` those iterator prototypes do not inherit the helper.
 * So the helpers are installed on the built-in iterator prototypes as well.
 *
 * Every shim is feature-detected: on a current browser this file is a no-op.
 * It is a classic script (no modules, no top-level await) so it can run from a
 * plain <script> tag ahead of the app entry.
 *
 * Load order matters: this must execute before the first client module does.
 */
(function () {
  "use strict";

  var g = typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : this;

  /** Define `name` on `target` only when it is absent (non-enumerable, writable). */
  function define(target, name, value) {
    if (target == null || name in target) return false;
    try {
      Object.defineProperty(target, name, {
        value: value,
        writable: true,
        enumerable: false,
        configurable: true
      });
      return true;
    } catch (e) {
      try { target[name] = value; } catch (e2) { /* frozen built-in */ }
      return false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Iterator helpers (ECMA-262 2025)                                   *
   * ------------------------------------------------------------------ */

  function iterNext(iter) {
    var step = iter.next();
    return step && typeof step === "object" ? step : { value: step, done: true };
  }

  /** A lazy iterator object that also carries the helper methods. */
  function makeHelper(proto, next) {
    var out = Object.create(proto);
    out.next = next;
    define(out, Symbol.iterator, function () { return this; });
    return out;
  }

  function installIteratorHelpers(proto) {
    /* Never patch the prototypes that every object and array inherits from. */
    if (proto == null || proto === Object.prototype || proto === Array.prototype) return;

    define(proto, "map", function (mapper) {
      if (typeof mapper !== "function") throw new TypeError("mapper must be callable");
      var iter = this;
      return makeHelper(IteratorProto, function () {
        var step = iterNext(iter);
        return step.done ? step : { value: mapper(step.value), done: false };
      });
    });

    define(proto, "filter", function (predicate) {
      if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
      var iter = this;
      return makeHelper(IteratorProto, function () {
        for (;;) {
          var step = iterNext(iter);
          if (step.done) return step;
          if (predicate(step.value)) return { value: step.value, done: false };
        }
      });
    });

    define(proto, "take", function (limit) {
      limit = Number(limit);
      if (limit !== limit) limit = 0;
      limit = Math.floor(limit);
      var iter = this;
      return makeHelper(IteratorProto, function () {
        if (limit <= 0) return { value: undefined, done: true };
        limit -= 1;
        return iterNext(iter);
      });
    });

    define(proto, "drop", function (limit) {
      limit = Number(limit);
      if (limit !== limit) limit = 0;
      limit = Math.floor(limit);
      var iter = this;
      var dropped = false;
      return makeHelper(IteratorProto, function () {
        if (!dropped) {
          dropped = true;
          while (limit > 0) { if (iterNext(iter).done) return { value: undefined, done: true }; limit -= 1; }
        }
        return iterNext(iter);
      });
    });

    define(proto, "flatMap", function (mapper) {
      if (typeof mapper !== "function") throw new TypeError("mapper must be callable");
      var iter = this;
      var inner = null;
      return makeHelper(IteratorProto, function () {
        for (;;) {
          if (inner !== null) {
            var istep = iterNext(inner);
            if (!istep.done) return { value: istep.value, done: false };
            inner = null;
          }
          var step = iterNext(iter);
          if (step.done) return { value: undefined, done: true };
          var mapped = mapper(step.value);
          inner = mapped != null && typeof mapped[Symbol.iterator] === "function"
            ? mapped[Symbol.iterator]()
            : mapped;
        }
      });
    });

    define(proto, "reduce", function (reducer, initial) {
      if (typeof reducer !== "function") throw new TypeError("reducer must be callable");
      var acc = initial;
      var hasAcc = arguments.length > 1;
      for (;;) {
        var step = iterNext(this);
        if (step.done) {
          if (!hasAcc) throw new TypeError("Reduce of empty iterator with no initial value");
          return acc;
        }
        if (!hasAcc) { acc = step.value; hasAcc = true; }
        else acc = reducer(acc, step.value);
      }
    });

    define(proto, "toArray", function () {
      var out = [];
      for (;;) {
        var step = iterNext(this);
        if (step.done) return out;
        out.push(step.value);
      }
    });

    define(proto, "forEach", function (fn) {
      if (typeof fn !== "function") throw new TypeError("fn must be callable");
      var i = 0;
      for (;;) {
        var step = iterNext(this);
        if (step.done) return;
        fn(step.value, i++);
      }
    });

    define(proto, "some", function (predicate) {
      if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
      for (;;) {
        var step = iterNext(this);
        if (step.done) return false;
        if (predicate(step.value)) return true;
      }
    });

    define(proto, "every", function (predicate) {
      if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
      for (;;) {
        var step = iterNext(this);
        if (step.done) return true;
        if (!predicate(step.value)) return false;
      }
    });

    define(proto, "find", function (predicate) {
      if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
      for (;;) {
        var step = iterNext(this);
        if (step.done) return undefined;
        if (predicate(step.value)) return step.value;
      }
    });

    /* The specific method pdf.js needs, and the reason this whole file exists. */
    define(proto, "join", function (separator) {
      var out = "";
      var first = true;
      for (;;) {
        var step = iterNext(this);
        if (step.done) return out;
        var text = step.value === null || step.value === undefined ? "" : String(step.value);
        out += first ? text : String(separator === undefined ? "," : separator) + text;
        first = false;
      }
    });
  }

  /** Collect every built-in iterator prototype we can find, guarded per built-in. */
  function builtinIteratorPrototypes() {
    var out = [];
    function add(value) {
      if (value == null) return;
      try {
        var proto = Object.getPrototypeOf(value);
        /* Only real iterator prototypes carry `next`. This guard is load
           bearing: a probe whose value has Object.prototype as its prototype
           (an async generator lowered by an older build target does) would
           otherwise enroll Object.prototype, and then every plain object in
           the page inherits map/filter/join. Any `"filter" in plainObject`
           feature check then lies - which is exactly how property-information
           ends up calling .toLowerCase() on an inherited function. */
        if (proto == null || proto === Object.prototype || typeof proto.next !== "function") return;
        if (out.indexOf(proto) === -1) out.push(proto);
      } catch (e) { /* ignore */ }
    }
    try { add([][Symbol.iterator]()); } catch (e) {}
    try { add(new Map()[Symbol.iterator]()); } catch (e) {}
    try { add(new Set()[Symbol.iterator]()); } catch (e) {}
    try { add(""[Symbol.iterator]()); } catch (e) {}
    try { add(Uint8Array.prototype[Symbol.iterator].call(new Uint8Array(0))); } catch (e) {}
    try { add(/(?:)/[Symbol.matchAll]("")); } catch (e) {}
    try {
      var gen = (function* () {})();
      add(gen);
      add(Object.getPrototypeOf(gen));
    } catch (e) {}
    try {
      var asyncGen = (async function* () {})();
      add(asyncGen);
      add(Object.getPrototypeOf(asyncGen));
    } catch (e) {}
    return out;
  }

  var IteratorProto;
  if (typeof g.Iterator !== "function") {
    var IteratorCtor = function Iterator() {
      /* Direct `new Iterator()` throws, but `class X extends Iterator` must
         keep working: when a subclass calls super(), `this` already carries
         the subclass prototype rather than ours. */
      if (!(this instanceof IteratorCtor) ||
          Object.getPrototypeOf(this) === IteratorCtor.prototype) {
        throw new TypeError("Iterator is not directly constructable");
      }
    };
    IteratorProto = IteratorCtor.prototype;
    define(IteratorCtor, "from", function (value) {
      if (value === null || value === undefined) throw new TypeError("Iterator.from called on null or undefined");
      if (typeof value[Symbol.iterator] === "function") {
        var inner = value[Symbol.iterator]();
        if (inner === value) return value;
        return makeHelper(IteratorProto, function () { return iterNext(inner); });
      }
      if (typeof value.next === "function") {
        return makeHelper(IteratorProto, function () { return iterNext(value); });
      }
      throw new TypeError("Iterator.from requires an iterable or an iterator");
    });
    define(g, "Iterator", IteratorCtor);
  } else {
    IteratorProto = g.Iterator.prototype;
  }

  if (IteratorProto != null) {
    installIteratorHelpers(IteratorProto);
    var protos = builtinIteratorPrototypes();
    for (var i = 0; i < protos.length; i++) installIteratorHelpers(protos[i]);
  }

  /* ------------------------------------------------------------------ *
   * Promises                                                           *
   * ------------------------------------------------------------------ */

  define(Promise, "withResolvers", function () {
    var resolve, reject;
    var promise = new Promise(function (res, rej) { resolve = res; reject = rej; });
    return { promise: promise, resolve: resolve, reject: reject };
  });

  define(Promise, "try", function (callback) {
    var args = Array.prototype.slice.call(arguments, 1);
    var C = typeof this === "function" ? this : Promise;
    return new C(function (resolve, reject) {
      try { resolve(callback.apply(undefined, args)); }
      catch (error) { reject(error); }
    });
  });

  /* ------------------------------------------------------------------ *
   * Collections                                                        *
   * ------------------------------------------------------------------ */

  define(Map.prototype, "getOrInsert", function (key, value) {
    if (!this.has(key)) this.set(key, value);
    return this.get(key);
  });

  define(Map.prototype, "getOrInsertComputed", function (key, callback) {
    if (typeof callback !== "function") throw new TypeError("callback must be callable");
    if (!this.has(key)) this.set(key, callback(key));
    return this.get(key);
  });

  define(Set.prototype, "union", function (other) {
    var out = new Set(this);
    var iter = other[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) out.add(step.value);
    return out;
  });

  define(Set.prototype, "intersection", function (other) {
    var out = new Set();
    var iter = this[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (other.has(step.value)) out.add(step.value);
    }
    return out;
  });

  define(Set.prototype, "difference", function (other) {
    var out = new Set();
    var iter = this[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (!other.has(step.value)) out.add(step.value);
    }
    return out;
  });

  define(Set.prototype, "symmetricDifference", function (other) {
    var out = new Set(this);
    var iter = other[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (out.has(step.value)) out.delete(step.value);
      else out.add(step.value);
    }
    return out;
  });

  define(Set.prototype, "isSubsetOf", function (other) {
    var iter = this[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (!other.has(step.value)) return false;
    }
    return true;
  });

  define(Set.prototype, "isSupersetOf", function (other) {
    var iter = other[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (!this.has(step.value)) return false;
    }
    return true;
  });

  define(Set.prototype, "isDisjointFrom", function (other) {
    var iter = this[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      if (other.has(step.value)) return false;
    }
    return true;
  });

  /* ------------------------------------------------------------------ *
   * Array / String / Object                                            *
   * ------------------------------------------------------------------ */

  var at = function at(index) {
    var len = this.length >>> 0;
    var idx = Math.trunc(Number(index)) || 0;
    if (idx < 0) idx += len;
    return idx < 0 || idx >= len ? undefined : this[idx];
  };
  define(Array.prototype, "at", at);
  define(String.prototype, "at", at);
  try { define(Uint8Array.prototype, "at", at); } catch (e) {}

  define(Array.prototype, "findLast", function (predicate) {
    if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
    for (var i = this.length - 1; i >= 0; i--) {
      if (predicate(this[i], i, this)) return this[i];
    }
    return undefined;
  });

  define(Array.prototype, "findLastIndex", function (predicate) {
    if (typeof predicate !== "function") throw new TypeError("predicate must be callable");
    for (var i = this.length - 1; i >= 0; i--) {
      if (predicate(this[i], i, this)) return i;
    }
    return -1;
  });

  define(Array.prototype, "toSorted", function (compare) {
    return Array.prototype.slice.call(this).sort(compare);
  });

  define(Array.prototype, "toReversed", function () {
    return Array.prototype.slice.call(this).reverse();
  });

  define(Array, "fromAsync", function (items, mapFn) {
    var C = typeof this === "function" ? this : Array;
    return Promise.resolve().then(function () {
      return Promise.all(Array.from(items, mapFn === undefined ? undefined : function (value, index) {
        return mapFn(value, index);
      }));
    });
  });

  define(Object, "hasOwn", function (object, key) {
    return object !== null && object !== undefined &&
      Object.prototype.hasOwnProperty.call(object, key);
  });

  define(Object, "groupBy", function (items, keySelector) {
    var out = Object.create(null);
    var index = 0;
    var iter = items[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      var key = keySelector(step.value, index++);
      (out[key] || (out[key] = [])).push(step.value);
    }
    return out;
  });

  define(Map, "groupBy", function (items, keySelector) {
    var out = new Map();
    var index = 0;
    var iter = items[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) {
      var key = keySelector(step.value, index++);
      if (out.has(key)) out.get(key).push(step.value);
      else out.set(key, [step.value]);
    }
    return out;
  });

  define(String.prototype, "replaceAll", function (search, replacement) {
    if (search instanceof RegExp) {
      if (!search.global) throw new TypeError("replaceAll must be called with a global RegExp");
      return this.replace(search, replacement);
    }
    var text = String(this);
    if (typeof replacement === "function") {
      var escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return text.replace(new RegExp(escaped, "g"), replacement);
    }
    return text.split(String(search)).join(String(replacement));
  });

  /* ------------------------------------------------------------------ *
   * URLs, cloning, signals, misc numerics                              *
   * ------------------------------------------------------------------ */

  if (typeof URL === "function") {
    define(URL, "parse", function (input, base) {
      try { return base === undefined ? new URL(input) : new URL(input, base); }
      catch (e) { return null; }
    });

    /* URL.canParse (Chrome 120): like URL.parse but returns a boolean and
       never throws. The 0.2.x client calls it in the chat-node render path,
       so without it the whole conversation.chat.node slot crashes. */
    define(URL, "canParse", function (input, base) {
      try {
        if (base === undefined) new URL(input);
        else new URL(input, base);
        return true;
      } catch (e) {
        return false;
      }
    });
  }

  if (typeof DOMException !== "function") {
    define(g, "DOMException", function DOMException(message, name) {
      var error = new Error(message);
      error.name = name || "Error";
      return error;
    });
  }

  define(g, "structuredClone", function structuredClone(value, options) {
    var assign = options && options.transfer;
    if (assign !== undefined && assign !== null && assign.length !== 0) {
      throw new DOMException("structuredClone: transfer is not supported by this shim", "DataCloneError");
    }
    var seen = [];
    var copies = [];
    function clone(input) {
      if (input === null || typeof input !== "object") return input;
      var at2 = seen.indexOf(input);
      if (at2 !== -1) return copies[at2];

      var proto = Object.getPrototypeOf(input);
      var output;
      if (Array.isArray(input)) {
        output = [];
      } else if (input instanceof Date) {
        return new Date(input.getTime());
      } else if (input instanceof RegExp) {
        return new RegExp(input.source, input.flags);
      } else if (input instanceof Map) {
        output = new Map();
      } else if (input instanceof Set) {
        output = new Set();
      } else if (typeof ArrayBuffer === "function" && input instanceof ArrayBuffer) {
        output = input.slice(0);
      } else if (typeof ArrayBuffer === "function" && ArrayBuffer.isView(input)) {
        output = new input.constructor(input.length);
        for (var v = 0; v < input.length; v++) output[v] = input[v];
      } else if (proto === Object.prototype || proto === null) {
        output = {};
      } else {
        return input;
      }

      seen.push(input);
      copies.push(output);

      if (output instanceof Map) {
        input.forEach(function (mapValue, mapKey) { output.set(clone(mapKey), clone(mapValue)); });
      } else if (output instanceof Set) {
        input.forEach(function (setValue) { output.add(clone(setValue)); });
      } else if (!(typeof ArrayBuffer === "function" && ArrayBuffer.isView(input))) {
        for (var key in input) {
          if (Object.prototype.hasOwnProperty.call(input, key)) output[key] = clone(input[key]);
        }
      }
      return output;
    }
    return clone(value);
  });

  if (typeof AbortSignal === "function") {
    define(AbortSignal, "any", function (signals) {
      var controller = new AbortController();
      var list = [];
      var iter = signals[Symbol.iterator]();
      for (var step = iter.next(); !step.done; step = iter.next()) list.push(step.value);

      function abort(event) {
        var source = event.target;
        controller.abort(source && "reason" in source ? source.reason : undefined);
      }
      for (var i = 0; i < list.length; i++) {
        var signal = list[i];
        if (signal === null || signal === undefined || typeof signal.addEventListener !== "function") {
          throw new TypeError("AbortSignal.any requires an iterable of AbortSignals");
        }
      }
      // An already-aborted input wins immediately, as the spec requires.
      for (var j = 0; j < list.length; j++) {
        if (list[j].aborted) {
          controller.abort(list[j].reason);
          return controller.signal;
        }
      }
      for (var k = 0; k < list.length; k++) list[k].addEventListener("abort", abort, { once: true });
      return controller.signal;
    });

    define(AbortSignal, "timeout", function (milliseconds) {
      var controller = new AbortController();
      setTimeout(function () {
        controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
      }, Number(milliseconds));
      return controller.signal;
    });
  }

  define(Math, "sumPrecise", function (values) {
    var sum = 0;
    var iter = values[Symbol.iterator]();
    for (var step = iter.next(); !step.done; step = iter.next()) sum += Number(step.value);
    return sum;
  });

  if (typeof RegExp.escape !== "function") {
    define(RegExp, "escape", function (text) {
      return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    });
  }

  if (typeof Uint8Array === "function") {
    define(Uint8Array, "fromBase64", function (text) {
      var binary = atob(String(text));
      var out = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
      return out;
    });
    define(Uint8Array.prototype, "toBase64", function () {
      var binary = "";
      for (var i = 0; i < this.length; i++) binary += String.fromCharCode(this[i]);
      return btoa(binary);
    });
  }

  if (typeof Symbol === "function") {
    try { define(Symbol, "dispose", Symbol("Symbol.dispose")); } catch (e) {}
    try { define(Symbol, "asyncDispose", Symbol("Symbol.asyncDispose")); } catch (e) {}
  }
})();
