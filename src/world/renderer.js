import * as THREE from 'three';

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.worldRoot = new THREE.Group();
    this.scene.add(this.worldRoot);

    this.camera = new THREE.PerspectiveCamera(66, 1, 0.2, 16000);
    this.camera.rotation.order = 'YXZ';

    // Floating origin offset in world meters (snapped to 60m grid)
    this.originX = 0;
    this.originZ = 0;

    // Adaptive DPR governor for mobile GPU efficiency
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const glName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(glName);
    this.maxDpr = isSoftwareGl ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.75);
    this.currentDpr = this.maxDpr;
    this.avgFrameMs = 16.6;
    this._dprCooldown = 0;

    this.resize();
  }

  resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(w, h, false);
  }

  updatePerformance(frameDt) {
    const ms = Math.min(100, frameDt * 1000);
    this.avgFrameMs = this.avgFrameMs * 0.92 + ms * 0.08;
    this._dprCooldown = Math.max(0, this._dprCooldown - frameDt);

    if (this._dprCooldown <= 0) {
      if (this.avgFrameMs > 25.0 && this.currentDpr > 0.9) {
        this.currentDpr = Math.max(0.85, this.currentDpr - 0.15);
        this.renderer.setPixelRatio(this.currentDpr);
        this._dprCooldown = 1.5;
      } else if (this.avgFrameMs < 13.5 && this.currentDpr < this.maxDpr) {
        this.currentDpr = Math.min(this.maxDpr, this.currentDpr + 0.1);
        this.renderer.setPixelRatio(this.currentDpr);
        this._dprCooldown = 2.5;
      }
    }
  }

  rebaseIfNeeded(worldX, worldZ) {
    const dx = worldX - this.originX;
    const dz = worldZ - this.originZ;
    if (dx * dx + dz * dz > 720 * 720) {
      this.originX = Math.round(worldX / 60) * 60;
      this.originZ = Math.round(worldZ / 60) * 60;
      return true;
    }
    return false;
  }

  syncCamera(state, frameDt) {
    this.camera.position.set(
      state.x - this.originX,
      state.eyeY,
      state.z - this.originZ
    );
    this.camera.rotation.y = state.yaw;
    this.camera.rotation.x = state.pitch;
    this.camera.rotation.z = state.roll;

    // Subtle speed-based FOV expansion + underwater narrowing
    let targetFov = 66;
    if (state.mode === 'fly') {
      const speedNorm = Math.min(1, state.speed / 550);
      targetFov = 68 + 24 * Math.pow(speedNorm, 0.7);
    } else if (state.mode === 'swim' && state.eyeDepth > 0.05) {
      targetFov = 60;
    } else if (state.mode === 'walk') {
      targetFov = 65 + Math.min(8, state.speed * 0.35);
    }
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, frameDt * 6.5);
      this.camera.updateProjectionMatrix();
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
