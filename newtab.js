/**
 * @file newtab.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Entry point for the replacement new-tab page.
 *
 * Two modes share this document:
 *   - "goto-url" replaces the tab with the address the user saved.
 *   - "dashboard" paints the clock, greeting, search box, and tiles.
 *
 * Why a same-document redirect (location.replace) instead of the
 * `tabs` API: that would need an extra permission we do not request.
 * `replace` also keeps the failed-address case from piling up in
 * history if the user retries.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab;

  /** @type {object|null} The last settings used to render the dashboard. */
  let currentSettings = null;

  /** @type {number|null} Interval id for the running clock. */
  let clockTimer = null;

  /**
   * Shows or hides an element using the `hidden` attribute.
   *
   * @param {string} id - The element's id.
   * @param {boolean} isVisible - True to show the element.
   * @returns {HTMLElement|null} The element, if it exists.
   */
  function setVisible(id, isVisible) {
    const el = document.getElementById(id);
    if (!el) {
      return null;
    }
    el.hidden = !isVisible;
    return el;
  }

  /**
   * Paints the clock and greeting from a given instant.
   *
   * @param {Date} now - The instant to show.
   * @param {object} settings - The current settings.
   * @returns {void}
   */
  function renderClock(now, settings) {
    const clock = document.getElementById("clock");
    const date = document.getElementById("date");
    const greeting = document.getElementById("greeting");
    if (clock) {
      clock.textContent = NewTab.formatClock(now);
    }
    if (date) {
      date.textContent = NewTab.formatDate(now);
    }
    if (greeting) {
      greeting.textContent = NewTab.greetingPhrase(now.getHours(), settings.displayName);
    }
  }

  /**
   * Starts (or restarts) the one-second clock tick.
   *
   * @param {object} settings - The current settings.
   * @returns {void}
   */
  function startClock(settings) {
    if (clockTimer !== null) {
      global.clearInterval(clockTimer);
      clockTimer = null;
    }
    function tick() {
      renderClock(new Date(), settings);
    }
    tick();
    clockTimer = global.setInterval(tick, 1000);
  }

  /**
   * Applies the background image and the dimming scrim.
   *
   * The image is applied as CSS, not loaded with `fetch`. A URL
   * background is therefore requested by the browser as part of
   * rendering a page the user configured, not as an API call the
   * extension makes on its own. Local files are already data URLs
   * in storage, so they need no network at all.
   *
   * @param {object} settings - The current settings.
   * @returns {void}
   */
  function applyBackground(settings) {
    const backdrop = document.getElementById("backdrop");
    const scrim = document.getElementById("scrim");
    const source = NewTab.backgroundSource(settings);
    if (!backdrop || !scrim) {
      return;
    }
    if (!source) {
      backdrop.style.backgroundImage = "";
      backdrop.hidden = true;
      scrim.hidden = true;
      return;
    }
    backdrop.style.backgroundImage = NewTab.cssBackgroundImage(source);
    backdrop.hidden = false;
    scrim.hidden = false;
  }

  /**
   * Rebuilds the bookmark tile list. Each tile is a plain link; the
   * badge is a letter, never a remote favicon.
   *
   * @param {object} settings - The current settings.
   * @returns {void}
   */
  function renderTiles(settings) {
    const list = document.getElementById("tiles");
    const empty = document.getElementById("tiles-empty");
    if (!list || !empty) {
      return;
    }
    list.textContent = "";
    const tiles = settings.tiles || [];
    empty.hidden = tiles.length > 0;
    for (let i = 0; i < tiles.length; i += 1) {
      const tile = tiles[i];
      const item = document.createElement("li");
      item.className = "tile";

      const link = document.createElement("a");
      link.href = tile.url;
      link.rel = "noopener noreferrer";
      link.title = tile.title;

      const mark = document.createElement("span");
      mark.className = "tile-mark";
      mark.textContent = NewTab.tileLetter(tile.title);
      mark.style.background = NewTab.tileBackground(tile.title);

      const caption = document.createElement("span");
      caption.className = "tile-title";
      caption.textContent = tile.title;

      link.appendChild(mark);
      link.appendChild(caption);
      item.appendChild(link);
      list.appendChild(item);
    }
  }

  /**
   * Connects dashboard controls that should not be re-bound every
   * time settings change (search submit, settings button).
   *
   * @returns {void}
   */
  function bindDashboardOnce() {
    const form = document.getElementById("search-form");
    const input = document.getElementById("search-input");
    const settingsButton = document.getElementById("open-settings");

    if (form && input && !form.getAttribute("data-bound")) {
      form.setAttribute("data-bound", "1");
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (!currentSettings) {
          return;
        }
        let api = null;
        try {
          api = NewTab.getBrowserApi();
        } catch (err) {
          api = null;
        }
        NewTab.performSearch(currentSettings, input.value, api).then(function (result) {
          if (!result.ok) {
            input.setCustomValidity(result.error || "Can't search with the current settings.");
            input.reportValidity();
            return;
          }
          input.setCustomValidity("");
          if (result.mode === "template" && result.url) {
            // User-initiated navigation, not an extension-initiated fetch.
            global.location.assign(result.url);
          }
          // browser-default: chrome.search.query already handles the tab.
        });
      });
    }

    if (settingsButton && !settingsButton.getAttribute("data-bound")) {
      settingsButton.setAttribute("data-bound", "1");
      settingsButton.addEventListener("click", function () {
        NewTab.openOptionsPage();
      });
    }
  }

  /**
   * Shows the dashboard for the given settings.
   *
   * @param {object} settings - The current settings.
   * @returns {void}
   */
  function showDashboard(settings) {
    currentSettings = settings;
    setVisible("goto-error", false);
    setVisible("dashboard", true);
    bindDashboardOnce();
    applyBackground(settings);
    startClock(settings);
    renderTiles(settings);
    const input = document.getElementById("search-input");
    if (input) {
      let api = null;
      try {
        api = NewTab.getBrowserApi();
      } catch (err) {
        api = null;
      }
      input.placeholder = NewTab.searchPlaceholder(settings, api);
      input.setCustomValidity("");
    }
  }

  /**
   * Shows a short error when "Go to URL" is set but the address is
   * missing or not allowed. Leaving the user on a blank redirected
   * error page would be worse than explaining how to fix it.
   *
   * @param {string} message - A safe, already-validated error string.
   * @returns {void}
   */
  function showGotoError(message) {
    setVisible("dashboard", false);
    setVisible("goto-error", true);
    const el = document.getElementById("goto-error-message");
    if (el) {
      el.textContent = message;
    }
  }

  /**
   * Applies settings: either leave this page for the saved URL, or
   * render the dashboard.
   *
   * @param {object} settings - Normalized settings.
   * @returns {void}
   */
  function applySettings(settings) {
    if (settings.mode === "goto-url") {
      const checked = NewTab.validateHttpUrl(settings.gotoUrl);
      if (checked.ok) {
        global.location.replace(checked.url);
        return;
      }
      showGotoError(checked.error || "Enter a web address in Settings.");
      return;
    }
    showDashboard(settings);
  }

  /**
   * Bootstraps the page: load settings, paint, and watch for changes
   * from the options page in another tab.
   *
   * @returns {Promise<void>}
   */
  function start() {
    return NewTab.loadSettings().then(function (settings) {
      applySettings(settings);
      NewTab.onStorageChanged(function (changes, area) {
        if (area && area !== "local") {
          return;
        }
        if (!changes || !changes[NewTab.STORAGE_KEY]) {
          return;
        }
        const next = NewTab.normalizeSettings(changes[NewTab.STORAGE_KEY].newValue);
        applySettings(next);
      });
    }).catch(function (err) {
      showGotoError(err && err.message ? err.message : "Settings could not be read.");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
