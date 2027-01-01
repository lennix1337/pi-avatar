# Baixa o Blood na versão deste programa para `blood-pet/.blood`. Não mexe no PATH nem no registro.
$ErrorActionPreference = 'Stop'
$versao = '0.0.30'
$sha = 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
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
