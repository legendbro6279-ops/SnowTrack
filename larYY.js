// SnowTrack · larYY.js — custom vehicle physics: 4-wheel spring/damper suspension,
// tyre slip with friction circle, AWD drivetrain, handbrake drift, slope gravity.
const LarYY = (() => {
  const P = { mass: 1300, Iz: 2400, wb: 2.5, tread: 1.7, rest: 0.42, k: 40000, c: 3200, R: 0.38,
    mu: 0.95, cAlpha: 42000, engine: 9000, brake: 14000, maxSteer: 0.5, g: 9.81 };

  function create(x, z, yaw, H) {
    return { x, y: H(x, z) + P.R + P.rest, z, vx: 0, vy: 0, vz: 0, yaw, yr: 0, steer: 0, pitch: 0, roll: 0,
      w: [0, 1, 2, 3].map(() => ({ len: P.rest, c: 0, fn: 0, spin: 0, slip: 0 })) };
  }

  // one physics substep; inp = { throttle, brake, steer (-1..1, + = right), hb }
  function step(car, inp, H, dt) {
    const s = Math.sin(car.yaw), c = Math.cos(car.yaw);   // forward = (s, c)
    const rx = c, rz = -s;                                // right   = (c, -s)
    const vf = car.vx * s + car.vz * c, vr = car.vx * rx + car.vz * rz;
    car.steer += (inp.steer * P.maxSteer - car.steer) * Math.min(1, dt * 8);
    const speed = Math.abs(vf);
    const drive = speed < 1.5 && inp.brake > 0 ? -inp.brake * 4000
      : inp.throttle * P.engine * Math.max(0, 1 - speed / 38);

    let Fx = 0, Fz = 0, Tq = 0, up = 0;
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1, front = i < 2;
      const lx = sx * P.tread / 2, lz = front ? P.wb / 2 : -P.wb / 2;
      const gh = H(car.x + rx * lx + s * lz, car.z + rz * lx + c * lz);
      const w = car.w[i];

      // suspension: spring + damper, pushes only
      const len = car.y - gh - P.R, comp = P.rest - len;
      const dcomp = (comp - w.c) / dt;
      w.c = comp; w.len = len;
      w.fn = Math.max(0, P.k * comp + P.c * dcomp);
      up += w.fn;

      // tyre: slip in wheel frame
      const sa = front ? car.steer : 0, ss = Math.sin(sa), cs = Math.cos(sa);
      const vlong = vf - car.yr * lx, vlat = vr + car.yr * lz;
      const vwf = vlong * cs + vlat * ss, vwl = vlat * cs - vlong * ss;
      const fmax = (front || !inp.hb ? P.mu : P.mu * 0.35) * w.fn;
      const cap = inp.brake * P.brake / 4 + (!front && inp.hb ? 2500 : 0);
      let fxT = drive / 4 - Math.max(-cap, Math.min(cap, vwf * 3000)) - 0.03 * w.fn * Math.sign(vwf);
      let fl = -P.cAlpha * Math.atan2(vwl, Math.max(Math.abs(vwf), 2));
      const F = Math.hypot(fxT, fl);
      if (F > fmax && F > 0) { const k = fmax / F; fxT *= k; fl *= k; }
      w.slip = Math.abs(vwl);
      w.spin += vwf / P.R * dt;

      const fxc = fxT * ss + fl * cs, fzc = fxT * cs - fl * ss;   // to car frame
      Fx += fxc; Fz += fzc; Tq += lz * fxc - lx * fzc;
    }

    // rigid body
    car.vx += (rx * Fx + s * Fz) / P.mass * dt;
    car.vz += (rz * Fx + c * Fz) / P.mass * dt;
    const hx = H(car.x + 0.5, car.z) - H(car.x - 0.5, car.z);
    const hz = H(car.x, car.z + 0.5) - H(car.x, car.z - 0.5);
    car.vx -= P.g * hx * dt;                                   // slope gravity
    car.vz -= P.g * hz * dt;
    car.yr = (car.yr + Tq / P.Iz * dt) * (1 - 0.5 * dt);
    car.yaw += car.yr * dt;
    car.x += car.vx * dt; car.z += car.vz * dt;
    car.vy += (up / P.mass - P.g) * dt; car.y += car.vy * dt;

    // body roll and pitch from suspension compression (weight transfer)
    const cF = (car.w[0].c + car.w[1].c) / 2, cR = (car.w[2].c + car.w[3].c) / 2;
    const cL = (car.w[0].c + car.w[2].c) / 2, cRt = (car.w[1].c + car.w[3].c) / 2;
    const tp = Math.max(-0.12, Math.min(0.12, (cF - cR) * 1.6));
    const tr = Math.max(-0.12, Math.min(0.12, (cL - cRt) * 1.6));
    car.pitch += (tp - car.pitch) * Math.min(1, dt * 10);
    car.roll += (tr - car.roll) * Math.min(1, dt * 10);
    return car;
  }

  return { P, create, step };
})();
