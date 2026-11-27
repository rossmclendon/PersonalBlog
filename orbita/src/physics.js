(function (Orbita) {
  'use strict';

  // Gravitational constant tuned for crisp, intuitive on-screen orbital speeds
  const G = 120;
  const SOFTENING = 4.0; // Prevents infinite force singularities on near-zero distance
  const MAX_TRAIL_POINTS = 260;

  let nextBodyId = 1;

  /**
   * Celestial classification based on mass
   */
  function classifyMass(mass) {
    if (mass < 12) {
      return {
        tier: 'asteroid',
        label: 'Asteroid',
        glow: 0.15,
        palette: ['#94a3b8', '#a8b5c8', '#cbd5e1', '#8fa3b0']
      };
    }
    if (mass < 85) {
      return {
        tier: 'rocky',
        label: 'Rocky Planet',
        glow: 0.35,
        palette: ['#38bdf8', '#34d399', '#fb923c', '#f472b6', '#60a5fa', '#a3e635']
      };
    }
    if (mass < 450) {
      return {
        tier: 'giant',
        label: 'Gas Giant',
        glow: 0.5,
        palette: ['#f59e0b', '#818cf8', '#22d3ee', '#e879f9', '#fbbf24']
      };
    }
    if (mass < 2500) {
      return {
        tier: 'red_dwarf',
        label: 'Red Dwarf',
        glow: 1.0,
        palette: ['#ff6b4a', '#ff5733', '#f97316']
      };
    }
    if (mass < 12000) {
      return {
        tier: 'star',
        label: 'Yellow Star',
        glow: 1.35,
        palette: ['#fde047', '#fef08a', '#facc15']
      };
    }
    if (mass < 38000) {
      return {
        tier: 'blue_giant',
        label: 'Blue Supergiant',
        glow: 1.65,
        palette: ['#7dd3fc', '#38bdf8', '#93c5fd']
      };
    }
    return {
      tier: 'black_hole',
      label: 'Black Hole',
      glow: 1.9,
      palette: ['#ff9d2e']
    };
  }

  /**
   * Smooth physical/visual radius as a function of mass
   */
  function massToRadius(mass) {
    const clamped = Math.max(1, mass);
    if (clamped >= 38000) {
      // Black holes are dense: slightly smaller core with huge visual accretion disk
      return Math.min(34, 16 + Math.pow(clamped - 38000, 0.22) * 1.15);
    }
    // Cube-root-like volume scaling with gentle compression at huge masses
    return Math.max(3.5, Math.min(40, 2.6 + Math.pow(clamped, 0.31) * 1.55));
  }

  function pickColorForMass(mass, seed) {
    const info = classifyMass(mass);
    const idx = Math.abs(seed || 0) % info.palette.length;
    return info.palette[idx];
  }

  class Body {
    constructor(opts) {
      this.id = nextBodyId++;
      this.name = opts.name || `Body ${this.id}`;
      this.x = opts.x || 0;
      this.y = opts.y || 0;
      this.vx = opts.vx || 0;
      this.vy = opts.vy || 0;
      this.ax = 0;
      this.ay = 0;
      this.colorSeed = opts.colorSeed !== undefined ? opts.colorSeed : Math.floor(Math.random() * 1000);
      this.customColor = opts.color || null;
      this.mass = Math.max(1, opts.mass || 25);
      this.radius = massToRadius(this.mass);
      this.tierInfo = classifyMass(this.mass);
      this.color = this.customColor || pickColorForMass(this.mass, this.colorSeed);
      this.trail = [];
      this.trailTimer = 0;
      this.age = 0;
      this.fixed = Boolean(opts.fixed);
      this.orbitsCompleted = 0;
      this.accumulatedAngle = 0;
      this.lastOrbitAngle = null;
      this.orbitAnchorId = null;
      this.pulsePhase = Math.random() * Math.PI * 2;
    }

    setMass(newMass) {
      const prevTier = this.tierInfo.tier;
      this.mass = Math.max(1, Math.min(120000, newMass));
      this.radius = massToRadius(this.mass);
      this.tierInfo = classifyMass(this.mass);
      if (this.tierInfo.tier !== prevTier) {
        this.customColor = null;
        this.color = pickColorForMass(this.mass, this.colorSeed);
      }
    }

    speed() {
      return Math.hypot(this.vx, this.vy);
    }

    recordTrail() {
      const len = this.trail.length;
      if (len > 0) {
        const last = this.trail[len - 1];
        const dx = this.x - last.x;
        const dy = this.y - last.y;
        if (dx * dx + dy * dy < 9) return;
      }
      this.trail.push({ x: this.x, y: this.y });
      if (this.trail.length > MAX_TRAIL_POINTS) {
        this.trail.shift();
      }
    }
  }

  class PhysicsWorld {
    constructor() {
      this.G = G;
      this.softening = SOFTENING;
      this.bodies = [];
      this.simTime = 0;
      this.collisionMode = 'merge'; // 'merge' | 'bounce' | 'none'
      this.effects = []; // Visual shockwaves & sparks from mergers/collisions
      this.onCollision = null;
      this.totalMergers = 0;
    }

    clear() {
      this.bodies = [];
      this.effects = [];
      this.simTime = 0;
      this.totalMergers = 0;
      nextBodyId = 1;
    }

    addBody(opts) {
      const body = opts instanceof Body ? opts : new Body(opts);
      this.bodies.push(body);
      this.computeAccelerations(this.bodies);
      return body;
    }

    removeBody(id) {
      const idx = this.bodies.findIndex((b) => b.id === id);
      if (idx !== -1) {
        this.bodies.splice(idx, 1);
      }
    }

    getBodyById(id) {
      return this.bodies.find((b) => b.id === id) || null;
    }

    /**
     * Compute pairwise Newtonian gravitational accelerations:
     * a_i = sum_{j != i} G * m_j * (r_j - r_i) / (|r_j - r_i|^2 + eps^2)^(3/2)
     */
    computeAccelerations(bodies) {
      const n = bodies.length;
      const g = this.G;
      const eps2 = this.softening * this.softening;

      for (let i = 0; i < n; i++) {
        bodies[i].ax = 0;
        bodies[i].ay = 0;
      }

      for (let i = 0; i < n; i++) {
        const bi = bodies[i];
        for (let j = i + 1; j < n; j++) {
          const bj = bodies[j];
          const dx = bj.x - bi.x;
          const dy = bj.y - bi.y;
          const distSq = dx * dx + dy * dy + eps2;
          const invDist = 1 / Math.sqrt(distSq);
          const invDist3 = invDist * invDist * invDist;
          const f = g * invDist3;

          if (!bi.fixed) {
            bi.ax += dx * f * bj.mass;
            bi.ay += dy * f * bj.mass;
          }
          if (!bj.fixed) {
            bj.ax -= dx * f * bi.mass;
            bj.ay -= dy * f * bi.mass;
          }
        }
      }
    }

    /**
     * Advance physics using symplectic Velocity Verlet integration
     */
    step(dt, substeps) {
      if (dt <= 0) return;
      const steps = Math.max(1, substeps || 8);
      const h = dt / steps;
      const halfH = 0.5 * h;
      const halfH2 = 0.5 * h * h;

      // Ensure initial accelerations are current
      this.computeAccelerations(this.bodies);

      for (let s = 0; s < steps; s++) {
        const bodies = this.bodies;
        const n = bodies.length;

        // 1. Update positions and half-step velocities
        for (let i = 0; i < n; i++) {
          const b = bodies[i];
          if (b.fixed) continue;
          b.x += b.vx * h + b.ax * halfH2;
          b.y += b.vy * h + b.ay * halfH2;
          b.vx += b.ax * halfH;
          b.vy += b.ay * halfH;
        }

        // 2. Recompute gravitational accelerations at new positions
        this.computeAccelerations(bodies);

        // 3. Complete velocity step
        for (let i = 0; i < n; i++) {
          const b = bodies[i];
          if (b.fixed) continue;
          b.vx += b.ax * halfH;
          b.vy += b.ay * halfH;
          b.age += h;
        }

        // 4. Resolve collisions
        if (this.collisionMode !== 'none') {
          this.resolveCollisions();
        }

        this.simTime += h;
      }

      // Record trails & track orbit completions once per visual frame
      const dominant = this.getMostMassiveBody();
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        b.recordTrail();
        this.updateOrbitTracking(b, dominant);
      }

      // Update visual effects
      this.updateEffects(dt);
    }

    updateOrbitTracking(body, dominant) {
      if (!dominant || body.id === dominant.id || body.mass >= dominant.mass * 0.85) {
        body.lastOrbitAngle = null;
        return;
      }
      if (body.orbitAnchorId !== dominant.id) {
        body.orbitAnchorId = dominant.id;
        body.lastOrbitAngle = Math.atan2(body.y - dominant.y, body.x - dominant.x);
        body.accumulatedAngle = 0;
        return;
      }
      const angle = Math.atan2(body.y - dominant.y, body.x - dominant.x);
      let delta = angle - body.lastOrbitAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      body.accumulatedAngle += delta;
      body.lastOrbitAngle = angle;

      const completed = Math.floor(Math.abs(body.accumulatedAngle) / (Math.PI * 2));
      if (completed > body.orbitsCompleted) {
        body.orbitsCompleted = completed;
      }
    }

    resolveCollisions() {
      const bodies = this.bodies;
      let mergedAny = false;

      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = (a.radius + b.radius) * 0.88;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDist * minDist) {
            if (this.collisionMode === 'merge') {
              const survivor = a.mass >= b.mass ? a : b;
              const absorbed = a.mass >= b.mass ? b : a;
              const absorbedIdx = a.mass >= b.mass ? j : i;

              const totalMass = survivor.mass + absorbed.mass;
              const relSpeed = Math.hypot(a.vx - b.vx, a.vy - b.vy);
              const impactX = (a.x * b.radius + b.x * a.radius) / (a.radius + b.radius);
              const impactY = (a.y * b.radius + b.y * a.radius) / (a.radius + b.radius);

              if (!survivor.fixed) {
                survivor.x = (survivor.x * survivor.mass + absorbed.x * absorbed.mass) / totalMass;
                survivor.y = (survivor.y * survivor.mass + absorbed.y * absorbed.mass) / totalMass;
                survivor.vx = (survivor.vx * survivor.mass + absorbed.vx * absorbed.mass) / totalMass;
                survivor.vy = (survivor.vy * survivor.mass + absorbed.vy * absorbed.mass) / totalMass;
              }
              survivor.setMass(totalMass);

              this.spawnImpactEffect(impactX, impactY, absorbed.color, Math.min(2.5, 0.6 + relSpeed / 120), absorbed.radius);
              bodies.splice(absorbedIdx, 1);
              this.totalMergers++;
              mergedAny = true;

              if (this.onCollision) {
                this.onCollision({ type: 'merge', survivor, absorbed, relSpeed, x: impactX, y: impactY });
              }

              // Adjust loop indices safely
              if (absorbedIdx === i) {
                i--;
                break;
              } else {
                j--;
              }
            } else if (this.collisionMode === 'bounce') {
              const dist = Math.sqrt(distSq) || 0.001;
              const nx = dx / dist;
              const ny = dy / dist;

              // Separate overlapping bodies
              const overlap = minDist - dist;
              const totalMass = a.mass + b.mass;
              if (!a.fixed) {
                a.x -= nx * overlap * (b.mass / totalMass);
                a.y -= ny * overlap * (b.mass / totalMass);
              }
              if (!b.fixed) {
                b.x += nx * overlap * (a.mass / totalMass);
                b.y += ny * overlap * (a.mass / totalMass);
              }

              // Elastic collision impulse with slight restitution damping (0.85)
              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const velAlongNormal = rvx * nx + rvy * ny;
              if (velAlongNormal < 0) {
                const restitution = 0.85;
                const invMassA = a.fixed ? 0 : 1 / a.mass;
                const invMassB = b.fixed ? 0 : 1 / b.mass;
                const impulse = (-(1 + restitution) * velAlongNormal) / (invMassA + invMassB || 1);

                if (!a.fixed) {
                  a.vx -= impulse * invMassA * nx;
                  a.vy -= impulse * invMassA * ny;
                }
                if (!b.fixed) {
                  b.vx += impulse * invMassB * nx;
                  b.vy += impulse * invMassB * ny;
                }

                const impactX = a.x + nx * a.radius;
                const impactY = a.y + ny * a.radius;
                this.spawnImpactEffect(impactX, impactY, '#e2e8f0', 0.45, Math.min(a.radius, b.radius));
                if (this.onCollision) {
                  this.onCollision({ type: 'bounce', a, b, relSpeed: Math.abs(velAlongNormal), x: impactX, y: impactY });
                }
              }
            }
          }
        }
      }

      if (mergedAny) {
        this.computeAccelerations(this.bodies);
      }
    }

    spawnImpactEffect(x, y, color, intensity, size) {
      const particles = [];
      const count = Math.min(28, Math.floor(10 + intensity * 10));
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const speed = (25 + Math.random() * 110) * intensity;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 1.2 + Math.random() * 2.4,
          alpha: 1
        });
      }
      this.effects.push({
        x,
        y,
        color,
        radius: Math.max(6, size),
        maxRadius: Math.max(28, size * 4.5 * intensity),
        age: 0,
        duration: 0.75,
        particles
      });
    }

    updateEffects(dt) {
      for (let i = this.effects.length - 1; i >= 0; i--) {
        const ef = this.effects[i];
        ef.age += dt;
        const t = ef.age / ef.duration;
        for (let p = 0; p < ef.particles.length; p++) {
          const pt = ef.particles[p];
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vx *= 0.96;
          pt.vy *= 0.96;
          pt.alpha = Math.max(0, 1 - t);
        }
        if (ef.age >= ef.duration) {
          this.effects.splice(i, 1);
        }
      }
    }

    getMostMassiveBody(excludeId) {
      let best = null;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if (b.id === excludeId) continue;
        if (!best || b.mass > best.mass) best = b;
      }
      return best;
    }

    /**
     * Find strongest gravitational attractor at (x, y)
     */
    getDominantAttractorAt(x, y, excludeId) {
      let best = null;
      let bestPull = 0;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if (b.id === excludeId) continue;
        const dx = b.x - x;
        const dy = b.y - y;
        const distSq = dx * dx + dy * dy + 1;
        const pull = b.mass / distSq;
        if (pull > bestPull) {
          bestPull = pull;
          best = b;
        }
      }
      return best;
    }

    /**
     * Circular orbital velocity around a target body at (x, y)
     */
    getCircularOrbitVelocity(x, y, targetBody, clockwise) {
      if (!targetBody) return { vx: 0, vy: 0, speed: 0 };
      const dx = x - targetBody.x;
      const dy = y - targetBody.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return { vx: targetBody.vx, vy: targetBody.vy, speed: 0 };
      const speed = Math.sqrt((this.G * targetBody.mass) / dist);
      const dir = clockwise ? 1 : -1;
      const tx = (-dy / dist) * dir;
      const ty = (dx / dist) * dir;
      return {
        vx: targetBody.vx + tx * speed,
        vy: targetBody.vy + ty * speed,
        speed
      };
    }

    /**
     * Center of mass (barycenter) of the entire system
     */
    getCenterOfMass() {
      let totalMass = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        totalMass += b.mass;
        cx += b.x * b.mass;
        cy += b.y * b.mass;
      }
      if (totalMass === 0) return { x: 0, y: 0, totalMass: 0 };
      return { x: cx / totalMass, y: cy / totalMass, totalMass };
    }

    /**
     * Total kinetic + gravitational potential energy of the system
     */
    getSystemEnergy() {
      let kinetic = 0;
      let potential = 0;
      const n = this.bodies.length;
      const eps2 = this.softening * this.softening;
      for (let i = 0; i < n; i++) {
        const a = this.bodies[i];
        kinetic += 0.5 * a.mass * (a.vx * a.vx + a.vy * a.vy);
        for (let j = i + 1; j < n; j++) {
          const b = this.bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy + eps2);
          potential -= (this.G * a.mass * b.mass) / dist;
        }
      }
      return { kinetic, potential, total: kinetic + potential };
    }

    /**
     * Predict future trajectory of a candidate body using full N-body Velocity Verlet
     * so the user sees an accurate live orbital preview while dragging!
     */
    predictTrajectory(candidate, steps, dt, excludeId) {
      const nSteps = steps || 220;
      const h = dt || 0.032;
      const halfH = 0.5 * h;
      const halfH2 = 0.5 * h * h;
      const eps2 = this.softening * this.softening;
      const g = this.G;

      // Clone existing bodies + candidate
      const clones = [];
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if (b.id === excludeId) continue;
        clones.push({
          x: b.x,
          y: b.y,
          vx: b.vx,
          vy: b.vy,
          ax: 0,
          ay: 0,
          mass: b.mass,
          radius: b.radius,
          fixed: b.fixed,
          isTarget: false
        });
      }

      const target = {
        x: candidate.x,
        y: candidate.y,
        vx: candidate.vx,
        vy: candidate.vy,
        ax: 0,
        ay: 0,
        mass: candidate.mass,
        radius: massToRadius(candidate.mass),
        fixed: false,
        isTarget: true
      };
      clones.push(target);

      const calcAcc = () => {
        const len = clones.length;
        for (let i = 0; i < len; i++) {
          clones[i].ax = 0;
          clones[i].ay = 0;
        }
        for (let i = 0; i < len; i++) {
          const bi = clones[i];
          for (let j = i + 1; j < len; j++) {
            const bj = clones[j];
            const dx = bj.x - bi.x;
            const dy = bj.y - bi.y;
            const d2 = dx * dx + dy * dy + eps2;
            const invD = 1 / Math.sqrt(d2);
            const f = g * invD * invD * invD;
            if (!bi.fixed) {
              bi.ax += dx * f * bj.mass;
              bi.ay += dy * f * bj.mass;
            }
            if (!bj.fixed) {
              bj.ax -= dx * f * bi.mass;
              bj.ay -= dy * f * bi.mass;
            }
          }
        }
      };

      calcAcc();

      const points = [{ x: target.x, y: target.y }];
      let willCollide = false;

      // Determine orbit classification relative to dominant attractor
      const dom = this.getDominantAttractorAt(candidate.x, candidate.y, excludeId);
      let orbitState = 'free';
      if (dom) {
        const dx = candidate.x - dom.x;
        const dy = candidate.y - dom.y;
        const r = Math.hypot(dx, dy) || 1;
        const rvx = candidate.vx - dom.vx;
        const rvy = candidate.vy - dom.vy;
        const v2 = rvx * rvx + rvy * rvy;
        const mu = g * (dom.mass + candidate.mass);
        const specificEnergy = 0.5 * v2 - mu / r;
        const vCirc = Math.sqrt(mu / r);
        const vRatio = Math.sqrt(v2) / (vCirc || 1);

        if (specificEnergy >= 0) {
          orbitState = 'escape';
        } else if (vRatio > 0.88 && vRatio < 1.12) {
          orbitState = 'circular';
        } else {
          orbitState = 'elliptical';
        }
      }

      for (let s = 0; s < nSteps; s++) {
        for (let i = 0; i < clones.length; i++) {
          const b = clones[i];
          if (b.fixed) continue;
          b.x += b.vx * h + b.ax * halfH2;
          b.y += b.vy * h + b.ay * halfH2;
          b.vx += b.ax * halfH;
          b.vy += b.ay * halfH;
        }
        calcAcc();
        for (let i = 0; i < clones.length; i++) {
          const b = clones[i];
          if (b.fixed) continue;
          b.vx += b.ax * halfH;
          b.vy += b.ay * halfH;
        }

        // Check predicted collision with any other body
        for (let i = 0; i < clones.length - 1; i++) {
          const other = clones[i];
          const dx = target.x - other.x;
          const dy = target.y - other.y;
          const minR = (target.radius + other.radius) * 0.88;
          if (dx * dx + dy * dy < minR * minR) {
            willCollide = true;
            points.push({ x: target.x, y: target.y });
            break;
          }
        }
        if (willCollide) break;

        if (s % 2 === 0) {
          points.push({ x: target.x, y: target.y });
        }
      }

      return {
        points,
        willCollide,
        orbitState: willCollide ? 'collision' : orbitState
      };
    }

    /**
     * Gravitational field vector at arbitrary world point (x, y)
     */
    getFieldAt(x, y) {
      let gx = 0;
      let gy = 0;
      const eps2 = 160; // Smooth for grid visualization
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        const dx = b.x - x;
        const dy = b.y - y;
        const d2 = dx * dx + dy * dy + eps2;
        const invD = 1 / Math.sqrt(d2);
        const f = this.G * b.mass * invD * invD * invD;
        gx += dx * f;
        gy += dy * f;
      }
      return { gx, gy };
    }
  }

  Orbita.G = G;
  Orbita.Body = Body;
  Orbita.PhysicsWorld = PhysicsWorld;
  Orbita.classifyMass = classifyMass;
  Orbita.massToRadius = massToRadius;
  Orbita.pickColorForMass = pickColorForMass;
})(window.Orbita = window.Orbita || {});
