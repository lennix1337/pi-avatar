#!/bin/bash
# run.sh <log> <cmd...>: em segundo plano, prioridade baixa
. ~/scratchpad-canto/env.sh
L=$1; shift
nohup nice -n 19 ionice -c3 timeout 1700 "$@" > $L 2>&1 </dev/null &
