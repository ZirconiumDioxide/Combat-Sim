'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type CameraMode,
  CombatRenderer,
  type FloatingCallout,
} from '../src/render/CombatRenderer';
import type {
  HighlightReplayController,
  HighlightReplayPacket,
} from '../src/rl/highlights';
import {
  computeParamCount,
  DEFAULT_POLICY_ARCH,
  NeuralPolicy,
} from '../src/rl/network';
import {
  createHeldOutBot,
  NeuralPolicyController,
} from '../src/rl/policyController';
import {
  createDefaultTrainerConfig,
  ESTrainer,
} from '../src/rl/trainer/esOptimizer';
import type {
  TournamentEntrant,
  TournamentPayoffMatrix,
} from '../src/rl/trainer/tournament';
import type {
  TrainerConfig,
  TrainerSnapshot,
  WatchLiveMode,
} from '../src/rl/trainer/types';
import { getArena } from '../src/sim/arenas';
import {
  ManualTestRigController,
  ScriptedFighterController,
} from '../src/sim/controllers';
import { getRuleset } from '../src/sim/rulesets';
import type {
  AgentController,
  ArenaId,
  HitType,
  ManualManeuverId,
  RulesetId,
  WeaponPresetId,
} from '../src/sim/types';
import { CombatWorld } from '../src/sim/world';
import {
  aegisDB,
  type StoredFighterRecord,
  type StoredSessionRecord,
} from '../src/storage/db';
import { TrainingPanel } from './TrainingPanel';
import { ControlDock, type SandboxControlsState } from './ControlDock';
import { type HudSnapshot, ScoreboardHUD } from './ScoreboardHUD';

function calloutColorClass(type: HitType): string {
  switch (type) {
    case 'CUT':
      return 'text-orange-200 border-orange-400/70 bg-[#2b170e]/92';
    case 'THRUST':
      return 'text-rose-200 border-rose-400/70 bg-[#2d1218]/92';
    case 'DISARM':
      return 'text-sky-100 border-sky-400/80 bg-[#0f2536]/94';
    case 'PARRY':
      return 'text-amber-200 border-amber-400/70 bg-[#2a210f]/92';
    case 'ARMOR_DEFLECT':
      return 'text-blue-200 border-blue-400/65 bg-[#121e30]/92';
    case 'FLAT_SLAP':
      return 'text-slate-300 border-slate-400/50 bg-[#1a1f28]/90';
    default:
      return 'text-amber-100 border-amber-300/60 bg-[#221d14]/90';
  }
}

function buildReplayController(spec: HighlightReplayController): AgentController {
  if (spec.kind === 'neural') {
    const policy = new NeuralPolicy(
      DEFAULT_POLICY_ARCH,
      1,
      new Float32Array(spec.weights),
    );
    return new NeuralPolicyController(policy, {
      name: spec.label,
      label: spec.label,
      fullBodyUnlock: spec.fullBodyUnlock,
    });
  }
  return createHeldOutBot(spec.botId, spec.seed);
}

const INITIAL_CONTROLS: SandboxControlsState = {
  rulesetId: 'hema_blossfechten',
  arenaId: 'flat_duel',
  redLoadout: 'arming_sword',
  blueLoadout: 'arming_sword',
  timeScale: 1.0,
  jointStiffness: 1.0,
  disarmThreshold: 22,
  observationLatencyMs: 150,
  debugOverlay: false,
  forceVectors: false,
  bladeTrails: true,
  floatingTelemetry: true,
  showHudBanners: true,
  cameraMode: 'follow',
  redManualOnly: false,
};

const INITIAL_HUD: HudSnapshot = {
  simTime: 0,
  boutPhase: 'ACTIVE',
  boutBannerText: 'INITIALIZING 360Hz PHYSICS...',
  afterblowRemaining: 0,
  clinchDuration: 0,
  roundNumber: 1,
  red: {
    id: 'red',
    hp: 100,
    maxHp: 100,
    score: 0,
    weaponHeld: true,
    hasOffhandItem: false,
    offhandGripActive: false,
    weaponPreset: 'arming_sword',
    staggerRemaining: 0,
    stiffnessScale: 1,
    isKnockedDown: false,
    intentLabel: 'Ready Guard',
    guardPose: 'pflug',
    attackPhase: 'idle',
    pelvisPos: { x: -1, y: 0.96, z: 0 },
    headPos: { x: -1, y: 1.63, z: 0 },
  },
  blue: {
    id: 'blue',
    hp: 100,
    maxHp: 100,
    score: 0,
    weaponHeld: true,
    hasOffhandItem: false,
    offhandGripActive: false,
    weaponPreset: 'arming_sword',
    staggerRemaining: 0,
    stiffnessScale: 1,
    isKnockedDown: false,
    intentLabel: 'Ready Guard',
    guardPose: 'pflug',
    attackPhase: 'idle',
    pelvisPos: { x: 1, y: 0.96, z: 0 },
    headPos: { x: 1, y: 1.63, z: 0 },
  },
  lastEvent: null,
  rulesetShortName: 'Blossfechten',
  arenaName: 'Flat Duel Floor',
};

const INITIAL_TRAINER_CONFIG = createDefaultTrainerConfig({
  rulesetId: INITIAL_CONTROLS.rulesetId,
  arenaId: INITIAL_CONTROLS.arenaId,
  redLoadout: INITIAL_CONTROLS.redLoadout,
  blueLoadout: INITIAL_CONTROLS.blueLoadout,
});

const INITIAL_TRAINER_SNAPSHOT: TrainerSnapshot = {
  sessionId: 'init',
  isRunning: false,
  isProbing: false,
  isStressTesting: false,
  isRunningTournament: false,
  generation: 0,
  championElo: 1000,
  bestElo: 1000,
  blueChampionElo: 1000,
  blueBestElo: 1000,
  paramCount: computeParamCount(DEFAULT_POLICY_ARCH),
  activeStage: 'warm_start',
  activeTerrainStage: 'flat_duel',
  effectiveShapingWeight: 1.0,
  effectiveFullBodyUnlock: 0.18,
  stepsPerSec: 0,
  boutsPerSec: 0,
  totalSimSteps: 0,
  totalBouts: 0,
  hofCount: 1,
  blueHofCount: 1,
  highlightsCount: 0,
  lastAutoSaveGen: 0,
  config: INITIAL_TRAINER_CONFIG,
  history: [],
  heatmap: {
    size: 16,
    cells: new Array(256).fill(0),
    sampleCount: 0,
  },
  lastProbeResult: null,
  lastStressResult: null,
  statusNote: 'Ready to train',
  lastError: null,
};

export function CombatSandbox() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<CombatWorld | null>(null);
  const rendererRef = useRef<CombatRenderer | null>(null);
  const trainerRef = useRef<ESTrainer | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [controls, setControls] = useState<SandboxControlsState>(INITIAL_CONTROLS);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [callouts, setCallouts] = useState<FloatingCallout[]>([]);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [broadcastMode, setBroadcastMode] = useState(false);
  const [rlLabOpen, setRlLabOpen] = useState(false);
  const [watchMode, setWatchMode] = useState<WatchLiveMode>('scripted_demo');
  const [trainerSnap, setTrainerSnap] = useState<TrainerSnapshot>(
    INITIAL_TRAINER_SNAPSHOT,
  );
  const [savedSession, setSavedSession] = useState<StoredSessionRecord | null>(null);
  const [savedFighters, setSavedFighters] = useState<StoredFighterRecord[]>([]);
  const [highlights, setHighlights] = useState<HighlightReplayPacket[]>([]);
  const [activeReplay, setActiveReplay] = useState<HighlightReplayPacket | null>(null);
  const [tournamentMatrix, setTournamentMatrix] =
    useState<TournamentPayoffMatrix | null>(null);
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  // Live mutable refs so the 60Hz/240Hz loop never restarts on React state updates
  const pausedRef = useRef(false);
  const timeScaleRef = useRef(1.0);
  const arenaIdRef = useRef<ArenaId>('flat_duel');
  const rulesetIdRef = useRef<RulesetId>('hema_blossfechten');
  const watchModeRef = useRef<WatchLiveMode>('scripted_demo');
  const activeReplayRef = useRef<HighlightReplayPacket | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    timeScaleRef.current = controls.timeScale;
  }, [controls.timeScale]);

  useEffect(() => {
    arenaIdRef.current = controls.arenaId;
    rulesetIdRef.current = controls.rulesetId;
  }, [controls.arenaId, controls.rulesetId]);

  useEffect(() => {
    watchModeRef.current = watchMode;
  }, [watchMode]);

  useEffect(() => {
    activeReplayRef.current = activeReplay;
  }, [activeReplay]);

  // Load persisted sessions, Fighter Library, and Highlight Reels from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      aegisDB.getLatestSession(),
      aegisDB.listFighters(),
      aegisDB.listHighlights(),
    ])
      .then(([latestSession, fighters, storedHighlights]) => {
        if (cancelled) return;
        if (latestSession && latestSession.generation > 0) {
          setSavedSession(latestSession);
        }
        setSavedFighters(fighters);
        setHighlights(storedHighlights);
      })
      .catch(() => {
        // IndexedDB unavailable in restricted iframe contexts — degrade gracefully
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stopClipRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    recorderRef.current = null;
    setIsRecordingClip(false);
  }, []);

  const applyWatchModeToWorld = useCallback(
    (mode: WatchLiveMode, resetWorld = true) => {
      const world = worldRef.current;
      const trainer = trainerRef.current;
      if (!world) return;

      world.setAutoResetOnBoutEnd(true);

      if (mode === 'scripted_demo' || !trainer) {
        const cfg = world.getConfig();
        const redCtrl = new ManualTestRigController(
          new ScriptedFighterController(cfg.seed + 101),
          controls.redManualOnly,
        );
        const blueCtrl = new ScriptedFighterController(cfg.seed + 202);
        world.setControllers(redCtrl, blueCtrl);
      } else {
        const pair = trainer.buildWatchLiveControllers(mode);
        if (pair) {
          world.setControllers(pair.red, pair.blue);
        }
      }

      if (resetWorld) {
        world.resetBout(true);
        rendererRef.current?.resetVisualState();
        setCallouts([]);
      }
    },
    [controls.redManualOnly],
  );

  // Instantiate multi-threaded Micro-RL ESTrainer ONCE
  useEffect(() => {
    const trainer = new ESTrainer(
      createDefaultTrainerConfig({
        rulesetId: INITIAL_CONTROLS.rulesetId,
        arenaId: INITIAL_CONTROLS.arenaId,
        redLoadout: INITIAL_CONTROLS.redLoadout,
        blueLoadout: INITIAL_CONTROLS.blueLoadout,
      }),
    );
    trainerRef.current = trainer;

    const unsubSnap = trainer.subscribe((snap) => {
      setTrainerSnap(snap);
    });

    const unsubHighlight = trainer.onHighlightCaptured((packet) => {
      setHighlights((prev) => {
        const filtered = prev.filter((h) => h.id !== packet.id);
        return [packet, ...filtered]
          .sort(
            (a, b) =>
              b.excitementScore - a.excitementScore || b.createdAt - a.createdAt,
          )
          .slice(0, 24);
      });
    });

    // Hot-swap newly trained Champion weights into live 3D viewport without stalling rendering!
    const unsubChamp = trainer.onChampionUpdated((weights, gen) => {
      const world = worldRef.current;
      const mode = watchModeRef.current;
      if (!world || mode === 'scripted_demo' || activeReplayRef.current) return;

      const unlock = trainer.getEffectiveFullBodyUnlock();
      const redCtrl = world.getController('red');
      if (redCtrl instanceof NeuralPolicyController) {
        redCtrl.setWeights(weights);
        redCtrl.setFullBodyUnlock(unlock);
        redCtrl.setLabel(`Red G${gen}`);
      }

      const blueCtrl = world.getController('blue');
      if (blueCtrl instanceof NeuralPolicyController) {
        blueCtrl.setFullBodyUnlock(unlock);
        if (mode === 'co_evo_live') {
          blueCtrl.setWeights(trainer.getBlueChampionWeights());
          blueCtrl.setLabel(`Blue G${gen}`);
        } else if (mode === 'champ_mirror') {
          blueCtrl.setWeights(weights);
          blueCtrl.setLabel(`Mirror G${gen}`);
        } else if (mode === 'champ_vs_prev') {
          blueCtrl.setWeights(trainer.getPreviousGenWeights());
          blueCtrl.setLabel(`Prev G${Math.max(0, gen - 1)}`);
        } else if (mode === 'champ_vs_hof' && gen % 2 === 0) {
          const entry = trainer.getRandomHoFEntry('red');
          if (entry) {
            blueCtrl.setWeights(entry.weights);
            blueCtrl.setLabel(`HoF G${entry.generation}`);
          }
        }
      }
    });

    return () => {
      unsubSnap();
      unsubChamp();
      unsubHighlight();
      trainer.dispose();
      trainerRef.current = null;
    };
  }, []);

  // Mount Rapier3D CombatWorld + Three.js CombatRenderer ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let scheduledHandle: { cancel: () => void } | null = null;
    let world: CombatWorld | null = null;
    let renderer: CombatRenderer | null = null;

    const boot = async () => {
      try {
        world = await CombatWorld.create({
          rulesetId: INITIAL_CONTROLS.rulesetId,
          arenaId: INITIAL_CONTROLS.arenaId,
          redLoadout: INITIAL_CONTROLS.redLoadout,
          blueLoadout: INITIAL_CONTROLS.blueLoadout,
          jointStiffnessScale: INITIAL_CONTROLS.jointStiffness,
          disarmThreshold: INITIAL_CONTROLS.disarmThreshold,
          observationLatencyMs: INITIAL_CONTROLS.observationLatencyMs,
          physicsHz: 360,
        });
        if (cancelled) {
          world.dispose();
          return;
        }
        renderer = new CombatRenderer(container);
        renderer.setForceVectorsVisible(INITIAL_CONTROLS.forceVectors);
        worldRef.current = world;
        rendererRef.current = renderer;
        setReady(true);
        document.body.dataset.state = 'playing';

        const stepDt = world.getFixedDt();
        let lastTime = performance.now();
        let accumulator = 0;
        let lastHudSync = 0;

        const tick = () => {
          if (cancelled || !world || !renderer) return;

          const now = performance.now();
          const dtCap = renderer.isSoftwareGl ? 0.1 : 0.05;
          const rawDt = Math.min((now - lastTime) / 1000, dtCap);
          lastTime = now;

          if (!pausedRef.current) {
            const effectiveScale =
              timeScaleRef.current * renderer.getSlowMoMultiplier();
            accumulator += rawDt * effectiveScale;

            const maxSubsteps = renderer.isSoftwareGl ? 36 : 18;
            let steps = 0;
            while (accumulator >= stepDt && steps < maxSubsteps) {
              const events = world.stepPhysicsSubstep();
              if (events.length > 0) {
                renderer.ingestCombatEvents(events);
              }
              accumulator -= stepDt;
              steps++;
            }
            if (steps >= maxSubsteps) {
              accumulator = 0;
            }
          }

          const snap = world.getSnapshot();

          // Auto-pause at end of deterministic Highlight Replay clip
          const replay = activeReplayRef.current;
          if (
            replay &&
            !pausedRef.current &&
            snap.simTime >= replay.maxSimSeconds + 0.65
          ) {
            pausedRef.current = true;
            setPaused(true);
            if (recorderRef.current && recorderRef.current.state !== 'inactive') {
              recorderRef.current.stop();
              recorderRef.current = null;
              setIsRecordingClip(false);
            }
          }

          const projectedCallouts = renderer.renderFrame(
            snap,
            arenaIdRef.current,
            rawDt,
          );

          // Throttle React HUD reconciliation to ~10 Hz
          if (now - lastHudSync > 95) {
            lastHudSync = now;
            const ruleset = getRuleset(rulesetIdRef.current);
            const arena = getArena(arenaIdRef.current);
            setHud({
              simTime: snap.simTime,
              boutPhase: snap.boutPhase,
              boutBannerText: replay
                ? `REPLAY · ${replay.title.toUpperCase()}`
                : snap.boutBannerText,
              afterblowRemaining: snap.afterblowRemaining,
              clinchDuration: snap.clinchDuration,
              roundNumber: snap.roundNumber,
              red: snap.red,
              blue: snap.blue,
              lastEvent:
                snap.recentEvents.length > 0
                  ? snap.recentEvents[snap.recentEvents.length - 1]
                  : null,
              rulesetShortName: ruleset.shortName,
              arenaName: arena.name,
            });
            setCallouts(projectedCallouts);
          }

          scheduledHandle = renderer.scheduleNextFrame(tick);
        };

        scheduledHandle = renderer.scheduleNextFrame(tick);
      } catch (err) {
        if (!cancelled) {
          setInitError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize physics engine.',
          );
        }
      }
    };

    void boot();

    return () => {
      cancelled = true;
      scheduledHandle?.cancel();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      world?.dispose();
      renderer?.dispose();
      worldRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  const handleResetBout = useCallback(() => {
    if (activeReplayRef.current) {
      const replay = activeReplayRef.current;
      worldRef.current?.reset(replay.episodeSeed, true);
      rendererRef.current?.resetVisualState();
      setCallouts([]);
      setPaused(false);
      return;
    }
    worldRef.current?.resetBout(true);
    rendererRef.current?.resetVisualState();
    setCallouts([]);
  }, []);

  const handleChangeRuleset = useCallback((id: RulesetId) => {
    setActiveReplay(null);
    activeReplayRef.current = null;
    const r = getRuleset(id);
    setControls((prev) => {
      const nextArena = r.defaultArena;
      const nextRed = r.forceUnarmed ? 'unarmed' : r.defaultLoadout;
      const nextBlue = r.forceUnarmed ? 'unarmed' : r.defaultLoadout;
      worldRef.current?.setAutoResetOnBoutEnd(true);
      worldRef.current?.reconfigure(
        {
          rulesetId: id,
          arenaId: nextArena,
          redLoadout: nextRed,
          blueLoadout: nextBlue,
        },
        true,
      );
      trainerRef.current?.updateSimEnv({
        rulesetId: id,
        arenaId: nextArena,
        redLoadout: nextRed,
        blueLoadout: nextBlue,
      });
      rendererRef.current?.resetVisualState();
      return {
        ...prev,
        rulesetId: id,
        arenaId: nextArena,
        redLoadout: nextRed,
        blueLoadout: nextBlue,
      };
    });
  }, []);

  const handleChangeArena = useCallback((id: ArenaId) => {
    setActiveReplay(null);
    activeReplayRef.current = null;
    worldRef.current?.setAutoResetOnBoutEnd(true);
    setControls((prev) => {
      trainerRef.current?.updateSimEnv({
        rulesetId: prev.rulesetId,
        arenaId: id,
        redLoadout: prev.redLoadout,
        blueLoadout: prev.blueLoadout,
      });
      return { ...prev, arenaId: id };
    });
    worldRef.current?.reconfigure({ arenaId: id }, true);
    rendererRef.current?.resetVisualState();
  }, []);

  const handleChangeRedLoadout = useCallback((id: WeaponPresetId) => {
    setActiveReplay(null);
    activeReplayRef.current = null;
    worldRef.current?.setAutoResetOnBoutEnd(true);
    setControls((prev) => {
      trainerRef.current?.updateSimEnv({
        rulesetId: prev.rulesetId,
        arenaId: prev.arenaId,
        redLoadout: id,
        blueLoadout: prev.blueLoadout,
      });
      return { ...prev, redLoadout: id };
    });
    worldRef.current?.reconfigure({ redLoadout: id }, true);
    rendererRef.current?.resetVisualState();
  }, []);

  const handleChangeBlueLoadout = useCallback((id: WeaponPresetId) => {
    setActiveReplay(null);
    activeReplayRef.current = null;
    worldRef.current?.setAutoResetOnBoutEnd(true);
    setControls((prev) => {
      trainerRef.current?.updateSimEnv({
        rulesetId: prev.rulesetId,
        arenaId: prev.arenaId,
        redLoadout: prev.redLoadout,
        blueLoadout: id,
      });
      return { ...prev, blueLoadout: id };
    });
    worldRef.current?.reconfigure({ blueLoadout: id }, true);
    rendererRef.current?.resetVisualState();
  }, []);

  const handleChangeTimeScale = useCallback((val: number) => {
    setControls((prev) => ({ ...prev, timeScale: val }));
  }, []);

  const handleChangeJointStiffness = useCallback((val: number) => {
    setControls((prev) => ({ ...prev, jointStiffness: val }));
    worldRef.current?.updateRuntimeParams({ jointStiffnessScale: val });
  }, []);

  const handleChangeDisarmThreshold = useCallback((val: number) => {
    setControls((prev) => ({ ...prev, disarmThreshold: val }));
    worldRef.current?.updateRuntimeParams({ disarmThreshold: val });
  }, []);

  const handleChangeObservationLatency = useCallback((val: number) => {
    setControls((prev) => ({ ...prev, observationLatencyMs: val }));
    worldRef.current?.updateRuntimeParams({ observationLatencyMs: val });
  }, []);

  const handleToggleDebugOverlay = useCallback(() => {
    setControls((prev) => {
      const next = !prev.debugOverlay;
      rendererRef.current?.setDebugOverlay(next);
      return { ...prev, debugOverlay: next };
    });
  }, []);

  const handleToggleForceVectors = useCallback(() => {
    setControls((prev) => {
      const next = !prev.forceVectors;
      rendererRef.current?.setForceVectorsVisible(next);
      return { ...prev, forceVectors: next };
    });
  }, []);

  const handleToggleBladeTrails = useCallback(() => {
    setControls((prev) => {
      const next = !prev.bladeTrails;
      rendererRef.current?.setBladeTrailsVisible(next);
      return { ...prev, bladeTrails: next };
    });
  }, []);

  const handleToggleFloatingTelemetry = useCallback(() => {
    setControls((prev) => ({ ...prev, floatingTelemetry: !prev.floatingTelemetry }));
  }, []);

  const handleToggleHudBanners = useCallback(() => {
    setControls((prev) => ({ ...prev, showHudBanners: !prev.showHudBanners }));
  }, []);

  const handleToggleBroadcastMode = useCallback(() => {
    setBroadcastMode((prev) => {
      const next = !prev;
      if (next) {
        setRlLabOpen(false);
        rendererRef.current?.setDebugOverlay(false);
        rendererRef.current?.setForceVectorsVisible(false);
      } else {
        setControls((cur) => {
          rendererRef.current?.setDebugOverlay(cur.debugOverlay);
          rendererRef.current?.setForceVectorsVisible(cur.forceVectors);
          return cur;
        });
      }
      return next;
    });
  }, []);

  const handleChangeCameraMode = useCallback((mode: CameraMode) => {
    setControls((prev) => ({ ...prev, cameraMode: mode }));
    rendererRef.current?.setCameraMode(mode);
  }, []);

  const handleToggleRedManualOnly = useCallback(() => {
    setControls((prev) => {
      const next = !prev.redManualOnly;
      worldRef.current?.setManualOnlyMode('red', next);
      return { ...prev, redManualOnly: next };
    });
  }, []);

  const handleTriggerManeuver = useCallback((maneuver: ManualManeuverId) => {
    setPaused(false);
    worldRef.current?.triggerManualManeuver('red', maneuver);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      rendererRef.current?.setMuted(next);
      return next;
    });
  }, []);

  // Micro-RL Training Panel callbacks
  const handleChangeWatchMode = useCallback(
    (mode: WatchLiveMode) => {
      stopClipRecording();
      setActiveReplay(null);
      activeReplayRef.current = null;
      setWatchMode(mode);
      watchModeRef.current = mode;
      applyWatchModeToWorld(mode, true);
    },
    [applyWatchModeToWorld, stopClipRecording],
  );

  const handleStartTraining = useCallback(() => {
    stopClipRecording();
    setActiveReplay(null);
    activeReplayRef.current = null;
    if (watchModeRef.current === 'scripted_demo') {
      const nextMode: WatchLiveMode = trainerSnap.config.coEvolutionEnabled
        ? 'co_evo_live'
        : 'champ_vs_scripted';
      setWatchMode(nextMode);
      watchModeRef.current = nextMode;
      applyWatchModeToWorld(nextMode, true);
    }
    trainerRef.current?.start();
  }, [applyWatchModeToWorld, stopClipRecording, trainerSnap.config.coEvolutionEnabled]);

  const handlePauseTraining = useCallback(() => {
    trainerRef.current?.pause();
  }, []);

  const handleResetBrain = useCallback(() => {
    trainerRef.current?.resetBrain();
    if (watchModeRef.current !== 'scripted_demo' && !activeReplayRef.current) {
      applyWatchModeToWorld(watchModeRef.current, true);
    }
  }, [applyWatchModeToWorld]);

  const handleSaveSession = useCallback(async () => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    await trainer.saveSessionNow();
  }, []);

  const handleResumeSavedSession = useCallback(
    (session: StoredSessionRecord) => {
      const trainer = trainerRef.current;
      if (!trainer) return;
      trainer.restoreSession(session);
      setSavedSession(null);

      // Sync 3D viewport simEnv to the resumed session
      const env = session.config.simEnv;
      setControls((prev) => ({
        ...prev,
        rulesetId: env.rulesetId,
        arenaId: env.arenaId,
        redLoadout: env.redLoadout,
        blueLoadout: env.blueLoadout,
      }));
      arenaIdRef.current = env.arenaId;
      rulesetIdRef.current = env.rulesetId;
      worldRef.current?.reconfigure(
        {
          rulesetId: env.rulesetId,
          arenaId: env.arenaId,
          redLoadout: env.redLoadout,
          blueLoadout: env.blueLoadout,
        },
        true,
      );

      const targetWatchMode: WatchLiveMode = session.config.coEvolutionEnabled
        ? 'co_evo_live'
        : 'champ_vs_scripted';
      setWatchMode(targetWatchMode);
      watchModeRef.current = targetWatchMode;
      applyWatchModeToWorld(targetWatchMode, true);
    },
    [applyWatchModeToWorld],
  );

  const handleUpdateTrainerConfig = useCallback(
    (partial: Partial<TrainerConfig>) => {
      trainerRef.current?.updateConfig(partial);
      if (partial.coEvolutionEnabled === true && watchModeRef.current === 'champ_vs_scripted') {
        setWatchMode('co_evo_live');
        watchModeRef.current = 'co_evo_live';
        if (!activeReplayRef.current) {
          applyWatchModeToWorld('co_evo_live', true);
        }
      }
    },
    [applyWatchModeToWorld],
  );

  const handleExportJSON = useCallback(() => {
    const trainer = trainerRef.current;
    if (!trainer) return;
    const json = trainer.exportChampionJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-champion-gen${trainerSnap.generation}-elo${trainerSnap.championElo}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [trainerSnap.generation, trainerSnap.championElo]);

  const handleImportJSON = useCallback(
    (jsonText: string) => {
      const trainer = trainerRef.current;
      if (!trainer) return;
      trainer.importChampionJSON(jsonText);
      if (watchModeRef.current === 'scripted_demo') {
        setWatchMode('champ_vs_scripted');
        watchModeRef.current = 'champ_vs_scripted';
        applyWatchModeToWorld('champ_vs_scripted', true);
      } else {
        applyWatchModeToWorld(watchModeRef.current, true);
      }
    },
    [applyWatchModeToWorld],
  );

  const handleRunProbe = useCallback(() => {
    void trainerRef.current?.runProbeTest();
  }, []);

  const handleRunStressTest = useCallback(() => {
    void trainerRef.current?.runPerturbationStressTest();
  }, []);

  // Fighter Library & Round-Robin Tournament callbacks
  const handleSaveChampionToLibrary = useCallback(
    async (name: string, side: 'red' | 'blue') => {
      const trainer = trainerRef.current;
      if (!trainer) return;
      const saved = await trainer.saveChampionToLibrary(name, side);
      setSavedFighters((prev) =>
        [saved, ...prev.filter((f) => f.id !== saved.id)].sort(
          (a, b) => b.elo - a.elo || b.createdAt - a.createdAt,
        ),
      );
    },
    [],
  );

  const handleLoadFighterFromLibrary = useCallback(
    (fighter: StoredFighterRecord, side: 'red' | 'blue') => {
      const trainer = trainerRef.current;
      if (!trainer) return;
      stopClipRecording();
      setActiveReplay(null);
      activeReplayRef.current = null;
      trainer.loadFighterRecord(fighter, side);

      // Update loadout for the target side to match the saved fighter's discipline
      if (side === 'red') {
        setControls((prev) => ({ ...prev, redLoadout: fighter.loadout }));
        worldRef.current?.reconfigure({ redLoadout: fighter.loadout }, true);
        trainer.updateSimEnv({
          ...trainer.getSnapshot().config.simEnv,
          redLoadout: fighter.loadout,
        });
      } else {
        setControls((prev) => ({ ...prev, blueLoadout: fighter.loadout }));
        worldRef.current?.reconfigure({ blueLoadout: fighter.loadout }, true);
        trainer.updateSimEnv({
          ...trainer.getSnapshot().config.simEnv,
          blueLoadout: fighter.loadout,
        });
      }

      const mode: WatchLiveMode =
        side === 'blue' ? 'co_evo_live' : 'champ_vs_scripted';
      setWatchMode(mode);
      watchModeRef.current = mode;
      applyWatchModeToWorld(mode, true);
    },
    [applyWatchModeToWorld, stopClipRecording],
  );

  const handleDeleteFighterFromLibrary = useCallback(async (id: string) => {
    await aegisDB.deleteFighter(id);
    setSavedFighters((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const handleRunTournament = useCallback(
    async (entrants: TournamentEntrant[], boutsPerPair: number) => {
      const trainer = trainerRef.current;
      if (!trainer) return;
      const matrix = await trainer.runRoundRobinTournament(entrants, boutsPerPair);
      setTournamentMatrix(matrix);
    },
    [],
  );

  // Deterministic Highlight Replay Theater callbacks
  const handlePlayHighlight = useCallback((packet: HighlightReplayPacket) => {
    const world = worldRef.current;
    if (!world) return;

    setActiveReplay(packet);
    activeReplayRef.current = packet;

    // Reconfigure a fresh Rapier world matching the exact highlight environment (zero warmstart drift)
    world.reconfigure(
      {
        rulesetId: packet.simEnv.rulesetId,
        arenaId: packet.simEnv.arenaId,
        redLoadout: packet.simEnv.redLoadout,
        blueLoadout: packet.simEnv.blueLoadout,
      },
      true,
    );
    world.setAutoResetOnBoutEnd(false);

    const redCtrl = buildReplayController(packet.redController);
    const blueCtrl = buildReplayController(packet.blueController);
    world.setControllers(redCtrl, blueCtrl);
    world.reset(packet.episodeSeed, true);

    arenaIdRef.current = packet.simEnv.arenaId;
    rulesetIdRef.current = packet.simEnv.rulesetId;
    setControls((prev) => ({
      ...prev,
      rulesetId: packet.simEnv.rulesetId,
      arenaId: packet.simEnv.arenaId,
      redLoadout: packet.simEnv.redLoadout,
      blueLoadout: packet.simEnv.blueLoadout,
    }));

    rendererRef.current?.resetVisualState();
    setCallouts([]);
    pausedRef.current = false;
    setPaused(false);
  }, []);

  const handleRestartHighlight = useCallback(() => {
    if (activeReplayRef.current) {
      handlePlayHighlight(activeReplayRef.current);
    }
  }, [handlePlayHighlight]);

  const handleExitHighlight = useCallback(() => {
    stopClipRecording();
    setActiveReplay(null);
    activeReplayRef.current = null;
    setControls((prev) => ({ ...prev, timeScale: 1.0 }));
    timeScaleRef.current = 1.0;
    pausedRef.current = false;
    setPaused(false);
    applyWatchModeToWorld(watchModeRef.current, true);
  }, [applyWatchModeToWorld, stopClipRecording]);

  const handleToggleRecordClip = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      stopClipRecording();
      return;
    }
    const renderer = rendererRef.current;
    if (!renderer || typeof MediaRecorder === 'undefined') return;
    const canvas = renderer.getCanvasElement();
    if (typeof canvas.captureStream !== 'function') return;

    const stream = canvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';

    recordedChunksRef.current = [];
    const rec = new MediaRecorder(stream, { mimeType });
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };
    rec.onstop = () => {
      const chunks = recordedChunksRef.current;
      if (chunks.length > 0) {
        const blob = new Blob(chunks, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aegis-clip-${activeReplayRef.current?.id ?? Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
      }
      recordedChunksRef.current = [];
      setIsRecordingClip(false);
    };
    recorderRef.current = rec;
    rec.start();
    setIsRecordingClip(true);
  }, [stopClipRecording]);

  const handleDeleteHighlight = useCallback(
    async (id: string) => {
      await aegisDB.deleteHighlight(id);
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      if (activeReplayRef.current?.id === id) {
        handleExitHighlight();
      }
    },
    [handleExitHighlight],
  );

  // Global keyboard shortcuts (Space pause, R reset, H clean broadcast mode, L toggle RL lab, M mute, 1-5 test maneuvers)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement &&
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.code === 'KeyR') {
        handleResetBout();
      } else if (e.code === 'KeyH') {
        handleToggleBroadcastMode();
      } else if (e.code === 'KeyL') {
        setRlLabOpen((o) => !o);
      } else if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (e.code === 'Digit1') {
        handleTriggerManeuver('overhead_cut');
      } else if (e.code === 'Digit2') {
        handleTriggerManeuver('thrust');
      } else if (e.code === 'Digit3') {
        handleTriggerManeuver('flat_slap');
      } else if (e.code === 'Digit4') {
        handleTriggerManeuver('high_force_shove');
      } else if (e.code === 'Digit5') {
        handleTriggerManeuver('parry_bind');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleResetBout,
    handleToggleBroadcastMode,
    handleToggleMute,
    handleTriggerManeuver,
  ]);

  const showFloatingTelemetry = controls.floatingTelemetry && !broadcastMode;
  const showHud = controls.showHudBanners && !broadcastMode;

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-[#1a1f26]"
      data-ready={ready ? 'true' : 'false'}
      data-bout-phase={hud.boutPhase}
      data-ruleset={controls.rulesetId}
      data-arena={controls.arenaId}
      data-rl-gen={trainerSnap.generation}
      data-replay-active={activeReplay ? 'true' : 'false'}
      data-broadcast-mode={broadcastMode ? 'true' : 'false'}
      data-floating-telemetry={showFloatingTelemetry ? 'true' : 'false'}
    >
      {/* Dedicated isolated WebGL canvas mount container */}
      <div
        ref={mountRef}
        data-testid="combat-viewport"
        className="absolute inset-0 h-full w-full"
      />

      {/* Graceful loading / error state */}
      {!ready && !initError && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#161a21]">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="font-display text-2xl font-bold tracking-wider text-slate-100">
              AEGIS PHYSICS COMBAT SANDBOX
            </span>
            <span className="font-mono text-xs text-slate-400">
              Initializing 360Hz Rapier3D WASM &amp; Articulated Rigs...
            </span>
          </div>
        </div>
      )}

      {initError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#161a21] p-6">
          <div className="max-w-md rounded-md border border-rose-500/40 bg-[#231418] p-5 text-center">
            <h2 className="font-display text-lg font-bold text-rose-200">
              Simulation Failed to Start
            </h2>
            <p className="mt-2 text-sm text-slate-300">{initError}</p>
          </div>
        </div>
      )}

      {/* Projected 3D Floating Telemetry Callouts (max 2, compact, toggleable & hidden in Broadcast Mode) */}
      {showFloatingTelemetry && (
        <div
          data-testid="floating-telemetry-layer"
          className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
        >
          {callouts
            .filter((c) => c.visible)
            .map((c) => (
              <div
                key={c.id}
                style={{
                  transform: `translate3d(${Math.round(c.x)}px, ${Math.round(c.y)}px, 0) translate(-50%, -50%)`,
                  opacity: c.opacity,
                }}
                className={`absolute left-0 top-0 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold shadow-sm ${calloutColorClass(c.type)}`}
              >
                {c.label}
              </div>
            ))}
        </div>
      )}

      {/* Top Scoreboard & Bout Banner */}
      {showHud && (
        <ScoreboardHUD
          hud={hud}
          paused={paused}
          muted={muted}
          rlLabOpen={rlLabOpen}
          rlTraining={trainerSnap.isRunning}
          rlGeneration={trainerSnap.generation}
          onTogglePause={() => setPaused((p) => !p)}
          onResetBout={handleResetBout}
          onToggleMute={handleToggleMute}
          onToggleRlLab={() => setRlLabOpen((o) => !o)}
        />
      )}

      {/* Collapsible Right-Side Micro-RL Emergence Lab, League & Highlight Theater Drawer */}
      {!broadcastMode && (
        <TrainingPanel
          open={rlLabOpen}
          onClose={() => setRlLabOpen(false)}
          snapshot={trainerSnap}
          watchMode={watchMode}
          onChangeWatchMode={handleChangeWatchMode}
          onStart={handleStartTraining}
          onPause={handlePauseTraining}
          onResetBrain={handleResetBrain}
          onSaveSession={handleSaveSession}
          savedSession={savedSession}
          onResumeSavedSession={handleResumeSavedSession}
          onDismissSavedSession={() => setSavedSession(null)}
          onUpdateConfig={handleUpdateTrainerConfig}
          onExportJSON={handleExportJSON}
          onImportJSON={handleImportJSON}
          onRunProbe={handleRunProbe}
          onRunStressTest={handleRunStressTest}
          savedFighters={savedFighters}
          tournamentMatrix={tournamentMatrix}
          onSaveChampionToLibrary={handleSaveChampionToLibrary}
          onLoadFighterFromLibrary={handleLoadFighterFromLibrary}
          onDeleteFighterFromLibrary={handleDeleteFighterFromLibrary}
          onRunTournament={handleRunTournament}
          highlights={highlights}
          activeReplay={activeReplay}
          paused={paused}
          timeScale={controls.timeScale}
          cameraMode={controls.cameraMode}
          isRecordingClip={isRecordingClip}
          onPlayHighlight={handlePlayHighlight}
          onRestartHighlight={handleRestartHighlight}
          onExitHighlight={handleExitHighlight}
          onTogglePause={() => setPaused((p) => !p)}
          onChangeTimeScale={handleChangeTimeScale}
          onChangeCameraMode={handleChangeCameraMode}
          onToggleRecordClip={handleToggleRecordClip}
          onDeleteHighlight={handleDeleteHighlight}
        />
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      {!broadcastMode && (
        <ControlDock
          state={controls}
          collapsed={dockCollapsed}
          broadcastMode={broadcastMode}
          rlLabOpen={rlLabOpen}
          onToggleCollapse={() => setDockCollapsed((c) => !c)}
          onChangeRuleset={handleChangeRuleset}
          onChangeArena={handleChangeArena}
          onChangeRedLoadout={handleChangeRedLoadout}
          onChangeBlueLoadout={handleChangeBlueLoadout}
          onResetBout={handleResetBout}
          onChangeTimeScale={handleChangeTimeScale}
          onChangeJointStiffness={handleChangeJointStiffness}
          onChangeDisarmThreshold={handleChangeDisarmThreshold}
          onChangeObservationLatency={handleChangeObservationLatency}
          onToggleDebugOverlay={handleToggleDebugOverlay}
          onToggleForceVectors={handleToggleForceVectors}
          onToggleBladeTrails={handleToggleBladeTrails}
          onToggleFloatingTelemetry={handleToggleFloatingTelemetry}
          onToggleHudBanners={handleToggleHudBanners}
          onToggleBroadcastMode={handleToggleBroadcastMode}
          onChangeCameraMode={handleChangeCameraMode}
          onToggleRedManualOnly={handleToggleRedManualOnly}
          onTriggerManeuver={handleTriggerManeuver}
        />
      )}

      {/* Subtle corner restore button when Clean Broadcast Mode is active */}
      {broadcastMode && (
        <button
          type="button"
          data-testid="btn-exit-broadcast"
          onClick={handleToggleBroadcastMode}
          className="fixed bottom-3 right-3 z-30 rounded border border-white/15 bg-[#12161d]/75 px-2.5 py-1 font-mono text-[11px] text-slate-300 opacity-50 hover:opacity-100 transition-opacity cursor-pointer"
        >
          Press H · Show UI
        </button>
      )}
    </main>
  );
}
