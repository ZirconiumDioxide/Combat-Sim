// Cross-Discipline Round-Robin Tournament Engine & Payoff Matrix Calculator (pure headless TS)

import type { RulesetId, WeaponPresetId } from '../../sim/types';
import type { CombatWorld } from '../../sim/world';
import { evaluateSingleBout } from '../boutEvaluator';
import { DEFAULT_POLICY_ARCH, NeuralPolicy } from '../network';
import {
  createHeldOutBot,
  type HeldOutBotId,
  NeuralPolicyController,
} from '../policyController';
import type { TrainerSimEnv } from './types';

export interface TournamentEntrant {
  id: string;
  name: string;
  kind: 'neural' | 'held_out';
  loadout: WeaponPresetId;
  rulesetId: RulesetId;
  elo: number;
  weights?: number[];
  botId?: HeldOutBotId;
  seed?: number;
  fullBodyUnlock?: number;
}

export interface TournamentMatchTask {
  taskId: number;
  redIdx: number;
  blueIdx: number;
  redEntrant: TournamentEntrant;
  blueEntrant: TournamentEntrant;
  episodeSeeds: number[];
  simEnv: TrainerSimEnv;
}

export interface TournamentMatchResult {
  taskId: number;
  redIdx: number;
  blueIdx: number;
  redWins: number;
  blueWins: number;
  draws: number;
  doubleHits: number;
  boutsRun: number;
  avgDamageRed: number;
  avgDamageBlue: number;
}

export interface TournamentStanding {
  entrantId: string;
  name: string;
  loadout: WeaponPresetId;
  kind: 'neural' | 'held_out';
  wins: number;
  losses: number;
  draws: number;
  doubleHits: number;
  winRatePct: number;
  tournamentElo: number;
  avgDamageDiff: number;
}

export interface TournamentPayoffMatrix {
  entrants: TournamentEntrant[];
  /** winRates[row][col] = row fighter's win % (0..100) against col fighter, null on diagonal */
  winRates: Array<Array<number | null>>;
  standings: TournamentStanding[];
  boutsPerPair: number;
  totalBouts: number;
  completedAt: number;
}

/**
 * Generates all unordered off-diagonal Round-Robin match tasks across selected entrants.
 */
export function buildTournamentTasks(
  entrants: TournamentEntrant[],
  boutsPerPair: number,
  baseEnv: TrainerSimEnv,
  baseSeed = 50000,
): TournamentMatchTask[] {
  const tasks: TournamentMatchTask[] = [];
  const safeBouts = Math.max(1, Math.min(8, Math.round(boutsPerPair)));
  let taskId = 0;

  for (let i = 0; i < entrants.length; i++) {
    for (let j = i + 1; j < entrants.length; j++) {
      const red = entrants[i];
      const blue = entrants[j];
      const episodeSeeds: number[] = [];
      for (let b = 0; b < safeBouts; b++) {
        episodeSeeds.push((baseSeed + taskId * 97 + b * 17) >>> 0);
      }
      tasks.push({
        taskId: taskId++,
        redIdx: i,
        blueIdx: j,
        redEntrant: red,
        blueEntrant: blue,
        episodeSeeds,
        simEnv: {
          rulesetId: baseEnv.rulesetId,
          arenaId: baseEnv.arenaId,
          redLoadout: red.loadout,
          blueLoadout: blue.loadout,
        },
      });
    }
  }

  return tasks;
}

function createEntrantController(entrant: TournamentEntrant) {
  if (entrant.kind === 'neural' && entrant.weights) {
    const policy = new NeuralPolicy(
      DEFAULT_POLICY_ARCH,
      1,
      new Float32Array(entrant.weights),
    );
    return new NeuralPolicyController(policy, {
      name: entrant.name,
      label: entrant.name,
      fullBodyUnlock: entrant.fullBodyUnlock ?? 1.0,
    });
  }
  return createHeldOutBot(entrant.botId ?? 'aggressive', entrant.seed ?? 8080);
}

/**
 * Executes a single Round-Robin matchup on a reused CombatWorld.
 */
export function runTournamentMatchTask(
  world: CombatWorld,
  task: TournamentMatchTask,
  maxSimSeconds = 3.2,
): TournamentMatchResult {
  const redCtrl = createEntrantController(task.redEntrant);
  const blueCtrl = createEntrantController(task.blueEntrant);

  let redWins = 0;
  let blueWins = 0;
  let draws = 0;
  let doubleHits = 0;
  let dmgRedSum = 0;
  let dmgBlueSum = 0;

  for (const seed of task.episodeSeeds) {
    const tel = evaluateSingleBout(world, redCtrl, blueCtrl, {
      episodeSeed: seed,
      maxSimSeconds,
      shapingWeight: 0,
    });
    if (tel.doubleHit > 0) {
      doubleHits++;
      draws++;
    } else if (tel.win > 0) {
      redWins++;
    } else if (tel.loss > 0) {
      blueWins++;
    } else {
      draws++;
    }
    dmgRedSum += tel.damageDealt;
    dmgBlueSum += tel.damageTaken;
  }

  const n = Math.max(1, task.episodeSeeds.length);
  return {
    taskId: task.taskId,
    redIdx: task.redIdx,
    blueIdx: task.blueIdx,
    redWins,
    blueWins,
    draws,
    doubleHits,
    boutsRun: n,
    avgDamageRed: dmgRedSum / n,
    avgDamageBlue: dmgBlueSum / n,
  };
}

/**
 * Assembles the color-coded NxN Pairwise Payoff Matrix & live Tournament Elo standings.
 */
export function assembleTournamentPayoffMatrix(
  entrants: TournamentEntrant[],
  results: TournamentMatchResult[],
  boutsPerPair: number,
): TournamentPayoffMatrix {
  const n = entrants.length;
  const winRates: Array<Array<number | null>> = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => null),
  );

  const stats = entrants.map((e) => ({
    entrant: e,
    wins: 0,
    losses: 0,
    draws: 0,
    doubleHits: 0,
    elo: e.elo || 1000,
    dmgDiffSum: 0,
    matchCount: 0,
  }));

  let totalBouts = 0;
  for (const res of results) {
    totalBouts += res.boutsRun;
    const redScoreRate = (res.redWins + 0.5 * res.draws) / Math.max(1, res.boutsRun);
    const blueScoreRate = (res.blueWins + 0.5 * res.draws) / Math.max(1, res.boutsRun);

    winRates[res.redIdx][res.blueIdx] = Math.round(redScoreRate * 100);
    winRates[res.blueIdx][res.redIdx] = Math.round(blueScoreRate * 100);

    const sRed = stats[res.redIdx];
    const sBlue = stats[res.blueIdx];
    sRed.wins += res.redWins;
    sRed.losses += res.blueWins;
    sRed.draws += res.draws;
    sRed.doubleHits += res.doubleHits;
    sRed.dmgDiffSum += res.avgDamageRed - res.avgDamageBlue;
    sRed.matchCount++;

    sBlue.wins += res.blueWins;
    sBlue.losses += res.redWins;
    sBlue.draws += res.draws;
    sBlue.doubleHits += res.doubleHits;
    sBlue.dmgDiffSum += res.avgDamageBlue - res.avgDamageRed;
    sBlue.matchCount++;

    // Elo update across matchup
    const expectedRed = 1 / (1 + Math.pow(10, (sBlue.elo - sRed.elo) / 400));
    const k = 28;
    sRed.elo += k * (redScoreRate - expectedRed);
    sBlue.elo += k * (blueScoreRate - (1 - expectedRed));
  }

  const standings: TournamentStanding[] = stats
    .map((s) => {
      const games = Math.max(1, s.wins + s.losses + s.draws);
      return {
        entrantId: s.entrant.id,
        name: s.entrant.name,
        loadout: s.entrant.loadout,
        kind: s.entrant.kind,
        wins: s.wins,
        losses: s.losses,
        draws: s.draws,
        doubleHits: s.doubleHits,
        winRatePct: Math.round(((s.wins + 0.5 * s.draws) / games) * 100),
        tournamentElo: Math.round(s.elo),
        avgDamageDiff:
          s.matchCount > 0 ? Number((s.dmgDiffSum / s.matchCount).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.tournamentElo - a.tournamentElo || b.winRatePct - a.winRatePct);

  return {
    entrants,
    winRates,
    standings,
    boutsPerPair,
    totalBouts,
    completedAt: Date.now(),
  };
}
