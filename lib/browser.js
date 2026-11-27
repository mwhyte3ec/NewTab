/**
 * @file lib/browser.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Tiny shim over the browser and Chrome extension APIs, plus a
 * Promise wrapper for `storage.local`.
 *
 * Why this file exists: Firefox exposes `browser.*` (Promise-based).
 * Edge and Chrome expose `chrome.*` (callbacks historically, Promises
 * in current MV3). A few pure helpers here let the rest of the
 * extension stay unaware of which name the host used.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Returns the host extension API object.
   *
   * @returns {object} The `browser` or `chrome` API root.
   * @throws {Error} If neither API is present — which would mean this
   *   script was opened as a plain file instead of as an extension page.
   */
  function getBrowserApi() {
    if (typeof global.browser !== "undefined" && global.browser.storage) {
      return global.browser;
    }
    if (typeof global.chrome !== "undefined" && global.chrome.storage) {
      return global.chrome;
    }
    throw new Error(
      "No extension storage API is available. Load this page as an unpacked extension, not as a file."
    );
  }

  /**
   * True when the last Chrome-style API call recorded an error.
   *
   * @param {object} api - The object returned by {@link getBrowserApi}.
   * @returns {Error|null} A real Error, or null when the call succeeded.
   */
  function lastRuntimeError(api) {
    const err = api.runtime && api.runtime.lastError;
    if (!err) {
      return null;
    }
    return new Error(err.message || String(err));
  }

  /**
   * Adapts a Chrome-callback or Firefox-Promise storage call to a Promise.
   *
   * Why: we do not want every settings call to branch on the host. If
   * the API already returned a thenable, we use it; otherwise we wrap
   * the callback form and surface `runtime.lastError`.
   *
   * @param {object} resultOrThenable - The immediate return value of a
   *   `storage.local` method.
   * @param {object} api - The object returned by {@link getBrowserApi}.
   * @returns {Promise<*>} Resolves with the callback argument or the
   *   thenable's value.
   */
  function asPromise(resultOrThenable, api) {
    if (resultOrThenable && typeof resultOrThenable.then === "function") {
      return resultOrThenable;
    }
    // When chrome.storage is invoked without a callback and the build
    // does not return a Promise, the caller of get/set is expected to
    // have passed a callback instead. That path is handled in
    // storageGet / storageSet themselves.
    const err = lastRuntimeError(api);
    if (err) {
      return Promise.reject(err);
    }
    return Promise.resolve(resultOrThenable);
  }

  /**
   * Reads keys from `storage.local`.
   *
   * @param {string|string[]|object|null} keys - A key, a list of keys,
   *   a defaults object, or null for the whole store.
   * @returns {Promise<object>} A map of stored values.
   */
  function storageGet(keys) {
    const api = getBrowserApi();
    const area = api.storage.local;
    // Prefer the Promise form (Firefox, current Chromium MV3). Passing
    // an explicit callback of `undefined` can confuse some builds, so
    // we only use the callback form when no thenable was returned.
    try {
      const returned = area.get(keys);
      if (returned && typeof returned.then === "function") {
        return returned;
      }
    } catch (err) {
      // Older callback-only builds may throw without a callback.
    }
    return new Promise((resolve, reject) => {
      area.get(keys, (data) => {
        const err = lastRuntimeError(api);
        if (err) {
          reject(err);
          return;
        }
        resolve(data);
      });
    });
  }

  /**
   * Writes a map of values into `storage.local`.
   *
   * @param {object} values - Key/value pairs to persist.
   * @returns {Promise<void>} Resolves when the write has been committed.
   */
  function storageSet(values) {
    const api = getBrowserApi();
    const area = api.storage.local;
    try {
      const returned = area.set(values);
      if (returned && typeof returned.then === "function") {
        return returned;
      }
    } catch (err) {
      // Older callback-only builds may throw without a callback.
    }
    return new Promise((resolve, reject) => {
      area.set(values, () => {
        const err = lastRuntimeError(api);
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  }

  /**
   * Opens the options page in a tab, falling back to a same-extension
   * navigation when `openOptionsPage` is missing.
   *
   * Why: the toolbar popup should close itself after handing off, and
   * the new-tab page should jump to settings without a `tabs` permission.
   *
   * @returns {Promise<void>}
   */
  function openOptionsPage() {
    const api = getBrowserApi();
    if (api.runtime && typeof api.runtime.openOptionsPage === "function") {
      const returned = api.runtime.openOptionsPage();
      return asPromise(returned, api).then(function () { return undefined; });
    }
    if (typeof global.location !== "undefined") {
      global.location.href = "options.html";
    }
    return Promise.resolve();
  }

  /**
   * Subscribes to `storage.local` changes.
   *
   * @param {function(object, string): void} listener - Receives the
   *   change map and the area name ("local", "sync", …).
   * @returns {function(): void} A function that removes the listener.
   */
  function onStorageChanged(listener) {
    const api = getBrowserApi();
    const event = api.storage && api.storage.onChanged;
    if (!event || typeof event.addListener !== "function") {
      return function () {};
    }
    event.addListener(listener);
    return function () {
      if (typeof event.removeListener === "function") {
        event.removeListener(listener);
      }
    };
  }

  NewTab.getBrowserApi = getBrowserApi;
  NewTab.storageGet = storageGet;
  NewTab.storageSet = storageSet;
  NewTab.openOptionsPage = openOptionsPage;
  NewTab.onStorageChanged = onStorageChanged;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
