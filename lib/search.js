/**
 * @file lib/search.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Built-in search engines and the custom-URL template.
 *
 * Why a template with `%s`: it is the de-facto pattern for browser
 * custom search engines, so a URL the user already has from Firefox
 * or Chrome will paste in correctly. The query is always
 * `encodeURIComponent`'d; we never splice raw input into the URL.
 *
 * There are two submit modes, chosen at runtime:
 *   - "template": navigate to a Bing, Google, DuckDuckGo, or custom
 *     URL. This is the Firefox and Edge path (storage permission only).
 *   - "browser-default": call chrome.search.query with the user's
 *     default engine and disposition CURRENT_TAB. This is the Chrome
 *     Web Store path, which also declares the `search` permission.
 *
 * Why feature-detect instead of hard-coding a browser name: the same
 * source folder is loaded unpacked in all three browsers. Edge is
 * Chromium and may expose chrome.search even without the permission,
 * so the mode also requires `search` to be in the extension manifest.
 * Submitting a template search is a normal top-level navigation, not
 * a `fetch` from the extension.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Built-in engines. `custom` has no template; the user's URL is used.
   *
   * @const {object}
   */
  const SEARCH_ENGINES = {
    bing: {
      id: "bing",
      label: "Bing",
      url: "https://www.bing.com/search?q=%s"
    },
    google: {
      id: "google",
      label: "Google",
      url: "https://www.google.com/search?q=%s"
    },
    duckduckgo: {
      id: "duckduckgo",
      label: "DuckDuckGo",
      url: "https://duckduckgo.com/?q=%s"
    },
    custom: {
      id: "custom",
      label: "Custom",
      url: null
    }
  };

  /**
   * Returns the built-in engine list in display order.
   *
   * @returns {object[]} Engine descriptors.
   */
  function listSearchEngines() {
    return [
      SEARCH_ENGINES.bing,
      SEARCH_ENGINES.google,
      SEARCH_ENGINES.duckduckgo,
      SEARCH_ENGINES.custom
    ];
  }

  /**
   * Validates a custom search template.
   *
   * @param {*} value - The raw template string.
   * @param {{allowEmpty?: boolean}} [options] - When `allowEmpty` is
   *   true, a blank string is accepted (useful while the user is
   *   still typing, or when the engine is not `custom`).
   * @returns {{ok: boolean, url?: string, error?: string}}
   */
  function validateSearchTemplate(value, options) {
    const allowEmpty = Boolean(options && options.allowEmpty);
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) {
      if (allowEmpty) {
        return { ok: true, url: "" };
      }
      return { ok: false, error: "Enter a search URL that includes %s where the query should go." };
    }
    if (raw.indexOf("%s") === -1) {
      return {
        ok: false,
        error: "The custom search URL must include %s where the query should go."
      };
    }
    const withoutPlaceholder = raw.replace(/%s/g, "query");
    const urlResult = NewTab.validateHttpUrl(withoutPlaceholder);
    if (!urlResult.ok) {
      return urlResult;
    }
    return { ok: true, url: raw };
  }

  /**
   * Picks the template string for the current settings.
   *
   * @param {object} settings - A normalized settings object.
   * @returns {{ok: boolean, template?: string, error?: string}}
   */
  function searchTemplate(settings) {
    const engineId = settings && settings.searchEngine;
    const engine = SEARCH_ENGINES[engineId] || SEARCH_ENGINES.duckduckgo;
    if (engine.id !== "custom") {
      return { ok: true, template: engine.url, label: engine.label };
    }
    const checked = validateSearchTemplate(settings.customSearchUrl);
    if (!checked.ok) {
      return checked;
    }
    return { ok: true, template: checked.url, label: engine.label };
  }

  /**
   * Builds a search URL for a query string.
   *
   * @param {object} settings - A normalized settings object.
   * @param {string} query - The user's search text.
   * @returns {{ok: boolean, url?: string, error?: string}}
   */
  function buildSearchUrl(settings, query) {
    const trimmed = typeof query === "string" ? query.trim() : "";
    if (!trimmed) {
      return { ok: false, error: "Type something to search for." };
    }
    const template = searchTemplate(settings);
    if (!template.ok) {
      return template;
    }
    const encoded = encodeURIComponent(trimmed);
    // Replace every `%s` so a user who wrote the placeholder twice
    // (some older search URLs do) still gets a usable address.
    const url = template.template.split("%s").join(encoded);
    return { ok: true, url: url };
  }


  /**
   * Returns the permission list from an extension manifest, or [].
   *
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {string[]}
   */
  function manifestPermissions(api) {
    try {
      if (!api || !api.runtime || typeof api.runtime.getManifest !== "function") {
        return [];
      }
      const manifest = api.runtime.getManifest();
      if (!manifest || !Array.isArray(manifest.permissions)) {
        return [];
      }
      return manifest.permissions.slice();
    } catch (err) {
      return [];
    }
  }

  /**
   * Returns whether the host exposes `search.query`.
   *
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {boolean}
   */
  function hasBrowserSearchApi(api) {
    return Boolean(api && api.search && typeof api.search.query === "function");
  }

  /**
   * Returns whether this install should use the browser's default
   * search engine (the Chrome Web Store policy-compliant path).
   *
   * Both checks are required. The API alone is not enough, because
   * Edge may expose `chrome.search` while the Edge package still
   * declares only `storage` and must keep the engine picker.
   *
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {boolean}
   */
  function usesBrowserDefaultSearch(api) {
    return hasBrowserSearchApi(api) && manifestPermissions(api).indexOf("search") !== -1;
  }

  /**
   * Picks the search submit mode for this install.
   *
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {"browser-default"|"template"}
   */
  function searchModeForApi(api) {
    return usesBrowserDefaultSearch(api) ? "browser-default" : "template";
  }

  /**
   * Builds the argument object for `chrome.search.query`.
   *
   * Why a pure helper: unit tests can assert the required `text` and
   * `disposition: "CURRENT_TAB"` shape without opening a browser.
   *
   * @param {string} query - The user's search text.
   * @returns {{ok: boolean, mode?: string, request?: {text: string, disposition: string}, error?: string}}
   */
  function browserSearchRequest(query) {
    const trimmed = typeof query === "string" ? query.trim() : "";
    if (!trimmed) {
      return { ok: false, error: "Type something to search for." };
    }
    return {
      ok: true,
      mode: "browser-default",
      request: {
        text: trimmed,
        disposition: "CURRENT_TAB"
      }
    };
  }

  /**
   * Decides how a dashboard search should be submitted.
   *
   * @param {object} settings - A normalized settings object.
   * @param {string} query - The user's search text.
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {{ok: boolean, mode?: string, request?: object, url?: string, error?: string}}
   */
  function planSearch(settings, query, api) {
    if (searchModeForApi(api) === "browser-default") {
      return browserSearchRequest(query);
    }
    const built = buildSearchUrl(settings, query);
    if (!built.ok) {
      return built;
    }
    return { ok: true, mode: "template", url: built.url };
  }

  /**
   * Submits a search according to {@link planSearch}.
   *
   * In `browser-default` mode this calls `api.search.query` and
   * relies on Chrome to navigate the current tab. In `template`
   * mode it only returns the URL; the page assigns `location`.
   *
   * @param {object} settings - A normalized settings object.
   * @param {string} query - The user's search text.
   * @param {object|null} api - A `browser`/`chrome` API root, or a test stub.
   * @returns {Promise<object>} The plan, or a failed `{ ok: false }`.
   */
  function performSearch(settings, query, api) {
    const plan = planSearch(settings, query, api);
    if (!plan.ok || plan.mode !== "browser-default") {
      return Promise.resolve(plan);
    }
    try {
      const returned = api.search.query(plan.request);
      if (returned && typeof returned.then === "function") {
        return returned.then(function () {
          return plan;
        }).catch(function (err) {
          return { ok: false, error: (err && err.message) || "Search failed." };
        });
      }
      return Promise.resolve(plan);
    } catch (err) {
      return Promise.resolve({
        ok: false,
        error: (err && err.message) || "Search failed."
      });
    }
  }

  /**
   * Placeholder text for the dashboard search box.
   *
   * @param {object} settings - A normalized settings object.
   * @returns {string}
   */
  function searchPlaceholder(settings, api) {
    if (searchModeForApi(api) === "browser-default") {
      return "Search the web";
    }
    const engineId = settings && settings.searchEngine;
    const engine = SEARCH_ENGINES[engineId] || SEARCH_ENGINES.duckduckgo;
    if (engine.id === "custom") {
      return "Search";
    }
    return "Search " + engine.label;
  }

  NewTab.SEARCH_ENGINES = SEARCH_ENGINES;
  NewTab.listSearchEngines = listSearchEngines;
  NewTab.validateSearchTemplate = validateSearchTemplate;
  NewTab.searchTemplate = searchTemplate;
  NewTab.buildSearchUrl = buildSearchUrl;
  NewTab.searchPlaceholder = searchPlaceholder;
  NewTab.manifestPermissions = manifestPermissions;
  NewTab.hasBrowserSearchApi = hasBrowserSearchApi;
  NewTab.usesBrowserDefaultSearch = usesBrowserDefaultSearch;
  NewTab.searchModeForApi = searchModeForApi;
  NewTab.browserSearchRequest = browserSearchRequest;
  NewTab.planSearch = planSearch;
  NewTab.performSearch = performSearch;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
