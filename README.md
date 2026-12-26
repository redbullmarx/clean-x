# Clean X

Lightweight userscript to declutter X (`x.com`) in Chromium browsers (tested in Helium with Violentmonkey/Tampermonkey).

## Features
- **Default to Following:** Automatically switches the Home timeline to the **Following** tab on load/navigation, while respecting manual tab clicks.
- **Minimal Home Tabs:** Keeps only **For you** and **Following** at the top of Home (hides extra topic tabs and the `+` Manage timelines button).
- **Minimal Left Sidebar:** Keeps only **Home**, **Explore**, **Notifications**, **History**, **Profile**, and **Settings** (injects a native-styled Settings link if X hides it inside "More").
- **Cleaner Right Sidebar:** Removes **Subscribe to Premium**, **What's happening**, and **Who to follow** while keeping Search and **Today's News**.

## Install
1. Install **Violentmonkey** or **Tampermonkey** in your browser.
2. Create a new userscript and paste the contents of `clean-x.user.js`.
3. Save and reload `x.com`.
