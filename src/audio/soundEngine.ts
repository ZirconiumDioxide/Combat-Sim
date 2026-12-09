// Pure Web Audio API Procedural Combat Sound Engine (zero external audio files)
// Synthesizes inharmonic FM steel clangs, buckler rings, armor deflects, blade whooshes,
// flesh/cut impacts, and wooden prop clatters scaled by real-time physics impulses.

import type { CombatEvent } from '../sim/types';

export class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;
  private lastWhooshTime = 0;
  private unlocked = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.handleGestureUnlock, { passive: true });
      window.addEventListener('keydown', this.handleGestureUnlock, { passive: true });
    }
  }

  private handleGestureUnlock = (): void => {
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  };

  private ensureContext(): AudioContext | null {
    if (this.muted || !this.unlocked || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Play velocity-gated filtered noise blade whoosh when a weapon swings fast.
   */
  public updateBladeWhoosh(maxTipSpeed: number): void {
    if (maxTipSpeed < 5.6) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    if (now - this.lastWhooshTime < 0.26) return;
    this.lastWhooshTime = now;

    const strength = Math.min(1, (maxTipSpeed - 5.2) / 9.0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340 + strength * 420, now);
    filter.frequency.exponentialRampToValueAtTime(980 + strength * 900, now + 0.08);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.19);
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.055 * strength, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.22);
  }

  /**
   * Synthesize a physics-driven sound for a CombatEvent scaled by impulse & velocity.
   */
  public playCombatEvent(ev: CombatEvent): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const impScale = Math.min(1.0, Math.max(0.2, ev.impulse / 18));

    if (ev.type === 'PARRY') {
      if (ev.label.includes('BUCKLER')) {
        // Steel Buckler dome ring (rich bell-like metallic resonance)
        this.playMetallicChord(ctx, now, [520, 1140, 1890, 2760], 0.11 * impScale, 0.36);
      } else {
        // Inharmonic FM steel-on-steel blade clang + bind shimmer
        const base = 1150 + Math.min(900, ev.impactSpeed * 75);
        this.playMetallicChord(
          ctx,
          now,
          [base, base * 1.41, base * 2.76, base * 3.89],
          0.095 * impScale,
          0.26 + impScale * 0.18,
        );
      }
      return;
    }

    if (ev.type === 'DISARM') {
      // Dramatic high steel clatter + secondary ring
      this.playMetallicChord(ctx, now, [980, 1520, 2410, 3650], 0.14, 0.48);
      this.playMetallicChord(ctx, now + 0.09, [760, 1280, 2110], 0.09, 0.34);
      return;
    }

    if (ev.type === 'ARMOR_DEFLECT') {
      // Crisp high-Q plate armor ricochet ping
      this.playMetallicChord(ctx, now, [1680, 2540, 4120], 0.08 * impScale, 0.2);
      return;
    }

    if (ev.type === 'CUT' || ev.type === 'THRUST') {
      // Crisp high-frequency slice burst + deep physical thump
      this.playImpactThud(ctx, now, 135, 42, 0.13 * impScale, 0.16);
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'highpass';
        bp.frequency.setValueAtTime(1400, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.08 * impScale, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        src.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        src.start(now);
        src.stop(now + 0.11);
      }
      return;
    }

    if (ev.type === 'BLUNT') {
      if (ev.label.includes('MACE')) {
        // Heavy flanged mace anti-armor crunch: sub-bass shock + low metallic plate dent
        this.playImpactThud(ctx, now, 118, 34, 0.19 * impScale, 0.24);
        this.playMetallicChord(ctx, now, [310, 615, 1190], 0.095 * impScale, 0.22);
      } else if (ev.label.includes('PROP') || ev.label.includes('SHAFT')) {
        // Hollow woody knock / crate clatter
        this.playMetallicChord(ctx, now, [210, 345, 580], 0.12 * impScale, 0.15);
      } else {
        this.playImpactThud(ctx, now, 150, 46, 0.14 * impScale, 0.17);
      }
      return;
    }

    // FLAT_SLAP: dull metallic slap
    this.playMetallicChord(ctx, now, [420, 690], 0.055 * impScale, 0.11);
  }

  private playMetallicChord(
    ctx: AudioContext,
    startTime: number,
    freqs: number[],
    peakGain: number,
    duration: number,
  ): void {
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, startTime);
    master.gain.linearRampToValueAtTime(Math.min(0.22, peakGain), startTime + 0.004);
    master.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    master.connect(ctx.destination);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, startTime);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, startTime + duration);
      const partialGain = ctx.createGain();
      partialGain.gain.value = 1 / (idx + 1.2);
      osc.connect(partialGain);
      partialGain.connect(master);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    });
  }

  private playImpactThud(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    endFreq: number,
    peakGain: number,
    duration: number,
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(Math.min(0.22, peakGain), startTime + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.handleGestureUnlock);
      window.removeEventListener('keydown', this.handleGestureUnlock);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
