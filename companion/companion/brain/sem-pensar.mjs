// O Sonnet 5.5 recusa "disabled", e o Pi troca `--thinking off` por pensar pouco: às vezes eram segundos calada antes da primeira palavra.
// Nele, responder sem pensar antes se chama "between_tools", e o campo não aceita mais nada junto.
// Sem pensar, o esforço não pode mudar no meio da conversa, e o Pi muda ao voltar do modelo reserva: as marcas de esforço saem.
export default (pi) => pi.on("before_provider_request", ({ payload }) =>
  payload.model === "claude-sonnet-5-5" && payload.thinking
    ? { ...payload, thinking: { type: "between_tools" }, messages: payload.messages.filter((m) => m.role !== "system" || !m.output_config) }
    : undefined);
