# Instala a voz natural num PC com placa NVIDIA de 12 GB: cerca de 13 GB em disco. Exige uv.
param([Parameter(Mandatory)][string]$Pasta)
$ErrorActionPreference = 'Stop'
$env:UV_CACHE_DIR = "$Pasta\uv-cache"; $env:UV_PYTHON_INSTALL_DIR = "$Pasta\python"; $env:HF_HOME = "$Pasta\hf"
New-Item -ItemType Directory -Force $Pasta | Out-Null
$py = "$Pasta\venv\Scripts\python.exe"
uv venv --clear --python 3.12 --managed-python "$Pasta\venv"; if ($LASTEXITCODE) { throw 'venv' }
uv pip install --python $py torch==2.11.0 torchaudio==2.11.0 --index-url https://download.pytorch.org/whl/cu128; if ($LASTEXITCODE) { throw 'torch' }
uv pip install --python $py voxcpm soundfile nvidia-ml-py; if ($LASTEXITCODE) { throw 'voxcpm' }
& $py -c "from huggingface_hub import snapshot_download; snapshot_download('openbmb/VoxCPM2')"; if ($LASTEXITCODE) { throw 'modelo' }
Copy-Item "$PSScriptRoot\servidor.py", "$PSScriptRoot\rika.flac" $Pasta
Set-Content "$Pasta\voz.cmd" "@echo off`r`nset HF_HOME=$Pasta\hf`r`nset HF_HUB_OFFLINE=1`r`nset PYTHONUTF8=1`r`n`"$py`" `"$Pasta\servidor.py`" 2> `"$Pasta\erros.log`""
"pronto. Em companion.json, remote.gpu_command = $Pasta\voz.cmd"
