# Clean X

Lightweight userscript to declutter X (`x.com`) in Chromium browsers (tested in Helium with Violentmonkey/Tampermonkey).

## Features
- **Default to Following:** Automatically switches the Home timeline to the **Following** tab each time you open Home, and leaves it alone once you pick a tab yourself.
- **Minimal Home Tabs:** Keeps only **For you** and **Following** at the top of Home (hides extra topic tabs and the `+` Manage timelines button).
- **Minimal Left Sidebar:** Keeps only **Home**, **Explore**, **Notifications**, **History**, **Profile**, and **Settings** (injects a native-styled Settings link if X hides it inside "More"; it navigates without reloading the app).
- **Cleaner Right Sidebar:** Removes **Subscribe to Premium**, **What's happening**, and **Who to follow** while keeping Search and **Today's News**.
- **No flash:** Hiding is done with CSS injected before the page paints.
- **On/off toggle:** Press **Alt+Shift+X** to turn everything off or on (remembered across reloads).

## Install
1. Install **Violentmonkey** or **Tampermonkey** in your browser.
2. Open **[clean-x.user.js from the latest release](https://github.com/redbullmarx/clean-x/releases/latest/download/clean-x.user.js)**; your userscript manager will offer to install it.
3. Reload `x.com`.

Installed this way, the script updates itself when a new release is published (your userscript manager checks periodically; you can also trigger a check from its dashboard).

## Configuration
Edit the `DEFAULT_CONFIG` object near the top of the script to switch features on or off, change which left-sidebar items are kept, or change the hotkey.

## How it works
- All hiding is done by CSS, injected before the page paints.
- On each page change, the script snapshots the left menu, right sidebar and Home tabs, works out which `data-xclean-*` marks should exist, and adds or removes marks to match, so stale ones disappear automatically.
- Rules only apply once their anchor element (e.g. the Home link) is found, so if X changes its markup the page stays cluttered rather than breaking.
- If one feature throws, the others keep running, and a one-time warning is logged to the console.

For debugging, the console exposes `cleanX.state()`, `cleanX.toggle()` and `cleanX.core`.

## Tests
The unit tests run in Node without a browser:

```sh
node --test
```

## Releasing
Changes go under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) as they are made. To publish them:

```sh
./scripts/release.sh 3.1.0
```

The script checks the tree is clean and in sync, runs the tests, bumps `@version`, dates the changelog section, commits, creates a signed `v3.1.0` tag and pushes. The tag triggers the [Release workflow](.github/workflows/release.yml), which re-runs the tests, checks the tag matches `@version`, and publishes a GitHub release with the changelog notes and two files:

- `clean-x.user.js`: the script (`@downloadURL`)
- `clean-x.meta.js`: just the header, which userscript managers poll to check for updates (`@updateURL`)

Versions follow [Semantic Versioning](https://semver.org): major for behaviour changes users would notice, minor for new features, patch for fixes.
