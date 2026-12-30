# One program against another, by the same script. Raw rows go to -Out. -Box: the part of the screen where she appears (x, y, width, height).
# It needs a screen: run it in the session of whoever is using the computer.
param([string]$Exe,[string[]]$ExeArgs=@(),[string]$Label,[int]$Secs=15,[string]$Out="$PSScriptRoot\medidas.jsonl",[int]$Runs=1,[int[]]$Box=@(2990,1040,300,340))
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class Olho {
  delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr d);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr d);
  [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr d, ref B b, uint u, out IntPtr p, IntPtr s, uint o);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr d, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr d,int x,int y,int w,int h,IntPtr s,int sx,int sy,uint r);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l,t,r,b; }
  [StructLayout(LayoutKind.Sequential)] struct B { public int s,w,h; public short p,c; public int k,i,x,y,u,m; }
  static int[] Shot(IntPtr sdc, IntPtr mdc, IntPtr bits, int x,int y,int w,int h){ BitBlt(mdc,0,0,w,h,sdc,x,y,0x40CC0020); var a=new int[w*h]; Marshal.Copy(bits,a,0,a.Length); return a; }
  public static string Window(int pid){ string s=""; EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h,out p); if(p==pid&&IsWindowVisible(h)){R r;GetWindowRect(h,out r); if(r.r-r.l>60&&r.b-r.t>60) s+=r.l+","+r.t+","+r.r+","+r.b+" ";} return true;},IntPtr.Zero); return s.Trim(); }
  // Milliseconds from the start of the process until the screen changes in x,y,w,h by more than `part` of its pixels.
  public static double Appear(string exe,string args,int x,int y,int w,int h,double part,out Process p){
    SetProcessDpiAwarenessContext((IntPtr)(-4));
    var b=new B{s=40,w=w,h=-h,p=1,c=32}; IntPtr bits; var sdc=GetDC(IntPtr.Zero); var mdc=CreateCompatibleDC(sdc); var dib=CreateDIBSection(sdc,ref b,0,out bits,IntPtr.Zero,0); SelectObject(mdc,dib);
    var before=Shot(sdc,mdc,bits,x,y,w,h); var i=new ProcessStartInfo(exe,args){UseShellExecute=false,WorkingDirectory=System.IO.Path.GetDirectoryName(exe)};
    var sw=Stopwatch.StartNew(); p=Process.Start(i); double at=-1;
    while(sw.ElapsedMilliseconds<15000){ var now=Shot(sdc,mdc,bits,x,y,w,h); int n=0; for(int k=0;k<now.Length;k++){ int c=now[k],d=before[k]; if(Math.Abs((c&255)-(d&255))+Math.Abs((c>>8&255)-(d>>8&255))+Math.Abs((c>>16&255)-(d>>16&255))>40)n++; } if(n>part*now.Length){at=sw.Elapsed.TotalMilliseconds;break;} Thread.Sleep(2);} ReleaseDC(IntPtr.Zero,sdc); return at; }
}
'@
$cores=[Environment]::ProcessorCount
for($r=0;$r -lt $Runs;$r++){
  $frames="$env:TEMP\rika-frames-$Label-$r.csv"; Remove-Item $frames -ErrorAction SilentlyContinue
  $a=($ExeArgs+@('--stay-open-ms',"$(($Secs+5)*1000)",'--frames-file',$frames)) -join ' '
  $w=0; while((Get-Process rustc,cl,RobloxStudioBeta -ErrorAction SilentlyContinue) -and $w -lt 60){Start-Sleep 1;$w++}; $busy=@(Get-Process rustc -ErrorAction SilentlyContinue).Count
  $p=$null; $ms=[Olho]::Appear($Exe,$a,[int]$box[0],[int]$box[1],[int]$box[2],[int]$box[3],0.03,[ref]$p)
  Start-Sleep -Milliseconds 2500; $p.Refresh(); $c0=$p.TotalProcessorTime.TotalSeconds; $cy=[Diagnostics.Stopwatch]::StartNew()
  $g=(Get-Counter -Counter "\GPU Engine(pid_$($p.Id)_*)\Utilization Percentage","\GPU Process Memory(pid_$($p.Id)_*)\Dedicated Usage","\GPU Process Memory(pid_$($p.Id)_*)\Shared Usage" -SampleInterval 1 -MaxSamples ($Secs-1) -ErrorAction SilentlyContinue).CounterSamples
  $left=$Secs-$cy.Elapsed.TotalSeconds; if($left -gt 0){Start-Sleep -Milliseconds ($left*1000)}
  $p.Refresh(); $wall=$cy.Elapsed.TotalSeconds; $c1=$p.TotalProcessorTime.TotalSeconds; $where=[Olho]::Window($p.Id)
  $row=[ordered]@{label=$Label;run=$r;when=(Get-Date).ToString('s');appear_ms=[math]::Round($ms);rustc=$busy;cpu_core_pct=[math]::Round(($c1-$c0)/$wall*100,2);ws_mb=[math]::Round($p.WorkingSet64/1MB,1);private_mb=[math]::Round($p.PrivateMemorySize64/1MB,1);peak_ws_mb=[math]::Round($p.PeakWorkingSet64/1MB,1);threads=$p.Threads.Count
    gpu3d_pct=[math]::Round((($g|Where-Object Path -like '*engtype_3d*utilization*'|Measure-Object CookedValue -Sum).Sum)/[math]::Max(1,$Secs-1),2)
    vram_mb=[math]::Round((($g|Where-Object Path -like '*dedicated*'|Measure-Object CookedValue -Average).Average)/1MB,1);shared_mb=[math]::Round((($g|Where-Object Path -like '*shared*'|Measure-Object CookedValue -Average).Average)/1MB,1);window=$where}
  if(-not $p.WaitForExit(12000)){$p.Kill()}
  if(Test-Path $frames){ $d=Import-Csv $frames -Header at,dt,mode,clip,step,draw,x | Where-Object {[double]$_.at -gt 3.5}
    $q={param($v,$k) $s=@($v|Sort-Object); if($s.Count){$s[[math]::Min($s.Count-1,[int]($k*$s.Count))]}}
    $dt=$d|ForEach-Object{[double]$_.dt}; $dr=$d|ForEach-Object{[double]$_.draw}; $st=$d|ForEach-Object{[double]$_.step}
    $row.frames=$dt.Count; $row.fps=[math]::Round(1000/($dt|Measure-Object -Average).Average,2); $row.dt50=&$q $dt .5; $row.dt95=&$q $dt .95; $row.dt99=&$q $dt .99; $row.dtmax=($dt|Measure-Object -Maximum).Maximum
    $row.draw50=&$q $dr .5; $row.draw95=&$q $dr .95; $row.draw99=&$q $dr .99; $row.step50=&$q $st .5; $row.step99=&$q $st .99 }
  $j=$row|ConvertTo-Json -Compress; Add-Content $Out $j; $j
}

