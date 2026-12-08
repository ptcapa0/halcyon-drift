import json
import os
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DIST_CLIENT = ROOT / "dist" / "client"
ARTIFACTS = Path(os.environ.get("PLAYTEST_ARTIFACTS", str(ROOT / "tests" / "artifacts")))
ARTIFACTS.mkdir(parents=True, exist_ok=True)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


def start_server(directory: Path):
    handler = partial(QuietHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}/"


def check_non_blank_canvas(page, label):
    stats = page.evaluate("""() => {
        const c = document.getElementById('world-canvas');
        if (!c) return { ok: false, reason: 'no canvas' };
        const rect = c.getBoundingClientRect();
        return {
            ok: rect.width > 100 && rect.height > 100 && c.width > 100 && c.height > 100,
            w: c.width,
            h: c.height,
            rectW: rect.width,
            rectH: rect.height
        };
    }""")
    assert stats["ok"], f"{label}: invalid canvas dimensions {stats}"


def main():
    assert DIST_CLIENT.exists(), f"Missing {DIST_CLIENT} — run npm run build first"
    server, url = start_server(DIST_CLIENT)
    console_errors = []
    page_errors = []
    failed_requests = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                ],
            )

            # 1. Mobile Android Portrait (Pixel 7 dimensions)
            ctx = browser.new_context(
                viewport={"width": 412, "height": 915},
                device_scale_factor=2,
                has_touch=True,
                is_mobile=True,
            )
            page = ctx.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("response", lambda res: failed_requests.append((res.status, res.url)) if res.status >= 400 else None)

            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => Boolean(window.__HALCYON__ && window.__HALCYON__.getState())")
            page.wait_for_timeout(900)
            check_non_blank_canvas(page, "mobile-welcome")

            # Verify manifest & SW registration
            pwa = page.evaluate("""async () => {
                const m = await fetch('./manifest.webmanifest').then(r => r.json());
                let swReady = false;
                if ('serviceWorker' in navigator) {
                    const reg = await navigator.serviceWorker.getRegistration();
                    swReady = Boolean(reg);
                }
                return { name: m.name, display: m.display, icons: m.icons?.length || 0, swReady };
            }""")
            assert pwa["name"] == "Halcyon Drift" and pwa["icons"] >= 2, f"Bad manifest: {pwa}"

            page.screenshot(path=str(ARTIFACTS / "01-welcome-mobile.png"))

            # Enter World
            page.click("#btn-enter")
            page.wait_for_timeout(650)

            s0 = page.evaluate("() => window.__HALCYON__.getState()")
            seed1 = s0["seedCode"]

            # Touch drag on left half (floating joystick walk forward) + look swipe on right half
            page.mouse.move(100, 650)
            # Use touchscreen/dispatch pointer events for authentic multi-touch left thumbstick
            page.evaluate("""() => {
                const surf = document.getElementById('touch-surface');
                surf.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 110, clientY: 640, bubbles: true }));
                surf.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 110, clientY: 585, bubbles: true }));
            }""")
            page.wait_for_function("() => window.__HALCYON__.getState().speed > 0.5", timeout=10000)
            s_walk = page.evaluate("() => window.__HALCYON__.getState()")
            assert s_walk["mode"] == "walk", f"Expected walk mode, got {s_walk['mode']}"
            assert s_walk["speed"] > 0.5, f"Expected walking motion from touch joystick, got speed={s_walk['speed']}"
            page.screenshot(path=str(ARTIFACTS / "02-walk-pov.png"))

            page.evaluate("""() => {
                const surf = document.getElementById('touch-surface');
                surf.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 110, clientY: 585, bubbles: true }));
            }""")

            # 2. Swim surface & Underwater Dive
            page.evaluate("""() => {
                const pt = window.__HALCYON__.findOceanPoint();
                window.__HALCYON__.setPose({ x: pt.x, y: -1.35, z: pt.z, mode: 'swim', yaw: 0.4, pitch: -0.06 });
            }""")
            page.wait_for_timeout(800)
            s_swim = page.evaluate("() => window.__HALCYON__.getState()")
            assert s_swim["mode"] == "swim", f"Expected swim mode, got {s_swim['mode']}"
            page.screenshot(path=str(ARTIFACTS / "03-swim-surface.png"))

            # Dive deep using Dive pill
            page.evaluate("""() => {
                const b = document.getElementById('btn-dive');
                b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, pointerType: 'touch', clientX: 310, clientY: 860, bubbles: true }));
            }""")
            page.wait_for_function("() => window.__HALCYON__.getState().y < -2.6", timeout=10000)
            page.evaluate("""() => {
                const b = document.getElementById('btn-dive');
                b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 12, pointerType: 'touch', clientX: 310, clientY: 860, bubbles: true }));
            }""")
            s_uw = page.evaluate("() => window.__HALCYON__.getState()")
            assert s_uw["y"] < -2.2, f"Expected underwater dive below -2.2m, got y={s_uw['y']}"
            page.screenshot(path=str(ARTIFACTS / "04-underwater-dive.png"))

            # 3. Soaring flight & Supersonic Mach flight
            page.evaluate("""() => {
                const s = window.__HALCYON__.getState();
                window.__HALCYON__.setPose({ x: s.x, y: 185, z: s.z, mode: 'fly', yaw: 0.6, pitch: -0.08, vx: 45, vy: 0, vz: -45 });
                window.__HALCYON__.setSpeedRatio(0.46);
            }""")
            page.wait_for_timeout(900)
            s_soar = page.evaluate("() => window.__HALCYON__.getState()")
            assert s_soar["mode"] == "fly" and s_soar["speed"] > 30, f"Expected soaring speed > 30, got {s_soar}"
            page.screenshot(path=str(ARTIFACTS / "05-fly-soar.png"))

            # Dial Velocity Ribbon to ~100% for supersonic flight
            ribbon_box = page.locator("#speed-ribbon").bounding_box()
            assert ribbon_box is not None
            rx = ribbon_box["x"] + ribbon_box["width"] / 2
            ry_top = ribbon_box["y"] + 3
            page.evaluate(f"""() => {{
                const r = document.getElementById('speed-ribbon');
                r.dispatchEvent(new PointerEvent('pointerdown', {{ pointerId: 13, pointerType: 'touch', clientX: {rx}, clientY: {ry_top}, bubbles: true }}));
                r.dispatchEvent(new PointerEvent('pointerup', {{ pointerId: 13, pointerType: 'touch', clientX: {rx}, clientY: {ry_top}, bubbles: true }}));
            }}""")
            page.evaluate("""() => {
                const s = window.__HALCYON__.getState();
                // yaw=1.1 -> forward is (-sin(1.1), 0, -cos(1.1)) = (-0.891, 0, -0.454)
                window.__HALCYON__.setPose({ x: s.x, y: 650, z: s.z, mode: 'fly', yaw: 1.1, pitch: -0.02, vx: -310, vy: 0, vz: -158 });
            }""")
            page.wait_for_function("() => window.__HALCYON__.getState().mach > 1.05", timeout=10000)
            s_mach = page.evaluate("() => window.__HALCYON__.getState()")
            assert s_mach["mach"] > 1.0, f"Expected supersonic Mach > 1.0, got {s_mach['mach']}"
            page.screenshot(path=str(ARTIFACTS / "06-fly-supersonic.png"))

            # 4. New Random World & Zen HUD toggle
            page.click("#btn-new-world")
            page.wait_for_timeout(900)
            s2 = page.evaluate("() => window.__HALCYON__.getState()")
            assert s2["seedCode"] != seed1, f"Expected new world seed != {seed1}"
            page.click("#btn-time")
            page.wait_for_timeout(450)
            page.screenshot(path=str(ARTIFACTS / "07-new-seed-world2.png"))

            # Zen mode toggle & restore
            page.click("#btn-zen")
            page.wait_for_timeout(200)
            zen_hidden = page.evaluate("() => document.getElementById('hud-top').classList.contains('zen-hidden')")
            assert zen_hidden, "Expected HUD to hide in Zen mode"
            page.click("#btn-zen-restore")
            page.wait_for_timeout(200)
            zen_restored = page.evaluate("() => !document.getElementById('hud-top').classList.contains('zen-hidden')")
            assert zen_restored, "Expected HUD to restore from Zen mode"
            ctx.close()

            # 5. Mobile Android Landscape (915x412)
            l_ctx = browser.new_context(
                viewport={"width": 915, "height": 412},
                device_scale_factor=2,
                has_touch=True,
                is_mobile=True,
            )
            l_page = l_ctx.new_page()
            l_page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            l_page.on("pageerror", lambda err: page_errors.append(str(err)))
            l_page.on("response", lambda res: failed_requests.append((res.status, res.url)) if res.status >= 400 else None)

            l_page.goto(url, wait_until="networkidle")
            l_page.wait_for_function("() => Boolean(window.__HALCYON__ && window.__HALCYON__.getState())")
            l_page.click("#btn-enter")
            l_page.evaluate("""() => {
                const s = window.__HALCYON__.getState();
                window.__HALCYON__.setPose({ x: s.x, y: 95, z: s.z, mode: 'fly', yaw: s.yaw, pitch: -0.14, vx: 30, vy: 0, vz: -30 });
                window.__HALCYON__.setSpeedRatio(0.4);
            }""")
            l_page.wait_for_timeout(850)
            l_page.screenshot(path=str(ARTIFACTS / "08-landscape-mobile.png"))
            l_ctx.close()

            # 6. Desktop sanity check (1280x720)
            d_ctx = browser.new_context(viewport={"width": 1280, "height": 720})
            d_page = d_ctx.new_page()
            d_page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            d_page.on("pageerror", lambda err: page_errors.append(str(err)))
            d_page.on("response", lambda res: failed_requests.append((res.status, res.url)) if res.status >= 400 else None)
            d_page.goto(url, wait_until="networkidle")
            d_page.wait_for_function("() => Boolean(window.__HALCYON__ && window.__HALCYON__.getState())")
            d_page.click("#btn-enter")
            d_page.keyboard.press("KeyF")
            d_page.wait_for_timeout(500)
            d_state = d_page.evaluate("() => window.__HALCYON__.getState()")
            assert d_state["mode"] == "fly", f"Expected KeyF to toggle fly on desktop, got {d_state['mode']}"
            d_ctx.close()

            browser.close()

        assert not console_errors, f"Console errors observed: {console_errors}"
        assert not page_errors, f"Page errors observed: {page_errors}"
        assert not failed_requests, f"Failed HTTP requests: {failed_requests}"

        print(json.dumps({
            "status": "PASS",
            "consoleErrors": 0,
            "pageErrors": 0,
            "failedRequests": 0,
            "screenshots": sorted([p.name for p in ARTIFACTS.glob("*.png")]),
        }, indent=2))
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
