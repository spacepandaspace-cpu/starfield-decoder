/**
 * Starfield V2.0 — Hard Sci-Fi Procedural WebAudio & TTS Voice Engine (Q26A)
 * Zero external audio dependencies; pure WebAudio API + MiniMax TTS manifest loader.
 */

export interface VoiceSubtitleEvent {
  audioId: string;
  roleId: string;
  roleLabel: string;
  text: string;
  accentColor: string;
  durationSec: number;
  playing: boolean;
}

export interface VoiceClipMeta {
  audio_id: string;
  dc_code?: string;
  author?: string;
  role_id: string;
  role: string;
  scene: string;
  text: string;
  file: string;
  duration_s: number;
  size_bytes?: number;
}

interface VoiceManifestJson {
  version: string;
  total_clips: number;
  clips: VoiceClipMeta[];
}

interface ActiveVoicePlayback {
  audioId: string;
  event: VoiceSubtitleEvent;
  source: AudioBufferSourceNode | null;
  gain: GainNode | null;
  endTimer: number | null;
  resolve: () => void;
}

const ROLE_ACCENT_COLORS: Record<string, string> = {
  'VOICE-01': '#38bdf8',
  'VOICE-02': '#f59e0b',
  'VOICE-03': '#f59e0b',
  'VOICE-04': '#f8fafc',
  'VOICE-05': '#94a3b8',
};

const ROLE_SHORT_LABELS: Record<string, string> = {
  'VOICE-01': 'ARI-07',
  'VOICE-02': '林岚 · 晨星号',
  'VOICE-03': '领航员 · 晨星号',
  'VOICE-04': '拓星者 · 黑匣子',
  'VOICE-05': '战术目镜系统',
};

export class SciFiAudioEngine {
  private readonly voiceBaseUrl: string;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private manifestLoaded = false;
  private manifestLoading: Promise<void> | null = null;
  private readonly clipsById = new Map<string, VoiceClipMeta>();
  private readonly decodedBuffers = new Map<string, AudioBuffer>();
  private readonly subtitleListeners = new Set<(event: VoiceSubtitleEvent) => void>();

  private activeVoice: ActiveVoicePlayback | null = null;
  private onVoiceBytesLoaded?: (audioFile: string, sizeBytes: number) => void;
  private stormNoiseNode: AudioBufferSourceNode | null = null;
  private stormGainNode: GainNode | null = null;

  // Continuous laser ionization hum nodes
  private humOsc55: OscillatorNode | null = null;
  private humOsc110: OscillatorNode | null = null;
  private humLfo: OscillatorNode | null = null;
  private humLfoGain: GainNode | null = null;
  private humFilter: BiquadFilterNode | null = null;
  private humGain: GainNode | null = null;
  private humActive = false;
  private humIntensity = 0;

  private readonly boundUnlockHandler: () => void;
  private unlockListenersAttached = false;

  constructor(voiceBaseUrl = './assets/voice') {
    this.voiceBaseUrl = voiceBaseUrl.replace(/\/+$/, '');
    this.boundUnlockHandler = () => {
      this.unlock();
    };
    this.attachGestureUnlock();
  }

  private attachGestureUnlock(): void {
    if (typeof window === 'undefined' || this.unlockListenersAttached) return;
    this.unlockListenersAttached = true;
    window.addEventListener('pointerdown', this.boundUnlockHandler, { passive: true });
    window.addEventListener('keydown', this.boundUnlockHandler, { passive: true });
  }

  private detachGestureUnlock(): void {
    if (typeof window === 'undefined' || !this.unlockListenersAttached) return;
    this.unlockListenersAttached = false;
    window.removeEventListener('pointerdown', this.boundUnlockHandler);
    window.removeEventListener('keydown', this.boundUnlockHandler);
  }

  /**
   * Unlock and resume AudioContext on first user gesture.
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore autoplay rejection until next gesture
      });
    }
    if (ctx.state === 'running') {
      this.detachGestureUnlock();
    }
    if (this.humActive) {
      this.applyLaserHumGain(this.humIntensity);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.02);
    }
  }

  public onSubtitle(listener: (event: VoiceSubtitleEvent) => void): () => void {
    this.subtitleListeners.add(listener);
    return () => {
      this.subtitleListeners.delete(listener);
    };
  }

  public setVoiceByteReporter(reporter: (audioFile: string, sizeBytes: number) => void): void {
    this.onVoiceBytesLoaded = reporter;
  }

  public getClipMeta(audioId: string): VoiceClipMeta | undefined {
    return this.clipsById.get(audioId);
  }

  public async loadManifest(): Promise<void> {
    if (this.manifestLoaded) return;
    if (this.manifestLoading) return this.manifestLoading;

    this.manifestLoading = (async () => {
      try {
        const res = await fetch(`${this.voiceBaseUrl}/voice_manifest.json`);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as VoiceManifestJson;
        this.clipsById.clear();
        for (const clip of data.clips) {
          this.clipsById.set(clip.audio_id, clip);
        }
        this.manifestLoaded = true;
      } catch {
        // Allow graceful degradation if offline or manifest missing
      } finally {
        this.manifestLoading = null;
      }
    })();

    return this.manifestLoading;
  }

  /**
   * Play a voice clip by audioId from voice_manifest.json.
   * Performs a 120ms linear fade-out on any currently playing voice when interrupt=true.
   */
  public async playVoice(audioId: string, interrupt = true): Promise<void> {
    await this.loadManifest();
    const clip = this.clipsById.get(audioId);
    if (!clip) return;

    if (this.activeVoice) {
      if (!interrupt) return;
      this.stopVoice(120);
    }

    const accentColor = ROLE_ACCENT_COLORS[clip.role_id] ?? '#38bdf8';
    const roleLabel =
      clip.role_id === 'VOICE-04' && clip.author
        ? `${clip.author} · ${clip.dc_code ?? '黑匣子'}`
        : (ROLE_SHORT_LABELS[clip.role_id] ?? clip.role);
    const baseEvent: VoiceSubtitleEvent = {
      audioId: clip.audio_id,
      roleId: clip.role_id,
      roleLabel,
      text: clip.text,
      accentColor,
      durationSec: clip.duration_s,
      playing: true,
    };

    const ctx = this.ensureContext();
    let buffer: AudioBuffer | null = null;
    if (ctx) {
      buffer = await this.loadVoiceBuffer(ctx, clip);
    }

    // If another voice started while we were fetching/decoding, abort this stale call
    if (this.activeVoice && interrupt) {
      this.stopVoice(120);
    }

    return new Promise<void>((resolve) => {
      const playback: ActiveVoicePlayback = {
        audioId: clip.audio_id,
        event: baseEvent,
        source: null,
        gain: null,
        endTimer: null,
        resolve,
      };
      this.activeVoice = playback;
      this.emitSubtitle(baseEvent);

      const finish = () => {
        if (this.activeVoice === playback) {
          this.activeVoice = null;
          this.emitSubtitle({ ...baseEvent, playing: false });
        }
        if (playback.endTimer !== null) {
          window.clearTimeout(playback.endTimer);
          playback.endTimer = null;
        }
        resolve();
      };

      if (ctx && this.masterGain && buffer && ctx.state === 'running') {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        gain.gain.setValueAtTime(1.0, ctx.currentTime);

        source.connect(gain);
        gain.connect(this.masterGain);

        playback.source = source;
        playback.gain = gain;

        source.onended = () => {
          try {
            source.disconnect();
            gain.disconnect();
          } catch {
            // Already disconnected
          }
          finish();
        };

        source.start(ctx.currentTime);
      } else {
        // Fallback timed subtitle when AudioContext is locked or audio unavailable
        const durationMs = Math.max(1500, Math.round(clip.duration_s * 1000));
        playback.endTimer = window.setTimeout(finish, durationMs);
      }
    });
  }

  /**
   * Stop active voice playback with a linear fade-out (default 120ms) to prevent audio pops/bleed.
   */
  public stopVoice(fadeMs = 120): void {
    const active = this.activeVoice;
    if (!active) return;
    this.activeVoice = null;

    if (active.endTimer !== null) {
      window.clearTimeout(active.endTimer);
      active.endTimer = null;
    }

    this.emitSubtitle({ ...active.event, playing: false });

    const ctx = this.ctx;
    const { source, gain } = active;
    if (ctx && source && gain) {
      source.onended = null;
      const now = ctx.currentTime;
      const fadeSec = Math.max(0.01, fadeMs / 1000);
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        source.stop(now + fadeSec + 0.015);
      } catch {
        // Source may have already stopped
      }
      window.setTimeout(() => {
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      }, fadeMs + 40);
    }

    active.resolve();
  }

  /**
   * Optical zoom stepper servo whirr when focusing an instrument.
   */
  public playFocusServo(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const dur = 0.28;

    // Stepper motor sawtooth sweep
    const osc = ctx.createOscillator();
    const oscFilter = ctx.createBiquadFilter();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(340, now + dur);

    oscFilter.type = 'bandpass';
    oscFilter.frequency.setValueAtTime(900, now);
    oscFilter.Q.setValueAtTime(3.2, now);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.08, now + 0.03);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(oscFilter);
    oscFilter.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // Filtered servo air/gear noise
    const noise = this.createNoiseSource(ctx);
    const nFilter = ctx.createBiquadFilter();
    const nGain = ctx.createGain();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(1800, now);
    nFilter.frequency.exponentialRampToValueAtTime(3100, now + 0.16);
    nFilter.Q.setValueAtTime(4.0, now);

    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.055, now + 0.025);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.26);

    // Final micro focus lock tick
    const lockOsc = ctx.createOscillator();
    const lockGain = ctx.createGain();
    lockOsc.type = 'triangle';
    lockOsc.frequency.setValueAtTime(1480, now + 0.22);
    lockOsc.frequency.exponentialRampToValueAtTime(980, now + 0.265);
    lockGain.gain.setValueAtTime(0.0001, now + 0.22);
    lockGain.gain.linearRampToValueAtTime(0.06, now + 0.225);
    lockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    lockOsc.connect(lockGain);
    lockGain.connect(this.masterGain);
    lockOsc.start(now + 0.22);
    lockOsc.stop(now + 0.28);
  }

  /**
   * Crisp metallic escapement click with +-3% pitch variation per direction.
   */
  public playRatchetClick(direction: 1 | -1): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const dirFactor = direction === 1 ? 1.03 : 0.97;
    const microJitter = 1 + (Math.random() * 0.016 - 0.008);
    const pitchMult = dirFactor * microJitter;

    // Metallic escapement impulse (bandpass noise burst)
    const noise = this.createNoiseSource(ctx);
    const filter = ctx.createBiquadFilter();
    const nGain = ctx.createGain();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400 * pitchMult, now);
    filter.Q.setValueAtTime(6.0, now);

    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.03);

    // Brass pawl detent resonance ping
    const ping = ctx.createOscillator();
    const pGain = ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1920 * pitchMult, now);
    ping.frequency.exponentialRampToValueAtTime(840 * pitchMult, now + 0.028);

    pGain.gain.setValueAtTime(0.11, now);
    pGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    ping.connect(pGain);
    pGain.connect(this.masterGain);
    ping.start(now);
    ping.stop(now + 0.036);

    // Subtle low housing thump
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(185 * pitchMult, now);
    thump.frequency.exponentialRampToValueAtTime(92, now + 0.03);

    tGain.gain.setValueAtTime(0.09, now);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

    thump.connect(tGain);
    tGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.04);
  }

  /**
   * Subtle 55Hz + 110Hz laser ionization hum with slow LFO breathing modulation.
   */
  public setLaserHum(active: boolean, intensity: number): void {
    this.humActive = active;
    this.humIntensity = Math.max(0, Math.min(1, intensity));

    if (!this.ctx || !this.masterGain) return;
    if (active && !this.humOsc55) {
      this.initLaserHumNodes(this.ctx, this.masterGain);
    }
    this.applyLaserHumGain(active ? this.humIntensity : 0);
  }

  /**
   * C-major ascending crystal chime via FM resonance synthesis.
   * 1=C4 (261.6Hz), 2=G4 (392.0Hz), 3=E5 (659.3Hz), 4=C5+E5+G5 triad.
   */
  public playHarmonicResonance(step: 1 | 2 | 3 | 4): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const notes: Record<1 | 2 | 3 | 4, number[]> = {
      1: [261.63],
      2: [392.0],
      3: [659.25],
      4: [523.25, 659.25, 783.99],
    };

    const freqs = notes[step];
    const perNoteGain = step === 4 ? 0.085 : 0.13;

    freqs.forEach((freq, idx) => {
      const startTime = now + idx * 0.035;
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const env = ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, startTime);

      // FM glass-crystal overtone (2.0x harmonic)
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2.0, startTime);
      modGain.gain.setValueAtTime(freq * 0.65, startTime);
      modGain.gain.exponentialRampToValueAtTime(1.0, startTime + 0.45);

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(perNoteGain, startTime + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.85);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(env);
      env.connect(this.masterGain!);

      carrier.start(startTime);
      mod.start(startTime);
      carrier.stop(startTime + 0.9);
      mod.stop(startTime + 0.9);
    });
  }

  /**
   * Dual-tone 880Hz -> 660Hz industrial alarm + metallic blast shutter slam.
   */
  public playOverloadAlarm(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // Dual-tone industrial warning beep (880Hz -> 660Hz)
    const beep = ctx.createOscillator();
    const beepFilter = ctx.createBiquadFilter();
    const beepGain = ctx.createGain();

    beep.type = 'square';
    beep.frequency.setValueAtTime(880, now);
    beep.frequency.setValueAtTime(660, now + 0.14);
    beep.frequency.setValueAtTime(880, now + 0.30);
    beep.frequency.setValueAtTime(660, now + 0.42);

    beepFilter.type = 'lowpass';
    beepFilter.frequency.setValueAtTime(2200, now);

    beepGain.gain.setValueAtTime(0.0001, now);
    beepGain.gain.linearRampToValueAtTime(0.095, now + 0.01);
    beepGain.gain.setValueAtTime(0.095, now + 0.25);
    beepGain.gain.linearRampToValueAtTime(0.0001, now + 0.28);
    beepGain.gain.linearRampToValueAtTime(0.085, now + 0.305);
    beepGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

    beep.connect(beepFilter);
    beepFilter.connect(beepGain);
    beepGain.connect(this.masterGain);
    beep.start(now);
    beep.stop(now + 0.58);

    // Metallic blast shutter heavy slam at t + 0.06s
    const slamTime = now + 0.06;
    const slamOsc = ctx.createOscillator();
    const slamGain = ctx.createGain();
    slamOsc.type = 'triangle';
    slamOsc.frequency.setValueAtTime(140, slamTime);
    slamOsc.frequency.exponentialRampToValueAtTime(38, slamTime + 0.22);

    slamGain.gain.setValueAtTime(0.28, slamTime);
    slamGain.gain.exponentialRampToValueAtTime(0.0001, slamTime + 0.28);

    slamOsc.connect(slamGain);
    slamGain.connect(this.masterGain);
    slamOsc.start(slamTime);
    slamOsc.stop(slamTime + 0.3);

    // Metallic clang noise burst
    const clang = this.createNoiseSource(ctx);
    const clangFilter = ctx.createBiquadFilter();
    const clangGain = ctx.createGain();
    clangFilter.type = 'bandpass';
    clangFilter.frequency.setValueAtTime(920, slamTime);
    clangFilter.Q.setValueAtTime(2.4, slamTime);

    clangGain.gain.setValueAtTime(0.22, slamTime);
    clangGain.gain.exponentialRampToValueAtTime(0.0001, slamTime + 0.24);

    clang.connect(clangFilter);
    clangFilter.connect(clangGain);
    clangGain.connect(this.masterGain);
    clang.start(slamTime);
    clang.stop(slamTime + 0.26);
  }

  /**
   * Mechanical aperture blades + high-frequency radar scan sweep for AR eyepiece.
   */
  public playArToggle(enabled: boolean): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // Mechanical iris blade friction
    const noise = this.createNoiseSource(ctx);
    const nFilter = ctx.createBiquadFilter();
    const nGain = ctx.createGain();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(enabled ? 2400 : 3200, now);
    nFilter.frequency.exponentialRampToValueAtTime(enabled ? 4200 : 1800, now + 0.14);
    nFilter.Q.setValueAtTime(3.5, now);

    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.09, now + 0.015);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.18);

    // Radar scan sine sweep
    const scan = ctx.createOscillator();
    const sGain = ctx.createGain();
    scan.type = 'sine';
    scan.frequency.setValueAtTime(enabled ? 680 : 1420, now + 0.03);
    scan.frequency.exponentialRampToValueAtTime(enabled ? 1760 : 540, now + 0.26);

    sGain.gain.setValueAtTime(0.0001, now + 0.03);
    sGain.gain.linearRampToValueAtTime(0.08, now + 0.06);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    scan.connect(sGain);
    sGain.connect(this.masterGain);
    scan.start(now + 0.03);
    scan.stop(now + 0.30);
  }

  /**
   * Energy buildup sweep + 4 staggered electromagnetic bolt clunks + low hydraulic rumble + sci-fi resolution chord.
   */
  public playAirlockClear(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // 1. Energy buildup sweep (0.0s -> 0.55s)
    const sweep = ctx.createOscillator();
    const sweepGain = ctx.createGain();
    sweep.type = 'sawtooth';
    const sweepFilter = ctx.createBiquadFilter();
    sweepFilter.type = 'lowpass';
    sweepFilter.frequency.setValueAtTime(400, now);
    sweepFilter.frequency.exponentialRampToValueAtTime(2800, now + 0.52);

    sweep.frequency.setValueAtTime(160, now);
    sweep.frequency.exponentialRampToValueAtTime(640, now + 0.52);

    sweepGain.gain.setValueAtTime(0.0001, now);
    sweepGain.gain.linearRampToValueAtTime(0.11, now + 0.45);
    sweepGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.60);

    sweep.connect(sweepFilter);
    sweepFilter.connect(sweepGain);
    sweepGain.connect(this.masterGain);
    sweep.start(now);
    sweep.stop(now + 0.62);

    // 2. Four staggered heavy electromagnetic bolt clunks
    const boltOffsets = [0.48, 0.68, 0.88, 1.08];
    boltOffsets.forEach((offset, index) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 130 + index * 14;
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);

      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.18);

      const snap = this.createNoiseSource(ctx);
      const snapFilter = ctx.createBiquadFilter();
      const snapGain = ctx.createGain();
      snapFilter.type = 'bandpass';
      snapFilter.frequency.setValueAtTime(1600 + index * 180, t);
      snapFilter.Q.setValueAtTime(3.0, t);

      snapGain.gain.setValueAtTime(0.16, t);
      snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);

      snap.connect(snapFilter);
      snapFilter.connect(snapGain);
      snapGain.connect(this.masterGain!);
      snap.start(t);
      snap.stop(t + 0.10);
    });

    // 3. Low hydraulic rumble (1.15s -> 2.35s)
    const rumbleStart = now + 1.15;
    const rumble = this.createNoiseSource(ctx);
    const rumbleFilter = ctx.createBiquadFilter();
    const rumbleGain = ctx.createGain();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(140, rumbleStart);
    rumbleFilter.frequency.linearRampToValueAtTime(90, rumbleStart + 1.1);

    rumbleGain.gain.setValueAtTime(0.0001, rumbleStart);
    rumbleGain.gain.linearRampToValueAtTime(0.20, rumbleStart + 0.18);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, rumbleStart + 1.25);

    rumble.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.masterGain);
    rumble.start(rumbleStart);
    rumble.stop(rumbleStart + 1.3);

    // 4. Grand sci-fi resolution chord (C3, G3, C4, E4, G4, B4)
    const chordStart = now + 1.22;
    const chordFreqs = [130.81, 196.0, 261.63, 329.63, 392.0, 493.88];
    chordFreqs.forEach((freq) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, chordStart);

      env.gain.setValueAtTime(0.0001, chordStart);
      env.gain.linearRampToValueAtTime(0.055, chordStart + 0.18);
      env.gain.exponentialRampToValueAtTime(0.0001, chordStart + 2.1);

      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(chordStart);
      osc.stop(chordStart + 2.15);
    });
  }

  /**
   * Encrypted data decode ticks + sapphire latch pop for BlackBox Data Core unlock.
   */
  public playBlackBoxUnlock(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // Rapid encrypted data decode ticks
    const tickFreqs = [1240, 1560, 1380, 1760, 2090, 2340];
    tickFreqs.forEach((freq, i) => {
      const t = now + i * 0.052;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.055, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.04);
    });

    // Sapphire latch pop + resonant chime at t + 0.34s
    const popTime = now + 0.34;
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(520, popTime);
    popOsc.frequency.exponentialRampToValueAtTime(1680, popTime + 0.06);

    popGain.gain.setValueAtTime(0.14, popTime);
    popGain.gain.exponentialRampToValueAtTime(0.0001, popTime + 0.12);

    popOsc.connect(popGain);
    popGain.connect(this.masterGain);
    popOsc.start(popTime);
    popOsc.stop(popTime + 0.14);

    // Blue-spectrum harmonic tail (D5 + A5)
    [587.33, 880.0].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, popTime + 0.04);

      gain.gain.setValueAtTime(0.0001, popTime + 0.04);
      gain.gain.linearRampToValueAtTime(0.08, popTime + 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, popTime + 0.95);

      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(popTime + 0.04);
      osc.stop(popTime + 1.0);
    });
  }

  /**
   * Q6B optical socket electromagnetic bayonet mount / unmount latch sound.
   */
  public playSocketLatch(mounted: boolean): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const clunk = ctx.createOscillator();
    const cGain = ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(mounted ? 210 : 140, now);
    clunk.frequency.exponentialRampToValueAtTime(mounted ? 88 : 220, now + 0.09);

    cGain.gain.setValueAtTime(0.18, now);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    clunk.connect(cGain);
    cGain.connect(this.masterGain);
    clunk.start(now);
    clunk.stop(now + 0.12);

    const pin = ctx.createOscillator();
    const pGain = ctx.createGain();
    pin.type = 'sine';
    pin.frequency.setValueAtTime(mounted ? 1680 : 1120, now + 0.045);
    pin.frequency.exponentialRampToValueAtTime(mounted ? 2240 : 760, now + 0.11);
    pGain.gain.setValueAtTime(0.0001, now + 0.045);
    pGain.gain.linearRampToValueAtTime(0.09, now + 0.055);
    pGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    pin.connect(pGain);
    pGain.connect(this.masterGain);
    pin.start(now + 0.045);
    pin.stop(now + 0.14);
  }

  /**
   * OPT-06 hydraulic tank valve turn + high-refractive shielding liquid fill/drain surge.
   */
  public playFluidValve(filling: boolean): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const valve = ctx.createOscillator();
    const vGain = ctx.createGain();
    valve.type = 'sawtooth';
    valve.frequency.setValueAtTime(175, now);
    valve.frequency.exponentialRampToValueAtTime(78, now + 0.12);
    vGain.gain.setValueAtTime(0.12, now);
    vGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    valve.connect(vGain);
    vGain.connect(this.masterGain);
    valve.start(now);
    valve.stop(now + 0.14);

    const flow = this.createNoiseSource(ctx);
    const fFilter = ctx.createBiquadFilter();
    const fGain = ctx.createGain();
    fFilter.type = 'bandpass';
    fFilter.frequency.setValueAtTime(filling ? 380 : 920, now + 0.05);
    fFilter.frequency.exponentialRampToValueAtTime(filling ? 960 : 320, now + 0.52);
    fFilter.Q.setValueAtTime(2.8, now + 0.05);

    fGain.gain.setValueAtTime(0.0001, now + 0.05);
    fGain.gain.linearRampToValueAtTime(0.14, now + 0.14);
    fGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

    flow.connect(fFilter);
    fFilter.connect(fGain);
    fGain.connect(this.masterGain);
    flow.start(now + 0.05);
    flow.stop(now + 0.58);
  }

  /**
   * OPT-08 Q7B high-energy pulse breaker pull + fusion ignition boom or misfire arc sputter.
   */
  public playPulseIgnition(success: boolean): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    const slam = ctx.createOscillator();
    const sGain = ctx.createGain();
    slam.type = 'triangle';
    slam.frequency.setValueAtTime(165, now);
    slam.frequency.exponentialRampToValueAtTime(44, now + 0.16);
    sGain.gain.setValueAtTime(0.26, now);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    slam.connect(sGain);
    sGain.connect(this.masterGain);
    slam.start(now);
    slam.stop(now + 0.2);

    const cap = ctx.createOscillator();
    const capGain = ctx.createGain();
    cap.type = 'sawtooth';
    cap.frequency.setValueAtTime(240, now);
    cap.frequency.exponentialRampToValueAtTime(success ? 1560 : 780, now + 0.2);
    capGain.gain.setValueAtTime(0.0001, now);
    capGain.gain.linearRampToValueAtTime(0.09, now + 0.16);
    capGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    cap.connect(capGain);
    capGain.connect(this.masterGain);
    cap.start(now);
    cap.stop(now + 0.25);

    if (success) {
      const boomStart = now + 0.18;
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(108, boomStart);
      sub.frequency.exponentialRampToValueAtTime(34, boomStart + 1.05);
      subGain.gain.setValueAtTime(0.3, boomStart);
      subGain.gain.exponentialRampToValueAtTime(0.0001, boomStart + 1.15);
      sub.connect(subGain);
      subGain.connect(this.masterGain);
      sub.start(boomStart);
      sub.stop(boomStart + 1.2);

      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const t = boomStart + i * 0.03;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.075, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(t);
        osc.stop(t + 1.35);
      });
    } else {
      [0.16, 0.24, 0.33].forEach((offset) => {
        const t = now + offset;
        const spark = this.createNoiseSource(ctx);
        const hp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(2800, t);
        hp.Q.setValueAtTime(4.5, t);
        g.gain.setValueAtTime(0.18, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
        spark.connect(hp);
        hp.connect(g);
        g.connect(this.masterGain!);
        spark.start(t);
        spark.stop(t + 0.07);
      });

      const buzz = ctx.createOscillator();
      const bGain = ctx.createGain();
      buzz.type = 'square';
      buzz.frequency.setValueAtTime(340, now + 0.2);
      buzz.frequency.exponentialRampToValueAtTime(145, now + 0.55);
      bGain.gain.setValueAtTime(0.08, now + 0.2);
      bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
      buzz.connect(bGain);
      bGain.connect(this.masterGain);
      buzz.start(now + 0.2);
      buzz.stop(now + 0.6);
    }
  }

  /**
   * Cutscene Shot-01 CME plasma flare impact & shield overload electric arc burst.
   */
  public playCutsceneImpactArc(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    const sGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(68, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 1.1);
    sGain.gain.setValueAtTime(0.22, now);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    sub.connect(sGain);
    sGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.25);

    [0.04, 0.16, 0.31].forEach((off) => {
      const t = now + off;
      const arc = this.createNoiseSource(ctx);
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 + off * 1800, t);
      bp.Q.setValueAtTime(3.6, t);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      arc.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain!);
      arc.start(t);
      arc.stop(t + 0.1);
    });
  }

  /**
   * Cutscene Shot-02 cloud dive wind shear + Interstellar-inspired warm organ fifth pad.
   */
  public playCutsceneCloudDive(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const wind = this.createNoiseSource(ctx);
    const wf = ctx.createBiquadFilter();
    const wg = ctx.createGain();
    wf.type = 'bandpass';
    wf.frequency.setValueAtTime(620, now);
    wf.frequency.exponentialRampToValueAtTime(240, now + 2.4);
    wf.Q.setValueAtTime(1.8, now);
    wg.gain.setValueAtTime(0.0001, now);
    wg.gain.linearRampToValueAtTime(0.14, now + 0.45);
    wg.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
    wind.connect(wf);
    wf.connect(wg);
    wg.connect(this.masterGain);
    wind.start(now);
    wind.stop(now + 2.65);

    [65.41, 98.0, 130.81, 196.0].forEach((freq) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + 0.35);
      g.gain.setValueAtTime(0.0001, now + 0.35);
      g.gain.linearRampToValueAtTime(0.032, now + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 4.4);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + 0.35);
      osc.stop(now + 4.5);
    });
  }

  /**
   * Transition 1 Shot-01 eight-beam harmonic convergence + golden zenith relay eruption.
   */
  public playCutsceneTowerConvergence(): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const chord = [130.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
    chord.forEach((freq, idx) => {
      const t = now + idx * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 2.85);
    });

    const boomT = now + 1.4;
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(112, boomT);
    sub.frequency.exponentialRampToValueAtTime(34, boomT + 1.6);
    sg.gain.setValueAtTime(0.28, boomT);
    sg.gain.exponentialRampToValueAtTime(0.0001, boomT + 1.7);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(boomT);
    sub.stop(boomT + 1.75);
  }

  /**
   * Transition 1 Shot-02/03 infrasound canyon storm -> abrupt anechoic airlock silence.
   */
  public playCutsceneStormToSilence(phase: 'storm_start' | 'airlock_seal'): void {
    const ctx = this.getPlayableContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    if (phase === 'storm_start') {
      this.stopCutsceneAmbience(60);
      const storm = this.createNoiseSource(ctx);
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.16, now + 1.1);
      storm.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      storm.start(now);
      this.stormNoiseNode = storm;
      this.stormGainNode = g;
    } else {
      // Heavy pneumatic airlock seal slam + immediate acoustic vacuum silence
      const slam = ctx.createOscillator();
      const sg = ctx.createGain();
      slam.type = 'triangle';
      slam.frequency.setValueAtTime(145, now);
      slam.frequency.exponentialRampToValueAtTime(38, now + 0.18);
      sg.gain.setValueAtTime(0.26, now);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      slam.connect(sg);
      sg.connect(this.masterGain);
      slam.start(now);
      slam.stop(now + 0.24);

      this.stopCutsceneAmbience(160);
    }
  }

  public stopCutsceneAmbience(fadeMs = 120): void {
    const node = this.stormNoiseNode;
    const gain = this.stormGainNode;
    this.stormNoiseNode = null;
    this.stormGainNode = null;
    if (!node || !gain || !this.ctx) return;

    const now = this.ctx.currentTime;
    const fadeSec = Math.max(0.02, fadeMs / 1000);
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      node.stop(now + fadeSec + 0.02);
    } catch {
      // Ignore already stopped source
    }
  }

  public dispose(): void {
    this.detachGestureUnlock();
    this.stopVoice(10);
    this.stopCutsceneAmbience(10);
    this.subtitleListeners.clear();

    try {
      this.humOsc55?.stop();
      this.humOsc110?.stop();
      this.humLfo?.stop();
      this.humLfoGain?.disconnect();
      this.humFilter?.disconnect();
      this.humGain?.disconnect();
    } catch {
      // Ignore
    }
    this.humOsc55 = null;
    this.humOsc110 = null;
    this.humLfo = null;
    this.humLfoGain = null;
    this.humFilter = null;
    this.humGain = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private getPlayableContext(): AudioContext | null {
    if (this.muted) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  private createNoiseSource(ctx: AudioContext): AudioBufferSourceNode {
    if (!this.noiseBuffer) {
      const sampleRate = ctx.sampleRate;
      const length = sampleRate; // 1 second white noise buffer
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    return source;
  }

  private initLaserHumNodes(ctx: AudioContext, destination: AudioNode): void {
    const osc55 = ctx.createOscillator();
    const osc110 = ctx.createOscillator();
    const subGain110 = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();

    osc55.type = 'sine';
    osc55.frequency.setValueAtTime(55, ctx.currentTime);

    osc110.type = 'sine';
    osc110.frequency.setValueAtTime(110, ctx.currentTime);
    subGain110.gain.setValueAtTime(0.45, ctx.currentTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, ctx.currentTime);

    gain.gain.setValueAtTime(0.0001, ctx.currentTime);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.65, ctx.currentTime);
    lfoGain.gain.setValueAtTime(18, ctx.currentTime);

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    osc55.connect(filter);
    osc110.connect(subGain110);
    subGain110.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    osc55.start();
    osc110.start();
    lfo.start();

    this.humOsc55 = osc55;
    this.humOsc110 = osc110;
    this.humLfo = lfo;
    this.humLfoGain = lfoGain;
    this.humFilter = filter;
    this.humGain = gain;
  }

  private applyLaserHumGain(intensity: number): void {
    if (!this.ctx || !this.humGain) return;
    const target = Math.max(0, Math.min(1, intensity)) * 0.045;
    const now = this.ctx.currentTime;
    this.humGain.gain.cancelScheduledValues(now);
    this.humGain.gain.setTargetAtTime(target, now, 0.08);
  }

  private async loadVoiceBuffer(ctx: AudioContext, clip: VoiceClipMeta): Promise<AudioBuffer | null> {
    const cached = this.decodedBuffers.get(clip.audio_id);
    if (cached) return cached;

    try {
      const url = `${this.voiceBaseUrl}/${clip.file.replace(/^\/+/, '')}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const arrayBuf = await res.arrayBuffer();
      this.onVoiceBytesLoaded?.(clip.audio_id, clip.size_bytes ?? arrayBuf.byteLength);
      const decoded = await ctx.decodeAudioData(arrayBuf);
      this.decodedBuffers.set(clip.audio_id, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  private emitSubtitle(event: VoiceSubtitleEvent): void {
    for (const listener of this.subtitleListeners) {
      listener(event);
    }
  }
}
