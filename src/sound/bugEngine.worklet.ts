// Runs the Baja Bug voice (bugDsp.ts) on the audio thread. Same messages as
// engine.worklet.ts, plus 'dispose', which lets the node be freed.

import { BugVoice } from './bugDsp';
import type { EngineMessage } from './engine.worklet';
import type { EngineProfile } from './profiles';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

export type BugMessage = EngineMessage | { type: 'dispose' };

class BugProcessor extends AudioWorkletProcessor {
  private voice: BugVoice;
  private dead = false;

  constructor(options: { processorOptions: { profile: EngineProfile } }) {
    super(options);
    this.voice = new BugVoice(sampleRate, options.processorOptions.profile);
    this.port.onmessage = (e: MessageEvent<BugMessage>) => {
      if (e.data.type === 'dispose') {
        this.dead = true;
        this.port.postMessage({ disposed: true });
      } else if (e.data.type === 'state') this.voice.setState(e.data.state);
      else this.voice.event(e.data);
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (this.dead) return false;
    const [exhaust, close] = outputs[0];
    if (close) {
      this.voice.process(exhaust, close);
      const bang = this.voice.takeBang();
      if (bang) this.port.postMessage({ bang });
    }
    return true;
  }
}

registerProcessor('bug-engine', BugProcessor);
