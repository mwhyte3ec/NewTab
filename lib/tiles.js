/**
 * @file lib/tiles.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Helpers for bookmark tiles: ids, letter marks, colors, and reordering.
 *
 * Why letter marks instead of favicons: fetching a site's icon would
 * be a network call the extension itself makes, and it would need
 * host permissions we do not want. A letter on a stable color is
 * offline, private, and readable at a glance.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Creates a unique id for a new tile.
   *
   * Why `crypto.randomUUID` when it exists: it is unique enough that
   * reordering and editing can key off the id without colliding with
   * a previous tile the user deleted.
   *
   * @returns {string} A new id.
   */
  function newTileId() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return "tile-" + Date.now().toString(16) + "-" + Math.random().toString(16).slice(2);
  }

  /**
   * Returns the single letter (or character) drawn on a tile.
   *
   * @param {string} title - The tile's title.
   * @returns {string} An uppercase first character, or "?" if empty.
   */
  function tileLetter(title) {
    const trimmed = typeof title === "string" ? title.trim() : "";
    if (!trimmed) {
      return "?";
    }
    // Spread so a surrogate pair (an emoji title, for example) stays
    // as one character rather than becoming a broken half-code-unit.
    const first = Array.from(trimmed)[0];
    return first.toUpperCase();
  }

  /**
   * Maps a title to a hue in 0–359, stable for a given string.
   *
   * Why a hash and not a random color: the same tile should keep the
   * same color after a restart, and two tiles with the same title
   * should match.
   *
   * @param {string} title - The tile's title.
   * @returns {number} A hue angle.
   */
  function tileHue(title) {
    const text = typeof title === "string" ? title : "";
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    }
    return hash % 360;
  }

  /**
   * CSS background color for a tile's letter badge.
   *
   * @param {string} title - The tile's title.
   * @returns {string} An `hsl(...)` color with fixed saturation and
   *   lightness so letters stay readable on the badge.
   */
  function tileBackground(title) {
    return "hsl(" + tileHue(title) + ", 42%, 28%)";
  }

  /**
   * Returns a new tile array with the tile moved up or down by one.
   *
   * @param {object[]} tiles - The current list (not mutated).
   * @param {string} id - The tile to move.
   * @param {number} direction - `-1` to move earlier, `+1` to move later.
   * @returns {object[]} A new array. If the move is impossible (already
   *   at the end, or the id is missing) the original array is returned.
   */
  function moveTile(tiles, id, direction) {
    const list = Array.isArray(tiles) ? tiles.slice() : [];
    const index = list.findIndex(function (tile) {
      return tile && tile.id === id;
    });
    if (index === -1) {
      return list;
    }
    const next = index + direction;
    if (next < 0 || next >= list.length) {
      return list;
    }
    const swapped = list[index];
    list[index] = list[next];
    list[next] = swapped;
    return list;
  }

  /**
   * Returns a new tile array with the matching tile removed.
   *
   * @param {object[]} tiles - The current list (not mutated).
   * @param {string} id - The tile to remove.
   * @returns {object[]} A new array.
   */
  function removeTile(tiles, id) {
    const list = Array.isArray(tiles) ? tiles : [];
    return list.filter(function (tile) {
      return tile && tile.id !== id;
    });
  }

  /**
   * Returns a new tile array with the matching tile replaced.
   *
   * @param {object[]} tiles - The current list (not mutated).
   * @param {object} updated - The new tile (must include `id`).
   * @returns {object[]} A new array, or the original if the id is new.
   */
  function replaceTile(tiles, updated) {
    const list = Array.isArray(tiles) ? tiles.slice() : [];
    const index = list.findIndex(function (tile) {
      return tile && updated && tile.id === updated.id;
    });
    if (index === -1) {
      return list;
    }
    list[index] = updated;
    return list;
  }

  /**
   * Returns a new tile array with `tile` appended.
   *
   * @param {object[]} tiles - The current list (not mutated).
   * @param {object} tile - The tile to add.
   * @returns {object[]} A new array.
   */
  function addTile(tiles, tile) {
    const list = Array.isArray(tiles) ? tiles.slice() : [];
    list.push(tile);
    return list;
  }

  NewTab.newTileId = newTileId;
  NewTab.tileLetter = tileLetter;
  NewTab.tileHue = tileHue;
  NewTab.tileBackground = tileBackground;
  NewTab.moveTile = moveTile;
  NewTab.removeTile = removeTile;
  NewTab.replaceTile = replaceTile;
  NewTab.addTile = addTile;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
