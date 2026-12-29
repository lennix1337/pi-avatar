#!/bin/bash
# avalia.sh <arquivos...>: transcreve, estima naturalidade e mede afinação e semelhança
venv/bin/python ouvir2.py "$@"; venv/bin/python nota.py "$@"; venv/bin/python medir.py "$@"
