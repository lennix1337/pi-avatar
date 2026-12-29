const BOCA = 5, base64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));

/** A voz dela, tocada em ordem, com a boca pelo relógio do áudio. */
export class Voz {
  #fila = []; #fim = 0; #contexto;

  /** Só um toque dele libera som no navegador. */
  async ligar() {
    this.#contexto ??= new AudioContext();
    await this.#contexto.resume();
    this.calar(); // o relógio passa a ser o do áudio
    return this.#contexto.state === 'running';
  }
  async desligar() { this.calar(); await this.#contexto?.suspend(); }
  get ligada() { return this.#contexto?.state === 'running'; }

  /** O instante que ele ouve: fone sem fio atrasa o som, e a boca espera junto. */
  #ouvido() { return this.ligada ? this.#contexto.currentTime - (this.#contexto.outputLatency || this.#contexto.baseLatency || 0) : performance.now() / 1000; }
  #agora() { return this.ligada ? this.#contexto.currentTime : performance.now() / 1000; }

  /** Devolve em quantos segundos ele começa a ouvir este trecho. */
  tocar({ pcm, rate, fps, mouth, seconds }) {
    const agora = this.#agora(), inicio = Math.max(agora + 0.02, this.#fim), trecho = { inicio, fim: inicio + seconds, fps, mouth };
    if (pcm && this.ligada) {
      const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0)), amostras = new Int16Array(bytes.buffer), som = this.#contexto.createBuffer(1, amostras.length, rate), canal = som.getChannelData(0);
      for (let i = 0; i < amostras.length; i += 1) canal[i] = amostras[i] / 32768;
      trecho.fonte = Object.assign(this.#contexto.createBufferSource(), { buffer: som });
      trecho.fonte.connect(this.#contexto.destination); trecho.fonte.start(inicio);
    }
    this.#fila.push(trecho); this.#fim = trecho.fim; return inicio - this.#ouvido();
  }

  calar() { for (const { fonte } of this.#fila) fonte?.stop(); this.#fila = []; this.#fim = 0; }

  boca() {
    const agora = this.#ouvido();
    while (this.#fila[0]?.fim < agora) this.#fila.shift();
    const [t] = this.#fila;
    return (t && agora >= t.inicio && t.mouth[Math.floor((agora - t.inicio) * t.fps)]) || new Array(BOCA).fill(0);
  }
}

/** O microfone dele, enquanto estiver ligado. O navegador tira o eco da voz dela. */
export class Microfone {
  #fluxo; #contexto;
  get ligado() { return Boolean(this.#fluxo); }

  /** `nivel` recebe de 0 a 1 a força do que ele fala e quantos segundos ela durou. */
  async ligar(modulo, enviar, nivel) {
    this.#fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.#contexto = new AudioContext();
    await this.#contexto.audioWorklet.addModule(modulo);
    const no = new AudioWorkletNode(this.#contexto, 'microfone', { numberOfOutputs: 0 }), rate = this.#contexto.sampleRate;
    no.port.onmessage = ({ data }) => { enviar({ t: 'mic', rate, pcm: base64(data) }); const amostras = new Int16Array(data); nivel(Math.min(1, Math.sqrt(amostras.reduce((s, a) => s + a * a, 0) / amostras.length) / 4000), amostras.length / rate); };
    this.#contexto.createMediaStreamSource(this.#fluxo).connect(no);
  }

  desligar() {
    for (const faixa of this.#fluxo?.getTracks() ?? []) faixa.stop();
    this.#contexto?.close(); this.#fluxo = this.#contexto = undefined;
  }
}

/** Uma foto da tela que ele escolher, em JPEG base64. */
export async function verTela() {
  const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: true });
  try {
    const video = Object.assign(document.createElement('video'), { srcObject: fluxo, muted: true });
    await video.play();
    const escala = Math.min(1, 1568 / Math.max(video.videoWidth, video.videoHeight)), tela = Object.assign(document.createElement('canvas'), { width: video.videoWidth * escala, height: video.videoHeight * escala });
    tela.getContext('2d').drawImage(video, 0, 0, tela.width, tela.height);
    return tela.toDataURL('image/jpeg', 0.8).split(',')[1];
  } finally { for (const faixa of fluxo.getTracks()) faixa.stop(); }
}
