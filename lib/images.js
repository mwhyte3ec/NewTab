/**
 * @file lib/images.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Background image helpers: URL vs. local file, size caps, and CSS.
 *
 * Why a hard cap: the image is stored as a data URL in
 * `storage.local`, which is typically limited to 10 MiB for the whole
 * extension. A data URL is about a third larger than the file, so we
 * cap the file well under that and warn earlier.
 *
 * SVG is rejected because an SVG file can contain script. The
 * dashboard only needs a picture, not a document.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Maximum size of an uploaded background file, in bytes (2.5 MiB).
   * After base64 this is a bit over 3 MiB in storage, leaving room
   * for the rest of the settings under a 10 MiB quota.
   * @const {number}
   */
  const MAX_BACKGROUND_FILE_BYTES = Math.floor(2.5 * 1024 * 1024);

  /**
   * Size at which we warn but still accept the file (1 MiB).
   * @const {number}
   */
  const WARN_BACKGROUND_FILE_BYTES = 1 * 1024 * 1024;

  /**
   * MIME types we will store as a data URL.
   * @const {string[]}
   */
  const ALLOWED_BACKGROUND_TYPES = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif"
  ];

  /**
   * Returns whether a MIME type is an allowed raster image.
   *
   * @param {string} type - The file's MIME type.
   * @returns {boolean}
   */
  function isAllowedBackgroundType(type) {
    return ALLOWED_BACKGROUND_TYPES.indexOf(type) !== -1;
  }

  /**
   * Checks a File from an `<input type="file">` before we read it.
   *
   * @param {File} file - The selected file, or null.
   * @returns {{ok: boolean, error?: string, warning?: string}}
   */
  function checkBackgroundFile(file) {
    if (!file) {
      return { ok: false, error: "Choose an image file first." };
    }
    const type = file.type || "";
    if (!isAllowedBackgroundType(type)) {
      return {
        ok: false,
        error: "Please choose a PNG, JPEG, WebP, or GIF image. SVG files are not supported."
      };
    }
    if (file.size > MAX_BACKGROUND_FILE_BYTES) {
      return {
        ok: false,
        error:
          "That image is " +
          formatBytes(file.size) +
          ". Please choose one under " +
          formatBytes(MAX_BACKGROUND_FILE_BYTES) +
          " so it will fit in the browser's extension storage."
      };
    }
    const result = { ok: true };
    if (file.size > WARN_BACKGROUND_FILE_BYTES) {
      result.warning =
        "That image is " +
        formatBytes(file.size) +
        ". Large backgrounds use up most of the extension's storage " +
        "on this device. A file under " +
        formatBytes(WARN_BACKGROUND_FILE_BYTES) +
        " is safer.";
    }
    return result;
  }

  /**
   * Formats a byte count for a short error or warning.
   *
   * @param {number} bytes - A size in bytes.
   * @returns {string} A string such as "1.2 MB".
   */
  function formatBytes(bytes) {
    if (bytes < 1024) {
      return String(bytes) + " B";
    }
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(1) + " KB";
    }
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /**
   * Reads a File as a data URL after checking its type and size.
   *
   * @param {File} file - The selected image.
   * @returns {Promise<{ok: boolean, dataUrl?: string, warning?: string, error?: string}>}
   */
  function readBackgroundFile(file) {
    const checked = checkBackgroundFile(file);
    if (!checked.ok) {
      return Promise.resolve(checked);
    }
    return new Promise(function (resolve) {
      const reader = new FileReader();
      reader.onload = function () {
        const dataUrl = typeof reader.result === "string" ? reader.result : "";
        if (dataUrl.indexOf("data:image/") !== 0) {
          resolve({ ok: false, error: "The browser could not read that file as an image." });
          return;
        }
        resolve({ ok: true, dataUrl: dataUrl, warning: checked.warning });
      };
      reader.onerror = function () {
        resolve({ ok: false, error: "The browser could not read that file." });
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Picks the CSS image source for the current background settings.
   *
   * @param {object} settings - A normalized settings object.
   * @returns {string} A URL or data URL, or an empty string for none.
   */
  function backgroundSource(settings) {
    if (!settings) {
      return "";
    }
    if (settings.backgroundType === "file" && settings.backgroundDataUrl) {
      if (settings.backgroundDataUrl.indexOf("data:image/") === 0) {
        return settings.backgroundDataUrl;
      }
      return "";
    }
    if (settings.backgroundType === "url" && settings.backgroundUrl) {
      const checked = NewTab.validateHttpUrl(settings.backgroundUrl);
      if (checked.ok) {
        return checked.url;
      }
    }
    return "";
  }

  /**
   * Escapes a URL so it can sit inside a CSS `url("...")` value.
   *
   * Why: a data URL can contain quotes or backslashes in theory, and
   * a hostile or malformed stored value must not break out of the
   * `url("...")` wrapper we assign to `style.backgroundImage`.
   *
   * @param {string} url - The source URL or data URL.
   * @returns {string} A CSS `url("...")` value, or an empty string.
   */
  function cssBackgroundImage(url) {
    if (!url) {
      return "";
    }
    const escaped = String(url)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/[\r\n\f]/g, "");
    return 'url("' + escaped + '")';
  }

  NewTab.MAX_BACKGROUND_FILE_BYTES = MAX_BACKGROUND_FILE_BYTES;
  NewTab.WARN_BACKGROUND_FILE_BYTES = WARN_BACKGROUND_FILE_BYTES;
  NewTab.ALLOWED_BACKGROUND_TYPES = ALLOWED_BACKGROUND_TYPES;
  NewTab.isAllowedBackgroundType = isAllowedBackgroundType;
  NewTab.checkBackgroundFile = checkBackgroundFile;
  NewTab.formatBytes = formatBytes;
  NewTab.readBackgroundFile = readBackgroundFile;
  NewTab.backgroundSource = backgroundSource;
  NewTab.cssBackgroundImage = cssBackgroundImage;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
