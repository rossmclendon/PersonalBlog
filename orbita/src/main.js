(function (Orbita) {
  'use strict';

  const canvas = document.getElementById('sim-canvas');
  const world = new Orbita.PhysicsWorld();
  const renderer = new Orbita.Renderer(canvas);
  const sound = new Orbita.SoundEngine();

  const MAX_MASS = 120000;
  const LOG_MAX_MASS = Math.log10(MAX_MASS);

  function massToSlider(mass) {
    const clamped = Math.max(1, Math.min(MAX_MASS, mass));
    return Math.round((Math.log10(clamped) / LOG_MAX_MASS) * 1000);
  }

  function sliderToMass(val) {
    const norm = Math.max(0, Math.min(1, Number(val) / 1000));
    return Math.max(1, Math.min(MAX_MASS, Math.pow(10, norm * LOG_MAX_MASS)));
  }

  // Touch capability detection (also flips true upon first touch event for hybrid devices)
  Orbita.isTouchDevice =
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0;

  // Camera state
  const camera = {
    x: 0,
    y: 0,
    zoom: 0.92,
    minZoom: 0.14,
    maxZoom: 4.5,
    followId: null
  };

  // Visual & simulation options
  const options = {
    paused: false,
    timeScale: 1.0,
    showTrails: true,
    showGrid: true,
    showVectors: false,
    showBarycenter: false
  };

  // Active gameplay state
  let currentPresetId = 'solar';
  let spawnMass = 35; // Default spawn mass (rocky planet)
  let selectedId = null;
  let hoveredId = null;
  let activeChallenge = null;
  let challengeState = {};
  let challengeCompleted = false;
  const completedChallenges = new Set();

  // Touch interaction mode ('launch' | 'mass' | 'pan')
  let touchMode = 'launch';

  // Interaction state
  const interaction = {
    launch: null,    // { mode: 'create'|'grab', body?, x, y, vx, vy, mass, color, colorSeed, dragScreenDx, dragScreenDy, startScreenX, startScreenY, moved, isTouch? }
    massDrag: null,  // { body?, worldX, worldY, startY, startMass, previewMass, colorSeed, forLaunch, isTouch? }
    pan: null,       // { startX, startY, camStartX, camStartY }
    prediction: null
  };

  // Multi-touch & long-press state
  const touchState = {
    gesture: null, // null | 'pending_tap' | 'launch' | 'mass' | 'pan' | 'pinch' | 'pinch_cooldown'
    longPressTimer: null,
    startX: 0,
    startY: 0,
    worldX: 0,
    worldY: 0,
    hitBody: null,
    moved: false,
    prevDist: 0,
    prevMidX: 0,
    prevMidY: 0
  };

  const keysHeld = new Set();
  let spacePanUsed = false;

  // DOM references
  const dom = {
    presetSelect: document.getElementById('preset-select'),
    hudControlsPanel: document.getElementById('hud-controls-panel'),
    btnMobileControls: document.getElementById('btn-mobile-controls'),
    statBodies: document.getElementById('stat-bodies'),
    statTime: document.getElementById('stat-time'),
    statSpawnMass: document.getElementById('stat-spawn-mass'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    speedBtns: document.querySelectorAll('.speed-btn'),
    btnCenter: document.getElementById('btn-center'),
    btnReset: document.getElementById('btn-reset'),
    btnClear: document.getElementById('btn-clear'),
    toggleTrails: document.getElementById('toggle-trails'),
    toggleGrid: document.getElementById('toggle-grid'),
    toggleVectors: document.getElementById('toggle-vectors'),
    toggleBarycenter: document.getElementById('toggle-barycenter'),
    toggleCollision: document.getElementById('toggle-collision'),
    toggleSound: document.getElementById('toggle-sound'),
    btnChallenges: document.getElementById('btn-challenges'),
    challengeDrawer: document.getElementById('challenge-drawer'),
    btnCloseDrawer: document.getElementById('btn-close-drawer'),
    challengeList: document.getElementById('challenge-list'),
    challengeBanner: document.getElementById('challenge-banner'),
    challengeTitle: document.getElementById('challenge-title'),
    challengeGoal: document.getElementById('challenge-goal'),
    challengeProgressBar: document.getElementById('challenge-progress-bar'),
    challengeStatus: document.getElementById('challenge-status'),
    btnExitChallenge: document.getElementById('btn-exit-challenge'),
    btnNextChallenge: document.getElementById('btn-next-challenge'),
    inspectorPanel: document.getElementById('inspector-panel'),
    inspDot: document.getElementById('insp-dot'),
    inspName: document.getElementById('insp-name'),
    inspClass: document.getElementById('insp-class'),
    inspMass: document.getElementById('insp-mass'),
    inspSpeed: document.getElementById('insp-speed'),
    inspOrbits: document.getElementById('insp-orbits'),
    inspMassSlider: document.getElementById('insp-mass-slider'),
    inspMassTier: document.getElementById('insp-mass-tier'),
    inspectorHint: document.getElementById('inspector-hint'),
    btnFollow: document.getElementById('btn-follow'),
    btnCircularize: document.getElementById('btn-circularize'),
    btnDeleteBody: document.getElementById('btn-delete-body'),
    btnCloseInspector: document.getElementById('btn-close-inspector'),
    massPopover: document.getElementById('mass-popover'),
    spawnMassReadout: document.getElementById('spawn-mass-readout'),
    spawnMassSlider: document.getElementById('spawn-mass-slider'),
    btnCloseMassPopover: document.getElementById('btn-close-mass-popover'),
    massPresetBtns: document.querySelectorAll('.mass-preset-btn'),
    modeBtns: document.querySelectorAll('.mode-btn'),
    btnSpawnMassPill: document.getElementById('btn-spawn-mass-pill'),
    dockSpawnMass: document.getElementById('dock-spawn-mass'),
    btnDockPlay: document.getElementById('btn-dock-play'),
    btnDockReset: document.getElementById('btn-dock-reset'),
    toast: document.getElementById('toast')
  };

  function syncTouchCopy() {
    if (dom.inspectorHint && Orbita.isTouchDevice) {
      dom.inspectorHint.innerHTML =
        'Tip: Slide <strong>Mass</strong> above, switch to <strong>Mass</strong> mode, or <strong>Long-Press &amp; drag ↑↓</strong> on any body.';
    }
    if (activeChallenge && dom.challengeGoal) {
      dom.challengeGoal.textContent =
        (Orbita.isTouchDevice && activeChallenge.touchGoalText) || activeChallenge.goalText;
    }
  }
  syncTouchCopy();

  let toastTimer = null;
  function showToast(msg, duration) {
    dom.toast.textContent = msg;
    dom.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.add('hidden');
    }, duration || 2800);
  }

  function setMobileControlsExpanded(expanded) {
    if (!dom.hudControlsPanel || !dom.btnMobileControls) return;
    dom.hudControlsPanel.classList.toggle('mobile-collapsed', !expanded);
    dom.btnMobileControls.setAttribute('aria-expanded', String(expanded));
    dom.btnMobileControls.innerHTML = expanded ? 'Controls &#9652;' : 'Controls &#9662;';
  }

  function setMassPopoverOpen(open) {
    if (!dom.massPopover || !dom.btnSpawnMassPill) return;
    dom.massPopover.classList.toggle('hidden', !open);
    dom.btnSpawnMassPill.setAttribute('aria-expanded', String(open));
    if (open) {
      syncSpawnMassControls();
      dom.challengeDrawer.classList.add('hidden');
      setMobileControlsExpanded(false);
    }
  }

  function syncSpawnMassControls() {
    const info = Orbita.classifyMass(spawnMass);
    if (dom.spawnMassReadout) {
      dom.spawnMassReadout.textContent = `${Orbita.formatMass(spawnMass)} · ${info.label}`;
    }
    if (dom.spawnMassSlider && document.activeElement !== dom.spawnMassSlider) {
      dom.spawnMassSlider.value = String(massToSlider(spawnMass));
    }
    if (dom.dockSpawnMass) {
      dom.dockSpawnMass.textContent = Orbita.formatMass(spawnMass);
    }
    if (dom.massPresetBtns) {
      let closestBtn = null;
      let closestDiff = Infinity;
      const logCur = Math.log10(Math.max(1, spawnMass));
      dom.massPresetBtns.forEach((btn) => {
        const pm = parseFloat(btn.dataset.mass);
        const diff = Math.abs(Math.log10(pm) - logCur);
        if (diff < closestDiff) {
          closestDiff = diff;
          closestBtn = btn;
        }
      });
      dom.massPresetBtns.forEach((btn) => {
        btn.classList.toggle('active', btn === closestBtn && closestDiff < 0.35);
      });
    }
  }

  function syncPlayButtons() {
    const label = options.paused ? 'Resume' : 'Pause';
    dom.btnPlayPause.textContent = label;
    if (dom.btnDockPlay) {
      dom.btnDockPlay.textContent = label;
    }
  }

  // Physics collision audio hook
  world.onCollision = (info) => {
    const intensity = Math.min(2.5, 0.4 + (info.relSpeed || 20) / 80);
    sound.playCollision(intensity);
    if (info.type === 'merge' && info.absorbed && info.absorbed.id === selectedId) {
      selectedId = info.survivor.id;
    }
    if (info.type === 'merge' && info.absorbed && info.absorbed.id === camera.followId) {
      camera.followId = info.survivor.id;
    }
  };

  // Hit-testing helper in screen space
  function findBodyAtScreen(sx, sy, extraPad, minHitRadius) {
    const pad = extraPad || 0;
    const minR = minHitRadius || 10;
    let closest = null;
    let closestDist = Infinity;

    for (let i = 0; i < world.bodies.length; i++) {
      const b = world.bodies[i];
      const sp = renderer.worldToScreen(b.x, b.y, camera);
      const hitR = Math.max(b.radius * camera.zoom + pad, minR + pad * 0.5);
      const d = Math.hypot(sx - sp.x, sy - sp.y);
      if (d <= hitR && d < closestDist) {
        closest = b;
        closestDist = d;
      }
    }
    return closest;
  }

  function dragToVelocity(dxScreen, dyScreen) {
    // Consistent launch feel across zoom levels
    const factor = 0.68 / Math.pow(camera.zoom, 0.35);
    return {
      vx: dxScreen * factor,
      vy: dyScreen * factor
    };
  }

  function updateLaunchPrediction() {
    if (!interaction.launch) {
      interaction.prediction = null;
      return;
    }
    const l = interaction.launch;
    interaction.prediction = world.predictTrajectory(
      { x: l.x, y: l.y, vx: l.vx, vy: l.vy, mass: l.mass },
      230,
      0.032,
      l.mode === 'grab' && l.body ? l.body.id : null
    );
  }

  function loadPreset(presetId) {
    const preset = Orbita.PRESETS[presetId] || Orbita.PRESETS.solar;
    currentPresetId = preset.id;
    activeChallenge = null;
    dom.challengeBanner.classList.add('hidden');
    dom.presetSelect.value = preset.id;

    preset.build(world);
    selectedId = null;
    camera.followId = null;
    camera.x = 0;
    camera.y = 0;
    // Zoom out slightly on narrow portrait screens so full systems stay framed
    const narrowScale = Math.min(1, renderer.width / 720);
    camera.zoom = Math.max(camera.minZoom, (preset.defaultZoom || 0.92) * (0.68 + 0.32 * narrowScale));
    interaction.launch = null;
    interaction.massDrag = null;
    interaction.prediction = null;
    updateHUD();
  }

  function startChallenge(challenge) {
    activeChallenge = challenge;
    challengeState = {};
    challengeCompleted = false;
    challenge.setup(world);
    selectedId = null;
    camera.followId = null;
    camera.x = 0;
    camera.y = 0;
    const narrowScale = Math.min(1, renderer.width / 720);
    camera.zoom = Math.max(camera.minZoom, 0.9 * (0.68 + 0.32 * narrowScale));
    options.paused = false;
    syncPlayButtons();

    dom.challengeDrawer.classList.add('hidden');
    setMobileControlsExpanded(false);
    setMassPopoverOpen(false);
    dom.challengeBanner.classList.remove('hidden');
    dom.challengeTitle.textContent = challenge.title;
    dom.challengeGoal.textContent =
      (Orbita.isTouchDevice && challenge.touchGoalText) || challenge.goalText;
    dom.challengeProgressBar.style.width = '0%';
    dom.btnNextChallenge.classList.add('hidden');
    updateHUD();
  }

  function renderChallengeDrawer() {
    dom.challengeList.innerHTML = '';
    Orbita.CHALLENGES.forEach((ch) => {
      const card = document.createElement('button');
      card.className = 'challenge-card' + (completedChallenges.has(ch.id) ? ' completed' : '');
      const desc = (Orbita.isTouchDevice && ch.touchGoalText) || ch.goalText;
      card.innerHTML = `
        <div class="challenge-card-top">
          <span class="challenge-card-title">${ch.title}</span>
          ${completedChallenges.has(ch.id) ? '<span class="challenge-done-pill">✓ Completed</span>' : ''}
        </div>
        <div class="challenge-card-desc">${desc}</div>
      `;
      card.addEventListener('click', () => startChallenge(ch));
      dom.challengeList.appendChild(card);
    });
  }

  function finalizeLaunch() {
    if (!interaction.launch) return;
    const l = interaction.launch;
    if (l.mode === 'create') {
      const created = world.addBody({
        x: l.x,
        y: l.y,
        vx: l.moved ? l.vx : 0,
        vy: l.moved ? l.vy : 0,
        mass: l.mass,
        color: l.color,
        colorSeed: l.colorSeed
      });
      selectedId = created.id;
      sound.playLaunch(created.mass, created.speed());
    } else if (l.mode === 'grab' && l.body) {
      l.body.fixed = l.origFixed;
      if (l.moved) {
        l.body.vx = l.vx;
        l.body.vy = l.vy;
        l.body.trail = [];
        sound.playLaunch(l.body.mass, l.body.speed());
      }
    }
    interaction.launch = null;
    interaction.prediction = null;
    if (interaction.massDrag && interaction.massDrag.forLaunch) {
      interaction.massDrag = null;
      canvas.classList.remove('cursor-ns');
    }
    updateHUD();
  }

  function cancelActiveInteractions() {
    if (touchState.longPressTimer) {
      clearTimeout(touchState.longPressTimer);
      touchState.longPressTimer = null;
    }
    if (interaction.launch && interaction.launch.mode === 'grab' && interaction.launch.body) {
      interaction.launch.body.fixed = interaction.launch.origFixed;
    }
    interaction.launch = null;
    interaction.prediction = null;
    interaction.massDrag = null;
    interaction.pan = null;
    canvas.classList.remove('cursor-grabbing', 'cursor-ns');
  }

  // Prevent browser context menu on canvas so right-click dragging works cleanly
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // =========================================================================
  // MOUSE CONTROLS (Desktop)
  // =========================================================================
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = renderer.screenToWorld(sx, sy, camera);

    // Middle-click OR Space + Left-click -> Pan camera
    if (e.button === 1 || (e.button === 0 && keysHeld.has('Space'))) {
      e.preventDefault();
      if (keysHeld.has('Space')) spacePanUsed = true;
      camera.followId = null;
      interaction.pan = {
        startX: sx,
        startY: sy,
        camStartX: camera.x,
        camStartY: camera.y
      };
      canvas.classList.add('cursor-grabbing');
      return;
    }

    // LEFT CLICK: Add new object & drag to impart velocity, OR grab existing body to throw
    if (e.button === 0) {
      const hitBody = findBodyAtScreen(sx, sy, 4, 10);
      if (hitBody) {
        selectedId = hitBody.id;
        interaction.launch = {
          mode: 'grab',
          body: hitBody,
          origFixed: hitBody.fixed,
          x: hitBody.x,
          y: hitBody.y,
          vx: hitBody.vx,
          vy: hitBody.vy,
          mass: hitBody.mass,
          color: hitBody.color,
          colorSeed: hitBody.colorSeed,
          startScreenX: sx,
          startScreenY: sy,
          dragScreenDx: 0,
          dragScreenDy: 0,
          moved: false,
          isTouch: false
        };
        hitBody.fixed = true; // Hold still while aiming
      } else {
        const seed = Math.floor(Math.random() * 10000);
        interaction.launch = {
          mode: 'create',
          body: null,
          x: worldPt.x,
          y: worldPt.y,
          vx: 0,
          vy: 0,
          mass: spawnMass,
          color: Orbita.pickColorForMass(spawnMass, seed),
          colorSeed: seed,
          startScreenX: sx,
          startScreenY: sy,
          dragScreenDx: 0,
          dragScreenDy: 0,
          moved: false,
          isTouch: false
        };
      }
      updateLaunchPrediction();
      return;
    }

    // RIGHT CLICK: Hold & drag up/down to increase or decrease mass
    if (e.button === 2) {
      e.preventDefault();
      // If currently spawning/holding an object with left button, scale that object's mass
      if (interaction.launch) {
        interaction.massDrag = {
          body: interaction.launch.body || null,
          forLaunch: true,
          worldX: interaction.launch.x,
          worldY: interaction.launch.y,
          startY: sy,
          startMass: interaction.launch.mass,
          previewMass: interaction.launch.mass,
          colorSeed: interaction.launch.colorSeed,
          isTouch: false
        };
        canvas.classList.add('cursor-ns');
        return;
      }

      // Check if right-clicking on (or near) an existing body
      const hitBody = findBodyAtScreen(sx, sy, 18, 10);
      if (hitBody) {
        selectedId = hitBody.id;
        interaction.massDrag = {
          body: hitBody,
          forLaunch: false,
          worldX: hitBody.x,
          worldY: hitBody.y,
          startY: sy,
          startMass: hitBody.mass,
          previewMass: hitBody.mass,
          colorSeed: hitBody.colorSeed,
          isTouch: false
        };
      } else {
        // Right-dragging on empty space scales the default spawn mass for the next object
        interaction.massDrag = {
          body: null,
          forLaunch: false,
          worldX: worldPt.x,
          worldY: worldPt.y,
          startY: sy,
          startMass: spawnMass,
          previewMass: spawnMass,
          colorSeed: Math.floor(Math.random() * 1000),
          isTouch: false
        };
      }
      canvas.classList.add('cursor-ns');
    }
  });

  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // 1. Camera panning
    if (interaction.pan) {
      camera.x = interaction.pan.camStartX - (sx - interaction.pan.startX) / camera.zoom;
      camera.y = interaction.pan.camStartY - (sy - interaction.pan.startY) / camera.zoom;
      return;
    }

    // 2. Right-drag mass scaling (drag UP = increase mass, drag DOWN = decrease mass)
    if (interaction.massDrag && !interaction.massDrag.isTouch) {
      applyMassDragY(sy);
      return;
    }

    // 3. Left-drag launch aiming
    if (interaction.launch && !interaction.launch.isTouch) {
      updateLaunchDrag(sx, sy);
      return;
    }

    // 4. Passive hover highlight
    const hover = findBodyAtScreen(sx, sy, 6, 10);
    hoveredId = hover ? hover.id : null;
  });

  window.addEventListener('mouseup', (e) => {
    // End panning
    if (interaction.pan && (e.button === 1 || e.button === 0)) {
      interaction.pan = null;
      canvas.classList.remove('cursor-grabbing');
      return;
    }

    // End right-drag mass adjustment
    if (e.button === 2 && interaction.massDrag && !interaction.massDrag.isTouch) {
      interaction.massDrag = null;
      canvas.classList.remove('cursor-ns');
      updateHUD();
      return;
    }

    // End left-drag spawn / throw
    if (e.button === 0 && interaction.launch && !interaction.launch.isTouch) {
      finalizeLaunch();
    }
  });

  function applyMassDragY(sy) {
    const md = interaction.massDrag;
    if (!md) return;
    const deltaUp = md.startY - sy; // Positive when dragging upward
    const newMass = Math.max(1, Math.min(MAX_MASS, md.startMass * Math.pow(10, deltaUp / 145)));

    if (md.forLaunch && interaction.launch) {
      interaction.launch.mass = newMass;
      interaction.launch.color = Orbita.pickColorForMass(newMass, interaction.launch.colorSeed);
      if (interaction.launch.body) {
        interaction.launch.body.setMass(newMass);
      } else {
        spawnMass = newMass;
      }
      md.previewMass = newMass;
      updateLaunchPrediction();
    } else if (md.body) {
      md.body.setMass(newMass);
      md.previewMass = md.body.mass;
    } else {
      spawnMass = newMass;
      md.previewMass = newMass;
    }
    sound.playMassShift(newMass);
    updateHUD();
  }

  function updateLaunchDrag(sx, sy) {
    const l = interaction.launch;
    if (!l) return;
    const startScreen = renderer.worldToScreen(l.x, l.y, camera);
    const dx = sx - startScreen.x;
    const dy = sy - startScreen.y;
    l.dragScreenDx = dx;
    l.dragScreenDy = dy;
    if (Math.hypot(dx, dy) > 4) {
      l.moved = true;
      const vel = dragToVelocity(dx, dy);
      l.vx = vel.vx;
      l.vy = vel.vy;
    } else if (l.mode === 'create') {
      l.vx = 0;
      l.vy = 0;
    }
    updateLaunchPrediction();
  }

  // =========================================================================
  // TOUCH CONTROLS (Phone & Tablet)
  // =========================================================================
  function getTouchPoint(touch, rect) {
    return {
      x: touch.clientX - rect.left,
      y: touch.clientY - rect.top
    };
  }

  function startTouchMassDrag(hitBody, sx, sy, worldX, worldY) {
    if (hitBody) {
      selectedId = hitBody.id;
      interaction.massDrag = {
        body: hitBody,
        forLaunch: false,
        worldX: hitBody.x,
        worldY: hitBody.y,
        startY: sy,
        startMass: hitBody.mass,
        previewMass: hitBody.mass,
        colorSeed: hitBody.colorSeed,
        isTouch: true
      };
    } else {
      interaction.massDrag = {
        body: null,
        forLaunch: false,
        worldX,
        worldY,
        startY: sy,
        startMass: spawnMass,
        previewMass: spawnMass,
        colorSeed: Math.floor(Math.random() * 1000),
        isTouch: true
      };
    }
    touchState.gesture = 'mass';
    updateHUD();
  }

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (!Orbita.isTouchDevice) {
      Orbita.isTouchDevice = true;
      syncTouchCopy();
    }

    const rect = canvas.getBoundingClientRect();

    // 2+ fingers: simultaneous pinch-to-zoom + 2-finger pan
    if (e.touches.length >= 2) {
      cancelActiveInteractions();
      const p0 = getTouchPoint(e.touches[0], rect);
      const p1 = getTouchPoint(e.touches[1], rect);
      touchState.gesture = 'pinch';
      touchState.prevDist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      touchState.prevMidX = (p0.x + p1.x) * 0.5;
      touchState.prevMidY = (p0.y + p1.y) * 0.5;
      camera.followId = null;
      return;
    }

    // 1 finger
    const p = getTouchPoint(e.touches[0], rect);
    const worldPt = renderer.screenToWorld(p.x, p.y, camera);
    touchState.startX = p.x;
    touchState.startY = p.y;
    touchState.worldX = worldPt.x;
    touchState.worldY = worldPt.y;
    touchState.moved = false;

    if (touchState.longPressTimer) {
      clearTimeout(touchState.longPressTimer);
      touchState.longPressTimer = null;
    }

    // Mode: PAN
    if (touchMode === 'pan') {
      touchState.hitBody = findBodyAtScreen(p.x, p.y, 12, 24);
      touchState.gesture = 'pan';
      camera.followId = null;
      interaction.pan = {
        startX: p.x,
        startY: p.y,
        camStartX: camera.x,
        camStartY: camera.y
      };
      return;
    }

    // Mode: MASS
    if (touchMode === 'mass') {
      const hitBody = findBodyAtScreen(p.x, p.y, 18, 26);
      touchState.hitBody = hitBody;
      startTouchMassDrag(hitBody, p.x, p.y, worldPt.x, worldPt.y);
      return;
    }

    // Mode: LAUNCH (default) — supports tap-to-select, drag-to-launch, and long-press-to-scale-mass
    const hitBody = findBodyAtScreen(p.x, p.y, 12, 24);
    touchState.hitBody = hitBody;
    touchState.gesture = 'pending_tap';

    touchState.longPressTimer = setTimeout(() => {
      touchState.longPressTimer = null;
      if (touchState.gesture !== 'pending_tap') return;
      if (navigator.vibrate) {
        try { navigator.vibrate(15); } catch (_) {}
      }
      const targetBody =
        (touchState.hitBody && world.getBodyById(touchState.hitBody.id)) ||
        findBodyAtScreen(touchState.startX, touchState.startY, 18, 26);
      startTouchMassDrag(
        targetBody,
        touchState.startX,
        touchState.startY,
        touchState.worldX,
        touchState.worldY
      );
    }, 350);
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();

    // 2+ fingers: pinch zoom & pan anchored precisely to the midpoint
    if (e.touches.length >= 2 && touchState.gesture === 'pinch') {
      const p0 = getTouchPoint(e.touches[0], rect);
      const p1 = getTouchPoint(e.touches[1], rect);
      const dist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;

      const worldAnchor = renderer.screenToWorld(touchState.prevMidX, touchState.prevMidY, camera);
      const scale = dist / touchState.prevDist;
      camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom * scale));

      camera.x = worldAnchor.x - (midX - renderer.width * 0.5) / camera.zoom;
      camera.y = worldAnchor.y - (midY - renderer.height * 0.5) / camera.zoom;

      touchState.prevDist = dist;
      touchState.prevMidX = midX;
      touchState.prevMidY = midY;
      return;
    }

    if (e.touches.length !== 1 || touchState.gesture === 'pinch_cooldown') return;

    const p = getTouchPoint(e.touches[0], rect);
    const moveDist = Math.hypot(p.x - touchState.startX, p.y - touchState.startY);
    if (moveDist > 8) {
      touchState.moved = true;
    }

    if (touchState.gesture === 'pan' && interaction.pan) {
      camera.x = interaction.pan.camStartX - (p.x - interaction.pan.startX) / camera.zoom;
      camera.y = interaction.pan.camStartY - (p.y - interaction.pan.startY) / camera.zoom;
      return;
    }

    if (touchState.gesture === 'mass' && interaction.massDrag) {
      applyMassDragY(p.y);
      return;
    }

    // Transition from pending_tap -> launch once finger drags past threshold
    if (touchState.gesture === 'pending_tap' && moveDist > 9) {
      if (touchState.longPressTimer) {
        clearTimeout(touchState.longPressTimer);
        touchState.longPressTimer = null;
      }
      touchState.gesture = 'launch';
      setMassPopoverOpen(false);

      const hitBody = touchState.hitBody && world.getBodyById(touchState.hitBody.id);
      if (hitBody) {
        selectedId = hitBody.id;
        interaction.launch = {
          mode: 'grab',
          body: hitBody,
          origFixed: hitBody.fixed,
          x: hitBody.x,
          y: hitBody.y,
          vx: hitBody.vx,
          vy: hitBody.vy,
          mass: hitBody.mass,
          color: hitBody.color,
          colorSeed: hitBody.colorSeed,
          startScreenX: touchState.startX,
          startScreenY: touchState.startY,
          dragScreenDx: 0,
          dragScreenDy: 0,
          moved: false,
          isTouch: true
        };
        hitBody.fixed = true;
      } else {
        const seed = Math.floor(Math.random() * 10000);
        interaction.launch = {
          mode: 'create',
          body: null,
          x: touchState.worldX,
          y: touchState.worldY,
          vx: 0,
          vy: 0,
          mass: spawnMass,
          color: Orbita.pickColorForMass(spawnMass, seed),
          colorSeed: seed,
          startScreenX: touchState.startX,
          startScreenY: touchState.startY,
          dragScreenDx: 0,
          dragScreenDy: 0,
          moved: false,
          isTouch: true
        };
      }
      updateLaunchDrag(p.x, p.y);
      return;
    }

    if (touchState.gesture === 'launch' && interaction.launch) {
      updateLaunchDrag(p.x, p.y);
    }
  }, { passive: false });

  function handleTouchEnd(e, isCancel) {
    e.preventDefault();
    if (touchState.longPressTimer) {
      clearTimeout(touchState.longPressTimer);
      touchState.longPressTimer = null;
    }

    // If going from 2 fingers -> 1 finger during pinch, wait until all fingers lift
    if (!isCancel && touchState.gesture === 'pinch' && e.touches.length > 0) {
      touchState.gesture = 'pinch_cooldown';
      return;
    }

    if (!isCancel && e.touches.length > 0) return;

    if (isCancel) {
      cancelActiveInteractions();
      touchState.gesture = null;
      return;
    }

    if (touchState.gesture === 'pan') {
      interaction.pan = null;
      if (!touchState.moved) {
        const hitBody = touchState.hitBody && world.getBodyById(touchState.hitBody.id);
        if (hitBody) {
          selectedId = hitBody.id;
          setMassPopoverOpen(false);
        } else {
          selectedId = null;
          setMassPopoverOpen(false);
          dom.challengeDrawer.classList.add('hidden');
        }
        updateHUD();
      }
    } else if (touchState.gesture === 'pending_tap') {
      const hitBody = touchState.hitBody && world.getBodyById(touchState.hitBody.id);
      const popoverWasOpen = dom.massPopover && !dom.massPopover.classList.contains('hidden');
      const drawerWasOpen = !dom.challengeDrawer.classList.contains('hidden');
      const controlsWereOpen =
        dom.hudControlsPanel && !dom.hudControlsPanel.classList.contains('mobile-collapsed') && window.innerWidth <= 780;

      if (hitBody) {
        selectedId = hitBody.id;
        setMassPopoverOpen(false);
        dom.challengeDrawer.classList.add('hidden');
        setMobileControlsExpanded(false);
        updateHUD();
      } else if (popoverWasOpen || drawerWasOpen || controlsWereOpen || selectedId) {
        // Tapping empty space dismisses open popovers/selection cleanly instead of spawning a stray rock
        setMassPopoverOpen(false);
        dom.challengeDrawer.classList.add('hidden');
        setMobileControlsExpanded(false);
        selectedId = null;
        camera.followId = null;
        updateHUD();
      } else {
        // Nothing open/selected: tap empty space spawns a stationary body
        const seed = Math.floor(Math.random() * 10000);
        const created = world.addBody({
          x: touchState.worldX,
          y: touchState.worldY,
          vx: 0,
          vy: 0,
          mass: spawnMass,
          color: Orbita.pickColorForMass(spawnMass, seed),
          colorSeed: seed
        });
        selectedId = created.id;
        sound.playLaunch(created.mass, 0);
        updateHUD();
      }
    } else if (touchState.gesture === 'launch') {
      finalizeLaunch();
    } else if (touchState.gesture === 'mass') {
      interaction.massDrag = null;
      updateHUD();
    }

    touchState.gesture = null;
    touchState.hitBody = null;
  }

  canvas.addEventListener('touchend', (e) => handleTouchEnd(e, false), { passive: false });
  canvas.addEventListener('touchcancel', (e) => handleTouchEnd(e, true), { passive: false });

  // Mouse wheel zoom centered on cursor
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const before = renderer.screenToWorld(sx, sy, camera);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    camera.zoom = Math.max(camera.minZoom, Math.min(camera.maxZoom, camera.zoom * factor));

    if (!camera.followId) {
      const after = renderer.screenToWorld(sx, sy, camera);
      camera.x += before.x - after.x;
      camera.y += before.y - after.y;
    }
  }, { passive: false });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    keysHeld.add(e.code);

    if (e.code === 'Space') {
      e.preventDefault();
      spacePanUsed = false;
      canvas.classList.add('cursor-grab');
    } else if (e.code === 'KeyP') {
      togglePause();
    } else if (e.code === 'KeyC') {
      clearWorld();
    } else if (e.code === 'KeyR') {
      resetCurrent();
    } else if (e.code === 'Home') {
      recenterCamera();
    } else if (e.code === 'KeyT') {
      toggleOption('showTrails', dom.toggleTrails);
    } else if (e.code === 'KeyG') {
      toggleOption('showGrid', dom.toggleGrid);
    } else if (e.code === 'KeyV') {
      toggleOption('showVectors', dom.toggleVectors);
    } else if (e.code === 'KeyF' && selectedId) {
      toggleFollowSelected();
    } else if ((e.code === 'Delete' || e.code === 'Backspace') && selectedId) {
      deleteSelectedBody();
    } else if (e.code === 'Escape') {
      selectedId = null;
      camera.followId = null;
      dom.challengeDrawer.classList.add('hidden');
      setMassPopoverOpen(false);
      updateHUD();
    }
  });

  window.addEventListener('keyup', (e) => {
    keysHeld.delete(e.code);
    if (e.code === 'Space') {
      canvas.classList.remove('cursor-grab');
      if (!spacePanUsed) {
        togglePause();
      }
    }
  });

  // UI Control Helpers
  function togglePause() {
    options.paused = !options.paused;
    syncPlayButtons();
  }

  function resetCurrent() {
    if (activeChallenge) startChallenge(activeChallenge);
    else loadPreset(currentPresetId);
  }

  function clearWorld() {
    world.clear();
    selectedId = null;
    camera.followId = null;
    if (activeChallenge) {
      activeChallenge = null;
      dom.challengeBanner.classList.add('hidden');
    }
    updateHUD();
  }

  function recenterCamera() {
    camera.followId = null;
    const com = world.getCenterOfMass();
    camera.x = com.x;
    camera.y = com.y;
  }

  function toggleOption(key, btnEl) {
    options[key] = !options[key];
    btnEl.classList.toggle('active', options[key]);
  }

  function toggleFollowSelected() {
    if (!selectedId) return;
    camera.followId = camera.followId === selectedId ? null : selectedId;
    updateHUD();
  }

  function deleteSelectedBody() {
    if (!selectedId) return;
    world.removeBody(selectedId);
    if (camera.followId === selectedId) camera.followId = null;
    selectedId = null;
    updateHUD();
  }

  // Wire HUD buttons
  dom.presetSelect.addEventListener('change', (e) => {
    loadPreset(e.target.value);
  });

  if (dom.btnMobileControls) {
    dom.btnMobileControls.addEventListener('click', () => {
      const willExpand = dom.hudControlsPanel.classList.contains('mobile-collapsed');
      setMobileControlsExpanded(willExpand);
      if (willExpand) {
        dom.challengeDrawer.classList.add('hidden');
        setMassPopoverOpen(false);
      }
    });
  }

  dom.btnPlayPause.addEventListener('click', togglePause);

  dom.speedBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      options.timeScale = parseFloat(btn.dataset.speed) || 1;
      dom.speedBtns.forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  dom.btnCenter.addEventListener('click', recenterCamera);
  dom.btnReset.addEventListener('click', resetCurrent);
  dom.btnClear.addEventListener('click', clearWorld);

  dom.toggleTrails.addEventListener('click', () => toggleOption('showTrails', dom.toggleTrails));
  dom.toggleGrid.addEventListener('click', () => toggleOption('showGrid', dom.toggleGrid));
  dom.toggleVectors.addEventListener('click', () => toggleOption('showVectors', dom.toggleVectors));
  dom.toggleBarycenter.addEventListener('click', () => toggleOption('showBarycenter', dom.toggleBarycenter));

  const collisionModes = [
    { id: 'merge', label: 'Merge' },
    { id: 'bounce', label: 'Bounce' },
    { id: 'none', label: 'Pass-Thru' }
  ];
  let collisionIdx = 0;
  dom.toggleCollision.addEventListener('click', () => {
    collisionIdx = (collisionIdx + 1) % collisionModes.length;
    world.collisionMode = collisionModes[collisionIdx].id;
    dom.toggleCollision.textContent = collisionModes[collisionIdx].label;
    dom.toggleCollision.classList.toggle('active', world.collisionMode !== 'none');
  });

  dom.toggleSound.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    dom.toggleSound.textContent = sound.enabled ? 'Sound On' : 'Muted';
    dom.toggleSound.classList.toggle('active', sound.enabled);
  });

  dom.btnChallenges.addEventListener('click', () => {
    renderChallengeDrawer();
    const willOpen = dom.challengeDrawer.classList.contains('hidden');
    dom.challengeDrawer.classList.toggle('hidden');
    if (willOpen) {
      setMobileControlsExpanded(false);
      setMassPopoverOpen(false);
    }
  });
  dom.btnCloseDrawer.addEventListener('click', () => dom.challengeDrawer.classList.add('hidden'));
  dom.btnExitChallenge.addEventListener('click', () => {
    activeChallenge = null;
    dom.challengeBanner.classList.add('hidden');
  });
  dom.btnNextChallenge.addEventListener('click', () => {
    if (!activeChallenge) return;
    const idx = Orbita.CHALLENGES.findIndex((c) => c.id === activeChallenge.id);
    const next = Orbita.CHALLENGES[(idx + 1) % Orbita.CHALLENGES.length];
    startChallenge(next);
  });

  // Inspector controls + logarithmic mass slider
  dom.btnFollow.addEventListener('click', toggleFollowSelected);
  dom.btnDeleteBody.addEventListener('click', deleteSelectedBody);
  dom.btnCloseInspector.addEventListener('click', () => {
    selectedId = null;
    camera.followId = null;
    updateHUD();
  });

  if (dom.inspMassSlider) {
    dom.inspMassSlider.addEventListener('input', (e) => {
      const body = selectedId ? world.getBodyById(selectedId) : null;
      if (!body) return;
      const newMass = sliderToMass(e.target.value);
      body.setMass(newMass);
      sound.playMassShift(newMass);
      dom.inspMass.textContent = Orbita.formatMass(body.mass);
      dom.inspClass.textContent = body.tierInfo.label;
      if (dom.inspMassTier) dom.inspMassTier.textContent = body.tierInfo.label;
      dom.inspDot.style.backgroundColor = body.color;
      dom.inspDot.style.color = body.color;
    });
  }

  dom.btnCircularize.addEventListener('click', () => {
    const body = world.getBodyById(selectedId);
    if (!body) return;
    const domAttractor = world.getDominantAttractorAt(body.x, body.y, body.id);
    if (!domAttractor) {
      showToast('Need another massive body to circularize around!');
      return;
    }
    const circ = world.getCircularOrbitVelocity(body.x, body.y, domAttractor, true);
    body.vx = circ.vx;
    body.vy = circ.vy;
    body.trail = [];
    showToast(`Orbit circularized around ${domAttractor.name} (v = ${circ.speed.toFixed(1)})`);
  });

  // Touch Dock controls & Spawn Mass Popover
  const modeHints = {
    launch: 'Launch mode: drag to launch, long-press to scale mass',
    mass: 'Mass mode: drag ↑↓ on any body or empty space',
    pan: 'Pan mode: drag with 1 finger to move camera'
  };

  dom.modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (!mode) return;
      touchMode = mode;
      dom.modeBtns.forEach((b) => b.classList.toggle('active', b === btn));
      setMassPopoverOpen(false);
      if (modeHints[mode]) {
        showToast(modeHints[mode], 2000);
      }
    });
  });

  if (dom.btnSpawnMassPill) {
    dom.btnSpawnMassPill.addEventListener('click', () => {
      const willOpen = dom.massPopover.classList.contains('hidden');
      if (willOpen && window.innerWidth <= 780) {
        selectedId = null;
      }
      setMassPopoverOpen(willOpen);
      updateHUD();
    });
  }

  if (dom.btnCloseMassPopover) {
    dom.btnCloseMassPopover.addEventListener('click', () => setMassPopoverOpen(false));
  }

  if (dom.spawnMassSlider) {
    dom.spawnMassSlider.addEventListener('input', (e) => {
      spawnMass = sliderToMass(e.target.value);
      sound.playMassShift(spawnMass);
      updateHUD();
    });
  }

  dom.massPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = parseFloat(btn.dataset.mass);
      if (!Number.isFinite(m)) return;
      spawnMass = m;
      if (dom.spawnMassSlider) {
        dom.spawnMassSlider.value = String(massToSlider(spawnMass));
      }
      sound.playMassShift(spawnMass);
      updateHUD();
    });
  });

  if (dom.btnDockPlay) {
    dom.btnDockPlay.addEventListener('click', togglePause);
  }
  if (dom.btnDockReset) {
    dom.btnDockReset.addEventListener('click', resetCurrent);
  }

  function updateHUD() {
    dom.statBodies.textContent = world.bodies.length;
    dom.statTime.textContent = `${world.simTime.toFixed(1)}s`;
    dom.statSpawnMass.textContent = Orbita.formatMass(spawnMass);
    syncSpawnMassControls();

    const sel = selectedId ? world.getBodyById(selectedId) : null;
    if (sel) {
      dom.inspectorPanel.classList.remove('hidden');
      dom.inspDot.style.backgroundColor = sel.color;
      dom.inspDot.style.color = sel.color;
      dom.inspName.textContent = sel.name;
      dom.inspClass.textContent = sel.tierInfo.label;
      dom.inspMass.textContent = Orbita.formatMass(sel.mass);
      dom.inspSpeed.textContent = sel.speed().toFixed(1);
      dom.inspOrbits.textContent = sel.orbitsCompleted;
      if (dom.inspMassTier) {
        dom.inspMassTier.textContent = sel.tierInfo.label;
      }
      if (dom.inspMassSlider && document.activeElement !== dom.inspMassSlider) {
        dom.inspMassSlider.value = String(massToSlider(sel.mass));
      }
      dom.btnFollow.textContent = camera.followId === sel.id ? 'Following' : 'Follow';
      dom.btnFollow.classList.toggle('primary-btn', camera.followId === sel.id);
    } else {
      dom.inspectorPanel.classList.add('hidden');
    }
  }

  // Handle window resize
  window.addEventListener('resize', () => renderer.resize());
  renderer.resize();

  // Initialize with Solar System preset so Newton's gravity is alive immediately
  loadPreset('solar');

  // Main animation loop
  let lastFrameTime = performance.now();
  let hudAccumulator = 0;

  function tick(now) {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;

    // Keyboard camera panning (WASD / Arrow keys)
    const panSpeed = (460 / camera.zoom) * rawDt;
    if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) {
      camera.followId = null;
      camera.y -= panSpeed;
    }
    if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) {
      camera.followId = null;
      camera.y += panSpeed;
    }
    if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) {
      camera.followId = null;
      camera.x -= panSpeed;
    }
    if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) {
      camera.followId = null;
      camera.x += panSpeed;
    }

    // Step physics
    if (!options.paused) {
      const simDt = rawDt * options.timeScale;
      const substeps = Math.max(8, Math.ceil(8 * options.timeScale));
      world.step(simDt, substeps);

      // Keep launch prediction live as other bodies orbit
      if (interaction.launch) {
        updateLaunchPrediction();
      }

      // Evaluate active challenge
      if (activeChallenge && !challengeCompleted) {
        const result = activeChallenge.evaluate(world, challengeState, simDt);
        dom.challengeProgressBar.style.width = `${Math.round(result.progress * 100)}%`;
        dom.challengeStatus.textContent = result.text;
        if (result.completed) {
          challengeCompleted = true;
          completedChallenges.add(activeChallenge.id);
          dom.btnNextChallenge.classList.remove('hidden');
          sound.playChallengeComplete();
          showToast(`Challenge Complete: ${activeChallenge.title}!`, 4000);
        }
      }
    }

    // Follow camera smoothly if active
    if (camera.followId) {
      const target = world.getBodyById(camera.followId);
      if (target) {
        camera.x += (target.x - camera.x) * 0.16;
        camera.y += (target.y - camera.y) * 0.16;
      } else {
        camera.followId = null;
      }
    }

    // Render frame
    renderer.render(
      {
        world,
        camera,
        options,
        interaction,
        selectedId,
        hoveredId
      },
      rawDt
    );

    // Refresh HUD metrics at ~12 Hz to keep DOM light
    hudAccumulator += rawDt;
    if (hudAccumulator >= 0.08) {
      hudAccumulator = 0;
      updateHUD();
    }

    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);

  // Expose debug handle for automated inspection/testing if needed
  Orbita._debug = {
    world,
    camera,
    options,
    getSpawnMass: () => spawnMass,
    getTouchMode: () => touchMode
  };
})(window.Orbita = window.Orbita || {});
