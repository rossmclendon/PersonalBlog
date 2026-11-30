(function (Orbita) {
  'use strict';

  const PRESETS = {
    solar: {
      id: 'solar',
      name: 'Solar System',
      description: 'A yellow star with four planets in stable Newtonian orbits — ready for your own worlds.',
      defaultZoom: 0.92,
      build(world) {
        world.clear();
        const starMass = 6500;
        const star = world.addBody({
          name: 'Helios',
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          mass: starMass,
          color: '#fde047'
        });

        const planets = [
          { name: 'Pyros', dist: 125, mass: 18, angle: 0.4, color: '#fb923c' },
          { name: 'Aurelia', dist: 215, mass: 42, angle: 2.3, color: '#38bdf8' },
          { name: 'Verdant', dist: 340, mass: 340, angle: 4.1, color: '#f59e0b' },
          { name: 'Glacies', dist: 475, mass: 110, angle: 5.5, color: '#818cf8' }
        ];

        // Track total momentum so the whole system stays stationary at barycenter
        let px = 0;
        let py = 0;

        planets.forEach((p) => {
          const x = Math.cos(p.angle) * p.dist;
          const y = Math.sin(p.angle) * p.dist;
          const v = Math.sqrt((world.G * (starMass + p.mass)) / p.dist);
          const vx = -Math.sin(p.angle) * v;
          const vy = Math.cos(p.angle) * v;
          world.addBody({
            name: p.name,
            x,
            y,
            vx,
            vy,
            mass: p.mass,
            color: p.color
          });
          px += vx * p.mass;
          py += vy * p.mass;
        });

        // Add a small moon well inside Verdant's Hill sphere
        const giant = world.bodies[3];
        if (giant) {
          const moonDist = 28;
          const mv = Math.sqrt((world.G * giant.mass) / moonDist);
          const moonMass = 3;
          const mx = giant.x + moonDist;
          const my = giant.y;
          const mvx = giant.vx;
          const mvy = giant.vy + mv;
          world.addBody({
            name: 'Selene',
            x: mx,
            y: my,
            vx: mvx,
            vy: mvy,
            mass: moonMass,
            color: '#cbd5e1'
          });
          px += mvx * moonMass;
          py += mvy * moonMass;
        }

        // Balance star momentum
        star.vx = -px / star.mass;
        star.vy = -py / star.mass;
      }
    },

    binary: {
      id: 'binary',
      name: 'Binary Stars',
      description: 'Twin stars locked in a mutual gravitational waltz with a circumbinary world.',
      defaultZoom: 0.88,
      build(world) {
        world.clear();
        const m = 4200;
        const r = 105;
        // Circular orbit speed for equal masses separated by 2r: v = sqrt(G*m / (4*r))
        const v = Math.sqrt((world.G * m) / (4 * r));

        world.addBody({
          name: 'Castor',
          x: -r,
          y: 0,
          vx: 0,
          vy: -v,
          mass: m,
          color: '#fde047'
        });
        world.addBody({
          name: 'Pollux',
          x: r,
          y: 0,
          vx: 0,
          vy: v,
          mass: m,
          color: '#ff6b4a'
        });

        // Circumbinary planet
        const pr = 360;
        const pv = Math.sqrt((world.G * (2 * m)) / pr);
        world.addBody({
          name: 'Tatooine',
          x: 0,
          y: -pr,
          vx: pv,
          vy: 0,
          mass: 48,
          color: '#38bdf8'
        });
      }
    },

    figure8: {
      id: 'figure8',
      name: 'Figure-8 Three-Body',
      description: 'The famous Chenciner–Montgomery choreography: three equal stars weaving an endless infinity loop.',
      defaultZoom: 1.05,
      build(world) {
        world.clear();
        // Exact dimensionless Chenciner-Montgomery initial conditions scaled to our G & units
        const mass = 3200;
        const L = 195;
        const vScale = Math.sqrt((world.G * mass) / L);

        const x1 = 0.97000436 * L;
        const y1 = -0.24308753 * L;
        const vx3 = -0.93240737 * vScale;
        const vy3 = -0.86473146 * vScale;

        world.addBody({
          name: 'Alpha',
          x: x1,
          y: y1,
          vx: -vx3 / 2,
          vy: -vy3 / 2,
          mass,
          color: '#38bdf8'
        });
        world.addBody({
          name: 'Beta',
          x: -x1,
          y: -y1,
          vx: -vx3 / 2,
          vy: -vy3 / 2,
          mass,
          color: '#f472b6'
        });
        world.addBody({
          name: 'Gamma',
          x: 0,
          y: 0,
          vx: vx3,
          vy: vy3,
          mass,
          color: '#fde047'
        });
      }
    },

    blackhole: {
      id: 'blackhole',
      name: 'Singularity Accretion',
      description: 'A supermassive black hole surrounded by fast-whirling stars and rogue planets.',
      defaultZoom: 0.78,
      build(world) {
        world.clear();
        const bhMass = 48000;
        world.addBody({
          name: 'Gargantua',
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          mass: bhMass
        });

        const ringCount = 6;
        for (let i = 0; i < ringCount; i++) {
          const dist = 185 + i * 66;
          const angle = (i * Math.PI * 2) / ringCount + 0.3;
          const ecc = i % 2 === 0 ? 1.0 : 0.94;
          const v = Math.sqrt((world.G * bhMass) / dist) * ecc;
          const m = i % 3 === 0 ? 520 : 28 + i * 16;
          world.addBody({
            name: `Orbiter ${i + 1}`,
            x: Math.cos(angle) * dist,
            y: Math.sin(angle) * dist,
            vx: -Math.sin(angle) * v,
            vy: Math.cos(angle) * v,
            mass: m
          });
        }
      }
    },

    empty: {
      id: 'empty',
      name: 'Empty Space',
      description: 'A blank cosmic canvas. Left-click to place stars & planets, drag to launch, right-drag up/down for mass.',
      defaultZoom: 1.0,
      build(world) {
        world.clear();
      }
    }
  };

  /**
   * Optional Orbital Mechanics Game Challenges
   */
  const CHALLENGES = [
    {
      id: 'first_orbit',
      title: 'Stable Orbit',
      goalText: 'Launch a new planet and complete 2 full orbits around the star without crashing.',
      setup(world) {
        world.clear();
        world.addBody({
          name: 'Sol',
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          mass: 7000,
          color: '#fde047'
        });
      },
      evaluate(world, state) {
        const star = world.getMostMassiveBody();
        if (!star) return { progress: 0, text: 'Keep the central star alive!', completed: false };
        let maxOrbits = 0;
        for (const b of world.bodies) {
          if (b.id === star.id) continue;
          const frac = Math.abs(b.accumulatedAngle) / (Math.PI * 2);
          if (frac > maxOrbits) maxOrbits = frac;
        }
        const progress = Math.min(1, maxOrbits / 2);
        return {
          progress,
          text: `${maxOrbits.toFixed(1)} / 2.0 orbits completed`,
          completed: maxOrbits >= 2.0
        };
      }
    },
    {
      id: 'architect',
      title: 'System Architect',
      goalText: 'Create 4+ bodies orbiting the star simultaneously for 12s with zero collisions.',
      setup(world) {
        world.clear();
        world.addBody({
          name: 'Prime Star',
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          mass: 8500,
          color: '#fde047'
        });
      },
      evaluate(world, state, dt) {
        if (state.lastMergers === undefined) state.lastMergers = world.totalMergers;
        if (world.totalMergers > state.lastMergers) {
          state.holdTimer = 0;
          state.lastMergers = world.totalMergers;
        }
        const star = world.getMostMassiveBody();
        let boundCount = 0;
        if (star) {
          for (const b of world.bodies) {
            if (b.id === star.id) continue;
            const r = Math.hypot(b.x - star.x, b.y - star.y);
            const v2 = (b.vx - star.vx) ** 2 + (b.vy - star.vy) ** 2;
            const energy = 0.5 * v2 - (world.G * (star.mass + b.mass)) / (r || 1);
            if (energy < 0 && r < 950) boundCount++;
          }
        }
        if (boundCount >= 4) {
          state.holdTimer = (state.holdTimer || 0) + dt;
        } else {
          state.holdTimer = Math.max(0, (state.holdTimer || 0) - dt * 0.5);
        }
        const t = state.holdTimer || 0;
        return {
          progress: Math.min(1, t / 12),
          text: `${boundCount}/4 orbiting • ${t.toFixed(1)}s / 12.0s`,
          completed: t >= 12
        };
      }
    },
    {
      id: 'binary_survivor',
      title: 'Binary Survivor',
      goalText: 'Launch a planet into a binary star system and keep it bound for 15 seconds.',
      setup(world) {
        PRESETS.binary.build(world);
        // Remove the starter planet so the player launches their own
        if (world.bodies.length > 2) {
          world.bodies.pop();
        }
      },
      evaluate(world, state, dt) {
        const com = world.getCenterOfMass();
        let bestAlive = 0;
        if (world.bodies.length >= 3) {
          for (let i = 2; i < world.bodies.length; i++) {
            const b = world.bodies[i];
            const dist = Math.hypot(b.x - com.x, b.y - com.y);
            if (dist < 750) {
              bestAlive = Math.max(bestAlive, b.age);
            }
          }
        }
        return {
          progress: Math.min(1, bestAlive / 15),
          text: world.bodies.length < 3 ? 'Launch a planet around the twin stars!' : `Survived ${bestAlive.toFixed(1)}s / 15.0s`,
          completed: bestAlive >= 15
        };
      }
    },
    {
      id: 'singularity',
      title: 'Forge a Black Hole',
      goalText: 'Hold Right-Click & drag UP on any object to grow its mass past 38,000 into a Black Hole, then orbit it!',
      touchGoalText: 'Use Mass mode, the Mass slider, or Long-Press & drag UP on any object to grow its mass past 38,000 into a Black Hole, then orbit it!',
      setup(world) {
        world.clear();
        world.addBody({
          name: 'Proto-Star',
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          mass: 1200,
          color: '#ff6b4a'
        });
      },
      evaluate(world) {
        const bh = world.bodies.find((b) => b.tierInfo.tier === 'black_hole');
        if (!bh) {
          const maxMass = world.bodies.reduce((m, b) => Math.max(m, b.mass), 0);
          const actionHint = Orbita.isTouchDevice
            ? 'Grow a body past 38,000 mass'
            : 'Right-drag UP on a body to reach 38,000 mass';
          return {
            progress: Math.min(0.6, (maxMass / 38000) * 0.6),
            text: `${actionHint} (${Math.round(maxMass).toLocaleString()})`,
            completed: false
          };
        }
        let maxFrac = 0;
        for (const b of world.bodies) {
          if (b.id === bh.id) continue;
          const frac = Math.abs(b.accumulatedAngle) / (Math.PI * 2);
          if (frac > maxFrac) maxFrac = frac;
        }
        return {
          progress: Math.min(1, 0.6 + maxFrac * 0.4),
          text: maxFrac > 0 ? `Black Hole forged! Orbit progress: ${(Math.min(1, maxFrac) * 100).toFixed(0)}%` : 'Black Hole forged! Now launch an orbiter around it.',
          completed: maxFrac >= 1.0
        };
      }
    }
  ];

  Orbita.PRESETS = PRESETS;
  Orbita.CHALLENGES = CHALLENGES;
})(window.Orbita = window.Orbita || {});
