import { VRMUtils } from '@pixiv/three-vrm';
import { VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';

/** Default time to wait for automatic WebGL context restoration before showing the manual retry card. */
export const CONTEXTO_TIMEOUT_MS = 5000;

/** Collects unique textures from material uniforms and standard texture slots. */
export function coletarTexturas(malhas) {
  const fotos = new Set();
  for (const m of malhas) {
    m.traverse((o) => {
      for (const f of [o.material ?? []].flat()) {
        if (!f) continue;
        for (const u of Object.values(f.uniforms ?? {})) if (u?.value?.isTexture) fotos.add(u.value);
        for (const value of Object.values(f)) if (value?.isTexture) fotos.add(value);
      }
    });
  }
  return fotos;
}

/** Stages a candidate VRM, outfit, and idle animation before committing or rolling back cleanly. */
export function criarTrocaModelo({
  carregar,
  cena,
  arrumar,
  solido,
  cabelo,
  roupas,
  movimentos,
  descartar = (scene) => VRMUtils.deepDispose(scene),
  preparar = (nova) => {
    VRMUtils.rotateVRM0(nova);
    VRMUtils.combineSkeletons(nova.scene);
    nova.scene.add(Object.assign(new VRMLookAtQuaternionProxy(nova.lookAt), { name: 'olhar' }));
  },
  obterAtual,
  aplicar,
  estaDestruido = () => false,
}) {
  let trocaId = 0;
  let fila = Promise.resolve();

  return function vestir(endereco) {
    const meuId = ++trocaId;
    const executar = async () => {
      if (estaDestruido() || meuId !== trocaId) return false;
      const nova = await carregar(endereco);
      if (estaDestruido() || meuId !== trocaId) {
        descartar(nova.scene);
        return false;
      }
      let desfazerRoupa;
      let desfazerMovimentos;
      try {
        preparar(nova);
        arrumar(nova.scene);
        const nome = decodeURIComponent(new URL(endereco, 'http://local/').pathname.split('/').pop().replace(/\.vrm$/, ''));
        desfazerRoupa = await roupas.dona(nova, nome);
        if (estaDestruido() || meuId !== trocaId) {
          desfazerRoupa?.();
          descartar(nova.scene);
          return false;
        }
        desfazerMovimentos = await movimentos.vestir(nova);
        if (estaDestruido() || meuId !== trocaId) {
          desfazerMovimentos?.();
          desfazerRoupa?.();
          descartar(nova.scene);
          return false;
        }
        const antes = obterAtual();
        solido.vestir(nova);
        cabelo.vestir(nova);
        if (antes) {
          cena.remove(antes.scene);
          descartar(antes.scene);
        }
        cena.add(nova.scene);
        nova.update(0);
        aplicar(nova);
        return true;
      } catch (erro) {
        desfazerMovimentos?.();
        desfazerRoupa?.();
        descartar(nova.scene);
        throw erro;
      }
    };
    const promessa = fila.then(executar, executar);
    fila = promessa.catch(() => {});
    return promessa;
  };
}

/** Wires WebGL context loss and restoration handlers on the avatar canvas. */
export function ligarContextoWebGL(tela, { pausar, retomar, medir, restaurarRecursos, aoContexto = () => {}, estaDestruido = () => false }) {
  let contextoPerdido = false;
  let restauracaoId = 0;
  const aoPerder = (event) => {
    event.preventDefault();
    if (estaDestruido() || contextoPerdido) return;
    contextoPerdido = true;
    restauracaoId += 1;
    pausar();
    aoContexto('lost');
  };
  const aoRestaurar = async () => {
    if (estaDestruido()) return;
    const id = ++restauracaoId;
    contextoPerdido = false;
    aoContexto('restoring');
    try {
      medir();
      await restaurarRecursos();
      if (estaDestruido() || contextoPerdido || id !== restauracaoId) return;
      retomar();
      aoContexto('restored');
    } catch (erro) {
      if (estaDestruido() || id !== restauracaoId) return;
      contextoPerdido = true;
      pausar();
      aoContexto('failed', erro);
    }
  };
  tela.addEventListener('webglcontextlost', aoPerder);
  tela.addEventListener('webglcontextrestored', aoRestaurar);
  return {
    perdido: () => contextoPerdido,
    desligar() {
      tela.removeEventListener('webglcontextlost', aoPerder);
      tela.removeEventListener('webglcontextrestored', aoRestaurar);
    },
  };
}

/**
 * Serializes live `look` switches and only commits character state and `localStorage`
 * after the target `.vrm` finishes loading and swapping cleanly.
 */
export function criarControladorLook({
  obterAtual,
  definirAtual,
  obterCorpo,
  modelo,
  salvar,
  morar,
  avisar = (nome, erro) => console.warn(`${nome}:`, erro),
}) {
  let desejado;
  let vestindo = false;

  async function processar() {
    const corpo = obterCorpo();
    if (!corpo || vestindo) return false;
    vestindo = true;
    let trocouAlgum = false;
    try {
      while (desejado !== undefined) {
        const alvo = desejado;
        desejado = undefined;
        if (!alvo || alvo === obterAtual()) continue;
        const atualCorpo = obterCorpo();
        if (!atualCorpo) break;
        try {
          const trocou = await atualCorpo.vestir(modelo(alvo));
          if (trocou !== false) {
            definirAtual(alvo);
            salvar(alvo);
            morar();
            atualCorpo.surgir();
            trocouAlgum = true;
          }
        } catch (erro) {
          avisar(alvo, erro);
        }
      }
    } finally {
      vestindo = false;
    }
    return trocouAlgum;
  }

  return {
    receber(nome) {
      if (typeof nome !== 'string' || !nome.trim()) return;
      if (nome === obterAtual() && !vestindo) {
        desejado = undefined;
        return;
      }
      desejado = nome;
      if (obterCorpo()) processar();
    },
    pendente: () => desejado,
    vestir: processar,
  };
}

/**
 * Coordinates runtime WebGL context loss, calm recovery status, restoration timeout,
 * and fallback to the manual retry card.
 */
export function criarRecuperacaoCorpo({
  mostrarStatus,
  limparStatus,
  mostrarErro,
  limparErro,
  timeoutMs = CONTEXTO_TIMEOUT_MS,
  agendar = (fn, ms) => setTimeout(fn, ms),
  cancelar = (id) => clearTimeout(id),
}) {
  let timer;
  let perdido = false;

  function limparTimer() {
    if (timer !== undefined) {
      cancelar(timer);
      timer = undefined;
    }
  }

  return {
    aoContexto(evento, erro) {
      if (evento === 'lost') {
        perdido = true;
        limparTimer();
        mostrarStatus('Recuperando o avatar 3D…', 'Aguardando o WebGL voltar.');
        timer = agendar(() => {
          timer = undefined;
          if (!perdido) return;
          limparStatus();
          mostrarErro(new Error('WebGL context restoration timed out'), {
            titulo: 'O avatar 3D parou de responder',
            detalhe: 'O contexto WebGL foi perdido e não voltou sozinho.',
            foco: true,
          });
        }, timeoutMs);
        return;
      }
      if (evento === 'restoring') {
        limparTimer();
        return;
      }
      if (evento === 'restored') {
        perdido = false;
        limparTimer();
        limparStatus();
        limparErro();
        return;
      }
      if (evento === 'failed') {
        perdido = true;
        limparTimer();
        limparStatus();
        mostrarErro(erro ?? new Error('WebGL context restoration failed'), {
          titulo: 'O avatar 3D parou de responder',
          detalhe: 'Não foi possível restaurar o contexto WebGL.',
          foco: true,
        });
      }
    },
    limpar() {
      perdido = false;
      limparTimer();
      limparStatus();
    },
    perdido: () => perdido,
  };
}
