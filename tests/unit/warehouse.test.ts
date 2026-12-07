import { describe, expect, it } from 'vitest';
import { runLocalization, sensorCases } from '../../robotics/localization';
import { cellMetres, plan, warehouseCases, warehouseMap, width } from '../../robotics/planner';

describe('warehouse planner', () => {
  for (const scenario of warehouseCases) {
    it(`matches Dijkstra and respects blocked cells in ${scenario.id}`, () => {
      const { blocked, start, goal } = warehouseMap(scenario);
      const adaptive = plan(blocked, start, goal, true);
      const reference = plan(blocked, start, goal, false);
      expect(adaptive.path.length).toBe(reference.path.length);
      if (scenario.sealed) {
        expect(adaptive.path).toEqual([]);
        return;
      }

      expect(adaptive.path[0]).toEqual(start);
      expect(adaptive.path.at(-1)).toEqual(goal);
      if (scenario.closure) {
        expect((adaptive.path.length - 1) * cellMetres).toBeCloseTo(12.8);
      }
      for (const [i, [x, y]] of adaptive.path.entries()) {
        expect(blocked[y * width + x]).toBe(0);
        if (i) {
          const [previousX, previousY] = adaptive.path[i - 1]!;
          expect(Math.abs(x - previousX) + Math.abs(y - previousY)).toBe(1);
        }
      }
    });
  }
});

it('replays paired localization estimates and rejects the injected bad fixes', () => {
  const first = runLocalization(sensorCases[3], 1001);
  expect(runLocalization(sensorCases[3], 1001)).toEqual(first);
  expect(first.frames).toHaveLength(401);
  expect(first.fixes.filter(fix => fix.corrupted).map(fix => fix.time)).toEqual([8, 26, 33]);
  expect(first.fixes.some(fix => fix.time >= 12 && fix.time < 22)).toBe(false);
  expect(first.fixes.filter(fix => fix.corrupted).every(fix => fix.adaptiveRejected)).toBe(true);
  expect(first.squared.adaptive).toBeLessThan(first.squared.ungated);
});
