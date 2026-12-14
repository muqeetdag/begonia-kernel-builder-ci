# Dolphy plugins — 5 diagnostics tools

Fetched the Telegram post you linked ([Dolphy app / 188](https://t.me/Dolphy_app_official/188)):
that post is **Dolphy 2.8 source** (`Dolphy-2.8-sources.zip`), posted because the
author's GitHub account was suspended (the GitHub repo now 404s). So these plugins were
written against the **public Dolphy plugin API docs** (a mirror from the project's own
`docs/plugins.html`) and the official `plugin-examples/` files.

## Download

- **All 5 in one zip:** https://github.com/muqeetdag/begonia-kernel-builder-ci/raw/arena/e6a7775e-begonia-kernel-builder-ci/releases/Dolphy-Plugins-v1.zip
  (15 KB, sha256 `396abf44ea07e7dc7d70282974d5221a3f5bca9e51eef7e759ddb1a933c825ac`)

Pick a single `.dolphyplugin` straight from `dolphy-plugins/` in this repo, e.g.
https://github.com/muqeetdag/begonia-kernel-builder-ci/blob/arena/e6a7775e-begonia-kernel-builder-ci/dolphy-plugins/dolphy_radio_doctor.dolphyplugin
— open it on the phone with Dolphy.

> Host note: GoFile / Dropbox uploads are unreachable from this sandbox, so the files are
> served from the repo's own `releases/` and `dolphy-plugins/` folders (GitHub raw links).
> The `releases/` uploads are committed with `git add -f` because the repo `.gitignore` skips
> binary artefacts.

## What's here

| `file` | id | what it does | permissions |
| --- | --- | --- | --- |
| `dolphy_radio_doctor.dolphyplugin` | `dolphy_radio_doctor` | BLE + Wi-Fi scan with plain-language diagnostics; flags nameless advertisers (BLE-spam signature), lists named devices first | `bluetooth`, `wifi` |
| `dolphy_network_lab.dolphyplugin` | `dolphy_network_lab` | Ping, TCP reachability, common-port sweep for a host you own; pre-fills the gateway from Wi-Fi DHCP | — |
| `dolphy_nfc_cardinfo.dolphyplugin` | `dolphy_nfc_cardinfo` | Read-only NFC tag inspector: capabilities, protocols (NFC-A/B/F/V, ISO-DEP), NDEF text/URI records | — |
| `dolphy_device_atlas.dolphyplugin` | `dolphy_device_atlas` | Battery, sensors, hardware features, permissions — "what can this phone actually do" | — |
| `dolphy_subnet_calc.dolphyplugin` | `dolphy_subnet_calc` | CIDR calculator: network, broadcast, netmask, wildcard, host range, usable count | — |

Everything is read-only diagnostics. No plugin here jams radios, floods packets,
writes to tags, runs shell/root, or calls any third-party server.

## Install

1. Copy a `.dolphyplugin` file to the phone (or open it straight from Telegram).
2. Open it with **Dolphy** → it shows the readable Python + the declared permissions.
3. Review the source, then install.
4. The card appears in the section named in `add_module(...)` — Radio Doctor under
   **BLUETOOTH**, the other four under **OTHER**.

If a plugin is misbehaving, Dolphy's **Safe Mode** (when enabled) disables plugins and
keeps an error log; you can also toggle the plugin off in the plugin manager.

## How these were verified

There is no Android emulator in this environment, so verification was static + simulated:

- **Syntax**: all 5 parse with Python 3.11 `ast.parse`.
- **Manifest rules**: metadata at top of file, `__id__` matches `[a-z0-9_-]{1,64}`,
  `__permissions__` is a list, file is UTF-8 `.dolphyplugin` (well under the 48 MiB cap).
- **Runtime harness**: each plugin is executed against a fake Dolphy host that mocks
  `BasePlugin`, `UiFactory` (every `ui.*` builder from the docs) and `api.getDevice()`
  / `api.getAndroid()`. All 5 load, register a module, render every `screen_*`, and run
  their callbacks (`start_scan`, `run_ping`, `run_ports`, `read_ndef`, `reload`, `compute`,
  …) without raising. **5 / 5 passed.**

What is *not* verified: behaviour against a real handset's radio stack. The plugin code
is defensive (every bridge call in try/except, capability checks before scans), but the
first run on your phone is the real test — tell me if a screen misbehaves and I'll fix it.

## API surface used

From the Dolphy plugin documentation (mirror in `/tmp/dpl/plugins.txt` during the build):

```python
class MyPlugin(BasePlugin):
    def on_plugin_load(self): self.add_module(title=..., description=..., icon=..., screen="main", section="OTHER", order=0)
    def screen_main(self, ui, api, state): return ui.scaffold(title=..., content=ui.lazy_column([...]))
    def on_plugin_unload(self): ...
```

Device bridge methods actually referenced by these plugins:

- `api.getDevice()`: `btIsEnabled`, `wifiIsEnabled`, `wifiStartScan`, `wifiScanResultsJson`,
  `wifiConnectionInfoJson`, `wifiIs5GHzBandSupported`, `wifiOpenSettings`,
  `pingHost`, `portScan`, `tcpReachable`, `nfcCapabilitiesJson`, `nfcLastTagJson`,
  `nfcReadNdef`, `deviceInfoJson`
- `api.getAndroid()`: `batteryJson`, `sensorsListJson`, `hasFeature`, `hasPermission`
- `api.bleStartScan(scanId, callback, batchMs, maxDevices)` / `api.bleStopScan(scanId)`

UI builders used: `scaffold`, `lazy_column`, `column`, `row`, `card`, `text`,
`button`, `text_field`, `chip`, `function_row`, `settings_row`, `segmented_list`,
`icon`, `spacer`.
