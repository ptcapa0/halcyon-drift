# Halcyon Drift

Infinite, serene first-person (POV) 3D open-world nature exploration built for mobile Android and desktop browsers with real-world walking, swimming/diving, and aerodynamic flight physics.

**Play Live:** [https://ptcapa0.github.io/halcyon-drift/](https://ptcapa0.github.io/halcyon-drift/)

## Highlights

- **Infinite Procedural Novelty**: Every new world seed generates a unique **World Genome** combining 7 atmospheric palettes (*Halcyon Azure*, *Solstice Gold*, *Sakura Dawn*, *Fjord Mist*, *Veridian Atoll*, *Canyon Amber*, *Aurora Dusk*), 6 geological terrain archetypes (*Alpine Fjords*, *Emerald Archipelago*, *Highland Valleys*, *Mesa Canyons*, *Glacial Mirrors*, *Cloud-Spire Sanctuary*), synchronized Gerstner ocean waves, prevailing wind & ridge-lift fields, thermals, and a generative musical scale.
- **120 Hz Real-World Physics Engine**:
  - **Walk & Climb**: Slope-tangent projection, biome friction, steep cliff slide, coyote-time jump, and seamless wing spread takeoff.
  - **Swim & Dive**: Archimedes buoyancy (`ρ_water = 1025 kg/m³`) synchronized with animated waves, quadratic hydrodynamic drag, underwater 3D diving with Snell's window & coral reefs, shoreline walk-out, and ocean breach straight into flight.
  - **Soar & Supersonic Flight**: ISA-scaled air density and speed of sound, real Angle of Attack lift/induced/wave drag, Zen hover cushion at near-zero throttle, dynamic turn banking, thermal updraft surfing, safe flare landings, and Mach 2.0 stratospheric flight.
- **Simple Android-First Controls**:
  - **Left Thumb**: Floating translucent glide/stride stick.
  - **Right Thumb**: Smooth inertia look (plus optional **Gyro Tilt Look**).
  - **Right Edge Ribbon**: Continuous tactile velocity dial from Stroll/Float/Zen Hover up to Mach 2.0+.
  - **Two Pills**: `↑` Jump/Ascend/Fly & `↓` Crouch/Dive/Descend.
  - **Installable Android PWA**: Offline Service Worker precache, fullscreen display mode, and Screen Wake Lock.

## Install on Android

1. Open [https://ptcapa0.github.io/halcyon-drift/](https://ptcapa0.github.io/halcyon-drift/) in Chrome on Android.
2. Tap **Install Android App** on the welcome card (or Chrome menu `⋮` → **Install app** / **Add to Home screen**).

## Local Development & Verification

```bash
npm install
npm run dev          # Start Vite dev server
npm test             # Run deterministic engine & physics unit tests
npm run physics:stress  # Run 5,000-case randomized physics stress suite
npm run build        # Build dist/client & generate verified precache Service Worker
python3 tests/playtest.py  # Run headless WebGL2 mobile & desktop Playwright smoke test
```
