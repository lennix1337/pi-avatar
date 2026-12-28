"""Frases de abertura com a voz já gravada: soam na hora, enquanto a voz da frase seguinte é feita."""

OPENERS = {
    "Oi, {user}!": "happy", "Tô aqui!": "happy", "Tô ouvindo!": "happy", "Fala!": "happy", "Oi! Diz aí.": "happy",
    "Deixa eu ver!": "happy", "Eita, deixa eu ver!": "surprised", "Peraí, tô olhando!": "happy", "Já vou!": "happy", "Já tô indo atrás disso!": "excited",
    "Pode deixar comigo!": "happy", "Bora!": "excited", "Fechado!": "happy", "Combinado!": "happy", "Mandei!": "happy", "Prontinho!": "happy", "Feito!": "happy",
    "Abri pra você!": "happy", "Olha só...": "teasing", "Então, olha...": "neutral", "Hmm, boa pergunta...": "confused", "Deixa eu pensar...": "relaxed",
    "Ebaa!": "excited", "Boa!": "excited", "Que orgulho!": "happy", "Sério?!": "surprised", "Eita!": "surprised", "Ué?": "confused", "Aff...": "bored",
    "Poxa...": "sad", "Ai, que droga...": "sad", "Hehe, eu sabia!": "smug", "Ah, para...": "embarrassed", "Ei!": "angry", "Hmm, discordo.": "smug",
    "Sim!": "happy", "Não, não.": "neutral", "Mais ou menos...": "confused", "Ainda não.": "neutral", "Acho que sim!": "happy", "Não entendi direito...": "confused",
    "De nada!": "happy", "Tamo junto!": "happy", "Boa noite, {user}!": "relaxed", "Bom dia, {user}!": "happy", "Boa tarde, {user}!": "happy", "Até mais!": "happy",
}


def openers(user: str) -> dict[str, str]:
    return {text.replace("{user}", user): mood for text, mood in OPENERS.items() if user or "{user}" not in text}
