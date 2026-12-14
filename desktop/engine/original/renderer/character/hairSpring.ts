import * as THREE from 'three';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const Y = new THREE.Vector3(0, 1, 0);
const QI = new THREE.Quaternion();

/**
 * Path B only: a two-bone damped spring on HairA (child of Head) and HairB (child of HairA).
 * It swings from head velocity/acceleration in her own frame and mostly cancels the head's tilt
 * (even a deeply hung head in Sad_Walk), so the hair hangs with gravity. Hair is weighted only to Head/HairA/HairB, so it never follows the arms.
 * When the head twists relative to the upper spine (e.g. Reacting looks back over her shoulder),
 * the hair bones counter-twist, so the scalp turns with the head but the long hair stays on her back.
 * (Path A uses the VRM's own spring bones instead.)
 */
export class HairSpring {
  private ax = 0; private az = 0; private vx = 0; private vz = 0;
  private bx = 0; private bz = 0; private vbx = 0; private vbz = 0;
  private p = new THREE.Vector3(); private v = new THREE.Vector3(); private init = false;
  private tv = new THREE.Vector3(); private tq = new THREE.Quaternion(); private up = new THREE.Vector3();
  private sq = new THREE.Quaternion();
  private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion();
  private qc = new THREE.Quaternion(); private qd = new THREE.Quaternion(); private e = new THREE.Euler();

  /**
   * bodyFollow (0..1, default 0 = the original behaviour): how much HairA rides on the upper chest (spine) instead of the head.
   * The final v2 candidate weights the scalp to Head and the shoulder-level lengths to HairA/HairB; with bodyFollow those
   * lengths stay on the shoulders and back when she turns or tilts her head, instead of sweeping through the cardigan.
   * The rest relation spine⁻¹·head is captured here, so the model must still be in its rest pose when this is constructed.
   */
  private restRel: THREE.Quaternion | null = null;
  private qe = new THREE.Quaternion(); private qf = new THREE.Quaternion(); private up2 = new THREE.Vector3();

  /** Optional tuning (hair candidates from V73 on): mid section stiffer + better damped, ends softer, smaller swing limits. */
  private k = { aK: 55, aD: 11, bK: 45, bD: 10, bGain: 0.45, txMin: -0.15, txMax: 0.20, tzMax: 0.12, fwdLimit: 0 };
  /** fwdLimit > 0 (hair5 on): HairA may lean at most this many radians further FORWARD than it would riding rigidly on the
   *  upper chest, so bending forward never swings the long hair over the chest (it stays on the back). */
  private axisA = new THREE.Vector3(0, -1, 0); private fwdSpine = new THREE.Vector3(0, 0, 1);
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private v3 = new THREE.Vector3(); private qg = new THREE.Quaternion();

  constructor(private a: THREE.Object3D, private b: THREE.Object3D, private head: THREE.Object3D, private root: THREE.Object3D,
              private spine: THREE.Object3D | null, private bodyFollow = 0, tuning?: Partial<HairSpring['k']>) {
    if (tuning) Object.assign(this.k, tuning);
    if (bodyFollow > 0 && spine) {
      root.updateMatrixWorld(true);
      this.restRel = spine.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(head.getWorldQuaternion(new THREE.Quaternion()));
      if (b.position.lengthSq() > 1e-10) this.axisA.copy(b.position).normalize();                         // HairA -> HairB, HairA local
      const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));  // her forward at rest
      this.fwdSpine.copy(fw).applyQuaternion(spine.getWorldQuaternion(new THREE.Quaternion()).invert());
    }
  }

  /**
   * Head twist about the spine's up (Y) axis, in radians: the twist part of a swing-twist split
   * of spine⁻¹·head, so it stays stable when she hangs her head (Sad_Walk).
   */
  private headTwist() {
    if (!this.spine) return 0;
    const r = this.spine.getWorldQuaternion(this.sq).invert().multiply(this.tq);
    return 2 * Math.atan2(r.y, r.w);
  }

  reset() {
    this.ax = this.az = this.vx = this.vz = this.bx = this.bz = this.vbx = this.vbz = 0;
    this.v.set(0, 0, 0);
    this.init = false;
  }

  step(dt: number, t: number) {
    const { tv } = this;
    this.head.getWorldPosition(tv);
    if (!this.init) { this.p.copy(tv); this.init = true; }
    // Clamp large frame gaps so switching tabs does not fling the hair.
    dt = clamp(dt, 1 / 240, 1 / 30);
    const d = dt;
    const vel = tv.clone().sub(this.p).divideScalar(d);
    const acc = vel.clone().sub(this.v).divideScalar(d);
    this.v.lerp(vel, 0.5); this.p.copy(tv);

    const yaw = this.root.rotation.y, c = Math.cos(-yaw), s = Math.sin(-yaw);
    const vz = this.v.x * s + this.v.z * c, vx = this.v.x * c - this.v.z * s;
    const az = acc.x * s + acc.z * c, axx = acc.x * c - acc.z * s;
    const K = this.k;
    const tx = clamp(vz * 0.09 + az * 0.002, K.txMin, K.txMax) + Math.sin(t * 1.3) * 0.008;
    const tz = clamp(-vx * 0.06 - axx * 0.002, -K.tzMax, K.tzMax);
    this.vx += (tx - this.ax) * K.aK * dt; this.vx *= Math.exp(-K.aD * dt); this.ax += this.vx * dt;
    this.vz += (tz - this.az) * K.aK * dt; this.vz *= Math.exp(-K.aD * dt); this.az += this.vz * dt;
    this.vbx += (this.ax * 0.55 - this.bx) * K.bK * dt; this.vbx *= Math.exp(-K.bD * dt); this.bx += this.vbx * dt;
    this.vbz += (this.az * 0.55 - this.bz) * K.bK * dt; this.vbz *= Math.exp(-K.bD * dt); this.bz += this.vbz * dt;

    // Where HairA should point, in world space:
    // 1. hang with gravity: swing the head's up axis back toward world up (65% of the way),
    const qHead = this.head.getWorldQuaternion(this.tq);
    this.up.set(0, 1, 0).applyQuaternion(qHead);
    const upright = this.qa.setFromUnitVectors(this.up, Y).multiply(qHead);
    const target = this.qb.copy(qHead).slerp(upright, 0.35);
    // 2. undo most of the head's twist relative to the spine, about world up,
    let tw = this.headTwist();
    if (tw > Math.PI) tw -= Math.PI * 2;
    if (tw < -Math.PI) tw += Math.PI * 2;
    target.premultiply(this.qc.setFromAxisAngle(Y, clamp(-tw * 0.45, -0.65, 0.65)));
    // 2b. (bodyFollow only) blend toward where HairA would sit if it rode rigidly on the upper chest, also gravity-corrected.
    if (this.restRel && this.spine) {
      const onBody = this.spine.getWorldQuaternion(this.qe).multiply(this.restRel);
      this.up2.set(0, 1, 0).applyQuaternion(onBody);
      onBody.premultiply(this.qf.setFromUnitVectors(this.up2, Y).slerp(QI, 0.65));
      target.slerp(onBody, this.bodyFollow);
      if (K.fwdLimit > 0) {
        const rigid = this.spine.getWorldQuaternion(this.qg).multiply(this.restRel);
        const dR = this.v1.copy(this.axisA).applyQuaternion(rigid), dH = this.v2.copy(this.axisA).applyQuaternion(target);
        const f = this.v3.copy(this.fwdSpine).applyQuaternion(this.spine.getWorldQuaternion(this.qe));
        const excess = dH.dot(f) - dR.dot(f) - Math.sin(K.fwdLimit);
        if (excess > 0) { const dC = dH.clone().addScaledVector(f, -excess).normalize(); target.premultiply(this.qf.setFromUnitVectors(dH, dC)); }
      }
    }
    // 3. add the spring swing in her body frame (+ax swings hair backward, az sideways).
    const body = this.root.getWorldQuaternion(this.qc);
    const swing = this.qd.setFromEuler(this.e.set(this.ax, 0, this.az));
    target.premultiply(body.clone().multiply(swing).multiply(body.clone().invert()));
    // HairA is a child of Head: convert to local.
    this.a.quaternion.copy(qHead.invert().multiply(target));
    this.b.rotation.set(this.bx * K.bGain + Math.sin(t * 1.7 + 1) * 0.008, 0, this.bz * K.bGain);
    this.a.updateMatrixWorld(true);
  }
}
