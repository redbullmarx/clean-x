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
2. Create a new userscript and paste the contents of `clean-x.user.js`.
3. Save and reload `x.com`.

## Configuration
Edit the `DEFAULT_CONFIG` object near the top of the script to switch features on or off, change which left-sidebar items are kept, or change the hotkey.

## How it works
The script uses a functional core with an imperative shell:

```
observe : page            → Facts                 (shell: the only page reads)
update  : (State, Event)  → { State, Effect[] }   (core: pure)
perform : Effect          → page                  (shell: the only page writes)
```

- The page regions it cares about are copied into frozen plain-data trees; the pure core decides what should change and returns those changes as data.
- All hiding is done by CSS. The core only decides which `data-xclean-*` marks should exist, and a reconcile step adds and removes marks to match, so stale ones disappear automatically.
- Rules only apply once their anchor element (e.g. the Home link) is found, so if X changes its markup the page stays cluttered rather than breaking.
- If one feature throws, the others keep running, and a one-time warning is logged to the console.

For debugging, the console exposes `cleanX.state()`, `cleanX.toggle()` and `cleanX.core`.

## Tests
The pure core runs in Node without a browser:

```sh
node --test
```
