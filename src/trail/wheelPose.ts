// Carries the wheels along with the drawn body.
//
// A physics step places each wheel from the pose the step starts with, then
// moves the car. Drawn as they are, the wheels trail the body by one step of
// travel (about 28 cm at 120 km/h), which puts the bug's tyres into its
// fenders. So take each wheel where it sits on that starting pose and put it
// in the same place on the pose being drawn.

import * as THREE from 'three';
import type { WheelState } from '../vehicle';

const saved = [0, 1, 2, 3].map(() => new THREE.Vector3());
const turn = new THREE.Quaternion();

/**
 * Moves `wheels` from the pose (`fromP`, `fromQ`) they were placed with to the
 * drawn pose (`toP`, `toQ`). Call `putWheelsBack` once they have been drawn.
 */
export function carryWheels(wheels: WheelState[], fromP: THREE.Vector3, fromQ: THREE.Quaternion, toP: THREE.Vector3, toQ: THREE.Quaternion): void {
  turn.copy(fromQ).invert().premultiply(toQ);
  wheels.forEach((w, i) => {
    saved[i].copy(w.wheelPos);
    w.wheelPos.sub(fromP).applyQuaternion(turn).add(toP);
  });
}

export function putWheelsBack(wheels: WheelState[]): void {
  wheels.forEach((w, i) => w.wheelPos.copy(saved[i]));
}
