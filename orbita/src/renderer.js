(function (Orbita) {
  'use strict';

  function hexToRgb(hex) {
    const clean = (hex || '#38bdf8').replace('#', '');
    const num = parseInt(clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function rgba(hex, alpha) {
    const c = hexToRgb(hex);
    return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
  }

  function formatMass(m) {
    if (m >= 10000) return `${(m / 1000).toFixed(1)}k`;
    if (m >= 1000) return `${(m / 1000).toFixed(2)}k`;
    return Math.round(m).toString();
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.width = 0;
      this.height = 0;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.stars = this.generateStarfield(240);
      this.time = 0;
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
    }

    generateStarfield(count) {
      const stars = [];
      const tints = ['#ffffff', '#dbeafe', '#fef3c7', '#e0e7ff', '#bae6fd'];
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random(),
          y: Math.random(),
          size: 0.6 + Math.random() * 1.6,
          depth: 0.04 + Math.random() * 0.16,
          baseAlpha: 0.18 + Math.random() * 0.55,
          twinkleSpeed: 0.6 + Math.random() * 2.2,
          phase: Math.random() * Math.PI * 2,
          color: tints[i % tints.length]
        });
      }
      return stars;
    }

    worldToScreen(wx, wy, camera) {
      return {
        x: (wx - camera.x) * camera.zoom + this.width * 0.5,
        y: (wy - camera.y) * camera.zoom + this.height * 0.5
      };
    }

    screenToWorld(sx, sy, camera) {
      return {
        x: (sx - this.width * 0.5) / camera.zoom + camera.x,
        y: (sy - this.height * 0.5) / camera.zoom + camera.y
      };
    }

    render(state, dt) {
      this.time += dt;
      const ctx = this.ctx;
      const { world, camera, options, interaction, selectedId, hoveredId } = state;

      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // 1. Deep space backdrop
      this.drawBackground(ctx, camera);

      // 2. Optional spacetime gravity grid
      if (options.showGrid) {
        this.drawGravityGrid(ctx, world, camera);
      }

      // 3. Orbital trails
      if (options.showTrails) {
        this.drawTrails(ctx, world.bodies, camera);
      }

      // 4. Center of mass reticle
      if (options.showBarycenter && world.bodies.length > 1) {
        this.drawBarycenter(ctx, world.getCenterOfMass(), camera);
      }

      // 5. Predicted trajectory when spawning or grabbing a body
      if (interaction.launch && interaction.prediction) {
        this.drawPrediction(ctx, interaction.prediction, camera);
      }

      // 6. Bodies (sorted so smaller objects render cleanly over massive halos)
      const sorted = world.bodies.slice().sort((a, b) => b.mass - a.mass);
      for (let i = 0; i < sorted.length; i++) {
        const b = sorted[i];
        const isSelected = b.id === selectedId;
        const isHovered = b.id === hoveredId;
        const isResizing = interaction.massDrag && interaction.massDrag.body && interaction.massDrag.body.id === b.id;
        this.drawBody(ctx, b, camera, { isSelected, isHovered, isResizing });
      }

      // 7. Optional velocity & gravity force vectors
      if (options.showVectors) {
        this.drawVectors(ctx, world.bodies, camera);
      }

      // 8. Collision shockwaves & debris particles
      this.drawEffects(ctx, world.effects, camera);

      // 9. Active left-drag launch ghost + velocity arrow
      if (interaction.launch) {
        this.drawLaunchOverlay(ctx, interaction.launch, interaction.prediction, camera);
      }

      // 10. Active right-drag mass adjustment HUD
      if (interaction.massDrag) {
        this.drawMassDragOverlay(ctx, interaction.massDrag, camera);
      }

      ctx.restore();
    }

    drawBackground(ctx, camera) {
      const grad = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.45,
        40,
        this.width * 0.5,
        this.height * 0.5,
        Math.max(this.width, this.height) * 0.85
      );
      grad.addColorStop(0, '#0c1326');
      grad.addColorStop(0.55, '#070b16');
      grad.addColorStop(1, '#03050a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);

      // Subtle parallax starfield
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        let sx = (s.x * this.width - camera.x * s.depth) % this.width;
        let sy = (s.y * this.height - camera.y * s.depth) % this.height;
        if (sx < 0) sx += this.width;
        if (sy < 0) sy += this.height;

        const twinkle = 0.72 + 0.28 * Math.sin(this.time * s.twinkleSpeed + s.phase);
        ctx.globalAlpha = s.baseAlpha * twinkle;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawGravityGrid(ctx, world, camera) {
      // Adaptive grid spacing in world units
      const rawStep = 72 / camera.zoom;
      const power = Math.pow(2, Math.round(Math.log2(Math.max(16, rawStep))));
      const step = Math.max(36, Math.min(256, power));

      const topLeft = this.screenToWorld(-step, -step, camera);
      const bottomRight = this.screenToWorld(this.width + step, this.height + step, camera);

      const startX = Math.floor(topLeft.x / step) * step;
      const endX = Math.ceil(bottomRight.x / step) * step;
      const startY = Math.floor(topLeft.y / step) * step;
      const endY = Math.ceil(bottomRight.y / step) * step;

      const cols = Math.min(48, Math.ceil((endX - startX) / step) + 1);
      const rows = Math.min(36, Math.ceil((endY - startY) / step) + 1);

      const pts = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        const wy = startY + r * step;
        for (let c = 0; c < cols; c++) {
          const wx = startX + c * step;
          // Displace grid point slightly toward gravitational wells
          let dxTotal = 0;
          let dyTotal = 0;
          for (let i = 0; i < world.bodies.length; i++) {
            const b = world.bodies[i];
            const dx = b.x - wx;
            const dy = b.y - wy;
            const d2 = dx * dx + dy * dy + 2400;
            const dist = Math.sqrt(d2);
            const pull = Math.min(step * 0.55, (b.mass * 0.42) / (dist + 22));
            dxTotal += (dx / dist) * pull;
            dyTotal += (dy / dist) * pull;
          }
          const sp = this.worldToScreen(wx + dxTotal, wy + dyTotal, camera);
          row.push(sp);
        }
        pts.push(row);
      }

      ctx.strokeStyle = 'rgba(99, 149, 255, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols - 1; c++) {
          ctx.moveTo(pts[r][c].x, pts[r][c].y);
          ctx.lineTo(pts[r][c + 1].x, pts[r][c + 1].y);
        }
      }
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows - 1; r++) {
          ctx.moveTo(pts[r][c].x, pts[r][c].y);
          ctx.lineTo(pts[r + 1][c].x, pts[r + 1][c].y);
        }
      }
      ctx.stroke();
    }

    drawTrails(ctx, bodies, camera) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const trail = b.trail;
        const len = trail.length;
        if (len < 2) continue;

        const baseColor = b.tierInfo.tier === 'black_hole' ? '#ff9d2e' : b.color;
        const rgb = hexToRgb(baseColor);
        const width = Math.max(1.1, Math.min(3.0, b.radius * camera.zoom * 0.24));

        // Draw in segmented chunks for smooth opacity gradient without heavy per-segment stroke overhead
        const segments = 10;
        const chunkSize = Math.max(1, Math.ceil(len / segments));
        for (let s = 0; s < segments; s++) {
          const startIdx = s * chunkSize;
          if (startIdx >= len - 1) break;
          const endIdx = Math.min(len - 1, (s + 1) * chunkSize);
          const frac = (s + 1) / segments;
          ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(frac * frac * 0.55).toFixed(3)})`;
          ctx.lineWidth = width * (0.4 + 0.6 * frac);
          ctx.beginPath();
          const p0 = this.worldToScreen(trail[startIdx].x, trail[startIdx].y, camera);
          ctx.moveTo(p0.x, p0.y);
          for (let k = startIdx + 1; k <= endIdx; k++) {
            const pk = this.worldToScreen(trail[k].x, trail[k].y, camera);
            ctx.lineTo(pk.x, pk.y);
          }
          ctx.stroke();
        }
      }
    }

    drawBody(ctx, body, camera, flags) {
      const pos = this.worldToScreen(body.x, body.y, camera);
      const r = Math.max(2.5, body.radius * camera.zoom);

      // Cull if completely off-screen (with generous glow margin)
      const margin = r * 5 + 80;
      if (pos.x < -margin || pos.x > this.width + margin || pos.y < -margin || pos.y > this.height + margin) {
        return;
      }

      const tier = body.tierInfo.tier;

      if (tier === 'black_hole') {
        this.drawBlackHole(ctx, pos.x, pos.y, r, body);
      } else if (tier === 'red_dwarf' || tier === 'star' || tier === 'blue_giant') {
        this.drawStar(ctx, pos.x, pos.y, r, body);
      } else {
        this.drawPlanet(ctx, pos.x, pos.y, r, body);
      }

      // Hover or selection reticle
      if (flags.isSelected || flags.isHovered || flags.isResizing) {
        const ringR = r + (tier === 'black_hole' ? r * 0.85 + 8 : 7);
        ctx.save();
        ctx.strokeStyle = flags.isResizing
          ? 'rgba(251, 191, 36, 0.95)'
          : flags.isSelected
            ? 'rgba(56, 189, 248, 0.95)'
            : 'rgba(226, 232, 240, 0.55)';
        ctx.lineWidth = flags.isSelected || flags.isResizing ? 1.8 : 1.2;
        if (!flags.isResizing) {
          ctx.setLineDash([5, 4]);
        }
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawPlanet(ctx, x, y, r, body) {
      const isGiant = body.tierInfo.tier === 'giant';

      // Subtle atmospheric halo
      if (r > 3.5) {
        const halo = ctx.createRadialGradient(x, y, r * 0.7, x, y, r * (isGiant ? 2.1 : 1.7));
        halo.addColorStop(0, rgba(body.color, isGiant ? 0.34 : 0.22));
        halo.addColorStop(1, rgba(body.color, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, r * (isGiant ? 2.1 : 1.7), 0, Math.PI * 2);
        ctx.fill();
      }

      // Shaded planetary sphere
      const sphere = ctx.createRadialGradient(
        x - r * 0.32,
        y - r * 0.32,
        r * 0.08,
        x,
        y,
        r
      );
      sphere.addColorStop(0, '#ffffff');
      sphere.addColorStop(0.28, body.color);
      sphere.addColorStop(1, '#0f172a');

      ctx.fillStyle = sphere;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      // Subtle planetary ring for heavier gas giants
      if (isGiant && body.mass > 180 && r > 6) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.35);
        ctx.strokeStyle = rgba(body.color, 0.42);
        ctx.lineWidth = Math.max(1.2, r * 0.16);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.75, r * 0.46, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawStar(ctx, x, y, r, body) {
      const pulse = 1 + 0.04 * Math.sin(this.time * 2.8 + body.pulsePhase);
      const outerR = r * (3.4 + body.tierInfo.glow * 0.9) * pulse;

      // Wide coronal bloom
      const corona = ctx.createRadialGradient(x, y, r * 0.4, x, y, outerR);
      corona.addColorStop(0, rgba('#ffffff', 0.92));
      corona.addColorStop(0.22, rgba(body.color, 0.72));
      corona.addColorStop(0.5, rgba(body.color, 0.22));
      corona.addColorStop(1, rgba(body.color, 0));

      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(x, y, outerR, 0, Math.PI * 2);
      ctx.fill();

      // Luminous core
      const core = ctx.createRadialGradient(x, y, 0, x, y, r);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.65, body.color);
      core.addColorStop(1, rgba(body.color, 0.9));

      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    drawBlackHole(ctx, x, y, r, body) {
      const spin = this.time * 0.8 + body.pulsePhase;

      // Outer gravitational lensing shimmer
      const lens = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 3.8);
      lens.addColorStop(0, 'rgba(255, 145, 36, 0.55)');
      lens.addColorStop(0.35, 'rgba(249, 115, 22, 0.22)');
      lens.addColorStop(0.7, 'rgba(139, 92, 246, 0.08)');
      lens.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lens;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.8, 0, Math.PI * 2);
      ctx.fill();

      // Tilted glowing accretion disk (back half)
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.32);
      const diskGrad = ctx.createRadialGradient(0, 0, r * 1.1, 0, 0, r * 2.8);
      diskGrad.addColorStop(0, 'rgba(255, 245, 210, 0.95)');
      diskGrad.addColorStop(0.45, 'rgba(255, 140, 26, 0.72)');
      diskGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.strokeStyle = diskGrad;
      ctx.lineWidth = Math.max(2.5, r * 0.42);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 2.25, r * 0.65, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Pitch black event horizon
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      // Crisp hot photon ring
      ctx.strokeStyle = `rgba(255, 218, 140, ${0.82 + 0.14 * Math.sin(spin * 2)})`;
      ctx.lineWidth = Math.max(1.4, r * 0.11);
      ctx.beginPath();
      ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
      ctx.stroke();
    }

    drawVectors(ctx, bodies, camera) {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const pos = this.worldToScreen(b.x, b.y, camera);

        // Velocity vector (cyan)
        const vLen = Math.hypot(b.vx, b.vy);
        if (vLen > 0.5) {
          const scale = 0.42 * camera.zoom;
          this.drawArrow(ctx, pos.x, pos.y, pos.x + b.vx * scale, pos.y + b.vy * scale, '#38bdf8', 1.5);
        }

        // Acceleration / gravity vector (amber)
        const aLen = Math.hypot(b.ax, b.ay);
        if (aLen > 0.5) {
          const aMag = Math.min(85, Math.sqrt(aLen) * 5.2 * Math.sqrt(camera.zoom));
          const axEnd = pos.x + (b.ax / aLen) * aMag;
          const ayEnd = pos.y + (b.ay / aLen) * aMag;
          this.drawArrow(ctx, pos.x, pos.y, axEnd, ayEnd, '#fbbf24', 1.5);
        }
      }
    }

    drawBarycenter(ctx, com, camera) {
      if (com.totalMass <= 0) return;
      const p = this.worldToScreen(com.x, com.y, camera);
      const size = 8;
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x - size, p.y);
      ctx.lineTo(p.x + size, p.y);
      ctx.moveTo(p.x, p.y - size);
      ctx.lineTo(p.x, p.y + size);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    drawEffects(ctx, effects, camera) {
      for (let i = 0; i < effects.length; i++) {
        const ef = effects[i];
        const t = Math.min(1, ef.age / ef.duration);
        const pos = this.worldToScreen(ef.x, ef.y, camera);
        const curR = (ef.radius + (ef.maxRadius - ef.radius) * (1 - Math.pow(1 - t, 3))) * camera.zoom;

        // Expanding shockwave ring
        ctx.save();
        ctx.strokeStyle = rgba(ef.color, (1 - t) * 0.75);
        ctx.lineWidth = Math.max(1, (1 - t) * 3.5);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, curR, 0, Math.PI * 2);
        ctx.stroke();

        // Glowing debris sparks
        for (let p = 0; p < ef.particles.length; p++) {
          const pt = ef.particles[p];
          const sp = this.worldToScreen(pt.x, pt.y, camera);
          ctx.fillStyle = rgba(ef.color, pt.alpha * 0.9);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, pt.size * Math.min(1.5, Math.max(0.7, camera.zoom)), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    drawPrediction(ctx, prediction, camera) {
      const pts = prediction.points;
      if (!pts || pts.length < 2) return;

      const colorMap = {
        circular: '#34d399',
        elliptical: '#38bdf8',
        escape: '#fbbf24',
        collision: '#fb7185',
        free: '#94a3b8'
      };
      const color = colorMap[prediction.orbitState] || '#38bdf8';
      const rgb = hexToRgb(color);

      ctx.save();
      for (let i = 1; i < pts.length; i++) {
        const frac = 1 - i / pts.length;
        const p = this.worldToScreen(pts[i].x, pts[i].y, camera);
        ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(frac * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.4 + frac * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      if (prediction.willCollide) {
        const last = this.worldToScreen(pts[pts.length - 1].x, pts[pts.length - 1].y, camera);
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(last.x - 6, last.y - 6);
        ctx.lineTo(last.x + 6, last.y + 6);
        ctx.moveTo(last.x + 6, last.y - 6);
        ctx.lineTo(last.x - 6, last.y + 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawLaunchOverlay(ctx, launch, prediction, camera) {
      const start = this.worldToScreen(launch.x, launch.y, camera);
      const r = Math.max(3.5, Orbita.massToRadius(launch.mass) * camera.zoom);
      const tierInfo = Orbita.classifyMass(launch.mass);

      // Draw ghost body if creating a new one
      if (launch.mode === 'create') {
        const ghostBody = {
          x: launch.x,
          y: launch.y,
          mass: launch.mass,
          radius: Orbita.massToRadius(launch.mass),
          tierInfo,
          color: launch.color,
          pulsePhase: 0
        };
        ctx.save();
        ctx.globalAlpha = 0.85;
        this.drawBody(ctx, ghostBody, camera, { isSelected: false, isHovered: false, isResizing: false });
        ctx.restore();

        // Pulsing spawn ring
        ctx.save();
        ctx.strokeStyle = rgba(launch.color, 0.8);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(start.x, start.y, r + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw velocity launch arrow
      const tipX = start.x + launch.dragScreenDx;
      const tipY = start.y + launch.dragScreenDy;
      const dragLen = Math.hypot(launch.dragScreenDx, launch.dragScreenDy);

      if (dragLen > 4) {
        const stateColor = prediction
          ? ({
              circular: '#34d399',
              elliptical: '#38bdf8',
              escape: '#fbbf24',
              collision: '#fb7185',
              free: '#e2e8f0'
            }[prediction.orbitState] || '#38bdf8')
          : '#38bdf8';

        this.drawArrow(ctx, start.x, start.y, tipX, tipY, stateColor, 2.4);

        // Sleek floating launch pill
        const speed = Math.hypot(launch.vx, launch.vy);
        const stateLabels = {
          circular: 'Circular Orbit',
          elliptical: 'Elliptical Orbit',
          escape: 'Escape Velocity',
          collision: 'Collision Course',
          free: 'Free Trajectory'
        };
        const statusText = prediction ? stateLabels[prediction.orbitState] : '';
        const label = `v ${speed.toFixed(1)}  •  m ${formatMass(launch.mass)}${statusText ? `  •  ${statusText}` : ''}`;
        if (launch.isTouch) {
          this.drawFloatingPill(ctx, tipX - 80, tipY - 58, label, stateColor);
        } else {
          this.drawFloatingPill(ctx, tipX + 14, tipY - 16, label, stateColor);
        }
      } else {
        const label = `m ${formatMass(launch.mass)} (${tierInfo.label}) — Drag to launch`;
        if (launch.isTouch) {
          this.drawFloatingPill(ctx, start.x - 90, start.y - r - 48, label, '#94a3b8');
        } else {
          this.drawFloatingPill(ctx, start.x + r + 14, start.y - 12, label, '#94a3b8');
        }
      }
    }

    drawMassDragOverlay(ctx, massDrag, camera) {
      const worldX = massDrag.body ? massDrag.body.x : massDrag.worldX;
      const worldY = massDrag.body ? massDrag.body.y : massDrag.worldY;
      const mass = massDrag.body ? massDrag.body.mass : massDrag.previewMass;
      const tierInfo = Orbita.classifyMass(mass);
      const color = massDrag.body ? massDrag.body.color : Orbita.pickColorForMass(mass, massDrag.colorSeed);
      const pos = this.worldToScreen(worldX, worldY, camera);
      const r = Math.max(4, Orbita.massToRadius(mass) * camera.zoom);

      // If tuning next-spawn brush on empty space, render a crisp ghost orb preview
      if (!massDrag.body) {
        const previewBody = {
          x: worldX,
          y: worldY,
          mass,
          radius: Orbita.massToRadius(mass),
          tierInfo,
          color,
          pulsePhase: 0
        };
        ctx.save();
        ctx.globalAlpha = 0.8;
        this.drawBody(ctx, previewBody, camera, { isSelected: false, isHovered: false, isResizing: true });
        ctx.restore();
      }

      // Draw sleek vertical scale guide next to the body (flip to left side if near right edge)
      const radialOffset = r + (tierInfo.tier === 'black_hole' ? r * 0.9 : 0) + 20;
      const flipLeft = pos.x + radialOffset + 24 > this.width;
      const gaugeX = Math.max(18, Math.min(this.width - 18, flipLeft ? pos.x - radialOffset : pos.x + radialOffset));
      const gaugeY = Math.max(70, Math.min(this.height - 90, pos.y));
      const gaugeH = 88;
      const logFrac = Math.max(0, Math.min(1, Math.log10(Math.max(1, mass)) / Math.log10(120000)));

      ctx.save();
      // Vertical track
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(gaugeX, gaugeY + gaugeH * 0.5);
      ctx.lineTo(gaugeX, gaugeY - gaugeH * 0.5);
      ctx.stroke();

      // Active fill
      const fillTop = gaugeY + gaugeH * 0.5 - logFrac * gaugeH;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(gaugeX, gaugeY + gaugeH * 0.5);
      ctx.lineTo(gaugeX, fillTop);
      ctx.stroke();

      // Thumb dot
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(gaugeX, fillTop, 5, 0, Math.PI * 2);
      ctx.fill();

      // Label pill (shifted above finger on touch screens)
      const prefix = massDrag.body ? 'Mass' : 'Spawn Mass';
      const label = `${prefix}: ${formatMass(mass)}  •  ${tierInfo.label}  (↑↓)`;
      if (massDrag.isTouch) {
        this.drawFloatingPill(ctx, pos.x - 100, gaugeY - gaugeH * 0.5 - 38, label, '#fbbf24');
      } else {
        this.drawFloatingPill(ctx, flipLeft ? gaugeX - 220 : gaugeX + 14, gaugeY - 14, label, '#fbbf24');
      }
      ctx.restore();
    }

    drawArrow(ctx, x1, y1, x2, y2, color, width) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;
      const angle = Math.atan2(dy, dx);
      const headLen = Math.min(13, Math.max(6, len * 0.25));

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width || 2;
      ctx.lineCap = 'round';

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawFloatingPill(ctx, x, y, text, accentColor) {
      ctx.save();
      ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const metrics = ctx.measureText(text);
      const padX = 10;
      const boxW = metrics.width + padX * 2;
      const boxH = 26;

      // Clamp pill inside viewport
      const clampedX = Math.max(12, Math.min(this.width - boxW - 12, x));
      const clampedY = Math.max(12, Math.min(this.height - boxH - 12, y));

      ctx.fillStyle = 'rgba(10, 15, 29, 0.86)';
      ctx.strokeStyle = rgba(accentColor || '#38bdf8', 0.6);
      ctx.lineWidth = 1.2;

      this.roundRect(ctx, clampedX, clampedY, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, clampedX + padX, clampedY + boxH * 0.5 + 0.5);
      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  Orbita.Renderer = Renderer;
  Orbita.formatMass = formatMass;
})(window.Orbita = window.Orbita || {});
