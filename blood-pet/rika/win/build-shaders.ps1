# her.hlsl and props.hlsl -> her_shaders.h. Run it after a change to the shaders.
$fxc = (Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\fxc.exe' | Select-Object -Last 1).FullName
# The numbers without spaces: the file is large enough.
$out = "$PSScriptRoot\her_shaders.h"; Set-Content $out '// Made by build-shaders.ps1 from her.hlsl and props.hlsl.'
foreach ($e in 'her:vs_main:vs_5_1','her:fs_main:ps_5_1','her:fs_depth:ps_5_1','her:fs_seen:ps_5_1','her:fs_blend:ps_5_1','her:fs_line:ps_5_1','her:fs_light:ps_5_1','her:vs_blit:vs_5_1','her:fs_blit:ps_5_1','props:vs_prop:vs_5_1','props:fs_prop:ps_5_1') {
    $file, $n, $p = $e -split ':'; $f = New-TemporaryFile
    & $fxc /nologo /O3 /Qstrip_reflect /Qstrip_debug /T $p /E $n /Vn "g_$n" /Fh $f "$PSScriptRoot\$file.hlsl" | Out-Null
    if ($LASTEXITCODE) { throw $n }
    ((Get-Content $f -Raw) -replace '(?s)#if 0.*?#endif\s*', '').Trim() -replace ' +(?=\d)', '' | Add-Content $out
}
