// 32 ms mono frames at 16 kHz.
class Capture extends AudioWorkletProcessor {
  frame = new Int16Array(512);
  position = 0;
  process(inputs) {
    for (const sample of inputs[0][0] || []) {
      this.frame[this.position++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.position === this.frame.length) {
        this.port.postMessage(this.frame);
        this.position = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
