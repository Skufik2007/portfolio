param($file,$old)
if($old){ Stop-Process -Id $old -Force -Confirm:$false; Wait-Process -Id $old -Timeout 8 -ErrorAction SilentlyContinue }
Start-Process explorer.exe "`"$file`""
$leaf=Split-Path $file -Leaf
Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern bool SetWindowPos(IntPtr h,IntPtr a,int x,int y,int w,int t,uint f);[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int c);}'
for($i=0;$i -lt 45;$i++){ Start-Sleep 1; $p=Get-Process RobloxStudioBeta -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowTitle -like "*$leaf*"}; if($p){break} }
Start-Sleep 2
$h=$p.MainWindowHandle
[W]::ShowWindow($h,9)|Out-Null; [W]::SetWindowPos($h,[IntPtr]::Zero,1960,299,1200,640,4)|Out-Null; [W]::ShowWindow($h,3)|Out-Null
"pid $($p.Id) $($p.MainWindowTitle)"
(Get-ChildItem "$env:LOCALAPPDATA\Roblox\logs\*_Studio_*" | Sort-Object CreationTime | Select-Object -Last 1).Name
