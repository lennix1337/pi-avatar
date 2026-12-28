/** Junta o microfone em pedaços de 40 ms, s16le mono. */
class Microfone extends AudioWorkletProcessor {
  constructor() { super(); this.bloco = new Int16Array(Math.round(sampleRate * 0.04)); this.n = 0; }

  process([[canal]]) {
    for (const x of canal ?? []) {
      this.bloco[this.n++] = Math.max(-1, Math.min(1, x)) * 32767;
      if (this.n === this.bloco.length) { this.port.postMessage(this.bloco.slice().buffer); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('microfone', Microfone);
