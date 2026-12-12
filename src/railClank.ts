// The clank of a wheel crossing a rail of a level crossing (yards.ts `railBump`
// is the height of the rail heads under a wheel): each wheel rings once as it
// climbs onto a rail head, as loud as it is fast. Era-2 lands only.

import type { Vehicle } from './vehicle';
import { railBump } from './yards';
import type { RailCrossing } from './yards';

/** Rail head height (m) a wheel must climb past to count as on the rail. */
const ON_RAIL = 0.03;

export class RailClank {
  private prev = [0, 0, 0, 0];
  private cool = [0, 0, 0, 0];

  update(dt: number, car: Vehicle, rails: RailCrossing[] | undefined, play: (strength: number, wheel: number) => void): void {
    if (!rails?.length) {
      this.prev.fill(0);
      return;
    }
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      this.cool[i] -= dt;
      const h = w.contact ? railBump(rails, w.contactPoint.x, w.contactPoint.z) : 0;
      if (h > ON_RAIL && this.prev[i] <= ON_RAIL && car.speed > 1.5 && this.cool[i] <= 0) {
        this.cool[i] = 0.05;
        play(Math.min(1, 0.25 + car.speed / 28), i);
      }
      this.prev[i] = h;
    }
  }
}
