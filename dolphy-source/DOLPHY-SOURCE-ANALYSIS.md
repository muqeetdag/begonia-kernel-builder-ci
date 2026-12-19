# Dolphy source analysis — plugin language, format, and universal remote feasibility

Source analysed: **`cameleonnbss/dolphy-enhanced`**, branch `main`, package `com.droid.dolphy`,
`versionName 3.7-enhanced` (`versionCode 37`), 195 Kotlin files, 31 MB unpacked.
Original repo `unvoiddd/Dolphy-App` is 404 (account suspended); this fork is a
GPL-3.0 continuation of the same app and is the source bundled here.

- Full tarball in this folder: `dolphy-source/dolphy-enhanced-3.7-src.tar.gz` (8.1 MB)
- Upstream: https://github.com/cameleonnbss/dolphy-enhanced

---

## 1. Plugin language / format

Two runtimes, detected per file in `PluginManager.installFromFile`:

```kotlin
val runtime = if (sourceFile.extension.equals("dolphyplugin", true) || looksLikePython(raw))
    "python" else "javascript"
```

| runtime | extension | engine | file |
| --- | --- | --- | --- |
| **Python 3.11** (default for `.dolphyplugin`) | `.dolphyplugin` | Chaquopy 3.11 | `app/src/main/python/dolphy_runtime.py` |
| **JavaScript** (Rhino) | `.js` / `.plugin` | Mozilla Rhino | `app/src/main/java/com/droid/dolphy/plugin/js/JsPluginSession.kt` |

So unless a file looks like JS, **every `.dolphyplugin` is Python**. The earlier 5 plugins
already shipped in `dolphy-plugins/` are therefore correct in format. Manifest is plain
top-level Python assignments parsed by `PythonPluginSession.parseManifest`:

```python
__id__ = "lower_case_id"          # <= 64 chars, [a-z0-9_-]
__name__ = "Display name"
__version__ = "1.0.0"
__author__ = "..."
__description__ = "..."
__icon__ = "rounded:radar"
__permissions__ = ["bluetooth", "wifi"]   # optional; inferred too
__dependencies__ = []             # optional
__library__ = False
```

Recognised permission tokens (`PluginManager.inferCapabilities`):
`dex, download, network, files, ble_spam, bluetooth, wifi, infrared, usb, root,
shizuku, shell, hooks`. Anything else in `__permissions__` is ignored; a capability is
also auto-added if the source text contains certain tokens (e.g. `irTransmit` → `infrared`).

Runtime contract (`dolphy_runtime.py`):
- `class X(BasePlugin)`; the **last** `BasePlugin` subclass in the file is instantiated.
- hooks: `on_plugin_load`, `on_plugin_enable`, `on_plugin_disable`, `on_plugin_unload`,
  `screen_<id>(self, ui, api, state)`, `on_navigation(self, route)`.
- `self.ui` = `UiFactory` (scaffold, column, row, card, text, button, text_field, switch,
  slider, chip, function_row, settings_row, segmented_list, tabs, button_group, icon,
  progress, divider, spacer, dropdown, radio_group, alert_dialog, empty …).
- `self.api` = `PythonPluginBridge` in Kotlin. Useful entry points:
  `getDevice()`, `getAndroid()`, `bleStartScan`, `bleStopScan`, `getSettingJson`,
  `setSettingJson`, `registerModule`, `registerScreenHook`, `registerService`,
  `registerActionHook`, `assetPath`, `applyAsset`, `downloadAssets`, `shell/root/shizuku`.

### `api.getAndroid()` IR methods (exact signatures, `PluginAndroidApis.kt`)

```kotlin
fun irHasEmitter(): Boolean
fun irCarrierFrequenciesJson(): String        // [{"min":..,"max":..}, ...]
fun irTransmit(freqHz: Int, pattern: IntArray): Boolean
```

Calling from Python requires a Java `int[]`:

```python
from java import jarray, jint
android = self.api.getAndroid()
ok = android.irTransmit(frequency, jarray(jint)(pattern))
```

### IR data already shipped in the APK (assets)

| asset path | count |
| --- | --- |
| `assets/tv_best_remotes/` | **1,245 `.ir` files**, 436 brand folders, 13 MB |
| everything else `.ir` | 5 (flipper `tv.ir` etc.) |

So the app already carries a **1,245-remote Flipper-IRDB subset** — the user's first link
(`UberGuidoZ/Flipper-IRDB`) is already inside Dolphy. Asset access from a plugin:

```python
android = self.api.getAndroid()
android.assetsList("tv_best_remotes")            # JSON [{"name","path","isDir"}]
android.assetsReadText("tv_best_remotes/…")      # raw text of a .ir file
```

### `.ir` file format (parsed by `IrRepository.parseIrText`, `IRRemotesScreen.kt`)

Blocks start at a `name:` line. Supported keys: `name`, `frequency`, `data` (raw timing
list in µs), `protocol`, `address`, `command`.

- **raw** (`type: raw`, `data: ...`) — used as-is.
- **protocol-encoded** (no `data`): Dolphy builds the timings itself for
  `NEC`, `NECEXT`, `NEC42`, `SAMSUNG32`, `KASEIKYO`, `RCA`, `PIONEER`, `SIRC`,
  `SIRC15`, `SIRC20`, `RC5`, `RC5X`, `RC6`. Carrier default overridden to 40 kHz for
  SIRC*/PIONEER / 36 kHz for RC5/RC6.

The exact pattern builders are in `IRRemotesScreen.kt` lines 306–552
(`buildPdwmPattern`, `buildManchesterPattern`, `reverseByte`, `bytesToIntLE`).

### How the app's own IR screen converges with plugins

`IrBackend.kt` runs **plugins first**: every transmission calls the
`infrared.transmit` action hook, then USB IR, then any plugin registered as service
`infrared.transmitter`, then the phone's `ConsumerIrManager`. That means a plugin
can *be* the transmitter (e.g. USB dongle) or intercept/override built-in sends:

```python
def on_plugin_load(self):
    self.hook_action("infrared.transmit", 20)   # or self.provide_service("infrared.transmitter", 10)

def hook_infrared_transmit(self, payload):
    # payload: name, frequency, pattern[], protocol, code, timings, route
    return None                                # let Dolphy continue
    # return {"handled": True, "result": True} # we sent it
    # return {"cancel": True}                  # block it
    # return {"payload": payload}              # modify then continue
```

Reference official example: `plugin-examples` / docs `ir_storm_hook.dolphyplugin`.

---

## 2. Will a universal-remote plugin work on Dolphy?

**Yes, with two different layers — and one hard requirement.**

| piece | available to a plugin? | where |
| --- | --- | --- |
| IR emitter check | yes | `api.getAndroid().irHasEmitter()` |
| Carrier frequency list | yes | `api.getAndroid().irCarrierFrequenciesJson()` |
| Transmit raw timings | yes | `api.getAndroid().irTransmit(freq, jarray(jint)(pattern))` |
| Read a `.ir` file from app assets | yes | `assetsList` / `assetsReadText` (1,245 already bundled) |
| Read a `.ir` file from user storage | yes | `api.getAndroid().filesRead(...)` (need user to copy it in) |
| Pre-installed **Universal remote** UI | as a plugin's own screen, **yes** — the plugin renders its own screen with `screen_main`; it does **not** replace Dolphy's built-in IR screen, but can hook it | `hook_screen(...)` on `other/ir_*` routes or `hook_action("infrared.transmit")` |
| Controlled device (TV/AC) | **the phone must have a real IR emitter** — most modern phones don't. Without a USB IR dongle (Dolphy supports USB IR via `UsbIrManager`) or a phone with `ConsumerIrManager.hasIrEmitter() == true`, nothing will transmit. | hardware |
| Android TV over Wi-Fi (no IR) | **not exposed** as a plugin bridge method. There is no `cast` / `androidTv` / `remote` API in `PluginAndroidApis` or the JS bridge; the app's own TV-over-Wi-Fi feature (if any) is not reachable from a plugin. A plugin could only attempt it through `root`/`shizuku`/raw sockets (not portable, not offered here). | — |

**Conclusion for the first plugin:** a **"Universal Remote (IRDB)"** plugin is feasible and
will run. It would:

1. `on_plugin_load` → `self.add_module("Universal Remote", …, icon="settings_remote", section="INFRARED")`
2. show a brand list read from `assetsList("tv_best_remotes")` (436 brands, 1,245 remotes)
3. tap a remote → `assetsReadText(path)` → **_parse the `.ir` in Python_** (port of the
   `parseIrText` protocol table above, or raw timings path)
4. render the buttons; tap → `api.getAndroid().irTransmit(freq, jarray(jint)(pattern))`
5. if `irHasEmitter()` is false → show a clear warning instead of silently failing
6. optionally register `hook_action("infrared.transmit", 20)` to log/intercept sends

**Caveat that must stay on the screen:** most phones without an emitter (and no USB
dongle attached) cannot transmit IR — the plugin will show the database and the buttons
but transmission only works on a phone with IR hardware or a USB IR transmitter.

The 1,245 built-in remotes mean the plugin does not need to ship the 13 MB database; if
the user later wants the full Flipper-IRDB, the same code reads any `*.ir` the user copies
into app storage via `filesRead()`.

---

## 3. What the first plugin would look like (and what I need from the user)

Nothing is blocked on the user for the IR part — the source is here and the IR API is
known. Ready to build **`dolphy_universal_remote.dolphyplugin`** with:

- 436 brands from `assets/tv_best_remotes` (no APK bloat, read from the app itself)
- `.ir` parser in Python matching Dolphy's own `parseIrText` protocol table
  (NEC/NECEXT/NEC42/SAMSUNG32/KASEIKYO/RCA/PIONEER/SIRC/SIRC15/SIRC20/RC5/RC5X/RC6 + raw)
- emitter check + clear message if the phone has no IR hardware
- optional hook on `infrared.transmit` to show/redirect sends

Only open question is scope, not capability:

1. **UI style** — Dolphy-native cards/rows (`ui.function_row`, `ui.segmented_list`) or more
   custom (searchable brand list, favourites row)?
2. **Database source** — built-in 1,245 remotes only, or also read extra `*.ir` files the
   user copies into app storage?
3. **AC units / protocols** — TVs/audio use the 12 protocols above. Air-conditioner
   remotes in Flipper-IRDB are mostly `type: raw` long timing lists; those still play
   through `irTransmit` but there are no AC state (temp/mode) controls in the plugin API.

---

## Reference file map (for plugin work)

```
app/src/main/python/dolphy_runtime.py              runtime: BasePlugin, UiFactory, session
app/src/main/java/com/droid/dolphy/plugin/PluginManager.kt     install, parseManifest, inferCapabilities
app/src/main/java/com/droid/dolphy/plugin/python/PythonPluginSession.kt   manifest parse, lifecycle
app/src/main/java/com/droid/dolphy/plugin/python/PythonPluginBridge.kt    self.api (Kotlin side)
app/src/main/java/com/droid/dolphy/plugin/js/JsPluginSession.kt           JS runtime (Rhino)
app/src/main/java/com/droid/dolphy/plugin/bridge/PluginDeviceApis.kt      api.getDevice()
app/src/main/java/com/droid/dolphy/plugin/bridge/PluginAndroidApis.kt     api.getAndroid() — ir*, assets*, files*, …
app/src/main/java/com/droid/dolphy/IrBackend.kt        IR dispatch order (plugin → USB → service → ConsumerIr)
app/src/main/java/com/droid/dolphy/IRRemotesScreen.kt  .ir parser + protocol pattern builders
app/src/main/assets/tv_best_remotes/                   1,245 .ir files, 436 brands
docs/plugins.html                                      plugin docs (mirrored in /tmp/dpl during analysis)
plugin-examples/                                       5 official examples (incl. integration_hooks, radio_lab)
```
