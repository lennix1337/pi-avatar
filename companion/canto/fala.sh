#!/bin/bash
# fala.sh <log> <args de falas2.py>: a voz falada dela, com o python do companion, só leitura
cd ~/scratchpad-canto; L=$1; shift
export TOMADAS=${TOMADAS:-1} HF_HUB_OFFLINE=1 PYTHONDONTWRITEBYTECODE=1 RAYON_NUM_THREADS=2 OMP_NUM_THREADS=2 PYTHONUNBUFFERED=1; unset HF_HOME
nohup nice -n 19 timeout 1200 ~/projetos/pi-avatar/companion/.venv/bin/python falas2.py "$@" > $L 2>&1 </dev/null &
