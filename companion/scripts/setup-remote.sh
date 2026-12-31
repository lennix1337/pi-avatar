#!/usr/bin/env bash
# Prepares the remote brain on a Linux arm64 machine: models, program (Blood) and the `rika` service. Can be repeated.
# Usage: scripts/setup-remote.sh [--service]
set -euo pipefail
cd "$(dirname "$0")/.."
cache="${PI_AVATAR_MODELS:-$HOME/.cache/pi-avatar}"
# Direct URL: the Hugging Face API listing answers 429 to this network, the files do not.
get() { [ -s "$2" ] || { mkdir -p "$(dirname "$2")"; curl -fsSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }; }
hf=https://huggingface.co
get "$hf/pipecat-ai/smart-turn-v3/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93/smart-turn-v3.2-cpu.onnx" "$cache/smart-turn-v3.2.onnx"
# The sound in numbers, to recognise her name (Google's speech_embedding, Apache-2.0, converted by openWakeWord).
for f in melspectrogram embedding_model; do get "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/$f.onnx" "$cache/nome/$f.onnx"; done
get https://raw.githubusercontent.com/snakers4/silero-vad/v6.0/src/silero_vad/data/silero_vad.onnx "$cache/silero_vad.onnx"
for f in config.json vocab.txt nemo128.onnx decoder_joint-model.int8.onnx encoder-model.int8.onnx; do
  get "$hf/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e/$f" "$cache/parakeet/$f"
done
for f in onnx/{tts.json,unicode_indexer.json,duration_predictor.onnx,text_encoder.onnx,vector_estimator.onnx,vocoder.onnx} voice_styles/F{1,2,3,4,5}.json; do
  get "$hf/Supertone/supertonic-3/resolve/724fb5abbf5502583fb520898d45929e62f02c0b/$f" "$HOME/.cache/supertonic3/$f"
done
# The natural voice, in the exact version that was approved, in the same folder where Hugging Face would keep it.
voice=1d01f1defb43f71f35869675f0dd00be3a366ed1
for f in config.json frontend-pin.json model.safetensors tokenizer-v5.json assets/{LICENSES.md,READINGS-LICENSES.txt,en_gb.json.gz,en_pos.bin.gz,en_us.json.gz,fr_ipa.json.gz,ru_stress.json.gz,zh_phrases.json.gz} voices/{ATTRIBUTION.md,voices.json} \
  voices/presets/{ar,bn,cs,de,en-au-m,en-gb-f,en-gb-m,en-gb-m2,en-gb-m3,en-intl-f,en-intl-m,en-us-f,en-us-f2,en-us-m,en-us-m2,es-m,es,fa,fr,hi-m,hi,id,it,ja-f,ja,ko-f,ko,nl,pl,pt,ru-f,ru,sv,th,tr,uk,ur,vi,yue,zh}.safetensors; do
  get "$hf/bgub/pokka/resolve/$voice/pokka-q8/$f" "${HF_HOME:-$HOME/.cache/huggingface}/hub/models--bgub--pokka/snapshots/$voice/pokka-q8/$f"
done
# Compiles, proves it on this machine and only then swaps the program.
blood/montar.sh
# The Minecraft body takes 550 MB: it comes only when a world is configured.
! grep -qs '"game_server": *"[^"]' "$HOME/.config/pi-avatar/companion.json" || npm --prefix jogo ci --silent --no-audit --no-fund
[ "${1:-}" = --service ] || exit 0
# It was once a user service.
if [ -e "$HOME/.config/systemd/user/rika.service" ]; then systemctl --user disable -q --now rika; rm -f "$HOME/.config/systemd/user/"{rika.service,voz.slice}; systemctl --user daemon-reload; fi
sed "s#@HOME@#$HOME#g; s#@USER@#$USER#" scripts/rika.service | sudo tee /etc/systemd/system/rika.service >/dev/null
sudo install -m644 scripts/voz.slice /etc/systemd/system/voz.slice
sudo systemctl daemon-reload
sudo systemctl enable -q rika
sudo systemctl restart rika
