import { WATER_LEVEL } from './worldGen.js';

export const FIXED_DT = 1.0 / 120.0;
export const MAX_SUBSTEPS = 8;

const RHO_WATER = 1025.0;
const RHO_BODY = 865.0;
const BODY_HEIGHT = 1.65;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function getAirDensity(altitudeY) {
  const h = Math.max(0.0, altitudeY);
  return 1.225 * Math.exp(-h / 2400.0);
}

export function getSpeedOfSound(altitudeY) {
  const h = Math.max(0.0, altitudeY);
  return Math.max(295.0, 340.3 - 0.015 * h);
}

export function getTargetSpeedForMode(mode, speedRatio) {
  const r = clamp(speedRatio, 0.0, 1.0);
  if (mode === 'walk') {
    return 1.4 + 20.6 * Math.pow(r, 1.85); // 1.4 -> 22.0 m/s
  }
  if (mode === 'swim') {
    return 0.9 + 23.1 * Math.pow(r, 1.9); // 0.9 -> 24.0 m/s
  }
  // Fly: seamless from Zen hover (~0) -> bird glide -> eagle -> falcon -> Mach 2.0+
  if (r < 0.06) return (r / 0.06) * 2.5;
  return 2.5 + 687.5 * Math.pow((r - 0.06) / 0.94, 2.65); // 2.5 -> 690.0 m/s
}

export class PhysicsEngine {
  constructor(world, landmarks, spawn) {
    this.world = world;
    this.landmarks = landmarks;

    this.x = spawn.x;
    this.y = spawn.y;
    this.z = spawn.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;

    this.yaw = spawn.yaw || 0;
    this.pitch = spawn.pitch || -0.04;
    this.roll = 0;

    this.mode = 'walk';
    this.speedRatio = 0.28; // Comfortable walk/glide default
    this.simTime = 0;
    this.accumulator = 0;

    this.grounded = true;
    this.coyoteTimer = 0;
    this.ascendHoldTime = 0;
    this.stridePhase = 0;
    this.lastFootstepHalfPi = 0;
    this.eyeOffset = 1.68;
    this.submersion = 0;
    this.airDensity = 1.225;
    this.machNumber = 0;
    this.angleOfAttack = 0;
    this.gLoad = 1.0;
    this.thermalLift = 0;
    this.windSpeed = 0;
    this.currentBiome = world.getBiomeSample(spawn.x, spawn.z);

    this._prevYaw = this.yaw;
    this._yawRate = 0;
    this._wasSupersonic = false;
    this._biomeTimer = 0;
    this._events = [];
    this._windOut = { x: 0, y: 0, z: 0, thermalStrength: 0 };
  }

  setPose({ x, y, z, yaw, pitch, vx = 0, vy = 0, vz = 0, mode = null }) {
    if (Number.isFinite(x)) this.x = x;
    if (Number.isFinite(y)) this.y = y;
    if (Number.isFinite(z)) this.z = z;
    if (Number.isFinite(yaw)) {
      this.yaw = yaw;
      this._prevYaw = yaw;
    }
    if (Number.isFinite(pitch)) this.pitch = clamp(pitch, -1.45, 1.45);
    this.vx = Number.isFinite(vx) ? vx : 0;
    this.vy = Number.isFinite(vy) ? vy : 0;
    this.vz = Number.isFinite(vz) ? vz : 0;
    this.roll = 0;
    if (mode) {
      this.mode = mode;
      this.eyeOffset = mode === 'walk' ? 1.68 : mode === 'swim' ? 1.82 : 1.05;
    }
    this.currentBiome = this.world.getBiomeSample(this.x, this.z);
  }

  setMode(nextMode) {
    if (nextMode === this.mode) return;
    if (nextMode === 'fly') {
      const groundY = this.world.getTerrainHeight(this.x, this.z);
      const waterY = this.world.getWaterHeight(this.x, this.z, this.simTime);
      const floorY = Math.max(groundY, waterY);
      if (this.y < floorY + 1.8) {
        this.y = floorY + 2.2;
        this.vy = Math.max(this.vy, 6.5);
      }
      this.mode = 'fly';
      this.grounded = false;
      this._events.push({ type: 'takeoff', speed: Math.hypot(this.vx, this.vy, this.vz) });
    } else if (nextMode === 'walk') {
      const groundY = this.world.getTerrainHeight(this.x, this.z);
      this.y = Math.max(this.y, groundY);
      this.mode = 'walk';
    } else if (nextMode === 'swim') {
      this.mode = 'swim';
    }
  }

  step(frameDt, input) {
    const dt = clamp(frameDt, 0.0, 0.05);
    this.accumulator += dt;
    this._events.length = 0;

    // Update look angles smoothly from input deltas
    if (Number.isFinite(input.lookDeltaYaw)) {
      this.yaw = wrapAngle(this.yaw + input.lookDeltaYaw);
    }
    if (Number.isFinite(input.lookDeltaPitch)) {
      this.pitch = clamp(this.pitch + input.lookDeltaPitch, -1.42, 1.42);
    }
    if (Number.isFinite(input.speedRatio)) {
      this.speedRatio = clamp(input.speedRatio, 0.0, 1.0);
    }

    const yawDiff = wrapAngle(this.yaw - this._prevYaw);
    this._prevYaw = this.yaw;
    if (dt > 1e-4) {
      this._yawRate = lerp(this._yawRate, yawDiff / dt, clamp(dt * 12.0, 0, 1));
    }

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this._substep(FIXED_DT, input);
      this.accumulator -= FIXED_DT;
      this.simTime += FIXED_DT;
      steps++;
    }
    if (steps >= MAX_SUBSTEPS) {
      this.accumulator = 0;
    }

    // Update periodic biome & landmark checks
    this._biomeTimer += dt;
    if (this._biomeTimer >= 0.12) {
      this._biomeTimer = 0;
      this.currentBiome = this.world.getBiomeSample(this.x, this.z);
    }

    const found = this.landmarks.checkBeaconDiscovery(this.x, this.getEyeY(), this.z);
    if (found) {
      this._events.push({ type: 'beaconChime', beacon: found });
    }

    // Smooth camera eye offset across locomotion modes
    const targetEyeOffset = this.mode === 'walk'
      ? 1.68
      : this.mode === 'swim'
        ? (this.submersion > 0.96 ? 1.32 : 1.84)
        : 1.05;
    this.eyeOffset = lerp(this.eyeOffset, targetEyeOffset, clamp(dt * 7.5, 0, 1));

    return this._events;
  }

  _substep(dt, input) {
    const g = this.world.genome.gravity;
    const moveX = clamp(input.moveX || 0, -1, 1);
    const moveY = clamp(input.moveY || 0, -1, 1); // +1 = forward, -1 = backward
    const ascend = Boolean(input.ascend);
    const dive = Boolean(input.dive);
    const jumpPressed = Boolean(input.jumpPressed);

    const groundY = this.world.getTerrainHeight(this.x, this.z);
    const normal = this.world.getTerrainNormal(this.x, this.z);
    const waterY = this.world.getWaterHeight(this.x, this.z, this.simTime);

    const wind = this.world.getWindVector(this.x, this.y, this.z, this.simTime, this._windOut);
    const thermal = this.landmarks.getThermalBoost(this.x, this.y, this.z);
    const windX = wind.x;
    const windY = wind.y + thermal.boostY;
    const windZ = wind.z;
    this.thermalLift = wind.thermalStrength + thermal.boostY;
    this.windSpeed = Math.hypot(windX, windY, windZ);

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // Desired horizontal wish vector
    let wishX = fwdX * moveY + rightX * moveX;
    let wishZ = fwdZ * moveY + rightZ * moveX;
    const wishMag = Math.min(1.0, Math.hypot(wishX, wishZ));
    if (wishMag > 1e-4) {
      const inv = 1.0 / Math.hypot(wishX, wishZ);
      wishX *= inv;
      wishZ *= inv;
    } else {
      wishX = 0;
      wishZ = 0;
    }

    this.airDensity = getAirDensity(this.y);
    const sos = getSpeedOfSound(this.y);

    if (this.mode === 'walk') {
      this._stepWalk(dt, g, groundY, normal, waterY, wishX, wishZ, wishMag, ascend, jumpPressed);
    } else if (this.mode === 'swim') {
      this._stepSwim(dt, g, groundY, waterY, wishX, wishZ, wishMag, moveY, ascend, dive);
    } else {
      this._stepFly(
        dt, g, groundY, normal, waterY,
        windX, windY, windZ, thermal.swirl,
        wishX, wishZ, wishMag, moveX, moveY, ascend, dive, sos
      );
    }

    // Guarantee finite invariants under all circumstances
    if (!Number.isFinite(this.x) || !Number.isFinite(this.y) || !Number.isFinite(this.z)) {
      this.x = 0;
      this.z = 0;
      this.y = Math.max(4, this.world.getTerrainHeight(0, 0));
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
    }
  }

  _stepWalk(dt, g, groundY, normal, waterY, wishX, wishZ, wishMag, ascend, jumpPressed) {
    this.roll = lerp(this.roll, 0, clamp(dt * 8.0, 0, 1));
    this.submersion = clamp((waterY - this.y) / BODY_HEIGHT, 0, 1);

    const targetSpeed = getTargetSpeedForMode('walk', this.speedRatio) * wishMag;
    const nearGround = this.y <= groundY + 0.14;

    if (nearGround && this.vy <= 1.8) {
      this.grounded = true;
      this.coyoteTimer = 0.14;
      this.y = groundY;
    } else {
      this.grounded = false;
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Track ascend hold for seamless wing-takeoff
    if (ascend) {
      this.ascendHoldTime += dt;
    } else {
      this.ascendHoldTime = 0;
    }

    if (this.grounded) {
      const friction = this.currentBiome?.friction || 0.85;
      // Project wish direction onto slope tangent plane
      let tx = wishX;
      let tz = wishZ;
      let ty = 0;
      if (wishMag > 0.001) {
        const dotN = wishX * normal.x + wishZ * normal.z;
        tx = wishX - dotN * normal.x;
        ty = -dotN * normal.y;
        tz = wishZ - dotN * normal.z;
        const len = Math.hypot(tx, ty, tz);
        if (len > 1e-4) {
          tx /= len;
          ty /= len;
          tz /= len;
        }
      }

      // Slope steepness attenuation & gravity slide
      const slopeClimbScale = clamp((normal.y - 0.35) / 0.55, 0.25, 1.0);
      const desiredVx = tx * targetSpeed * (ty > 0 ? slopeClimbScale : 1.0);
      const desiredVz = tz * targetSpeed * (ty > 0 ? slopeClimbScale : 1.0);

      const accelRate = (wishMag > 0.01 ? 14.0 : 12.0) * friction;
      const blend = clamp(accelRate * dt, 0, 1);
      this.vx = lerp(this.vx, desiredVx, blend);
      this.vz = lerp(this.vz, desiredVz, blend);

      // Steep cliff downhill slide
      if (normal.y < 0.62) {
        const slideMag = g * (1.0 - normal.y) * 1.4;
        this.vx += normal.x * slideMag * dt;
        this.vz += normal.z * slideMag * dt;
      }

      // Vertical velocity follows terrain slope cleanly
      const slopeVy = -(this.vx * normal.x + this.vz * normal.z) / Math.max(0.25, normal.y);
      this.vy = slopeVy;

      if (jumpPressed || (ascend && this.ascendHoldTime < 0.05)) {
        this.vy = Math.max(5.8, slopeVy + 5.6);
        this.grounded = false;
        this.coyoteTimer = 0;
      }

      const hSpeed = Math.hypot(this.vx, this.vz);
      if (hSpeed > 0.45) {
        this.stridePhase += hSpeed * dt * 1.85;
        const stepBucket = Math.floor(this.stridePhase / Math.PI);
        if (stepBucket !== this.lastFootstepHalfPi) {
          this.lastFootstepHalfPi = stepBucket;
          this._events.push({
            type: 'footstep',
            surface: this.currentBiome?.surfaceType || 'grass',
            speed: hSpeed,
          });
        }
      }
    } else {
      // Airborne jump arc
      this.vy -= g * dt;
      const airAccel = 18.0;
      this.vx += (wishX * targetSpeed - this.vx) * clamp(airAccel * 0.15 * dt, 0, 1);
      this.vz += (wishZ * targetSpeed - this.vz) * clamp(airAccel * 0.15 * dt, 0, 1);

      if (jumpPressed && this.coyoteTimer > 0) {
        this.vy = 5.8;
        this.coyoteTimer = 0;
      } else if (ascend && this.ascendHoldTime > 0.18) {
        // Spread wings mid-air -> transition seamlessly to Flight!
        this.mode = 'fly';
        this.vy = Math.max(this.vy + 4.5, 4.5);
        this.ascendHoldTime = 0;
        this._events.push({ type: 'takeoff', speed: Math.hypot(this.vx, this.vy, this.vz) });
        return;
      }
    }

    // Hold Ascend continuously on ground -> smooth lift-off into flight
    if (ascend && this.ascendHoldTime > 0.30) {
      this.mode = 'fly';
      this.grounded = false;
      this.vy = Math.max(this.vy, 6.2);
      this.y += 0.25;
      this.ascendHoldTime = 0;
      this._events.push({ type: 'takeoff', speed: Math.hypot(this.vx, this.vy, this.vz) });
      return;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Ground clamp
    const nextGroundY = this.world.getTerrainHeight(this.x, this.z);
    if (this.y < nextGroundY) {
      this.y = nextGroundY;
      if (this.vy < -3.5) {
        this._events.push({
          type: 'footstep',
          surface: this.currentBiome?.surfaceType || 'grass',
          speed: Math.min(20, Math.abs(this.vy)),
        });
      }
      this.vy = 0;
      this.grounded = true;
    }

    // Chest-deep water -> automatic smooth transition to swim
    const nextWaterY = this.world.getWaterHeight(this.x, this.z, this.simTime);
    if (this.y < nextWaterY - 1.05 && nextGroundY < nextWaterY - 1.05) {
      const impactSpeed = Math.hypot(this.vx, this.vy, this.vz);
      this.mode = 'swim';
      this.grounded = false;
      if (impactSpeed > 3.0) {
        this._events.push({ type: 'splash', speed: impactSpeed });
      }
    }

    const speed = Math.hypot(this.vx, this.vy, this.vz);
    this.machNumber = speed / getSpeedOfSound(this.y);
    this.angleOfAttack = 0;
    this.gLoad = 1.0;
  }

  _stepSwim(dt, g, groundY, waterY, wishX, wishZ, wishMag, moveY, ascend, dive) {
    this.roll = lerp(this.roll, clamp(-this._yawRate * 0.14, -0.25, 0.25), clamp(dt * 6.0, 0, 1));
    this.grounded = false;

    const sub = clamp((waterY - this.y) / BODY_HEIGHT, 0.0, 1.0);
    this.submersion = sub;

    // Archimedes buoyancy: upward force proportional to displaced fluid volume
    const buoyancyAccel = g * (RHO_WATER / RHO_BODY) * sub;
    const netGravityAccel = buoyancyAccel - g;
    this.vy += netGravityAccel * dt;

    // Swim propulsion (follows 3D camera pitch when underwater or diving)
    const targetSpeed = getTargetSpeedForMode('swim', this.speedRatio);
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);

    let thrustX = wishX * targetSpeed * (sub > 0.2 ? 1.0 : 0.4);
    let thrustZ = wishZ * targetSpeed * (sub > 0.2 ? 1.0 : 0.4);
    let thrustY = 0;

    if (Math.abs(moveY) > 0.05 && (this.pitch < -0.14 || this.y < waterY - 1.75)) {
      // Smooth 3D diving along look pitch!
      thrustX *= Math.max(0.25, cosP);
      thrustZ *= Math.max(0.25, cosP);
      thrustY += moveY * sinP * targetSpeed * 0.92;
    }

    if (ascend) {
      thrustY += Math.max(5.5, targetSpeed * 0.72);
    }
    if (dive) {
      thrustY -= Math.max(5.5, targetSpeed * 0.82);
    }

    // If peacefully floating at surface with no vertical input, gentle wave-tracking damping
    const nearSurface = sub > 0.45 && sub < 0.99 && !dive && !ascend && this.pitch > -0.18;
    const swimAccelRate = sub > 0.15 ? 7.5 : 2.2;
    this.vx += (thrustX - this.vx) * clamp(swimAccelRate * dt, 0, 1);
    this.vz += (thrustZ - this.vz) * clamp(swimAccelRate * dt, 0, 1);

    if (Math.abs(thrustY) > 0.01) {
      this.vy += (thrustY - this.vy) * clamp(6.5 * dt, 0, 1);
    } else if (nearSurface) {
      this.vy -= this.vy * clamp(3.2 * dt, 0, 1);
    }

    // Hydrodynamic quadratic fluid drag: F_d = 0.5 * rho_w * (Cd*A/m) * v * |v|
    const speed = Math.hypot(this.vx, this.vy, this.vz);
    if (speed > 0.001 && sub > 0.01) {
      const cdAOverM = 0.00075;
      const quadDrag = 0.5 * RHO_WATER * cdAOverM * sub * speed;
      const factor = Math.max(0.0, 1.0 - quadDrag * dt);
      this.vx *= factor;
      this.vy *= factor;
      this.vz *= factor;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Seabed soft floor collision
    const nextGroundY = this.world.getTerrainHeight(this.x, this.z);
    if (this.y < nextGroundY + 0.22) {
      this.y = nextGroundY + 0.22;
      if (this.vy < 0) this.vy *= 0.25;
    }

    const nextWaterY = this.world.getWaterHeight(this.x, this.z, this.simTime);

    // Smooth beach walk-out when wading into shallow shore
    if (nextGroundY > nextWaterY - 0.78 && this.y <= nextGroundY + 0.35 && !dive) {
      this.mode = 'walk';
      this.y = nextGroundY;
      this.vy = 0;
      this.grounded = true;
      this.submersion = 0;
      return;
    }

    // Ascend breach or high-speed dolphin leap out of water into Flight!
    if (ascend && this.y > nextWaterY - 1.05 && (this.vy > 2.8 || this.speedRatio > 0.22)) {
      this.mode = 'fly';
      this.y = Math.max(this.y, nextWaterY + 0.8);
      this.vy = Math.max(this.vy, 7.5);
      this.submersion = 0;
      this._events.push({ type: 'breach', speed: Math.hypot(this.vx, this.vy, this.vz) });
      return;
    }
    if (this.y > nextWaterY + 0.35 && this.vy > 5.5) {
      this.mode = 'fly';
      this.submersion = 0;
      this._events.push({ type: 'breach', speed: Math.hypot(this.vx, this.vy, this.vz) });
      return;
    }

    this.machNumber = speed / getSpeedOfSound(this.y);
    this.angleOfAttack = 0;
    this.gLoad = 1.0;
  }

  _stepFly(
    dt, g, groundY, normal, waterY,
    windX, windY, windZ, thermalSwirl,
    wishX, wishZ, wishMag, moveX, moveY, ascend, dive, sos
  ) {
    this.grounded = false;
    this.submersion = 0;

    // Relative airflow vector
    const rvx = this.vx - windX;
    const rvy = this.vy - windY;
    const rvz = this.vz - windZ;
    const airspeed = Math.hypot(rvx, rvy, rvz);

    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const fwdX = -Math.sin(this.yaw) * cosP;
    const fwdY = sinP;
    const fwdZ = -Math.cos(this.yaw) * cosP;

    const rightX = Math.cos(this.yaw);
    const rightY = 0;
    const rightZ = -Math.sin(this.yaw);

    // Wing up vector rotated by dynamic roll
    const up0X = rightY * fwdZ - rightZ * fwdY;
    const up0Y = rightZ * fwdX - rightX * fwdZ;
    const up0Z = rightX * fwdY - rightY * fwdX;
    const cosR = Math.cos(this.roll);
    const sinR = Math.sin(this.roll);
    const upX = up0X * cosR + rightX * sinR;
    const upY = up0Y * cosR + rightY * sinR;
    const upZ = up0Z * cosR + rightZ * sinR;

    const targetSpeed = getTargetSpeedForMode('fly', this.speedRatio);
    const isZenHover = this.speedRatio < 0.08 && airspeed < 12.0;

    if (isZenHover) {
      // Zen low-speed hovering regime: effortless levitation & crisp 3D positioning
      const hoverVx = wishX * targetSpeed + windX * 0.15;
      const hoverVz = wishZ * targetSpeed + windZ * 0.15;
      let hoverVy = 0;
      if (ascend) hoverVy += 6.5;
      if (dive) hoverVy -= 6.5;
      if (Math.abs(moveY) > 0.05 && Math.abs(this.pitch) > 0.18) {
        hoverVy += moveY * sinP * Math.max(3.5, targetSpeed);
      }

      this.vx = lerp(this.vx, hoverVx, clamp(6.0 * dt, 0, 1));
      this.vy = lerp(this.vy, hoverVy, clamp(6.5 * dt, 0, 1));
      this.vz = lerp(this.vz, hoverVz, clamp(6.0 * dt, 0, 1));
      this.roll = lerp(this.roll, clamp(-this._yawRate * 0.15, -0.25, 0.25), clamp(6.0 * dt, 0, 1));
      this.angleOfAttack = 0;
      this.gLoad = 1.0;
    } else {
      // Aerodynamic fixed-wing / falcon flight regime
      const rho = this.airDensity;
      const q = 0.5 * rho * airspeed * airspeed; // Dynamic pressure (Pa)
      const wingAreaOverMass = 0.24; // m^2 / kg (agile bird-wing loading)

      // Angle of attack between body forward and airflow
      let alpha = 0.05;
      if (airspeed > 1.0) {
        const dirX = rvx / airspeed;
        const dirY = rvy / airspeed;
        const dirZ = rvz / airspeed;
        const sinAlpha = clamp(-(dirX * upX + dirY * upY + dirZ * upZ), -0.95, 0.95);
        alpha = Math.asin(sinAlpha) + 0.06;
      }
      this.angleOfAttack = alpha;

      // Trim lift assists steady level flight while preserving real gravity climb/dive dynamics
      const cLTrim = clamp(g / Math.max(12.0, q * wingAreaOverMass), 0.0, 1.35);
      const cLAero = 4.4 * Math.sin(clamp(alpha, -0.55, 0.55));
      const cL = lerp(cLAero, cLTrim, 0.52);

      // Lift direction: perpendicular to airflow in wing-up plane
      let liftX = upX;
      let liftY = upY;
      let liftZ = upZ;
      if (airspeed > 1.0) {
        const dirX = rvx / airspeed;
        const dirY = rvy / airspeed;
        const dirZ = rvz / airspeed;
        const dotLU = liftX * dirX + liftY * dirY + liftZ * dirZ;
        liftX -= dotLU * dirX;
        liftY -= dotLU * dirY;
        liftZ -= dotLU * dirZ;
        const lLen = Math.hypot(liftX, liftY, liftZ);
        if (lLen > 1e-4) {
          liftX /= lLen;
          liftY /= lLen;
          liftZ /= lLen;
        }
      }

      const liftAccelMag = clamp(q * wingAreaOverMass * cL, -3.5 * g, 5.5 * g);
      this.gLoad = liftAccelMag / g;

      // Parasitic + induced + transonic wave drag
      const mach = airspeed / sos;
      const waveDrag = mach > 0.85 ? 0.045 * Math.exp(-Math.pow((mach - 1.04) / 0.16, 2)) : 0;
      const cd = 0.016 + 0.032 * cL * cL + waveDrag;
      const dragAccelMag = q * (wingAreaOverMass * 0.25) * cd;

      // Propulsive / soaring thrust directed along camera forward + lateral strafe + climb/dive
      let desiredDirX = fwdX;
      let desiredDirY = fwdY;
      let desiredDirZ = fwdZ;
      if (wishMag > 0.05) {
        desiredDirX = fwdX * Math.max(0.2, moveY) + rightX * (moveX * 0.55);
        desiredDirZ = fwdZ * Math.max(0.2, moveY) + rightZ * (moveX * 0.55);
        desiredDirY = moveY >= -0.05 ? fwdY : -fwdY * 0.4;
        if (moveY < -0.1) {
          // Gentle airbrake when pulling back on stick
          desiredDirX = fwdX * 0.15;
          desiredDirZ = fwdZ * 0.15;
        }
        const dLen = Math.hypot(desiredDirX, desiredDirY, desiredDirZ);
        if (dLen > 1e-4) {
          desiredDirX /= dLen;
          desiredDirY /= dLen;
          desiredDirZ /= dLen;
        }
      }

      const throttleSpeed = moveY < -0.15 ? targetSpeed * 0.35 : targetSpeed;
      const speedErr = throttleSpeed - airspeed;
      // Smooth aerodynamic acceleration; diving trades potential energy for excess speed smoothly
      const thrustRate = speedErr > 0 ? 2.4 : 0.85;
      const thrustAccel = clamp(speedErr * thrustRate, -18.0, 260.0);

      let ax = desiredDirX * thrustAccel + liftX * liftAccelMag;
      let ay = desiredDirY * thrustAccel + liftY * liftAccelMag - g;
      let az = desiredDirZ * thrustAccel + liftZ * liftAccelMag;

      if (ascend) ay += Math.max(14.0, targetSpeed * 0.32);
      if (dive) ay -= Math.max(14.0, targetSpeed * 0.38);

      // Apply aerodynamic drag against relative airspeed
      if (airspeed > 0.5) {
        const invV = 1.0 / airspeed;
        ax -= rvx * invV * dragAccelMag;
        ay -= rvy * invV * dragAccelMag;
        az -= rvz * invV * dragAccelMag;
      }

      // Align sideways velocity gently toward camera heading so steering feels intuitive at Mach 2
      const velAlignment = clamp(2.8 * dt, 0, 1);
      const speedNow = Math.hypot(this.vx, this.vy, this.vz);
      if (speedNow > 2.0) {
        const targetVx = desiredDirX * speedNow;
        const targetVy = desiredDirY * speedNow;
        const targetVz = desiredDirZ * speedNow;
        this.vx = lerp(this.vx, targetVx, velAlignment * 0.55);
        this.vy = lerp(this.vy, targetVy, velAlignment * 0.35);
        this.vz = lerp(this.vz, targetVz, velAlignment * 0.55);
      }

      this.vx += ax * dt;
      this.vy += ay * dt;
      this.vz += az * dt;

      // Subtle thermal swirl & dynamic horizon bank roll
      const speedFactor = clamp(airspeed / 45.0, 0.2, 1.4);
      const targetRoll = clamp(-this._yawRate * 0.28 * speedFactor + thermalSwirl * 0.08, -0.72, 0.72);
      this.roll = lerp(this.roll, targetRoll, clamp(dt * 6.5, 0, 1));
    }

    // Clamp max realistic speed (~Mach 2.3 ceiling) so numerical stability is guaranteed
    const totalSpeed = Math.hypot(this.vx, this.vy, this.vz);
    if (totalSpeed > 780.0) {
      const s = 780.0 / totalSpeed;
      this.vx *= s;
      this.vy *= s;
      this.vz *= s;
    }

    // Sub-step position & safe ground/water contact
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Ceiling soft cushion at 6,500m (upper stratosphere vista)
    if (this.y > 6500.0) {
      this.y = 6500.0;
      if (this.vy > 0) this.vy *= 0.5;
    }

    const nextGroundY = this.world.getTerrainHeight(this.x, this.z);
    const nextWaterY = this.world.getWaterHeight(this.x, this.z, this.simTime);

    // Water plunge -> smooth swim transition
    if (this.y <= nextWaterY - 0.15 && nextGroundY < nextWaterY - 0.5) {
      const entrySpeed = Math.hypot(this.vx, this.vy, this.vz);
      this.mode = 'swim';
      this.y = Math.max(this.y, nextGroundY + 0.22);
      this.vx *= 0.32;
      this.vy *= 0.25;
      this.vz *= 0.32;
      this._events.push({ type: 'splash', speed: entrySpeed });
      this.machNumber = Math.hypot(this.vx, this.vy, this.vz) / sos;
      return;
    }

    // Terrain flare-landing or cushioned high-speed skim (never tunnels!)
    if (this.y <= nextGroundY + 0.18) {
      this.y = nextGroundY + 0.18;
      const curSpeed = Math.hypot(this.vx, this.vy, this.vz);
      if (curSpeed < 34.0 && !ascend) {
        // Gentle flare landing to walk
        this.mode = 'walk';
        this.y = nextGroundY;
        this.vx *= 0.45;
        this.vz *= 0.45;
        this.vy = 0;
        this.grounded = true;
        this.roll = 0;
        this._events.push({ type: 'touchdown', speed: curSpeed });
      } else {
        // High-speed low-altitude terrain skim deflection along surface normal
        const nextN = this.world.getTerrainNormal(this.x, this.z);
        const vn = this.vx * nextN.x + this.vy * nextN.y + this.vz * nextN.z;
        if (vn < 0) {
          this.vx -= vn * nextN.x * 1.08;
          this.vy -= vn * nextN.y * 1.08;
          this.vz -= vn * nextN.z * 1.08;
        }
        this.vy = Math.max(this.vy, 1.5);
      }
    }

    const finalAirspeed = Math.hypot(this.vx - windX, this.vy - windY, this.vz - windZ);
    this.machNumber = finalAirspeed / sos;
    if (this.machNumber >= 1.0 && !this._wasSupersonic) {
      this._wasSupersonic = true;
      this._events.push({ type: 'sonicBloom', mach: this.machNumber });
    } else if (this.machNumber < 0.94) {
      this._wasSupersonic = false;
    }
  }

  getEyeY() {
    let bob = 0;
    if (this.mode === 'walk' && this.grounded) {
      const hSpeed = Math.hypot(this.vx, this.vz);
      const amp = clamp(hSpeed / 12.0, 0.0, 0.055);
      bob = Math.sin(this.stridePhase * 2.0) * amp;
    }
    return this.y + this.eyeOffset + bob;
  }

  getState() {
    const speed = Math.hypot(this.vx, this.vy, this.vz);
    const groundY = this.world.getTerrainHeight(this.x, this.z);
    const waterY = this.world.getWaterHeight(this.x, this.z, this.simTime);
    const eyeY = this.getEyeY();
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      eyeY,
      vx: this.vx,
      vy: this.vy,
      vz: this.vz,
      speed,
      kmh: speed * 3.6,
      mach: this.machNumber,
      yaw: this.yaw,
      pitch: this.pitch,
      roll: this.roll,
      mode: this.mode,
      speedRatio: this.speedRatio,
      grounded: this.grounded,
      submersion: this.submersion,
      airDensity: this.airDensity,
      angleOfAttack: this.angleOfAttack,
      gLoad: this.gLoad,
      thermalLift: this.thermalLift,
      windSpeed: this.windSpeed,
      altitudeASL: this.y,
      altitudeAGL: this.y - groundY,
      waterDepth: waterY - this.y,
      eyeDepth: waterY - eyeY,
      biome: this.currentBiome,
      simTime: this.simTime,
    };
  }
}
