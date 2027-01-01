# Compila o pet: `compilar.ps1 [-Saida arquivo.exe] [-SoConferir] [-Testar]`. Precisa de `preparar.ps1`, do Clang 19 ou mais novo e do Visual C++.
param([string]$Saida, [switch]$SoConferir, [switch]$Testar)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot
if (-not $Saida) { $Saida = "$raiz\target\pi-avatar.exe" }
if (-not $env:VCToolsInstallDir) {
    $vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $vs) { throw 'Não achei o Visual C++.' }
    cmd /c "`"$vs\VC\Auxiliary\Build\vcvars64.bat`" >nul 2>nul && set" | ForEach-Object { if ($_ -match '^(INCLUDE|LIB|LIBPATH|PATH|VCINSTALLDIR|VCToolsInstallDir)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] } }
}
# O Clang que vem no Visual Studio combina com a biblioteca C++ dele; um avulso pode ser velho demais para ela.
$clang = @("${env:VCINSTALLDIR}Tools\Llvm\x64\bin", "$env:ProgramFiles\LLVM\bin") | Where-Object { Test-Path "$_\clang.exe" } | Select-Object -First 1
if (-not $clang) { throw 'Não achei o Clang.' }
$env:PATH = "$raiz\.blood\bin;$clang;$env:PATH"
if (-not $Testar) { New-Item -ItemType Directory -Force (Split-Path $Saida) | Out-Null }
Push-Location $raiz
try {
    if ($Testar) { blood test --engine native --release; exit $LASTEXITCODE }
    blood check
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    if (-not $SoConferir) { blood build rika.main -o $Saida; exit $LASTEXITCODE }
} finally { Pop-Location }
