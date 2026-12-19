# Changelog

All notable changes to Dolphy Enhanced are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses `versionCode = MAJOR * 10 + MINOR` (`3.7` → `37`).

## [3.7] — 2026-12-11

### Added

- `SECURITY.md`: data handling, every runtime permission and its purpose,
  plugin trust model, build verification and how to report a vulnerability.
- Unit tests (first in the repository): `LanguageCatalog`, `HexUtils` and
  `WordlistGenerator`, run by `gradle :app:testDebugUnitTest`.
- `tools/i18n/check_hardcoded.py`: fails when a file adds new hardcoded
  Cyrillic UI strings, so the remaining translation debt cannot grow.
- CI now runs the unit tests and Android lint on every push.
- `CHANGELOG.md` (this file). The release history used to live only in
  `docs/ENHANCED.md`.

### Changed

- Version `3.7-enhanced` (`versionCode 37`).
- The README no longer claims that jamming and disruption modules are absent
  from the build. They are present; the warning now says so plainly.
- `LanguageCatalog` normalises `zh-rCN` / `zh_CN` / `zh-CN` with one rule
  instead of stripping any leading `r` from every tag.
- `HexUtils` messages and code cleaned up; oversized company codes are rejected
  with a clear error instead of an integer overflow.
- Room schema export warning removed (`exportSchema = false`).

### Fixed

- The Bluetooth permission callback reported success when only one of the
  requested permissions was granted. A denied scan permission now shows the
  "permissions denied" state instead of a UI that looks ready.
- Removed unused runtime permissions from the manifest: `CAMERA`,
  `BODY_SENSORS`, `ACTIVITY_RECOGNITION`, `READ_EXTERNAL_STORAGE`,
  `READ_MEDIA_IMAGES`, `READ_MEDIA_AUDIO`, `READ_MEDIA_VIDEO`,
  `ACCESS_COARSE_LOCATION`, and the signature-level `WRITE_SETTINGS`,
  `WRITE_SECURE_SETTINGS` and `TETHER_PRIVILEGED`. The app never used them;
  plugins still reach the camera through the system camera intent.
- The HID keyboard activity used a hardcoded Russian label; it now uses the
  translated `@string/hid_keyboard`.
- Duplicate imports and an empty `ensureIrdbCopied()` stub removed from
  `MainActivity`.

## [3.6] — 2026-10-25

### Added

- All 16 locales complete (1155 keys each), machine-translated with protected
  format specifiers and cached batches.

## [3.5] — 2026-10-12

### Added

- Spanish complete (1155/1155).

## [3.4] — 2026-10-03

### Added

- Plugins entry in the function list.
- AI provider presets (OpenRouter, Groq, Together, Mistral, Ollama).

### Removed

- Upstream promotional link in the plugin security screen.

## [3.3] — 2026-09-21

### Added

- IR database moved to a downloadable pack (`ir-pack-v1`); APK 51 → 38 MB.
- ZIP-slip check when extracting the pack.

### Fixed

- `_Converted_` remotes and the IR jammer file were never packaged by aapt2.

## [3.2] — 2026-09-10

### Changed

- ARM-only native libraries (`armeabi-v7a`, `arm64-v8a`); APK 63 → 51 MB.
- PNG crunching enabled.

## [3.1] — 2026-08-30

### Added

- French complete (1150/1150).

## [3.0] — 2026-08-18

### Added

- NFC/RFID card database expanded from 37 to 90 entries.
- French +169 strings, multilingual READMEs.
- Based on Dolphy 2.6 (GPL v3).
