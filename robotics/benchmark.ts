import { runLocalization, sensorCases, summarizeLocalization } from './localization.ts';
import { cellMetres, plan, warehouseCases, warehouseMap } from './planner.ts';

const seeds = Array.from({ length: 24 }, (_, i) => 1001 + i);
const replaySeed = 1001;

export function benchmark() {
  return {
    seeds,
    replaySeed,
    localization: sensorCases.map(scenario => {
      const { frames, fixes } = runLocalization(scenario, replaySeed);
      return {
        id: scenario.id, label: scenario.label, result: summarizeLocalization(scenario, seeds),
        frames: frames.filter((_, step) => step % 2 === 0), fixes,
      };
    }),
    planning: warehouseCases.map(scenario => {
      const { occupied, blocked, start, goal } = warehouseMap(scenario);
      const astar = plan(blocked, start, goal, true);
      const dijkstra = plan(blocked, start, goal, false);
      const metres = astar.path.length ? (astar.path.length - 1) * cellMetres : null;
      return { id: scenario.id, label: scenario.label, occupied: Array.from(occupied),
               blocked: Array.from(blocked), start, goal, astar, dijkstra, metres };
    }),
  };
}
