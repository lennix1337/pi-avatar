# Baixa o Blood na versão deste programa para `blood-pet/.blood`. Não mexe no PATH nem no registro.
$ErrorActionPreference = 'Stop'
$versao = '0.0.28'
$sha = '096ab95093b94792736121437f43f5eed7a240d14030196c126db79dd1f6aa0b'
$dir = Join-Path (Split-Path $PSScriptRoot) '.blood'
if (Test-Path "$dir\$versao.ok") { "Blood $versao em $dir"; exit }
$zip = Join-Path ([IO.Path]::GetTempPath()) "blood-$versao.zip"
curl.exe -fsSL -o $zip "https://github.com/anomalyco/blood/releases/download/v$versao/blood-$versao-windows-x86_64.zip"
if ($LASTEXITCODE) { throw 'O Blood não baixou.' }
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha) { Remove-Item $zip; throw 'O arquivo do Blood não é o esperado.' }
if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
Expand-Archive $zip $dir
Remove-Item $zip
# O arquivo pode trazer tudo dentro de uma pasta só.
if (-not (Test-Path "$dir\bin\blood.exe")) { $de = (Get-ChildItem $dir -Recurse -Filter blood.exe | Select-Object -First 1).Directory.Parent.FullName; Get-ChildItem $de -Force | Move-Item -Destination $dir }
Set-Content "$dir\$versao.ok" $sha
"Blood $versao em $dir"
