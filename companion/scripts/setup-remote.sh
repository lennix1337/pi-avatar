#!/usr/bin/env bash
# Prepara o cérebro remoto numa máquina Linux arm64: modelos, programa (Blood) e o serviço `rika`. Pode repetir.
# Uso: scripts/setup-remote.sh [--service]
set -euo pipefail
cd "$(dirname "$0")/.."
cache="${PI_AVATAR_MODELS:-$HOME/.cache/pi-avatar}"
# URL direta: a listagem da API do Hugging Face devolve 429 a esta rede, os arquivos não.
get() { [ -s "$2" ] || { mkdir -p "$(dirname "$2")"; curl -fsSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }; }
hf=https://huggingface.co
get "$hf/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93/smart-turn-v3.2-cpu.onnx" "$cache/smart-turn-v3.2.onnx"
# O som em números, para reconhecer o nome dela (speech_embedding do Google, Apache-2.0, convertido pelo openWakeWord).
for f in melspectrogram embedding_model; do get "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/$f.onnx" "$cache/nome/$f.onnx"; done
get https://raw.githubusercontent.com/snakers4/silero-vad/v6.0/src/silero_vad/data/silero_vad.onnx "$cache/silero_vad.onnx"
for f in config.json vocab.txt nemo128.onnx decoder_joint-model.int8.onnx encoder-model.int8.onnx; do
  get "$hf/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e/$f" "$cache/parakeet/$f"
done
for f in onnx/{tts.json,unicode_indexer.json,duration_predictor.onnx,text_encoder.onnx,vector_estimator.onnx,vocoder.onnx} voice_styles/F{1,2,3,4,5}.json; do
  get "$hf/Supertone/supertonic-3/resolve/724fb5abbf5502583fb520898d45929e62f02c0b/$f" "$HOME/.cache/supertonic3/$f"
done
# A voz natural, na versão exata que foi aprovada, na mesma pasta em que o Hugging Face a guardaria.
voice=1d01f1defb43f71f35869675f0dd00be3a366ed1
for f in config.json frontend-pin.json model.safetensors tokenizer-v5.json assets/{LICENSES.md,READINGS-LICENSES.txt,en_gb.json.gz,en_pos.bin.gz,en_us.json.gz,fr_ipa.json.gz,ru_stress.json.gz,zh_phrases.json.gz} voices/{ATTRIBUTION.md,voices.json} \
  voices/presets/{ar,bn,cs,de,en-au-m,en-gb-f,en-gb-m,en-gb-m2,en-gb-m3,en-intl-f,en-intl-m,en-us-f,en-us-f2,en-us-m,en-us-m2,es-m,es,fa,fr,hi-m,hi,id,it,ja-f,ja,ko-f,ko,nl,pl,pt,ru-f,ru,sv,th,tr,uk,ur,vi,yue,zh}.safetensors; do
  get "$hf/bgub/pokka/resolve/$voice/pokka-q8/$f" "${HF_HOME:-$HOME/.cache/huggingface}/hub/models--bgub--pokka/snapshots/$voice/pokka-q8/$f"
done
# Compila, prova nesta máquina e só então troca o programa.
blood/montar.sh
# O corpo do Minecraft pesa 550 MB: só vem quando há um mundo configurado.
! grep -qs '"game_server": *"[^"]' "$HOME/.config/pi-avatar/companion.json" || npm --prefix jogo ci --silent --no-audit --no-fund
[ "${1:-}" = --service ] || exit 0
# Já foi um serviço do usuário.
if [ -e "$HOME/.config/systemd/user/rika.service" ]; then systemctl --user disable -q --now rika; rm -f "$HOME/.config/systemd/user/"{rika.service,voz.slice}; systemctl --user daemon-reload; fi
sed "s#@HOME@#$HOME#g; s#@USER@#$USER#" scripts/rika.service | sudo tee /etc/systemd/system/rika.service >/dev/null
sudo install -m644 scripts/voz.slice /etc/systemd/system/voz.slice
sudo systemctl daemon-reload
sudo systemctl enable -q rika
sudo systemctl restart rika
