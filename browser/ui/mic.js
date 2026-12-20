// The microphone's sound for talking out loud to him (pages.js): passed on as it comes, a block at a time.
class Mic extends AudioWorkletProcessor {
  process([input]) { if (input?.[0]?.length) this.port.postMessage(input[0].slice()); return true; }
}
registerProcessor('mic', Mic);
