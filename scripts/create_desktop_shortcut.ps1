# Script de criacao de atalho portatil de 1 clique na Area de Trabalho para F1 24 Custom HUD
$WshShell = New-Object -ComObject WScript.Shell
$DesktopPath = [System.Environment]::GetFolderPath('Desktop')
$ShortcutPath = Join-Path -Path $DesktopPath -ChildPath "F1 24 Custom HUD.lnk"

$BaseDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$LauncherVbs = Join-Path $BaseDir "iniciar_hud.vbs"

$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$Shortcut.Arguments = "`"$LauncherVbs`""
$Shortcut.WorkingDirectory = $BaseDir
$Shortcut.Description = "F1 24 Custom HUD - Painel de Telemetria Flutuante"
$Shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,14"
$Shortcut.Save()

Write-Host "Atalho criado com sucesso em: $ShortcutPath"
