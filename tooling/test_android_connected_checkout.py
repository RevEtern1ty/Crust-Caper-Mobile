"""Regression tests for the locally installed Android checkout verifier."""

from importlib.util import module_from_spec, spec_from_file_location
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile


spec = spec_from_file_location("android_connected_checkout", Path(__file__).with_name("android-connected-checkout.py"))
checkout = module_from_spec(spec)
spec.loader.exec_module(checkout)


class VerifyApkTest(unittest.TestCase):
    def verify(self, overrides):
        restaurant = {
            "profile": "local",
            "apiBaseUrl": "http://127.0.0.1:18080/api/v1",
            "storeId": "kigali",
            "pspHosts": [],
            **overrides,
        }
        with TemporaryDirectory() as directory:
            apk = Path(directory) / "test.apk"
            with ZipFile(apk, "w") as archive:
                archive.writestr("assets/index.android.bundle", b"fixture")
                archive.writestr("assets/app.config", json.dumps({"extra": {"restaurant": restaurant}}))
            with patch.object(checkout, "run_command", return_value=b"package: name='com.crustcaper.mobile.local'"):
                return checkout.verify_apk(apk, "aapt", 18080, api_host="127.0.0.1")

    def test_accepts_legacy_profile_without_web_setting(self):
        self.assertEqual(self.verify({})["bundleBytes"], 7)

    def test_accepts_current_profile_with_web_checkout_disabled(self):
        self.assertEqual(self.verify({"webCheckout": False})["bundleBytes"], 7)

    def test_rejects_web_checkout_enabled_or_wrong_value_type(self):
        for value in (True, 0, None, "", "false"):
            with self.subTest(value=value), self.assertRaises(checkout.SmokeFailure):
                self.verify({"webCheckout": value})

    def test_still_rejects_a_different_api_or_extra_runtime_settings(self):
        for overrides in (
            {"apiBaseUrl": "http://127.0.0.1:18081/api/v1"},
            {"webCheckout": False, "pushProjectId": "unexpected"},
        ):
            with self.subTest(overrides=overrides), self.assertRaises(checkout.SmokeFailure):
                self.verify(overrides)


class StageApkTest(unittest.TestCase):
    def test_only_verified_staged_bytes_can_reach_package_manager(self):
        for matches in (True, False):
            with self.subTest(matches=matches):
                emulator = checkout.Emulator.__new__(checkout.Emulator)
                emulator.adb_run = Mock(side_effect=[b"", b"expected" if matches else b"wrong"])
                emulator.shell = Mock(return_value=b"Success")
                digest = hashlib.sha256(b"expected").hexdigest()
                if matches:
                    self.assertEqual(emulator.install_staged(Path("local.apk"), digest, ["-r"]), "Success")
                else:
                    with self.assertRaisesRegex(checkout.SmokeFailure, "Staged APK bytes"):
                        emulator.install_staged(Path("local.apk"), digest, ["-r"])
                path = emulator.adb_run.call_args_list[0].args[2]
                self.assertRegex(path, r"^/data/local/tmp/crustcaper-checkout-[a-f0-9]{32}\.apk$")
                self.assertEqual(emulator.adb_run.call_args_list[1].args, ("exec-out", "cat", path))
                expected = [("pm", "install", "-r", path)] if matches else []
                self.assertEqual([c.args for c in emulator.shell.call_args_list], expected + [("rm", "-f", path)])


if __name__ == "__main__":
    unittest.main()
