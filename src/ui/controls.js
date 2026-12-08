function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function createControls({
  touchSurface,
  joystickRing,
  joystickKnob,
  speedRibbon,
  speedFill,
  speedThumb,
  velocityBand,
  btnAscend,
  btnDive,
  onFirstInteract,
  onNewWorld,
  onCycleTime,
  onToggleZen,
  onToggleFly,
}) {
  const MAX_STICK_RADIUS = 54;

  let movePointerId = null;
  let stickOriginX = 0;
  let stickOriginY = 0;
  let touchMoveX = 0;
  let touchMoveY = 0;

  let lookPointerId = null;
  let lastLookX = 0;
  let lastLookY = 0;
  let lookVelYaw = 0;
  let lookVelPitch = 0;
  let pendingYaw = 0;
  let pendingPitch = 0;

  let ribbonPointerId = null;
  let speedRatio = 0.28;
  let lastBandIndex = -1;

  let ascendHeld = false;
  let diveHeld = false;
  let jumpQueued = false;

  let gyroEnabled = false;
  let gyroRefBeta = null;
  let gyroRefGamma = null;
  let gyroYawOffset = 0;
  let gyroPitchOffset = 0;

  const keys = new Set();

  function getSpeedBandLabel(mode, r) {
    if (mode === 'walk') {
      if (r < 0.2) return 'STROLL';
      if (r < 0.5) return 'JOG';
      if (r < 0.8) return 'SPRINT';
      return 'STRIDE';
    }
    if (mode === 'swim') {
      if (r < 0.2) return 'FLOAT';
      if (r < 0.55) return 'SWIM';
      if (r < 0.82) return 'GLIDE';
      return 'DOLPHIN';
    }
    if (r < 0.08) return 'HOVER';
    if (r < 0.34) return 'GLIDE';
    if (r < 0.58) return 'SOAR';
    if (r < 0.80) return 'JET';
    return 'MACH';
  }

  let hasUserGesture = false;

  function updateRibbonUI(mode = 'walk', allowVibrate = false) {
    const pct = Math.round(speedRatio * 100);
    speedFill.style.height = `${Math.max(4, pct)}%`;
    speedThumb.style.bottom = `${pct}%`;
    speedRibbon.setAttribute('aria-valuenow', String(pct));
    velocityBand.textContent = getSpeedBandLabel(mode, speedRatio);

    const bandIdx = Math.floor(speedRatio * 4.99);
    if (bandIdx !== lastBandIndex) {
      lastBandIndex = bandIdx;
      const active = typeof navigator !== 'undefined' && (!navigator.userActivation || navigator.userActivation.hasBeenActive);
      if (allowVibrate && hasUserGesture && active && typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(7);
      }
    }
  }

  function setSpeedRatio(r, mode = 'walk', allowVibrate = false) {
    speedRatio = clamp(r, 0, 1);
    updateRibbonUI(mode, allowVibrate);
  }

  function updateJoystickVisual(dx, dy) {
    joystickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  function capturePointer(el, pointerId) {
    try {
      el.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic or non-active pointer capture attempts
    }
  }

  // Multi-touch playfield surface: Left = floating joystick, Right = smooth look
  touchSurface.addEventListener('pointerdown', (e) => {
    hasUserGesture = true;
    onFirstInteract?.();
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const isLeftHalf = e.clientX < window.innerWidth * 0.48;
    if (isLeftHalf && movePointerId === null && e.pointerType !== 'mouse') {
      movePointerId = e.pointerId;
      stickOriginX = e.clientX;
      stickOriginY = e.clientY;
      touchMoveX = 0;
      touchMoveY = 0;
      joystickRing.style.left = `${stickOriginX}px`;
      joystickRing.style.top = `${stickOriginY}px`;
      joystickRing.classList.remove('hidden');
      updateJoystickVisual(0, 0);
      capturePointer(touchSurface, e.pointerId);
    } else if (lookPointerId === null) {
      lookPointerId = e.pointerId;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
      lookVelYaw = 0;
      lookVelPitch = 0;
      capturePointer(touchSurface, e.pointerId);
    }
  });

  touchSurface.addEventListener('pointermove', (e) => {
    if (e.pointerId === movePointerId) {
      const dx = e.clientX - stickOriginX;
      const dy = e.clientY - stickOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, MAX_STICK_RADIUS);
      const scale = dist > 1e-3 ? clamped / dist : 0;
      const cx = dx * scale;
      const cy = dy * scale;
      updateJoystickVisual(cx, cy);

      const norm = clamped / MAX_STICK_RADIUS;
      if (norm < 0.08) {
        touchMoveX = 0;
        touchMoveY = 0;
      } else {
        const active = (norm - 0.08) / 0.92;
        touchMoveX = (cx / MAX_STICK_RADIUS) * (active / norm);
        touchMoveY = -(cy / MAX_STICK_RADIUS) * (active / norm);
      }
    } else if (e.pointerId === lookPointerId) {
      const dx = e.clientX - lastLookX;
      const dy = e.clientY - lastLookY;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
      const sens = e.pointerType === 'mouse' ? 0.0032 : 0.0044;
      const dYaw = -dx * sens;
      const dPitch = -dy * sens;
      pendingYaw += dYaw;
      pendingPitch += dPitch;
      lookVelYaw = dYaw * 14.0;
      lookVelPitch = dPitch * 14.0;
    }
  });

  function releasePointer(e) {
    if (e.pointerId === movePointerId) {
      movePointerId = null;
      touchMoveX = 0;
      touchMoveY = 0;
      joystickRing.classList.add('hidden');
      updateJoystickVisual(0, 0);
    }
    if (e.pointerId === lookPointerId) {
      lookPointerId = null;
    }
  }
  touchSurface.addEventListener('pointerup', releasePointer);
  touchSurface.addEventListener('pointercancel', releasePointer);

  // Velocity Ribbon vertical slide
  function handleRibbonPointer(clientY) {
    const rect = speedRibbon.getBoundingClientRect();
    const frac = 1.0 - (clientY - rect.top) / Math.max(1, rect.height);
    setSpeedRatio(frac, velocityBand.dataset.mode || 'walk', true);
  }

  speedRibbon.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    hasUserGesture = true;
    onFirstInteract?.();
    ribbonPointerId = e.pointerId;
    capturePointer(speedRibbon, e.pointerId);
    handleRibbonPointer(e.clientY);
  });

  speedRibbon.addEventListener('pointermove', (e) => {
    if (e.pointerId !== ribbonPointerId) return;
    handleRibbonPointer(e.clientY);
  });

  const endRibbon = (e) => {
    if (e.pointerId === ribbonPointerId) ribbonPointerId = null;
  };
  speedRibbon.addEventListener('pointerup', endRibbon);
  speedRibbon.addEventListener('pointercancel', endRibbon);

  // Ascend / Dive action pills
  btnAscend.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    hasUserGesture = true;
    onFirstInteract?.();
    ascendHeld = true;
    jumpQueued = true;
    btnAscend.classList.add('pressed');
    capturePointer(btnAscend, e.pointerId);
  });
  const endAscend = () => {
    ascendHeld = false;
    btnAscend.classList.remove('pressed');
  };
  btnAscend.addEventListener('pointerup', endAscend);
  btnAscend.addEventListener('pointercancel', endAscend);

  btnDive.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    hasUserGesture = true;
    onFirstInteract?.();
    diveHeld = true;
    btnDive.classList.add('pressed');
    capturePointer(btnDive, e.pointerId);
  });
  const endDive = () => {
    diveHeld = false;
    btnDive.classList.remove('pressed');
  };
  btnDive.addEventListener('pointerup', endDive);
  btnDive.addEventListener('pointercancel', endDive);

  // Desktop keyboard & wheel support
  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (e.code === 'Space') jumpQueued = true;
      if (e.code === 'KeyR') onNewWorld?.();
      if (e.code === 'KeyT') onCycleTime?.();
      if (e.code === 'KeyH') onToggleZen?.();
      if (e.code === 'KeyF') onToggleFly?.();
    }
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  window.addEventListener('wheel', (e) => {
    setSpeedRatio(speedRatio - Math.sign(e.deltaY) * 0.06, velocityBand.dataset.mode || 'walk');
  }, { passive: true });

  // Android Gyroscope Look
  function onDeviceOrientation(e) {
    if (!gyroEnabled || e.beta === null || e.gamma === null) return;
    if (gyroRefBeta === null) {
      gyroRefBeta = e.beta;
      gyroRefGamma = e.gamma;
      return;
    }
    const dBeta = e.beta - gyroRefBeta;
    const dGamma = e.gamma - gyroRefGamma;
    gyroRefBeta = e.beta;
    gyroRefGamma = e.gamma;
    gyroPitchOffset += clamp(dBeta * 0.008, -0.05, 0.05);
    gyroYawOffset += clamp(-dGamma * 0.010, -0.06, 0.06);
  }
  window.addEventListener('deviceorientation', onDeviceOrientation);

  async function toggleGyro() {
    if (!gyroEnabled) {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
          const perm = await DeviceOrientationEvent.requestPermission();
          if (perm !== 'granted') return false;
        } catch {
          return false;
        }
      }
      gyroEnabled = true;
      gyroRefBeta = null;
      gyroRefGamma = null;
    } else {
      gyroEnabled = false;
    }
    return gyroEnabled;
  }

  function sampleInput(dt, mode) {
    velocityBand.dataset.mode = mode;
    updateRibbonUI(mode);

    if (keys.has('KeyE')) setSpeedRatio(speedRatio + dt * 0.35, mode);
    if (keys.has('KeyQ')) setSpeedRatio(speedRatio - dt * 0.35, mode);

    let keyX = 0;
    let keyY = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) keyY += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) keyY -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) keyX += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) keyX -= 1;

    const moveX = clamp(touchMoveX + keyX, -1, 1);
    const moveY = clamp(touchMoveY + keyY, -1, 1);

    // Smooth inertia decay on touch camera look
    let lookDeltaYaw = pendingYaw + gyroYawOffset;
    let lookDeltaPitch = pendingPitch + gyroPitchOffset;
    pendingYaw = 0;
    pendingPitch = 0;
    gyroYawOffset = 0;
    gyroPitchOffset = 0;

    if (lookPointerId === null) {
      lookDeltaYaw += lookVelYaw * dt;
      lookDeltaPitch += lookVelPitch * dt;
      const decay = Math.exp(-dt * 9.5);
      lookVelYaw *= decay;
      lookVelPitch *= decay;
    }

    const ascend = ascendHeld || keys.has('Space');
    const dive = diveHeld || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyC');
    const jumpPressed = jumpQueued;
    jumpQueued = false;

    return {
      moveX,
      moveY,
      lookDeltaYaw,
      lookDeltaPitch,
      ascend,
      dive,
      jumpPressed,
      speedRatio,
    };
  }

  updateRibbonUI('walk');

  return {
    sampleInput,
    setSpeedRatio,
    getSpeedRatio: () => speedRatio,
    toggleGyro,
    isGyroEnabled: () => gyroEnabled,
  };
}
