/**
 * @file lib/settings.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Defaults, validation, and load/save for the user's settings.
 *
 * Why a single stored object: one key keeps the read/write path tiny,
 * makes a size check straightforward (background data URLs can be
 * large), and gives us a version field if the shape ever changes.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Key used inside `storage.local`. Not shown to the user.
   * @const {string}
   */
  const STORAGE_KEY = "settings";

  /**
   * Schema version written with every save.
   * @const {number}
   */
  const SETTINGS_VERSION = 1;

  /**
   * Allowed `mode` values.
   * @const {string[]}
   */
  const MODES = ["dashboard", "goto-url"];

  /**
   * Allowed built-in search engine ids, plus `custom`.
   * @const {string[]}
   */
  const SEARCH_ENGINE_IDS = ["bing", "google", "duckduckgo", "custom"];

  /**
   * Allowed background sources.
   * @const {string[]}
   */
  const BACKGROUND_TYPES = ["none", "url", "file"];

  /**
   * Returns a fresh copy of the factory-default settings.
   *
   * Why a function, not a shared object: callers mutate the result
   * (adding tiles, changing the name). Returning a new object each
   * time keeps those edits from leaking into the next call.
   *
   * @returns {object} The default settings object.
   */
  function defaultSettings() {
    return {
      version: SETTINGS_VERSION,
      mode: "dashboard",
      gotoUrl: "",
      displayName: "",
      searchEngine: "duckduckgo",
      customSearchUrl: "",
      backgroundType: "none",
      backgroundUrl: "",
      backgroundDataUrl: "",
      tiles: []
    };
  }

  /**
   * Returns whether a value is a plain object (and not an array).
   *
   * @param {*} value - Any value.
   * @returns {boolean}
   */
  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  /**
   * Returns `value` if it is a string, otherwise `fallback`.
   *
   * @param {*} value - Any value.
   * @param {string} fallback - Used when `value` is not a string.
   * @returns {string}
   */
  function asString(value, fallback) {
    return typeof value === "string" ? value : fallback;
  }

  /**
   * Returns `value` if it is in `allowed`, otherwise `fallback`.
   *
   * @param {*} value - Any value.
   * @param {string[]} allowed - The legal set.
   * @param {string} fallback - Used when `value` is not allowed.
   * @returns {string}
   */
  function asEnum(value, allowed, fallback) {
    return allowed.indexOf(value) !== -1 ? value : fallback;
  }

  /**
   * Validates a user-supplied web address for tiles, "Go to URL",
   * search templates, and background image URLs.
   *
   * Why these rules: the extension has no `tabs` or host permissions,
   * and it must not turn a new tab into a `javascript:` or `data:`
   * trampoline. User names and passwords in the URL are rejected so
   * they are not stored in the clear in `storage.local`.
   *
   * @param {*} value - The raw string from the form or from storage.
   * @param {{allowEmpty?: boolean}} [options] - When `allowEmpty` is
   *   true, a blank string is accepted as `{ ok: true, url: "" }`.
   * @returns {{ok: boolean, url?: string, error?: string}}
   */
  function validateHttpUrl(value, options) {
    const allowEmpty = Boolean(options && options.allowEmpty);
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) {
      if (allowEmpty) {
        return { ok: true, url: "" };
      }
      return { ok: false, error: "Enter a web address." };
    }
    let parsed;
    try {
      parsed = new URL(raw);
    } catch (err) {
      return { ok: false, error: "That doesn't look like a valid web address." };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Only http and https addresses are allowed." };
    }
    if (parsed.username || parsed.password) {
      return {
        ok: false,
        error: "Addresses with usernames or passwords are not allowed."
      };
    }
    if (!parsed.hostname) {
      return { ok: false, error: "That address is missing a site name." };
    }
    return { ok: true, url: parsed.href };
  }

  /**
   * Normalizes one bookmark tile, or returns null when it is unusable.
   *
   * @param {*} raw - A stored or form tile.
   * @returns {{id: string, title: string, url: string}|null}
   */
  function normalizeTile(raw) {
    if (!isPlainObject(raw)) {
      return null;
    }
    const urlResult = validateHttpUrl(raw.url);
    if (!urlResult.ok) {
      return null;
    }
    const title = asString(raw.title, "").trim();
    const id = asString(raw.id, "").trim() || NewTab.newTileId();
    return {
      id: id,
      title: title || urlResult.url,
      url: urlResult.url
    };
  }

  /**
   * Fills missing fields, drops illegal values, and returns a new
   * settings object that is safe to render or to write back.
   *
   * Why we never throw here: a corrupt or partial store (for example
   * after a crashed write) should fall back to defaults rather than
   * break the new tab page.
   *
   * @param {*} raw - The stored value, or null/undefined.
   * @returns {object} A complete settings object.
   */
  function normalizeSettings(raw) {
    const defaults = defaultSettings();
    const src = isPlainObject(raw) ? raw : {};
    const tilesIn = Array.isArray(src.tiles) ? src.tiles : [];
    const tiles = [];
    for (let i = 0; i < tilesIn.length; i += 1) {
      const tile = normalizeTile(tilesIn[i]);
      if (tile) {
        tiles.push(tile);
      }
    }
    return {
      version: SETTINGS_VERSION,
      mode: asEnum(src.mode, MODES, defaults.mode),
      gotoUrl: asString(src.gotoUrl, defaults.gotoUrl),
      displayName: asString(src.displayName, defaults.displayName),
      searchEngine: asEnum(src.searchEngine, SEARCH_ENGINE_IDS, defaults.searchEngine),
      customSearchUrl: asString(src.customSearchUrl, defaults.customSearchUrl),
      backgroundType: asEnum(src.backgroundType, BACKGROUND_TYPES, defaults.backgroundType),
      backgroundUrl: asString(src.backgroundUrl, defaults.backgroundUrl),
      backgroundDataUrl: asString(src.backgroundDataUrl, defaults.backgroundDataUrl),
      tiles: tiles
    };
  }

  /**
   * Reads settings from `storage.local`, or returns defaults.
   *
   * @returns {Promise<object>} A normalized settings object.
   */
  function loadSettings() {
    return NewTab.storageGet(STORAGE_KEY).then(function (map) {
      const raw = map && map[STORAGE_KEY];
      return normalizeSettings(raw);
    });
  }

  /**
   * Returns a rough UTF-8 byte count for a JSON value.
   *
   * Why: `storage.local` is capped (typically 10 MiB). A large
   * background data URL is the only field that can approach that cap,
   * so we estimate before writing and surface a clear error.
   *
   * @param {*} value - Any JSON-serializable value.
   * @returns {number} Byte length of `JSON.stringify(value)` as UTF-8.
   */
  function jsonByteLength(value) {
    const text = JSON.stringify(value);
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(text).length;
    }
    // Fallback that matches UTF-8 length for the BMP characters a
    // data URL actually contains (ASCII).
    return unescape(encodeURIComponent(text)).length;
  }

  /**
   * Typical `storage.local` quota, in bytes, used when the API does
   * not expose `QUOTA_BYTES`. 10 MiB is the Chromium and Firefox
   * default without the `unlimitedStorage` permission, which we do
   * not request.
   * @const {number}
   */
  const FALLBACK_QUOTA_BYTES = 10 * 1024 * 1024;

  /**
   * Leaves a little headroom under the quota for the key name and
   * other extension state.
   * @const {number}
   */
  const QUOTA_SAFETY_MARGIN = 64 * 1024;

  /**
   * Writes a normalized copy of `settings` to `storage.local`.
   *
   * @param {object} settings - A settings object, possibly partial.
   * @returns {Promise<object>} The normalized object that was written.
   */
  function saveSettings(settings) {
    const normalized = normalizeSettings(settings);
    const payload = {};
    payload[STORAGE_KEY] = normalized;
    const bytes = jsonByteLength(payload);
    let quota = FALLBACK_QUOTA_BYTES;
    try {
      const api = NewTab.getBrowserApi();
      if (api.storage && api.storage.local && api.storage.local.QUOTA_BYTES) {
        quota = api.storage.local.QUOTA_BYTES;
      }
    } catch (err) {
      // getBrowserApi throws only when this file is loaded outside an
      // extension page; unit tests hit that path and should still save
      // through a stub, so we keep the fallback quota.
    }
    if (bytes > quota - QUOTA_SAFETY_MARGIN) {
      return Promise.reject(
        new Error(
          "Those settings are too large for the browser's extension storage. " +
            "Try a smaller background image (under 2 MB is safest)."
        )
      );
    }
    return NewTab.storageSet(payload).then(function () {
      return normalized;
    });
  }

  NewTab.STORAGE_KEY = STORAGE_KEY;
  NewTab.SETTINGS_VERSION = SETTINGS_VERSION;
  NewTab.MODES = MODES;
  NewTab.SEARCH_ENGINE_IDS = SEARCH_ENGINE_IDS;
  NewTab.BACKGROUND_TYPES = BACKGROUND_TYPES;
  NewTab.defaultSettings = defaultSettings;
  NewTab.validateHttpUrl = validateHttpUrl;
  NewTab.normalizeTile = normalizeTile;
  NewTab.normalizeSettings = normalizeSettings;
  NewTab.loadSettings = loadSettings;
  NewTab.saveSettings = saveSettings;
  NewTab.jsonByteLength = jsonByteLength;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
