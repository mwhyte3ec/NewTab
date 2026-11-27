#!/usr/bin/env python3
# Copyright 2026 Michael Whyte
# Licensed under the Apache License, Version 2.0
"""Build deterministic per-browser zip packages of MW New Tab.

Run from anywhere:

    python scripts/pack.py

The script writes three zips into packages/:

    mw-new-tab-firefox-<version>.zip
    mw-new-tab-edge-<version>.zip
    mw-new-tab-chrome-<version>.zip

Bytes are stable across Windows and Linux: paths are sorted, zip
timestamps are fixed, line endings in text files are normalized to
LF, and ZipInfo system/permission fields are set explicitly rather
than taken from the host OS. Rebuild both zips and compare sha256
sums to confirm a store upload matches this source.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path
from typing import Iterable

# Fixed to the first day of the year this extension was written so a
# rebuild on another machine, or later the same day, produces the
# same zip. SOURCE_DATE_EPOCH, when set, overrides this (Unix time).
FIXED_DATE_TIME = (2026, 1, 1, 0, 0, 0)

# Runtime files plus the license/privacy texts a store reviewer (and
# Apache-2.0) should see inside the uploaded zip. Packing scripts,
# tests, and contributor docs stay in the repo only.
INCLUDED_RELATIVE = [
    "manifest.json",
    "newtab.html",
    "newtab.css",
    "newtab.js",
    "options.html",
    "options.css",
    "options.js",
    "popup.html",
    "popup.js",
    "shared.css",
    "lib/browser.js",
    "lib/settings.js",
    "lib/time.js",
    "lib/search.js",
    "lib/tiles.js",
    "lib/images.js",
    "icons/icon-16.png",
    "icons/icon-32.png",
    "icons/icon-48.png",
    "icons/icon-128.png",
    "LICENSE",
    "NOTICE",
    "PRIVACY.md",
    "README.md",
]

TEXT_SUFFIXES = {
    ".css",
    ".html",
    ".js",
    ".json",
    ".md",
    ".txt",
    ".py",
}

TEXT_NAMES = {"LICENSE", "NOTICE", ".gitignore", ".gitattributes"}

# Names that must never be bundled, even if added to INCLUDED later.
EXCLUDED_PREFIXES = ("packages/", ".git/", "node_modules/")


def repo_root() -> Path:
    """Return the repository root (the parent of scripts/)."""
    return Path(__file__).resolve().parent.parent


def load_source_manifest(root: Path) -> dict:
    """Load and validate the shared source manifest.

    Args:
        root: Repository root.

    Returns:
        The parsed manifest object.

    Raises:
        SystemExit: If the manifest is missing or invalid.
    """
    path = root / "manifest.json"
    if not path.is_file():
        raise SystemExit(f"Missing manifest: {path}")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"manifest.json is not valid JSON: {exc}") from exc
    return data


def firefox_manifest(source: dict) -> dict:
    """Return a manifest copy suitable for Firefox / AMO.

    The source manifest already carries the gecko id; this function
    exists so both browsers go through the same explicit path.
    """
    return json.loads(json.dumps(source))


def edge_manifest(source: dict) -> dict:
    """Return a manifest copy suitable for Edge Add-ons.

    Edge ignores `browser_specific_settings`, but a store listing is
    cleaner without a Firefox-only block, so it is stripped here.
    Everything else stays identical to the source. The Chrome package
    uses chrome_manifest(), which also strips that block and then
    adds minimum_chrome_version.
    """
    data = json.loads(json.dumps(source))
    data.pop("browser_specific_settings", None)
    return data


def chrome_manifest(source: dict) -> dict:
    """Return a manifest copy suitable for the Chrome Web Store.

    `browser_specific_settings` is Firefox-only (gecko id and data
    consent), so it is stripped. `chrome_url_overrides.newtab` is
    the supported way to replace the Chrome new tab page and is
    left unchanged.

    The Chrome package adds the `search` permission so the dashboard
    search box can call `chrome.search.query` and use the browser's
    default engine, which Chrome Web Store policy requires of new-tab
    search boxes. Firefox and Edge packages stay storage-only.

    `minimum_chrome_version` is set to 109. Manifest V3, promise-based
    `storage.local`, and `crypto.randomUUID` are all available well
    before that, and 109 is a modest floor that avoids claiming
    support for very old Chrome builds we have not packed against.
    The source manifest omits this key so the Firefox and Edge
    packages do not grow a Chrome-only field.
    """
    data = json.loads(json.dumps(source))
    data.pop("browser_specific_settings", None)
    data["minimum_chrome_version"] = "109"
    data["permissions"] = ["storage", "search"]
    return data


def dump_manifest(data: dict) -> bytes:
    """Serialize a manifest the same way on every host.

    Two-space indent, a trailing newline, and insertion-order keys
    (Python 3.7+) keep the bytes stable.
    """
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    return text.encode("utf-8")


def is_text_path(relative: str) -> bool:
    """Return True if the path should be normalized to LF."""
    name = Path(relative).name
    if name in TEXT_NAMES:
        return True
    suffix = Path(relative).suffix.lower()
    return suffix in TEXT_SUFFIXES


def normalize_bytes(relative: str, data: bytes) -> bytes:
    """Normalize text files to UTF-8 LF with a trailing newline.

    Why: a Windows checkout may have CRLF on disk even with
    `.gitattributes`. If those bytes went into the zip, a pack run
    on Linux would not match a pack run on Windows.
    """
    if not is_text_path(relative):
        return data
    text = data.decode("utf-8")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if not text.endswith("\n"):
        text += "\n"
    return text.encode("utf-8")


def read_included_files(root: Path, manifest_bytes: bytes) -> dict[str, bytes]:
    """Read the files that belong in a store zip.

    Args:
        root: Repository root.
        manifest_bytes: Already-rendered manifest for this browser,
            used instead of the file on disk.

    Returns:
        A mapping of archive paths (forward slashes) to file bytes.

    Raises:
        SystemExit: If a required file is missing.
    """
    files: dict[str, bytes] = {}
    for relative in INCLUDED_RELATIVE:
        archive_name = relative.replace("\\", "/")
        if archive_name == "manifest.json":
            files[archive_name] = normalize_bytes(archive_name, manifest_bytes)
            continue
        path = root / relative
        if not path.is_file():
            raise SystemExit(f"Missing file required for the package: {path}")
        files[archive_name] = normalize_bytes(archive_name, path.read_bytes())
    return files


def zip_bytes(files: dict[str, bytes]) -> bytes:
    """Build a deterministic zip from a name-to-bytes mapping."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(
        buffer,
        mode="w",
        compression=zipfile.ZIP_DEFLATED,
        compresslevel=9,
    ) as archive:
        for name in sorted(files):
            # Guard against accidental directory prefixes that would
            # make a zip unzip outside the extract folder.
            if name.startswith("/") or name.startswith("\\") or ".." in Path(name).parts:
                raise SystemExit(f"Refusing to add unsafe path to zip: {name}")
            if name.startswith(EXCLUDED_PREFIXES):
                continue
            info = zipfile.ZipInfo(filename=name, date_time=FIXED_DATE_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            # 3 = Unix. Set explicitly so Windows and Linux agree.
            info.create_system = 3
            info.external_attr = (0o644 << 16)
            archive.writestr(info, files[name])
    return buffer.getvalue()


def sha256_bytes(data: bytes) -> str:
    """Return the hex SHA-256 of `data`."""
    return hashlib.sha256(data).hexdigest()


def write_zip(path: Path, data: bytes) -> str:
    """Write `data` to `path` and return its SHA-256 hex digest."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return sha256_bytes(data)


def validate_source(root: Path, source: dict) -> list[str]:
    """Return a list of validation problems, empty when the source is fine.

    This is a local sanity check, not a substitute for `web-ext lint`.
    It enforces the constraints this project promised: MV3, new-tab
    override, only the `storage` permission, and no inline scripts.
    """
    problems: list[str] = []

    if source.get("manifest_version") != 3:
        problems.append("manifest_version must be 3")

    if source.get("chrome_url_overrides", {}).get("newtab") != "newtab.html":
        problems.append("chrome_url_overrides.newtab must be newtab.html")

    permissions = source.get("permissions", [])
    if permissions != ["storage"]:
        problems.append(
            f"permissions must be exactly ['storage'], got {permissions!r}"
        )

    for extra in ("host_permissions", "optional_permissions", "optional_host_permissions"):
        if source.get(extra):
            problems.append(f"{extra} must be absent or empty")

    gecko = source.get("browser_specific_settings", {}).get("gecko", {})
    if gecko.get("id") != "newtab@malchome":
        problems.append("Firefox gecko id must be newtab@malchome")
    if not gecko.get("strict_min_version"):
        problems.append("Firefox gecko.strict_min_version is required")
    required_collection = (
        gecko.get("data_collection_permissions", {}).get("required")
    )
    if required_collection != ["none"]:
        problems.append(
            "Firefox gecko.data_collection_permissions.required must be ['none'] "
            "(this extension collects no data)"
        )

    for relative in INCLUDED_RELATIVE:
        if relative == "manifest.json":
            continue
        if not (root / relative).is_file():
            problems.append(f"missing {relative}")

    # Reject inline scripts and inline event handlers in HTML. The
    # MV3 CSP already blocks them at runtime; failing the pack is a
    # clearer signal than a silent CSP error in the browser console.
    for html_name in ("newtab.html", "options.html", "popup.html"):
        text = (root / html_name).read_text(encoding="utf-8")
        lowered = text.lower()
        if "<script>" in lowered or "<script " in lowered and "src=" not in lowered.split("<script", 1)[-1][:80]:
            # A script tag is allowed only when it has a src attribute
            # and no body. We do a stricter pass below.
            pass
        problems.extend(_html_script_problems(html_name, text))

    for js_path in sorted((root / "lib").glob("*.js")) + [
        root / "newtab.js",
        root / "options.js",
        root / "popup.js",
    ]:
        text = js_path.read_text(encoding="utf-8")
        if "eval(" in text or "new Function(" in text:
            problems.append(f"{js_path.name} appears to use eval or new Function")

    return problems


def _html_script_problems(name: str, text: str) -> list[str]:
    """Return problems for inline scripts or event handlers in one HTML file."""
    problems: list[str] = []
    lower = text.lower()
    # Inline on* handlers such as onclick=
    import re

    if re.search(r"\son[a-z]+\s*=", lower):
        problems.append(f"{name} has an inline event handler")

    start = 0
    lower_text = lower
    while True:
        index = lower_text.find("<script", start)
        if index == -1:
            break
        end = lower_text.find(">", index)
        if end == -1:
            problems.append(f"{name} has a malformed <script> tag")
            break
        open_tag = text[index : end + 1]
        close = lower_text.find("</script>", end)
        if close == -1:
            problems.append(f"{name} has an unclosed <script> tag")
            break
        body = text[end + 1 : close].strip()
        if "src=" not in open_tag.lower():
            problems.append(f"{name} has a <script> tag without src")
        elif body:
            problems.append(f"{name} has a <script src> tag with inline body")
        start = close + len("</script>")
    return problems


def package_name(version: str, browser: str) -> str:
    """Return the zip file name for a browser package."""
    return f"mw-new-tab-{browser}-{version}.zip"


def apply_source_date_epoch() -> None:
    """Honor SOURCE_DATE_EPOCH when the environment sets it."""
    import os
    import datetime

    raw = os.environ.get("SOURCE_DATE_EPOCH")
    if not raw:
        return
    try:
        stamp = datetime.datetime.fromtimestamp(int(raw), tz=datetime.timezone.utc)
    except (ValueError, OverflowError, OSError) as exc:
        raise SystemExit(f"Invalid SOURCE_DATE_EPOCH: {raw!r} ({exc})") from exc
    global FIXED_DATE_TIME
    FIXED_DATE_TIME = (stamp.year, stamp.month, stamp.day, stamp.hour, stamp.minute, stamp.second)


def main(argv: Iterable[str] | None = None) -> int:
    """Pack the Firefox, Edge, and Chrome zips and print their SHA-256 sums."""
    parser = argparse.ArgumentParser(description="Pack deterministic store zips.")
    parser.add_argument(
        "--root",
        type=Path,
        default=None,
        help="Repository root (defaults to the parent of this script).",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    apply_source_date_epoch()
    root = args.root.resolve() if args.root else repo_root()
    source = load_source_manifest(root)
    problems = validate_source(root, source)
    if problems:
        print("Validation failed:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1

    version = str(source.get("version", "0.0.0"))
    packages = root / "packages"
    outputs = {
        "firefox": (firefox_manifest(source), package_name(version, "firefox")),
        "edge": (edge_manifest(source), package_name(version, "edge")),
        "chrome": (chrome_manifest(source), package_name(version, "chrome")),
    }
    chrome = outputs["chrome"][0]
    if "browser_specific_settings" in chrome:
        raise SystemExit("Chrome manifest must not include browser_specific_settings")
    if chrome.get("minimum_chrome_version") != "109":
        raise SystemExit("Chrome manifest must set minimum_chrome_version to 109")
    if chrome.get("chrome_url_overrides", {}).get("newtab") != "newtab.html":
        raise SystemExit("Chrome manifest must keep chrome_url_overrides.newtab")
    if chrome.get("permissions") != ["storage", "search"]:
        raise SystemExit("Chrome manifest permissions must be ['storage', 'search']")

    print(f"Packing MW New Tab {version} from {root}")
    for browser, (manifest, filename) in outputs.items():
        files = read_included_files(root, dump_manifest(manifest))
        data = zip_bytes(files)
        path = packages / filename
        digest = write_zip(path, data)
        print(f"{browser:8} {path}  sha256={digest}  bytes={len(data)}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
