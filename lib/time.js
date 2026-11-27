/**
 * @file lib/time.js
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Pure helpers for the dashboard clock and the time-of-day greeting.
 *
 * Why they are pure: the page layer can feed a `Date` (or a test can
 * feed a fixed one) and get back strings, without reading the clock
 * itself or touching the DOM.
 */
(function (global) {
  "use strict";

  const NewTab = global.NewTab || {};

  /**
   * Picks a greeting for a local hour of the day.
   *
   * Ranges (local time, 24-hour clock):
   * 5–11 "Good morning", 12–16 "Good afternoon",
   * 17–20 "Good evening", 21–4 "Good night".
   *
   * @param {number} hour - Hour of the day in the user's locale, 0–23.
   * @returns {string} The greeting without a name.
   */
  function greetingForHour(hour) {
    if (hour >= 5 && hour < 12) {
      return "Good morning";
    }
    if (hour >= 12 && hour < 17) {
      return "Good afternoon";
    }
    if (hour >= 17 && hour < 21) {
      return "Good evening";
    }
    return "Good night";
  }

  /**
   * Builds the greeting line shown on the dashboard.
   *
   * @param {number} hour - Hour of the day in the user's local time, 0–23.
   * @param {string} name - Display name; empty if the user hasn't set one.
   * @returns {string} A phrase such as "Good evening, Michael" or
   *   "Good evening" when no name is set.
   */
  function greetingPhrase(hour, name) {
    const phrase = greetingForHour(hour);
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (!trimmed) {
      return phrase;
    }
    return phrase + ", " + trimmed;
  }

  /**
   * Formats a time for the large dashboard clock.
   *
   * Why `undefined` locale: the browser's current locale is the right
   * default for a private new-tab page, including 12/24-hour choice.
   *
   * @param {Date} date - The instant to format.
   * @returns {string} A locale time string including seconds.
   */
  function formatClock(date) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  /**
   * Formats a date line under the clock.
   *
   * @param {Date} date - The instant to format.
   * @returns {string} A locale weekday, month, and day.
   */
  function formatDate(date) {
    return date.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric"
    });
  }

  NewTab.greetingForHour = greetingForHour;
  NewTab.greetingPhrase = greetingPhrase;
  NewTab.formatClock = formatClock;
  NewTab.formatDate = formatDate;

  global.NewTab = NewTab;
})(typeof globalThis !== "undefined" ? globalThis : window);
