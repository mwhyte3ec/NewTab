/**
 * @file popup.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Toolbar popup. Its only job is to open the options page. We avoid
 * a background service worker for this, because Chrome and Firefox
 * still disagree on the MV3 background key (`service_worker` vs
 * `scripts`), and a popup works the same in both.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab;

  /**
   * Opens the options page and closes the popup.
   *
   * @returns {void}
   */
  function openSettings() {
    const closing = NewTab.openOptionsPage();
    // Close after the request is made. Firefox and Edge will keep a
    // popup open otherwise, covering the options tab.
    function closePopup() {
      if (global.window) {
        global.window.close();
      }
    }
    if (closing && typeof closing.then === "function") {
      closing.then(closePopup).catch(closePopup);
    } else {
      closePopup();
    }
  }

  /**
   * Binds the single button.
   *
   * @returns {void}
   */
  function start() {
    const button = document.getElementById("open-settings");
    if (button) {
      button.addEventListener("click", openSettings);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
