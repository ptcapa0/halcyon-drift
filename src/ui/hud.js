export function createHUD() {
  const hudTop = document.getElementById('hud-top');
  const modeDot = document.getElementById('mode-dot');
  const hudMode = document.getElementById('hud-mode');
  const hudSpeed = document.getElementById('hud-speed');
  const hudAlt = document.getElementById('hud-alt');
  const hudBiome = document.getElementById('hud-biome');
  const hudEchoes = document.getElementById('hud-echoes');
  const hudSkyLabel = document.getElementById('hud-sky-label');
  const labelAscend = document.getElementById('label-ascend');
  const labelDive = document.getElementById('label-dive');
  const velocityControl = document.getElementById('velocity-control');
  const actionPills = document.getElementById('action-pills');
  const btnZenRestore = document.getElementById('btn-zen-restore');
  const btnGyro = document.getElementById('btn-gyro');
  const btnAudio = document.getElementById('btn-audio');
  const audioGlyph = document.getElementById('audio-glyph');
  const whisperBanner = document.getElementById('whisper-banner');
  const welcomeVeil = document.getElementById('welcome-veil');
  const welcomeSeed = document.getElementById('welcome-seed');
  const btnInstall = document.getElementById('btn-install');

  let zenHidden = false;
  let whisperTimeout = null;
  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btnInstall.classList.remove('hidden');
  });

  btnInstall.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null;
    btnInstall.classList.add('hidden');
  });

  function showWhisper(text, durationMs = 3400) {
    whisperBanner.textContent = text;
    whisperBanner.classList.add('visible');
    clearTimeout(whisperTimeout);
    whisperTimeout = setTimeout(() => {
      whisperBanner.classList.remove('visible');
    }, durationMs);
  }

  function setWorldInfo(genome) {
    welcomeSeed.textContent = `${genome.seedCode} · ${genome.palette.name.toUpperCase()} · ${genome.archetype.name.toUpperCase()}`;
  }

  function hideWelcome() {
    welcomeVeil.style.opacity = '0';
    setTimeout(() => welcomeVeil.classList.add('hidden'), 450);
  }

  function setZenHidden(hidden) {
    zenHidden = Boolean(hidden);
    hudTop.classList.toggle('zen-hidden', zenHidden);
    velocityControl.classList.toggle('zen-hidden', zenHidden);
    actionPills.classList.toggle('zen-hidden', zenHidden);
    btnZenRestore.classList.toggle('hidden', !zenHidden);
  }

  function toggleZen() {
    setZenHidden(!zenHidden);
  }

  function setGyroActive(active) {
    btnGyro.classList.toggle('active', active);
  }

  function setAudioMuted(muted) {
    audioGlyph.textContent = muted ? '✕' : '♫';
    btnAudio.classList.toggle('active', !muted);
  }

  function update(state, discoveredCount, skyLabel) {
    modeDot.className = `mode-dot ${state.mode}`;
    hudMode.textContent = state.mode === 'swim'
      ? (state.eyeDepth > 0.02 ? 'DIVE' : 'SWIM')
      : state.mode.toUpperCase();

    if (state.mach >= 0.88 && state.mode === 'fly') {
      hudSpeed.textContent = `Mach ${state.mach.toFixed(2)}`;
    } else {
      hudSpeed.textContent = `${Math.round(state.kmh)} km/h`;
    }

    const alt = Math.round(state.altitudeASL);
    if (state.mode === 'swim' && state.eyeDepth <= 0.02) {
      hudAlt.textContent = '0 m';
    } else {
      hudAlt.textContent = alt < 0 ? `${alt} m depth` : `${alt} m`;
    }
    hudBiome.textContent = state.biome?.biomeName || 'Open Horizon';
    hudEchoes.textContent = `✦ ${discoveredCount}`;
    hudSkyLabel.textContent = skyLabel;

    if (state.mode === 'walk') {
      labelAscend.textContent = 'JUMP/FLY';
      labelDive.textContent = 'CROUCH';
    } else if (state.mode === 'swim') {
      labelAscend.textContent = 'SURFACE';
      labelDive.textContent = 'DIVE';
    } else {
      labelAscend.textContent = 'ASCEND';
      labelDive.textContent = 'DESCEND';
    }
  }

  return {
    setWorldInfo,
    hideWelcome,
    showWhisper,
    toggleZen,
    setZenHidden,
    setGyroActive,
    setAudioMuted,
    update,
  };
}
