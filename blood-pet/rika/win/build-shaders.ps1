# her.hlsl -> her_shaders.h. Run it after a change to the shaders.
$fxc = (Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\fxc.exe' | Select-Object -Last 1).FullName
$out = "$PSScriptRoot\her_shaders.h"; Set-Content $out '// Made by build-shaders.ps1 from her.hlsl.'
foreach ($e in 'vs_main:vs_5_1','fs_main:ps_5_1','fs_blend:ps_5_1','vs_blit:vs_5_1','fs_blit:ps_5_1') {
    $n, $p = $e -split ':'; $f = New-TemporaryFile
    & $fxc /nologo /O3 /Qstrip_reflect /Qstrip_debug /T $p /E $n /Vn "g_$n" /Fh $f "$PSScriptRoot\her.hlsl" | Out-Null
    if ($LASTEXITCODE) { throw $n }
    ((Get-Content $f -Raw) -replace '(?s)#if 0.*?#endif\s*', '').Trim() | Add-Content $out
}
