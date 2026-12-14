import * as THREE from 'three';

/** The light Kannamma was approved in: stage.ts, look "pbr", of the original project. Exposure belongs to it. */
export const APPROVED_EXPOSURE = 1.05, APPROVED_ENV = 0.5;
export function approvedLights(): THREE.Light[] {
  const hemi = new THREE.HemisphereLight(0xfff6ef, 0xa0958e, 0.3 * Math.PI), key = new THREE.DirectionalLight(0xfff1e8, 0.95 * Math.PI), fill = new THREE.DirectionalLight(0xf4f5ff, 0.45 * Math.PI), rim = new THREE.DirectionalLight(0xffeadf, 0.2 * Math.PI);
  key.position.set(-1.0, 0.8, 1.25); fill.position.set(0.9, -0.15, 1.5); rim.position.set(0.45, 0.35, -0.95);
  return [hemi, key, fill, rim];
}
