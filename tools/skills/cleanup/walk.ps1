# Read-only size walk for `machine.mjs map`. powershell -NoProfile -File walk.ps1 -Root C:\ -Out result.json [-Dop 8] [-KeepMB 256] [-FileMB 1024]
# Walk.cs beside this file does the work (Windows PowerShell 5.1 compiles it: C# 5). It prints one summary line.
param([Parameter(Mandatory = $true)][string]$Root, [Parameter(Mandatory = $true)][string]$Out, [int]$Dop = 8, [long]$KeepMB = 256, [long]$FileMB = 1024)
$ErrorActionPreference = 'Stop'
Add-Type -Path "$PSScriptRoot\Walk.cs" -ReferencedAssemblies System.Core
# a drive root keeps its backslash (C:\), a folder loses a trailing one
if ($Root.Length -gt 3) { $Root = $Root.TrimEnd('\') }
[MapWalk]::Run($Root, $Dop, $KeepMB * 1MB, $FileMB * 1MB, $Out)
