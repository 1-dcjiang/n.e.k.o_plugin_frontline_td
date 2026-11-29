import importlib
import importlib.util
import json
import sys
import tomllib
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_plugin_manifest_and_runtime_contract() -> None:
    manifest_path = ROOT / "plugin.toml"
    assert manifest_path.is_file()
    manifest = tomllib.loads(manifest_path.read_text(encoding="utf-8"))

    plugin = manifest["plugin"]
    assert plugin["id"] == "frontline_td"
    assert plugin["entry"] == "plugin.plugins.frontline_td:FrontlineTdPlugin"
    assert (ROOT / "static" / "index.html").is_file()

    panels = plugin["ui"]["panel"]
    assert any(
        p["entry"] == "static/index.html" and p["mode"] == "static" for p in panels
    )
    index_html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
    assert "/plugin-ui-sdk/display.js" in index_html
    assert 'id="root"' in index_html
    assert manifest["plugin_runtime"] == {"enabled": True, "auto_start": False}


def test_version_parity_across_manifests() -> None:
    plugin_toml = tomllib.loads((ROOT / "plugin.toml").read_text(encoding="utf-8"))
    pyproject_toml = tomllib.loads(
        (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    )
    package_json = json.loads(
        (ROOT / "frontend" / "package.json").read_text(encoding="utf-8")
    )

    plugin_ver = plugin_toml["plugin"]["version"]
    pyproject_ver = pyproject_toml["project"]["version"]
    frontend_ver = package_json["version"]
    assert plugin_ver == pyproject_ver == frontend_ver


def test_plugin_entry_point_imports_and_subclasses_base() -> None:
    if importlib.util.find_spec("plugin.sdk.plugin") is not None:
        sdk_mod = importlib.import_module("plugin.sdk.plugin")
        plugin_mod = importlib.import_module("plugin.plugins.frontline_td")
        cls = plugin_mod.FrontlineTdPlugin
        assert issubclass(cls, sdk_mod.NekoPluginBase)
        return

    class _StubNekoPluginBase:
        pass

    def _stub_neko_plugin(cls: type) -> type:
        return cls

    stub_pkg = types.ModuleType("plugin")
    stub_sdk = types.ModuleType("plugin.sdk")
    stub_sdk_plugin = types.ModuleType("plugin.sdk.plugin")
    stub_sdk_plugin.NekoPluginBase = _StubNekoPluginBase  # type: ignore[attr-defined]
    stub_sdk_plugin.neko_plugin = _stub_neko_plugin  # type: ignore[attr-defined]

    saved = {
        k: sys.modules.get(k)
        for k in ("plugin", "plugin.sdk", "plugin.sdk.plugin", "_frontline_td_smoke")
    }
    try:
        sys.modules["plugin"] = stub_pkg
        sys.modules["plugin.sdk"] = stub_sdk
        sys.modules["plugin.sdk.plugin"] = stub_sdk_plugin
        spec = importlib.util.spec_from_file_location(
            "_frontline_td_smoke", ROOT / "__init__.py"
        )
        assert spec is not None and spec.loader is not None
        module = importlib.util.module_from_spec(spec)
        sys.modules["_frontline_td_smoke"] = module
        spec.loader.exec_module(module)
        assert issubclass(module.FrontlineTdPlugin, _StubNekoPluginBase)
    finally:
        for k, prev in saved.items():
            if prev is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = prev
