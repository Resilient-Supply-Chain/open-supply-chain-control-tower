/**
 * Where the simulated truck is drawn at each replay step. This is a game rule, not tracked
 * vehicle movement: the shipment is planned to pass Lodi-Acampo at 15:30 (v0.3), so on the
 * "proceed" plan the truck is placed by working back from that time at a constant speed.
 * Staging and the I-5 review drive the same schedule but stop at a staging point south of the
 * closure once they reach it (and stay there).
 */
import type { InitialChoice, OutcomeId } from './design';
import { minutesOfDay } from './geo';

export const TRUCK = {
  cruiseMph: 55,              // California's legal limit for most trucks
  passageMeasure: 268.2,      // Woodbridge Rd, the planned passage point
  passageMinutes: 15 * 60 + 30,
  stagingMeasure: 250.0,      // Arch Rd area, south Stockton: a modeled safe staging location, reached by 15:11
  holdMeasure: 264.1,         // Harney Ln, a modeled upstream hold short of the closure
  sliceStart: 236.0,
} as const;

export interface TruckPose {
  measure: number;
  status: 'en_route' | 'approaching' | 'staged' | 'holding';
  offMapSouth: boolean;
}

/** Where the schedule puts the truck at this time, before any stop (absolute postmile). */
function scheduled(isoTime: string): number {
  const minutesBefore = TRUCK.passageMinutes - minutesOfDay(isoTime);
  return TRUCK.passageMeasure - (minutesBefore * TRUCK.cruiseMph) / 60;
}

export function truckAt(choice: InitialChoice, isoTime: string, atLock: boolean): TruckPose {
  const m = scheduled(isoTime);
  if (choice !== 'proceed') {
    if (m >= TRUCK.stagingMeasure) return { measure: TRUCK.stagingMeasure, status: 'staged', offMapSouth: false };
    return { measure: Math.max(TRUCK.sliceStart, m), status: 'en_route', offMapSouth: m < TRUCK.sliceStart };
  }
  const clamped = Math.min(TRUCK.holdMeasure, Math.max(TRUCK.sliceStart, m));
  return {
    measure: clamped,
    status: atLock ? 'approaching' : 'en_route',
    offMapSouth: m < TRUCK.sliceStart,
  };
}

/**
 * The truck's place on its whole trip up SR-99 (absolute postmile; below 0 means still on I-5,
 * south of where SR-99 begins). Same rule as truckAt, without clipping to the map window.
 */
export function tripMeasure(choice: InitialChoice, isoTime: string): number {
  return Math.min(choice === 'proceed' ? TRUCK.holdMeasure : TRUCK.stagingMeasure, scheduled(isoTime));
}

/** Where the truck ends up for each outcome, for the debrief map. */
export function truckForOutcome(outcome: OutcomeId): { measure: number; onI5: boolean } {
  switch (outcome) {
    case 'proceed_hold':
    case 'proceed_review_failed_hold':
      return { measure: TRUCK.holdMeasure, onI5: false };
    case 'proceed_divert_feasible':
    case 'review_feasible':
      return { measure: TRUCK.stagingMeasure, onI5: true };
    default:
      return { measure: TRUCK.stagingMeasure, onI5: false };
  }
}
