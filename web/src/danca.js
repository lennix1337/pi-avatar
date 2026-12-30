/** Quantas batidas cada dança tem do começo ao recomeço; as mesmas do pet (blood-pet/rika/beat.blood). */
const DANCAS = { dance: 8, dance_bounce: 16, dance_point: 16, dance_sway: 16, dance_wave: 12 };
/** Batidas dançando, segundos de descanso e quanto uma batida vale sem notícia nova. */
const BATIDAS = 64, DESCANSO = 25, VALE = 12;

/** Ela dança no tempo do que toca no PC: o pet ouve e conta, este corpo segue. */
export function criarDanca({ livre, dancar }) {
  const agora = () => performance.now() / 1000;
  let batida, conta = 0, quando = 0, vez = 0, pode = 0;
  /** Alcança a música sem dar salto. */
  const contar = () => {
    const t = agora(), dt = Math.min(0.1, t - quando); quando = t; if (!batida) return conta;
    const falta = ((((t - batida.em) / batida.periodo - conta) % 1) + 1.5) % 1 - 0.5, passo = dt / batida.periodo;
    conta += passo + Math.max(-0.35 * passo, Math.min(0.35 * passo, falta * dt * 3)); return conta;
  };
  return {
    /** Sem música, a conta segue no último tempo até ela sair do passo: parar a conta congelaria o corpo. */
    ouvir({ period, ago }) { if (period > 0) batida = { em: agora() - ago, periodo: period, ate: agora() + VALE }; else if (batida) batida.ate = 0; },
    passar() {
      if (!batida || agora() > batida.ate || agora() < pode || !livre()) return;
      const nome = Object.keys(DANCAS)[vez++ % 5], segundos = BATIDAS * batida.periodo; pode = agora() + segundos + DESCANSO;
      dancar(nome, { segundos, ponto: () => (contar() / DANCAS[nome]) % 1, toca: () => agora() < batida.ate });
    },
  };
}
