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
 * Submitting a search is a normal top-level navigation, not a
 * `fetch` from the extension. That keeps the "no network calls of
 * our own" rule: we do not talk to any search API ourselves.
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
   * Placeholder text for the dashboard search box.
   *
   * @param {object} settings - A normalized settings object.
   * @returns {string}
   */
  function searchPlaceholder(settings) {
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

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
