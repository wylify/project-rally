// Runs the engine DSP on the audio thread.

import { EngineDsp } from './engineDsp';
import type { EngineEvent, EngineState } from './engineDsp';
import type { EngineProfile } from './profiles';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: unknown): void;

export type EngineMessage = { type: 'state'; state: EngineState } | EngineEvent;
/** Sent back to the game when something goes off in the exhaust. */
export type BangMessage = { bang: number };

class EngineProcessor extends AudioWorkletProcessor {
  private dsp: EngineDsp;

  constructor(options: { processorOptions: { profile: EngineProfile } }) {
    super(options);
    this.dsp = new EngineDsp(sampleRate, options.processorOptions.profile);
    this.port.onmessage = (e: MessageEvent<EngineMessage>) => {
      if (e.data.type === 'state') this.dsp.setState(e.data.state);
      else this.dsp.event(e.data);
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [exhaust, close] = outputs[0];
    if (close) {
      this.dsp.process(exhaust, close);
      const bang = this.dsp.takeBang();
      if (bang) this.port.postMessage({ bang });
    }
    return true;
  }
}

registerProcessor('rally-engine', EngineProcessor);
