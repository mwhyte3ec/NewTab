#!/usr/bin/env node
/**
 * @file scripts/e2e.mjs
 * @copyright 2026 Michael Whyte
 * @license Apache-2.0
 *
 * Headless Chromium check: load the unpacked extension, confirm the
 * new tab page renders the dashboard, save a name on the options
 * page, and confirm the greeting persists after a reload.
 *
 * Requires Playwright and a Chromium download:
 *
 *     npx --yes playwright install chromium
 *     node scripts/e2e.mjs
 */
import { chromium } from "playwright";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(
  process.env.NEWTAB_E2E_ROOT ||
    join(dirname(fileURLToPath(import.meta.url)), "..")
);
const userDataDir = mkdtempSync(join(tmpdir(), "newtab-e2e-"));

/**
 * Returns the full Chromium binary, not chrome-headless-shell.
 *
 * Why: Playwright's default headless shell cannot load extensions.
 * The full chrome-linux64/chrome build can, in headed mode or in
 * the new headless mode (`--headless=new`).
 *
 * @returns {string|undefined} Absolute path, or undefined to use the default.
 */
function fullChromePath() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache/ms-playwright");
  if (!existsSync(cache)) {
    return undefined;
  }
  const dirs = readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort();
  const latest = dirs[dirs.length - 1];
  if (!latest) {
    return undefined;
  }
  const candidate = join(cache, latest, "chrome-linux64", "chrome");
  return existsSync(candidate) ? candidate : undefined;
}

function log(name, ok, detail) {
  console.log((ok ? "PASS  " : "FAIL  ") + name + (detail ? " — " + detail : ""));
  if (!ok) {
    throw new Error(name + (detail ? " — " + detail : ""));
  }
}

/**
 * Builds a chrome-extension://origin from a full extension URL.
 *
 * Why not `new URL(url).origin`: Node's URL parser treats
 * `chrome-extension` as an opaque origin and returns the string
 * "null", which is useless for navigation.
 *
 * @param {string} url - A chrome-extension:// URL.
 * @returns {string} `chrome-extension://<id>`
 */
function extensionOrigin(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "chrome-extension:") {
    throw new Error("Not an extension URL: " + url);
  }
  return "chrome-extension://" + parsed.hostname;
}

async function findExtensionOrigin(context) {
  const pages = context.pages();
  for (const page of pages) {
    const url = page.url();
    if (url.startsWith("chrome-extension://")) {
      return extensionOrigin(url);
    }
  }

  // Chromium with a new-tab override often starts on the extension
  // page already. If not, try the browser's new tab URL.
  const page = pages[0] || await context.newPage();
  for (const candidate of ["chrome://newtab", "chrome://new-tab-page"]) {
    try {
      await page.goto(candidate, { waitUntil: "domcontentloaded", timeout: 15000 });
    } catch (err) {
      // Some chrome:// URLs abort the initial document; keep looking.
    }
    if (page.url().startsWith("chrome-extension://")) {
      return extensionOrigin(page.url());
    }
  }

  const session = await context.newCDPSession(page);
  const { targetInfos } = await session.send("Target.getTargets");
  const target = targetInfos.find((info) => (info.url || "").startsWith("chrome-extension://"));
  if (target) {
    return extensionOrigin(target.url);
  }
  throw new Error(
    "Could not find the extension origin. Targets were: " +
      targetInfos.map((info) => info.type + " " + info.url).join(" | ")
  );
}

async function main() {
  let context;
  try {
    const executablePath = fullChromePath();
    const headed = Boolean(process.env.DISPLAY) && process.env.NEWTAB_E2E_HEADLESS !== "1";
    const launchArgs = [
      `--disable-extensions-except=${root}`,
      `--load-extension=${root}`,
      "--no-first-run",
      "--no-default-browser-check"
    ];
    if (!headed) {
      // Full Chrome's new headless mode, not the headless shell.
      launchArgs.push("--headless=new");
    }
    console.log(
      "launching Chromium",
      headed ? "headed" : "headless=new",
      executablePath || "(playwright default)"
    );
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: !headed,
      executablePath,
      args: launchArgs
    });
    // Give Chromium a moment to register the unpacked extension.
    await new Promise((resolveWait) => setTimeout(resolveWait, 1000));

    const origin = await findExtensionOrigin(context);
    log("extension origin discovered", origin.startsWith("chrome-extension://"), origin);

    const newtab = await context.newPage();
    await newtab.goto(origin + "/newtab.html", { waitUntil: "domcontentloaded" });
    await newtab.waitForSelector("#dashboard:not([hidden])", { timeout: 10000 });
    const clock = (await newtab.locator("#clock").textContent()).trim();
    const greeting = (await newtab.locator("#greeting").textContent()).trim();
    log("dashboard visible", Boolean(clock) && Boolean(greeting), `clock="${clock}" greeting="${greeting}"`);
    log("search box present", await newtab.locator("#search-input").isVisible());
    log("settings button present", await newtab.locator("#open-settings").isVisible());

    const usesBrowserSearch = await newtab.evaluate(() => {
      return NewTab.usesBrowserDefaultSearch(NewTab.getBrowserApi());
    });
    if (usesBrowserSearch) {
      await newtab.evaluate(() => {
        const api = NewTab.getBrowserApi();
        window.__searchQueryCalls = [];
        api.search.query = (info) => {
          window.__searchQueryCalls.push(info);
          return Promise.resolve();
        };
      });
      await newtab.fill("#search-input", "mw new tab test");
      await newtab.click("#search-submit");
      const calls = await newtab.evaluate(() => window.__searchQueryCalls);
      log(
        "chrome.search.query called",
        Array.isArray(calls) &&
          calls.length === 1 &&
          calls[0].text === "mw new tab test" &&
          calls[0].disposition === "CURRENT_TAB",
        JSON.stringify(calls)
      );
    }

    const options = await context.newPage();
    await options.goto(origin + "/options.html", { waitUntil: "domcontentloaded" });
    await options.waitForSelector("#display-name", { timeout: 10000 });
    if (usesBrowserSearch) {
      const pickerHidden = await options.locator("#search-engine-field").isHidden();
      const noteVisible = await options.locator("#browser-search-note").isVisible();
      log("engine picker hidden on Chrome", pickerHidden && noteVisible, `pickerHidden=${pickerHidden} noteVisible=${noteVisible}`);
    }
    await options.fill("#display-name", "Test User");
    await options.click("#save-now");
    await options.waitForFunction(() => {
      const el = document.getElementById("save-status");
      return el && el.textContent.includes("Saved");
    }, { timeout: 10000 });
    log("options saved a display name", true, "Saved.");

    await newtab.reload({ waitUntil: "domcontentloaded" });
    await newtab.waitForSelector("#dashboard:not([hidden])", { timeout: 10000 });
    const greeted = (await newtab.locator("#greeting").textContent()).trim();
    log("greeting persisted after reload", /Test User/.test(greeted), greeted);

    // Add a tile, then confirm it appears on the new tab page.
    await options.click("#add-tile");
    await options.waitForSelector("#tile-dialog:not([hidden])");
    await options.fill("#tile-title", "Example");
    await options.fill("#tile-url", "https://example.com");
    await options.click("#tile-dialog-save");
    await options.waitForFunction(() => {
      const el = document.getElementById("save-status");
      return el && el.textContent.includes("Saved");
    }, { timeout: 10000 });

    await newtab.reload({ waitUntil: "domcontentloaded" });
    await newtab.waitForSelector("#dashboard:not([hidden])", { timeout: 10000 });
    const tileText = (await newtab.locator("#tiles").textContent()).trim();
    log("tile appeared on dashboard", /Example/.test(tileText), tileText);

    // Go-to-URL mode should navigate the new tab document.
    await options.check("#mode-goto-url");
    await options.fill("#goto-url", "https://example.com/");
    await options.click("#save-now");
    await options.waitForFunction(() => {
      const el = document.getElementById("save-status");
      return el && el.textContent.includes("Saved");
    }, { timeout: 10000 });

    await newtab.goto(origin + "/newtab.html", { waitUntil: "domcontentloaded" });
    await newtab.waitForURL(/example\.com/, { timeout: 15000 });
    log("go-to-url navigated to the saved address", /example\.com/.test(newtab.url()), newtab.url());

    console.log("");
    console.log("All e2e checks passed.");
  } finally {
    if (context) {
      await context.close();
    }
    rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
