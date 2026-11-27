#!/usr/bin/env node
/**
 * @file scripts/test_pure.mjs
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Loads the extension's lib files in Node (they attach to
 * globalThis.NewTab) and checks the pure helpers. This is not a
 * browser test; it exists so pack-time logic has evidence beyond
 * "the files were written".
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = {
  console,
  URL,
  URLSearchParams,
  TextEncoder,
  TextDecoder,
  crypto,
  Math,
  Date,
  Array,
  Object,
  String,
  Number,
  Boolean,
  JSON,
  Error,
  Promise,
  globalThis: null
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.createContext(sandbox);

for (const relative of [
  "lib/browser.js",
  "lib/settings.js",
  "lib/time.js",
  "lib/search.js",
  "lib/tiles.js",
  "lib/images.js"
]) {
  const code = readFileSync(join(root, relative), "utf8");
  vm.runInContext(code, sandbox, { filename: relative });
}

const NewTab = sandbox.NewTab;
let failed = 0;
let passed = 0;

function assert(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log("PASS  " + name);
  } else {
    failed += 1;
    console.log("FAIL  " + name + (detail ? " — " + detail : ""));
  }
}

// Time / greeting
assert("morning greeting", NewTab.greetingForHour(7) === "Good morning");
assert("afternoon greeting", NewTab.greetingForHour(12) === "Good afternoon");
assert("evening greeting", NewTab.greetingForHour(17) === "Good evening");
assert("night greeting late", NewTab.greetingForHour(22) === "Good night");
assert("night greeting early", NewTab.greetingForHour(4) === "Good night");
assert(
  "greeting with name",
  NewTab.greetingPhrase(8, "  Michael  ") === "Good morning, Michael"
);
assert("greeting without name", NewTab.greetingPhrase(8, "  ") === "Good morning");
assert(
  "clock format is non-empty",
  typeof NewTab.formatClock(new Date("2026-01-01T15:04:05")) === "string" &&
    NewTab.formatClock(new Date("2026-01-01T15:04:05")).length > 0
);

// URL validation
assert("accepts https", NewTab.validateHttpUrl("https://example.com/x").ok === true);
assert("accepts http", NewTab.validateHttpUrl("http://example.com").ok === true);
assert("rejects javascript", NewTab.validateHttpUrl("javascript:alert(1)").ok === false);
assert("rejects data", NewTab.validateHttpUrl("data:text/html,hi").ok === false);
assert("rejects file", NewTab.validateHttpUrl("file:///etc/passwd").ok === false);
assert("rejects credentials", NewTab.validateHttpUrl("https://user:pass@example.com").ok === false);
assert("rejects empty", NewTab.validateHttpUrl("").ok === false);
assert("allowEmpty", NewTab.validateHttpUrl("", { allowEmpty: true }).ok === true);

// Search
const ddg = NewTab.buildSearchUrl({ searchEngine: "duckduckgo" }, "hello world");
assert(
  "duckduckgo url",
  ddg.ok && ddg.url === "https://duckduckgo.com/?q=hello%20world"
);
const google = NewTab.buildSearchUrl({ searchEngine: "google" }, "a&b");
assert(
  "google encodes query",
  google.ok && google.url === "https://www.google.com/search?q=a%26b"
);
const bing = NewTab.buildSearchUrl({ searchEngine: "bing" }, "edge");
assert(
  "bing url",
  bing.ok && bing.url === "https://www.bing.com/search?q=edge"
);
assert(
  "custom requires %s",
  NewTab.validateSearchTemplate("https://example.com/search?q=x").ok === false
);
assert(
  "custom with %s",
  NewTab.validateSearchTemplate("https://example.com/search?q=%s").ok === true
);
const custom = NewTab.buildSearchUrl(
  { searchEngine: "custom", customSearchUrl: "https://example.com/s?q=%s" },
  "hi there"
);
assert(
  "custom search url",
  custom.ok && custom.url === "https://example.com/s?q=hi%20there"
);
assert(
  "placeholder for ddg",
  NewTab.searchPlaceholder({ searchEngine: "duckduckgo" }) === "Search DuckDuckGo"
);

function stubApi(permissions, hasQuery) {
  const api = {
    runtime: {
      getManifest: function () {
        return { permissions: permissions };
      }
    }
  };
  if (hasQuery) {
    api.search = {
      query: function () {
        return Promise.resolve();
      }
    };
  }
  return api;
}

const chromeApi = stubApi(["storage", "search"], true);
const edgeWithApiNoPerm = stubApi(["storage"], true);
const firefoxApi = stubApi(["storage"], false);

assert("chrome has search api", NewTab.hasBrowserSearchApi(chromeApi) === true);
assert("firefox has no search api", NewTab.hasBrowserSearchApi(firefoxApi) === false);
assert(
  "chrome uses browser-default mode",
  NewTab.searchModeForApi(chromeApi) === "browser-default"
);
assert(
  "edge with api but no search permission stays template",
  NewTab.searchModeForApi(edgeWithApiNoPerm) === "template"
);
assert(
  "firefox uses template mode",
  NewTab.searchModeForApi(firefoxApi) === "template"
);
assert(
  "missing api uses template mode",
  NewTab.searchModeForApi(null) === "template"
);

const browserReq = NewTab.browserSearchRequest("  hello world  ");
assert(
  "browser search request shape",
  browserReq.ok === true &&
    browserReq.mode === "browser-default" &&
    browserReq.request.text === "hello world" &&
    browserReq.request.disposition === "CURRENT_TAB"
);
assert(
  "browser search request rejects empty",
  NewTab.browserSearchRequest("   ").ok === false
);

const chromePlan = NewTab.planSearch({ searchEngine: "duckduckgo" }, "cats", chromeApi);
assert(
  "chrome plan uses browser-default, not a DDG url",
  chromePlan.ok === true &&
    chromePlan.mode === "browser-default" &&
    chromePlan.request.text === "cats" &&
    chromePlan.request.disposition === "CURRENT_TAB" &&
    !chromePlan.url
);
const firefoxPlan = NewTab.planSearch({ searchEngine: "duckduckgo" }, "cats", firefoxApi);
assert(
  "firefox plan stays a template URL",
  firefoxPlan.ok === true &&
    firefoxPlan.mode === "template" &&
    firefoxPlan.url === "https://duckduckgo.com/?q=cats"
);
assert(
  "placeholder for chrome default engine",
  NewTab.searchPlaceholder({ searchEngine: "duckduckgo" }, chromeApi) === "Search the web"
);
assert(
  "placeholder for firefox still names the engine",
  NewTab.searchPlaceholder({ searchEngine: "duckduckgo" }, firefoxApi) === "Search DuckDuckGo"
);

// Tiles
assert("letter from title", NewTab.tileLetter(" wiki ") === "W");
assert("letter empty", NewTab.tileLetter("  ") === "?");
assert("hue is stable", NewTab.tileHue("Wiki") === NewTab.tileHue("Wiki"));
assert("hue in range", NewTab.tileHue("Wiki") >= 0 && NewTab.tileHue("Wiki") <= 359);

const a = { id: "a", title: "A", url: "https://a.example" };
const b = { id: "b", title: "B", url: "https://b.example" };
const c = { id: "c", title: "C", url: "https://c.example" };
const moved = NewTab.moveTile([a, b, c], "c", -1);
assert("move up", moved.map((t) => t.id).join(",") === "a,c,b");
assert("move does not mutate", NewTab.moveTile([a, b], "a", -1) !== [a, b]);
assert(
  "move off the end is a no-op of order",
  NewTab.moveTile([a, b], "a", -1).map((t) => t.id).join(",") === "a,b"
);
assert(
  "remove tile",
  NewTab.removeTile([a, b, c], "b").map((t) => t.id).join(",") === "a,c"
);

// Settings normalize
const normalized = NewTab.normalizeSettings({
  mode: "nope",
  tiles: [
    { title: "Example", url: "https://example.com" },
    { title: "Bad", url: "javascript:hi" },
    "not an object"
  ]
});
assert("bad mode falls back", normalized.mode === "dashboard");
assert("javascript tile dropped", normalized.tiles.length === 1);
assert("good tile kept", normalized.tiles[0].url === "https://example.com/");
assert("version pinned", normalized.version === 1);

// Images
assert(
  "css escapes quotes",
  NewTab.cssBackgroundImage('https://example.com/a"b') ===
    'url("https://example.com/a\\"b")'
);
assert(
  "background from url settings",
  NewTab.backgroundSource({
    backgroundType: "url",
    backgroundUrl: "https://example.com/bg.jpg",
    backgroundDataUrl: ""
  }) === "https://example.com/bg.jpg"
);
assert(
  "background from file settings",
  NewTab.backgroundSource({
    backgroundType: "file",
    backgroundUrl: "https://example.com/bg.jpg",
    backgroundDataUrl: "data:image/png;base64,abc"
  }) === "data:image/png;base64,abc"
);
assert(
  "rejects javascript background url",
  NewTab.backgroundSource({
    backgroundType: "url",
    backgroundUrl: "javascript:alert(1)",
    backgroundDataUrl: ""
  }) === ""
);
assert(
  "checkBackgroundFile empty",
  NewTab.checkBackgroundFile(null).ok === false
);
assert(
  "checkBackgroundFile type",
  NewTab.checkBackgroundFile({ type: "image/svg+xml", size: 10 }).ok === false
);
assert(
  "checkBackgroundFile too big",
  NewTab.checkBackgroundFile({
    type: "image/png",
    size: NewTab.MAX_BACKGROUND_FILE_BYTES + 1
  }).ok === false
);
assert(
  "checkBackgroundFile ok with warning",
  NewTab.checkBackgroundFile({
    type: "image/jpeg",
    size: NewTab.WARN_BACKGROUND_FILE_BYTES + 10
  }).ok === true &&
    Boolean(
      NewTab.checkBackgroundFile({
        type: "image/jpeg",
        size: NewTab.WARN_BACKGROUND_FILE_BYTES + 10
      }).warning
    )
);

// newTileId is unique enough for this test
assert("newTileId returns a string", typeof NewTab.newTileId() === "string");

console.log("");
console.log(passed + " passed, " + failed + " failed");
process.exit(failed === 0 ? 0 : 1);
