"""Run with Python Playwright and Chromium against a local MedAtlas HTTP server."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

with sync_playwright() as pw, TemporaryDirectory() as tmp:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
    for width in (1280, 390, 320):
        page = browser.new_page(viewport={"width": width, "height": 850})
        page.route("https://**", lambda route: route.abort())
        page.goto(os.getenv("ATLAS_URL", "http://localhost:8081/"))
        page.wait_for_selector(".a-card", timeout=5000)
        page.set_default_timeout(3500)
        assert page.evaluate("roomRoot.scrollWidth <= innerWidth")
        page.fill("#aQuery", "than kinh")
        assert page.locator(".a-card").count() == 2
        page.locator(".a-star").first.click()
        page.click("#aPinned")
        assert page.locator(".a-card").count() == 1
        sample = page.screenshot()
        page.click("#aLab")
        page.set_input_files("#atlasLab input", {"name": "mock.png", "mimeType": "image/png", "buffer": sample})
        box = page.wait_for_selector("#atlasLab canvas").bounding_box()
        page.mouse.move(box["x"] + 10, box["y"] + 10)
        page.mouse.down()
        page.mouse.move(box["x"] + 40, box["y"] + 50)
        page.mouse.up()
        page.click("#turn")
        page.keyboard.press("Control+z")
        assert "· 0° · 1 nét" in page.inner_text("#atlasLab [role=status]")
        page.keyboard.press("Control+Shift+z")
        assert "90° · 1 nét" in page.inner_text("#atlasLab [role=status]")
        with page.expect_download(timeout=12000) as download:
            page.click("#atlasLab #save")
        png = Path(tmp) / "export.png"
        download.value.save_as(png)
        data = png.read_bytes()
        assert int.from_bytes(data[16:20], "big") == 850
        assert int.from_bytes(data[20:24], "big") == width
        page.click("#dismiss")
        page.click(".a-open")
        page.wait_for_selector("body.is-book-open")
        assert not page.is_visible("#atlas")
        page.keyboard.press("Escape")
        page.click("#aToggle")
        assert page.is_visible("#booksRow")
        page.click("#aToggle")
        page.click("#btnThemeToggle")
        page.reload()
        page.click("#aPinned")
        assert page.locator(".a-card").count() == 1
        print(width, "passed")
        page.close()
    browser.close()
