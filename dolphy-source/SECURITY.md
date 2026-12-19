# Security policy

Dolphy Enhanced is an open-source (GPL v3) Android research toolkit. This page
explains what the app can access, what it sends off the device, and how to check
a build for yourself. It exists because the project receives issues that call
the APK malware; most of those questions have the same answer, collected here.

## Reporting a vulnerability

Open a private security advisory on GitHub
(<https://github.com/cameleonnbss/dolphy-enhanced/security/advisories/new>) or
open a normal issue if the report does not need to stay private. Include the app
version, Android version, device and the steps to reproduce. Do not publish a
working exploit before a fix is available.

## Data the app collects

**None.** There is no analytics SDK, no crash reporter, no advertising library
and no account system. The app does not contact a server on its own.

Network traffic happens only when you start a feature that needs it:

| Feature | Destination |
|---|---|
| IR pack download | `github.com` release asset, only when you tap Download |
| AI module generator | the endpoint you type or pick yourself; the key is sent only there |
| LAN / camera / printer / TV modules | devices on your own network |
| QR spoofer, local chat, HID | a local server on your phone or a paired device |

The AI key is stored in app preferences, not in a shared location. Uninstalling
the app removes it.

## Permissions and why they exist

| Permission | Used by |
|---|---|
| `BLUETOOTH_SCAN`, `CONNECT`, `ADVERTISE` (with legacy Bluetooth permissions below Android 12) | BLE scanner, advertisers, Bluetooth modules |
| `ACCESS_FINE_LOCATION` | required by Android for BLE scanning below Android 12 |
| `NEARBY_WIFI_DEVICES`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE` | LAN discovery, Wi-Fi tools, local servers |
| `INTERNET`, `ACCESS_NETWORK_STATE` | IR pack download, local servers, AI endpoint you choose |
| `NFC` | read, write and emulation screens |
| `TRANSMIT_IR` | phones with an IR blaster |
| `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` | Bluetooth audio modules |
| `READ_CONTACTS` | writing a contact to an NFC tag, only after you pick one |
| `POST_NOTIFICATIONS` | foreground-service notification for long-running servers |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_DATA_SYNC`, `WAKE_LOCK` | keeps a local server or scan alive while the screen is off |
| `VIBRATE` | haptic feedback |
| Shizuku permissions | optional, only if Shizuku is installed and you grant access |

Permissions that earlier versions declared but never used (`CAMERA`,
`BODY_SENSORS`, `ACTIVITY_RECOGNITION`, media/storage reads, `WRITE_SETTINGS`,
`WRITE_SECURE_SETTINGS`, `TETHER_PRIVILEGED`, `ACCESS_COARSE_LOCATION`) were
removed in 3.7.

Root access is optional and is requested only by modules that need a raw socket
or a device node. A denied prompt does not block the rest of the app.

## Why antivirus engines flag the APK

- The app is **debug-signed** by default. Sideloaded, self-signed APKs are a
  common malware signal, and Play Protect warns about them.
- It ships **offensive research modules** (BLE advertising/spam, a Bluetooth
  L2CAP stress tool, an IR jammer, HID payloads). Some of these are illegal to
  use against other people's devices and engines classify the code patterns as
  hacktools.
- The **plugin system** downloads and executes Python/JavaScript/DEX code. That
  is a deliberate feature, not a hidden one, but it looks like a dropper to a
  scanner.
- The APK requests **NFC, Bluetooth, location and root access**, a combination
  that few legitimate apps ask for.

These are reasons to read the source and to run the app only on equipment you
own. They are not evidence of a hidden payload. The app has no obfuscated
native blob, no remote command channel, no SMS or accessibility abuse, and no
code that runs at boot without you starting it.

## Plugin trust model

A `.dolphyplugin` file is executable code with the permissions it declares.
Installing one is equivalent to installing an app. The manager:

1. copies the file into app-private storage,
2. shows a manifest and the inferred capabilities before install,
3. can disable all plugins with Safe Mode, which is enabled automatically after
   a crash caused by a plugin.

There is no signature check. Only install plugins from a source you trust, and
read the source first — it is plain text.

## Verify a build yourself

```bash
git clone https://github.com/cameleonnbss/dolphy-enhanced
cd dolphy-enhanced
gradle :app:assembleDebug        # or ./gradlew after 3.7
sha256sum app/build/outputs/apk/debug/app-debug.apk
```

Compare the checksum with the release asset. The CI log for the same commit
builds the same APK. Release APKs are signed with the debug key unless the
maintainer supplies `keystore.properties`.

## Scope

Use the app only on devices and networks you own or are explicitly authorised
to test. Jamming and disruption modules are present in the build; using them
against third parties is illegal in most countries.
