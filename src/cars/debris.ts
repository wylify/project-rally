// Bits that come off in a crash: whole panels that tumble and slide, and
// little splinters of glass.

import * as THREE from 'three';
import { retroMaterial } from '../retro';
import { tint } from './geom';
import type { Track as Stage } from '../stage';

interface Piece {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  life: number;
  /** Panels own their geometry; shards share one. */
  own: boolean;
}

const MAX = 90;

export class Debris {
  root = new THREE.Group();
  private pieces: Piece[] = [];
  private shard = tint(new THREE.PlaneGeometry(0.07, 0.05), 0xbfe0f4);
  private shardMat = retroMaterial({ unlit: true, side: THREE.DoubleSide });

  /** Throws a copy of a car part, posed in the world. */
  panel(source: THREE.Mesh, carP: THREE.Vector3, carQ: THREE.Quaternion, carV: THREE.Vector3): void {
    const mesh = new THREE.Mesh(source.geometry.clone(), source.material);
    mesh.position.copy(source.position).applyQuaternion(carQ).add(carP);
    mesh.quaternion.copy(carQ).multiply(source.quaternion);
    const out = source.position.clone().setY(0).normalize().applyQuaternion(carQ);
    const v = carV.clone().multiplyScalar(0.6).addScaledVector(out, 2.5);
    v.y += 2.5 + Math.random() * 2;
    this.add({ mesh, v, w: random(7), life: 14, own: true });
  }

  glass(at: THREE.Vector3, carV: THREE.Vector3): void {
    for (let i = 0; i < 22; i++) {
      const mesh = new THREE.Mesh(this.shard, this.shardMat);
      mesh.position.copy(at).add(random(0.4));
      const v = carV.clone().multiplyScalar(0.55).add(random(2.5));
      v.y += 1.5;
      this.add({ mesh, v, w: random(15), life: 2 + Math.random(), own: false });
    }
  }

  update(dt: number, stage: Stage): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.drop(i);
        continue;
      }
      p.v.y -= 9.81 * dt;
      p.mesh.position.addScaledVector(p.v, dt);
      p.mesh.rotation.x += p.w.x * dt;
      p.mesh.rotation.y += p.w.y * dt;
      p.mesh.rotation.z += p.w.z * dt;
      const ground = stage.heightAt(p.mesh.position.x, p.mesh.position.z) + (p.own ? 0.12 : 0.02);
      if (p.mesh.position.y < ground) {
        p.mesh.position.y = ground;
        p.v.y = Math.abs(p.v.y) * 0.28;
        p.v.x *= 0.7;
        p.v.z *= 0.7;
        p.w.multiplyScalar(0.6);
      }
    }
  }

  clear(): void {
    while (this.pieces.length) this.drop(this.pieces.length - 1);
  }

  private add(p: Piece): void {
    this.pieces.push(p);
    this.root.add(p.mesh);
    if (this.pieces.length > MAX) this.drop(0);
  }

  private drop(i: number): void {
    const p = this.pieces[i];
    this.root.remove(p.mesh);
    if (p.own) p.mesh.geometry.dispose();
    this.pieces.splice(i, 1);
  }
}

const random = (s: number) => new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
