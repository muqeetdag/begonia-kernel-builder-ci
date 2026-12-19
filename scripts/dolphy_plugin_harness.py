"""Runs a .dolphyplugin against a fake Dolphy host to catch runtime errors before install.

The metadata block and class are the plugin's own code; only BasePlugin, the ui factory
and api/device are mocked. If every screen renders without raising, the plugin's Python
is consistent with the documented signatures.
"""
import json, sys, traceback


class UiFactory:
    def __init__(self):
        self.calls = []
    def __getattr__(self, name):
        def f(*args, **kwargs):
            self.calls.append(name)
            return {"type": name, "args": [str(a)[:60] for a in args]}
        return f


class Device:
    def wifiIsEnabled(self): return True
    def wifiStartScan(self, force=False): return True
    def wifiScanResultsJson(self, *a): return json.dumps([
        {"ssid": "HomeNet", "bssid": "aa:bb:cc:dd:ee:ff", "rssi": -55, "frequency": 2437,
         "capabilities": "[WPA2-PSK-CCMP][ESS]"},
        {"ssid": "", "bssid": "11:22:33:44:55:66", "rssi": -80, "frequency": 5180, "capabilities": ""},
    ])
    def wifiConnectionInfoJson(self): return json.dumps({"ssid": "HomeNet", "gateway": "192.168.1.1", "ip": "192.168.1.20", "rssi": -52, "linkSpeed": 433})
    def wifiIs5GHzBandSupported(self): return True
    def wifiOpenSettings(self): pass
    def btIsEnabled(self): return True
    def pingHost(self, host, timeout, cb): cb("PING 192.168.1.1\n64 bytes time=18.4 ms")
    def portScan(self, host, ports, timeout, cb): cb(json.dumps({"open": [{"port": 80, "open": True}, {"port": 443, "open": True}]}))
    def tcpReachable(self, host, port, timeout, cb): cb(True)
    def nfcCapabilitiesJson(self): return json.dumps({"available": True, "enabled": True})
    def nfcLastTagJson(self): return json.dumps({"id": "04A1B2C3", "tech": ["NfcA", "Ndef"]})
    def nfcReadNdef(self, cb): cb(json.dumps({"records": [{"type": "text", "text": "hello"}]}))
    def deviceInfoJson(self): return json.dumps({"model": "Pixel 7", "android": "14"})
    def pingHost(self, host, timeout, cb): cb("time=12.5 ms")


class Android:
    def batteryJson(self): return json.dumps({"level": 82, "charging": False})
    def sensorsListJson(self): return json.dumps([{"name": "Accelerometer", "vendor": "Bosch", "type": 1}])
    def hasFeature(self, key): return key in ("nfc", "wifi", "bluetooth_le")
    def hasPermission(self, name): return "LOCATION" in name


class Api:
    def __init__(self): self.scan_cb = None
    def getDevice(self): return Device()
    def getAndroid(self): return Android()
    def bleStartScan(self, scan_id, cb, batch=350, maxdev=128):
        self.scan_cb = cb
        cb(json.dumps([
            {"address": "AA:BB:CC:DD:EE:01", "name": "Mi Band 7", "rssi": -62},
            {"address": "AA:BB:CC:DD:EE:02", "name": "", "rssi": -70, "manufacturerData": "4c000215"},
        ]))
        return True
    def bleStopScan(self, scan_id): return True


class BasePlugin:
    def __init__(self):
        self._api = Api(); self._ui = UiFactory()
        self.log = []
    @property
    def api(self): return self._api
    @property
    def ui(self): return self._ui
    def add_module(self, **kw): self.log.append(("module", kw))
    def navigate(self, screen): self.log.append(("nav", screen))
    def navigate_app(self, route): self.log.append(("navapp", route))
    def refresh(self): self.log.append(("refresh",))
    def toast(self, text): self.log.append(("toast", text))
    def get_setting(self, k, d=None): return d
    def set_setting(self, k, v): return True


def load(path):
    src = open(path, encoding="utf-8").read()
    ns = {"BasePlugin": BasePlugin, "__name__": "dolphy_plugin"}
    exec(compile(src, path, "exec"), ns)
    return ns


def run(path):
    print("=" * 70)
    print(path)
    ns = load(path)
    # find the plugin class: any class that is a BasePlugin subclass and isn't BasePlugin
    classes = [v for v in ns.values() if isinstance(v, type) and issubclass(v, BasePlugin) and v is not BasePlugin]
    if not classes:
        print("  FAIL: no BasePlugin subclass found"); return False
    cls = classes[0]
    inst = cls()
    ok = True
    try:
        if hasattr(inst, "on_plugin_load"): inst.on_plugin_load()
        print("  loaded; registered:", [a for a in inst.log if a[0] == 'module'][:1])
        # render every documented screen
        ui = UiFactory(); api = inst.api
        for name in dir(inst):
            if name.startswith("screen_"):
                getattr(inst, name)(ui, api, {})
                print("  rendered", name, "->", len(ui.calls), "ui calls")
        # exercise callbacks the UI exposes
        for attr in ("start_scan", "stop_scan", "run_ping", "run_ports", "refresh_wifi",
                     "refresh_tag", "read_ndef", "reload", "compute", "guess_gateway",
                     "set_host", "set_input"):
            if hasattr(inst, attr):
                fn = getattr(inst, attr)
                try:
                    if attr in ("set_host", "set_input"):
                        fn("192.168.1.1" if attr == "set_host" else "10.0.0.0/8")
                    else:
                        fn()
                except Exception as e:
                    print("  FAIL in", attr, ":", e); ok = False
        if hasattr(inst, "on_plugin_unload"): inst.on_plugin_unload()
        print("  OK" if ok else "  issues above")
    except Exception:
        traceback.print_exc(); ok = False
    return ok


if __name__ == "__main__":
    results = [run(p) for p in sys.argv[1:]]
    print("=" * 70)
    print("passed", sum(results), "of", len(results))
