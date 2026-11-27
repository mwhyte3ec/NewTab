/**
 * @file options.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Settings page: mode, "Go to URL", dashboard appearance, search,
 * and bookmark tiles.
 *
 * Changes are written to `storage.local` as soon as they look valid
 * (text fields are debounced so we do not write on every keystroke).
 * The Save button flushes immediately. Tiles save as soon as one is
 * added, edited, reordered, or removed.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab;

  /** Delay before an in-progress text edit is written, in milliseconds. */
  const SAVE_DEBOUNCE_MS = 400;

  /** @type {object} The settings last known to be in storage, plus edits. */
  let settings = NewTab.defaultSettings();

  /** @type {number|null} Pending debounce timer. */
  let saveTimer = null;

  /** @type {string|null} Id of the tile currently in the dialog, or null when adding. */
  let editingTileId = null;

  /**
   * Sets or clears a short status or error message on an element.
   *
   * @param {string} id - Element id.
   * @param {string} message - Text to show; empty hides the element.
   * @param {string} [className] - Optional class to apply (`error`,
   *   `warning`, `status`, `status ok`).
   * @returns {void}
   */
  function setMessage(id, message, className) {
    const el = document.getElementById(id);
    if (!el) {
      return;
    }
    if (!message) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.textContent = message;
    if (className) {
      el.className = className;
    }
  }

  /**
   * Returns the selected radio value for a group, or a fallback.
   *
   * @param {string} name - The radio group's `name`.
   * @param {string} fallback - Used when nothing is checked.
   * @returns {string}
   */
  function selectedRadio(name, fallback) {
    const checked = document.querySelector('input[name="' + name + '"]:checked');
    return checked ? checked.value : fallback;
  }

  /**
   * Checks a radio input whose `value` matches `value`.
   *
   * @param {string} name - The radio group's `name`.
   * @param {string} value - The value to select.
   * @returns {void}
   */
  function checkRadio(name, value) {
    const node = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
    if (node) {
      node.checked = true;
    }
  }

  /**
   * Shows or hides an element.
   *
   * @param {string} id - Element id.
   * @param {boolean} isVisible - True to show.
   * @returns {void}
   */
  function setVisible(id, isVisible) {
    const el = document.getElementById(id);
    if (el) {
      el.hidden = !isVisible;
    }
  }

  /**
   * Updates the live greeting preview and which sections are relevant
   * to the current mode / background / search engine.
   *
   * Why hide unused fields: a "Go to URL" user should not have to
   * wade through tile editors, but the values stay in storage so
   * switching back to Dashboard does not wipe them.
   *
   * @returns {void}
   */
  function refreshChrome() {
    const mode = selectedRadio("mode", settings.mode);
    setVisible("goto-section", mode === "goto-url");
    setVisible("dashboard-section", mode === "dashboard");

    const backgroundType = selectedRadio("background-type", settings.backgroundType);
    setVisible("background-url-field", backgroundType === "url");
    setVisible("background-file-field", backgroundType === "file");

    const engine = document.getElementById("search-engine");
    let api = null;
    try {
      api = NewTab.getBrowserApi();
    } catch (err) {
      api = null;
    }
    const browserDefault = NewTab.usesBrowserDefaultSearch(api);
    setVisible("browser-search-note", browserDefault);
    setVisible("search-engine-field", !browserDefault);
    setVisible("custom-search-field", !browserDefault && engine && engine.value === "custom");

    const nameInput = document.getElementById("display-name");
    const preview = document.getElementById("greeting-preview");
    if (preview && nameInput) {
      preview.textContent = NewTab.greetingPhrase(new Date().getHours(), nameInput.value);
    }

    const source = NewTab.backgroundSource(readForm(settings));
    const previewBox = document.getElementById("background-preview");
    if (previewBox) {
      if (source) {
        previewBox.hidden = false;
        previewBox.style.backgroundImage = NewTab.cssBackgroundImage(source);
      } else {
        previewBox.hidden = true;
        previewBox.style.backgroundImage = "";
      }
    }
  }

  /**
   * Reads the form into a settings object, starting from `base` so
   * fields that are currently hidden (and the stored data URL, which
   * has no visible representation other than the preview) are kept.
   *
   * @param {object} base - The settings to start from.
   * @returns {object} A new, normalized settings object.
   */
  function readForm(base) {
    const next = NewTab.normalizeSettings(base);
    next.mode = selectedRadio("mode", next.mode);
    next.gotoUrl = document.getElementById("goto-url").value;
    next.displayName = document.getElementById("display-name").value;
    next.searchEngine = document.getElementById("search-engine").value;
    next.customSearchUrl = document.getElementById("custom-search-url").value;
    next.backgroundType = selectedRadio("background-type", next.backgroundType);
    next.backgroundUrl = document.getElementById("background-url-input").value;
    return NewTab.normalizeSettings(next);
  }

  /**
   * Reports field-level validation problems without throwing away
   * other valid fields. Invalid "Go to URL" or custom search values
   * are still saved as typed (so the user does not lose work) but
   * we surface the error next to the field.
   *
   * @param {object} current - Settings as read from the form.
   * @returns {boolean} True when nothing blocking is wrong.
   */
  function showFieldErrors(current) {
    let ok = true;

    const goto = NewTab.validateHttpUrl(current.gotoUrl, { allowEmpty: true });
    if (current.mode === "goto-url" && !current.gotoUrl.trim()) {
      setMessage("goto-url-error", "Enter a web address to go to.", "error");
      ok = false;
    } else if (!goto.ok) {
      setMessage("goto-url-error", goto.error, "error");
      ok = false;
    } else {
      setMessage("goto-url-error", "");
    }

    if (current.backgroundType === "url") {
      const bg = NewTab.validateHttpUrl(current.backgroundUrl, { allowEmpty: true });
      if (!current.backgroundUrl.trim()) {
        setMessage("background-url-error", "Enter an image URL, or switch the background off.", "error");
        ok = false;
      } else if (!bg.ok) {
        setMessage("background-url-error", bg.error, "error");
        ok = false;
      } else {
        setMessage("background-url-error", "");
      }
    } else {
      setMessage("background-url-error", "");
    }

    let api = null;
    try {
      api = NewTab.getBrowserApi();
    } catch (err) {
      api = null;
    }
    const skipEngineErrors = NewTab.usesBrowserDefaultSearch(api);
    if (!skipEngineErrors && current.searchEngine === "custom") {
      const search = NewTab.validateSearchTemplate(current.customSearchUrl, { allowEmpty: true });
      if (!current.customSearchUrl.trim()) {
        setMessage("custom-search-error", "Enter a search URL that includes %s.", "error");
        ok = false;
      } else if (!search.ok) {
        setMessage("custom-search-error", search.error, "error");
        ok = false;
      } else {
        setMessage("custom-search-error", "");
      }
    } else {
      setMessage("custom-search-error", "");
    }

    return ok;
  }

  /**
   * Writes the current form to storage and updates the status line.
   *
   * @param {object} [options] - Optional `{ silent: true }` to skip
   *   the "Saved" flash (used by the first paint).
   * @returns {Promise<void>}
   */
  function saveNow(options) {
    if (saveTimer !== null) {
      global.clearTimeout(saveTimer);
      saveTimer = null;
    }
    const current = readForm(settings);
    showFieldErrors(current);
    setMessage("save-status", "Saving…", "status");
    return NewTab.saveSettings(current).then(function (written) {
      settings = written;
      if (!(options && options.silent)) {
        setMessage("save-status", "Saved.", "status ok");
      } else {
        setMessage("save-status", "");
      }
    }).catch(function (err) {
      const message = err && err.message ? err.message : "Couldn't save settings.";
      setMessage("save-status", message, "error");
    });
  }

  /**
   * Schedules a save after the debounce window.
   *
   * @returns {void}
   */
  function scheduleSave() {
    settings = readForm(settings);
    refreshChrome();
    showFieldErrors(settings);
    if (saveTimer !== null) {
      global.clearTimeout(saveTimer);
    }
    saveTimer = global.setTimeout(function () {
      saveTimer = null;
      saveNow();
    }, SAVE_DEBOUNCE_MS);
  }

  /**
   * Fills the search-engine `<select>` once.
   *
   * @returns {void}
   */
  function fillSearchEngineOptions() {
    const select = document.getElementById("search-engine");
    select.textContent = "";
    const engines = NewTab.listSearchEngines();
    for (let i = 0; i < engines.length; i += 1) {
      const engine = engines[i];
      const option = document.createElement("option");
      option.value = engine.id;
      option.textContent = engine.label;
      select.appendChild(option);
    }
  }

  /**
   * Paints the form from `settings` without triggering a save.
   *
   * @param {object} current - Settings to display.
   * @returns {void}
   */
  function paintForm(current) {
    settings = NewTab.normalizeSettings(current);
    checkRadio("mode", settings.mode);
    document.getElementById("goto-url").value = settings.gotoUrl;
    document.getElementById("display-name").value = settings.displayName;
    document.getElementById("search-engine").value = settings.searchEngine;
    document.getElementById("custom-search-url").value = settings.customSearchUrl;
    checkRadio("background-type", settings.backgroundType);
    document.getElementById("background-url-input").value = settings.backgroundUrl;
    renderTileList();
    refreshChrome();
    showFieldErrors(settings);
  }

  /**
   * Rebuilds the tile list in the options page.
   *
   * @returns {void}
   */
  function renderTileList() {
    const list = document.getElementById("tile-list");
    const empty = document.getElementById("tiles-empty");
    list.textContent = "";
    const tiles = settings.tiles || [];
    empty.hidden = tiles.length > 0;

    for (let i = 0; i < tiles.length; i += 1) {
      const tile = tiles[i];
      const item = document.createElement("li");
      item.className = "tile-row";
      item.setAttribute("data-tile-id", tile.id);

      const mark = document.createElement("div");
      mark.className = "tile-mark";
      mark.textContent = NewTab.tileLetter(tile.title);
      mark.style.background = NewTab.tileBackground(tile.title);

      const meta = document.createElement("div");
      meta.className = "tile-meta";
      const title = document.createElement("strong");
      title.textContent = tile.title;
      const url = document.createElement("span");
      url.textContent = tile.url;
      meta.appendChild(title);
      meta.appendChild(url);

      const buttons = document.createElement("div");
      buttons.className = "tile-buttons";
      buttons.appendChild(makeTileButton("Up", "up", tile.id, i === 0));
      buttons.appendChild(makeTileButton("Down", "down", tile.id, i === tiles.length - 1));
      buttons.appendChild(makeTileButton("Edit", "edit", tile.id, false));
      buttons.appendChild(makeTileButton("Remove", "remove", tile.id, false, true));

      item.appendChild(mark);
      item.appendChild(meta);
      item.appendChild(buttons);
      list.appendChild(item);
    }
  }

  /**
   * Builds one action button for a tile row.
   *
   * @param {string} label - Visible label.
   * @param {string} action - `up`, `down`, `edit`, or `remove`.
   * @param {string} id - The tile id.
   * @param {boolean} disabled - Whether the button is inactive.
   * @param {boolean} [isDanger] - Visual style for Remove.
   * @returns {HTMLButtonElement}
   */
  function makeTileButton(label, action, id, disabled, isDanger) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("data-action", action);
    button.setAttribute("data-tile-id", id);
    button.disabled = Boolean(disabled);
    if (isDanger) {
      button.className = "danger";
    }
    return button;
  }

  /**
   * Opens the add/edit tile dialog.
   *
   * @param {object|null} tile - The tile to edit, or null to add one.
   * @returns {void}
   */
  function openTileDialog(tile) {
    editingTileId = tile ? tile.id : null;
    const dialog = document.getElementById("tile-dialog");
    const titleInput = document.getElementById("tile-title");
    const urlInput = document.getElementById("tile-url");
    const heading = document.getElementById("tile-dialog-title");
    heading.textContent = tile ? "Edit tile" : "Add tile";
    titleInput.value = tile ? tile.title : "";
    urlInput.value = tile ? tile.url : "";
    setMessage("tile-url-error", "");
    dialog.hidden = false;
    titleInput.focus();
  }

  /**
   * Closes the tile dialog without saving.
   *
   * @returns {void}
   */
  function closeTileDialog() {
    document.getElementById("tile-dialog").hidden = true;
    editingTileId = null;
    setMessage("tile-url-error", "");
  }

  /**
   * Commits the tile dialog to settings and storage.
   *
   * @returns {void}
   */
  function commitTileDialog() {
    const title = document.getElementById("tile-title").value.trim();
    const urlResult = NewTab.validateHttpUrl(document.getElementById("tile-url").value);
    if (!urlResult.ok) {
      setMessage("tile-url-error", urlResult.error, "error");
      document.getElementById("tile-url").focus();
      return;
    }
    const tile = {
      id: editingTileId || NewTab.newTileId(),
      title: title || urlResult.url,
      url: urlResult.url
    };
    if (editingTileId) {
      settings.tiles = NewTab.replaceTile(settings.tiles, tile);
      // If the id was missing (should not happen), append instead.
      const found = settings.tiles.some(function (item) { return item.id === tile.id; });
      if (!found) {
        settings.tiles = NewTab.addTile(settings.tiles, tile);
      }
    } else {
      settings.tiles = NewTab.addTile(settings.tiles, tile);
    }
    closeTileDialog();
    renderTileList();
    saveNow();
  }

  /**
   * Handles clicks inside the tile list using event delegation so we
   * do not rebind buttons after every render.
   *
   * @param {MouseEvent} event - The click event.
   * @returns {void}
   */
  function onTileListClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const id = button.getAttribute("data-tile-id");
    const action = button.getAttribute("data-action");
    if (action === "up") {
      settings.tiles = NewTab.moveTile(settings.tiles, id, -1);
      renderTileList();
      saveNow();
      return;
    }
    if (action === "down") {
      settings.tiles = NewTab.moveTile(settings.tiles, id, 1);
      renderTileList();
      saveNow();
      return;
    }
    if (action === "edit") {
      const tile = settings.tiles.find(function (item) { return item.id === id; });
      openTileDialog(tile || null);
      return;
    }
    if (action === "remove") {
      settings.tiles = NewTab.removeTile(settings.tiles, id);
      renderTileList();
      saveNow();
    }
  }

  /**
   * Reads a local image file, stores it as a data URL, and saves.
   *
   * @param {Event} event - The file input's change event.
   * @returns {void}
   */
  function onBackgroundFileChange(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) {
      return;
    }
    setMessage("background-file-status", "Reading image…", "status");
    NewTab.readBackgroundFile(file).then(function (result) {
      // Clear the input so the same file can be chosen again later.
      input.value = "";
      if (!result.ok) {
        setMessage("background-file-status", result.error, "error");
        return;
      }
      settings.backgroundType = "file";
      settings.backgroundDataUrl = result.dataUrl;
      checkRadio("background-type", "file");
      if (result.warning) {
        setMessage("background-file-status", result.warning, "warning");
      } else {
        setMessage("background-file-status", "Image stored on this device.", "status ok");
      }
      refreshChrome();
      saveNow();
    });
  }

  /**
   * Drops a stored background file but leaves the type as "none"
   * so the dashboard does not keep looking for a missing image.
   *
   * @returns {void}
   */
  function clearBackgroundFile() {
    settings.backgroundDataUrl = "";
    settings.backgroundType = "none";
    checkRadio("background-type", "none");
    document.getElementById("background-file").value = "";
    setMessage("background-file-status", "Stored image removed.", "status");
    refreshChrome();
    saveNow();
  }

  /**
   * Wires form events and loads the stored settings.
   *
   * @returns {Promise<void>}
   */
  function start() {
    fillSearchEngineOptions();

    const onFieldChange = function () {
      scheduleSave();
    };

    const ids = [
      "mode-dashboard",
      "mode-goto-url",
      "goto-url",
      "display-name",
      "search-engine",
      "custom-search-url",
      "background-type-none",
      "background-type-url",
      "background-type-file",
      "background-url-input"
    ];
    for (let i = 0; i < ids.length; i += 1) {
      const el = document.getElementById(ids[i]);
      if (!el) {
        continue;
      }
      el.addEventListener("change", onFieldChange);
      if (el.tagName === "INPUT" && el.type !== "radio" && el.type !== "file") {
        el.addEventListener("input", onFieldChange);
      }
    }

    document.getElementById("save-now").addEventListener("click", function () {
      saveNow();
    });
    document.getElementById("add-tile").addEventListener("click", function () {
      openTileDialog(null);
    });
    document.getElementById("tile-list").addEventListener("click", onTileListClick);
    document.getElementById("tile-dialog-save").addEventListener("click", commitTileDialog);
    document.getElementById("tile-dialog-cancel").addEventListener("click", closeTileDialog);
    document.getElementById("tile-dialog").addEventListener("click", function (event) {
      if (event.target.id === "tile-dialog") {
        closeTileDialog();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !document.getElementById("tile-dialog").hidden) {
        closeTileDialog();
      }
    });
    document.getElementById("background-file").addEventListener("change", onBackgroundFileChange);
    document.getElementById("clear-background-file").addEventListener("click", clearBackgroundFile);

    return NewTab.loadSettings().then(function (loaded) {
      paintForm(loaded);
      setMessage("save-status", "");
    }).catch(function (err) {
      const message = err && err.message ? err.message : "Couldn't load settings.";
      setMessage("save-status", message, "error");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
