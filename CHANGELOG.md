# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html):
major for behaviour changes users would notice, minor for new features, patch for fixes.

## [Unreleased]

## [3.0.0] - 2026-12-26

### Changed
- Rewrote the script for reliability and testability.
- All hiding is now done by CSS injected at `document-start`, so clutter no longer flashes on load.
- Element marks are reconciled every run, so stale ones are removed automatically.
- Home tab and left-menu detection prefer links, test ids and ARIA over English text.

### Added
- Auto-update: the script now points Violentmonkey/Tampermonkey at the latest GitHub release.
- **Alt+Shift+X** turns the script off or on (remembered across reloads).
- The injected Settings link navigates inside X instead of reloading the app.
- Per-feature error isolation and one-time console warnings when X's markup changes.
- `cleanX.state()`, `cleanX.toggle()` and `cleanX.core` in the console for debugging.
- Unit tests (`node --test`), CI, and tag-driven GitHub releases.

### Fixed
- Switching to Following can no longer trigger a reload loop if X hasn't finished loading.
- Sidebar cards that X recycles into content you want to keep are un-hidden again.

## [1.4.0] - 2026-12-26

### Added
- Initial public version: default Home to Following, keep only For you and Following tabs,
  trim the left sidebar (with an injected Settings link), and hide Subscribe to Premium,
  What's happening and Who to follow.

[Unreleased]: https://github.com/redbullmarx/clean-x/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/redbullmarx/clean-x/compare/v1.4.0...v3.0.0
[1.4.0]: https://github.com/redbullmarx/clean-x/releases/tag/v1.4.0
