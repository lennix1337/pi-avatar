#!/bin/bash
# para tudo o que é deste teste
for p in $(pgrep -u ubuntu -x "python|bash|timeout|python3" ); do [ "$p" != $$ ] && [ "$(readlink /proc/$p/cwd)" = /home/ubuntu/scratchpad-canto ] && kill $p; done
