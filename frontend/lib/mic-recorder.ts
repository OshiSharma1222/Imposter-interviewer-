'use client';

const TARGET_RATE = 16000;

/**
 * Keeps one microphone stream open for the whole interview.
 * - level(): live RMS volume (0..1) for meters and silence detection
 * - startRecording()/stopRecording(): capture an answer as a 16 kHz mono WAV
 */
export class MicRecorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private timeData: Float32Array<ArrayBuffer> | null = null;
  private chunks: Float32Array[] = [];
  private recording = false;

  get isOpen() {
    return Boolean(this.ctx && this.stream);
  }

  async open() {
    if (this.isOpen) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    await ctx.resume();

    const source = ctx.createMediaStreamSource(this.stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);

    // ScriptProcessor is deprecated but works everywhere without a separate worklet file.
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (e) => {
      if (this.recording) this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);

    this.ctx = ctx;
    this.analyser = analyser;
    this.processor = processor;
    this.timeData = new Float32Array(analyser.fftSize);
  }

  /** Current input volume as RMS, roughly 0 (silence) to 0.3 (loud speech). */
  level(): number {
    if (!this.analyser || !this.timeData) return 0;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) sum += this.timeData[i] * this.timeData[i];
    return Math.sqrt(sum / this.timeData.length);
  }

  startRecording() {
    this.chunks = [];
    this.recording = true;
  }

  /** Stops capture and returns the answer as base64 WAV (leading/trailing silence trimmed). */
  stopRecording(): { base64: string; seconds: number } {
    this.recording = false;
    const chunks = trimSilence(this.chunks);
    this.chunks = [];
    if (!chunks.length || !this.ctx) return { base64: '', seconds: 0 };

    const merged = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const c of chunks) { merged.set(c, offset); offset += c.length; }

    const pcm = downsample(merged, this.ctx.sampleRate, TARGET_RATE);
    return { base64: toBase64(encodeWav(pcm, TARGET_RATE)), seconds: pcm.length / TARGET_RATE };
  }

  discardRecording() {
    this.recording = false;
    this.chunks = [];
  }

  close() {
    this.recording = false;
    this.chunks = [];
    this.processor?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.processor = null;
  }
}

function rms(buf: Float32Array) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

/** Drops silent chunks at the start and end, keeping ~0.3s padding. */
function trimSilence(chunks: Float32Array[]): Float32Array[] {
  if (!chunks.length) return chunks;
  const levels = chunks.map(rms);
  const peak = Math.max(...levels);
  const threshold = Math.max(0.01, peak * 0.12);
  let first = levels.findIndex((l) => l > threshold);
  if (first === -1) return [];
  let last = levels.length - 1;
  while (last > first && levels[last] <= threshold) last--;
  first = Math.max(0, first - 1);
  last = Math.min(chunks.length - 1, last + 2);
  return chunks.slice(first, last + 1);
}

function downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

function encodeWav(samples: Float32Array, rate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(binary);
}
