import re
import subprocess
import unittest
import xml.etree.ElementTree as ET

from fastapi.testclient import TestClient

from main import TEMPLATE_PATH, app, render_game


class GameTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_blogger_template_remains_valid_xml(self):
        root = ET.parse(TEMPLATE_PATH).getroot()
        self.assertEqual(root.tag, "{http://www.w3.org/1999/xhtml}html")

    def test_game_is_served_as_html(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response.headers["content-type"])
        self.assertIn("<title>Storm Passage</title>", response.text)
        self.assertIn('<html lang="en"', response.text)
        self.assertIn("<canvas ", response.text)
        self.assertIn("<style>", response.text)
        self.assertNotIn("<?xml", response.text)
        self.assertNotIn("<b:", response.text)
        self.assertNotIn("</b:", response.text)

    def test_inline_scripts_and_textures_are_preserved(self):
        source = TEMPLATE_PATH.read_text(encoding="utf-8")
        scripts = r"<script\b[^>]*>.*?</script>"
        self.assertEqual(
            re.findall(scripts, render_game(), re.DOTALL),
            re.findall(scripts, source, re.DOTALL),
        )

    def test_water_effect_control_is_accessible_and_enabled_by_default(self):
        root = ET.parse(TEMPLATE_PATH).getroot()
        namespace = {"html": "http://www.w3.org/1999/xhtml"}
        control = root.find(".//html:input[@id='water-effects']", namespace)
        self.assertIsNotNone(control)
        self.assertEqual(control.get("type"), "checkbox")
        self.assertEqual(control.get("role"), "switch")
        self.assertIn("checked", control.attrib)
        for attribute in ("aria-labelledby", "aria-describedby"):
            target = root.find(f".//*[@id='{control.get(attribute)}']")
            self.assertIsNotNone(target)
            self.assertTrue("".join(target.itertext()).strip())

    def test_spray_intensity_has_a_label_and_safe_range(self):
        root = ET.parse(TEMPLATE_PATH).getroot()
        control = root.find(".//*[@id='spray-intensity']")
        self.assertIsNotNone(control)
        self.assertEqual(control.get("type"), "range")
        self.assertEqual(control.get("min"), "0")
        self.assertEqual(control.get("max"), "150")
        self.assertEqual(control.get("value"), "100")
        namespace = {"html": "http://www.w3.org/1999/xhtml"}
        self.assertIsNotNone(root.find(".//html:label[@for='spray-intensity']", namespace))

    def test_rescue_controls_are_keyboard_accessible(self):
        root = ET.parse(TEMPLATE_PATH).getroot()
        for control_id, shortcut in (("assist-button", "Q"), ("sos-button", "B")):
            with self.subTest(control_id=control_id):
                control = root.find(f".//*[@id='{control_id}']")
                self.assertEqual(control.get("type"), "button")
                self.assertEqual(control.get("aria-keyshortcuts"), shortcut)
                self.assertTrue("".join(control.itertext()).strip())

    def test_game_javascript_is_valid(self):
        source = TEMPLATE_PATH.read_text(encoding="utf-8")
        scripts = re.findall(r"<script\b([^>]*)>(.*?)</script>", source, re.DOTALL)
        self.assertGreater(len(scripts), 0)
        for index, (attributes, script) in enumerate(scripts):
            if "application/octet-stream" in attributes:
                continue
            with self.subTest(script=index):
                result = subprocess.run(
                    ["node", "--check", "--input-type=module"],
                    input=script,
                    text=True,
                    capture_output=True,
                    timeout=30,
                    check=False,
                )
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_maritime_simulation(self):
        result = subprocess.run(
            ["node", "--test", str(TEMPLATE_PATH.parent / "tests" / "test_maritime.mjs")],
            text=True,
            capture_output=True,
            timeout=30,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_game_keeps_a_single_renderer_canvas(self):
        root = ET.parse(TEMPLATE_PATH).getroot()
        self.assertEqual(len(root.findall(".//{http://www.w3.org/1999/xhtml}canvas")), 1)

    def test_health_check(self):
        response = self.client.get("/healthz")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_head_is_supported(self):
        response = self.client.head("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"")

    def test_response_headers(self):
        for path in ("/", "/healthz", "/missing"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.headers["x-content-type-options"], "nosniff")
                self.assertEqual(
                    response.headers["referrer-policy"],
                    "strict-origin-when-cross-origin",
                )
                self.assertEqual(
                    response.headers["strict-transport-security"],
                    "max-age=63072000",
                )

    def test_game_is_compressed(self):
        response = self.client.get("/", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(response.headers["content-encoding"], "gzip")
        self.assertIn("Accept-Encoding", response.headers["vary"])

    def test_repository_files_are_not_public(self):
        for path in (
            "/.env.development.local",
            "/.git/config",
            "/pyproject.toml",
            "/main.py",
            "/storm-passage-inline-template.xml",
            "/../.env.development.local",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 404)


if __name__ == "__main__":
    unittest.main()
