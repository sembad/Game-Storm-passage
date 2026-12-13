import re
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
