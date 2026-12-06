' Inicializador Silencioso de 1 Clique para o F1 24 Custom HUD (Portatil entre PCs)
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = currentDir

pythonExe = currentDir & "\.venv\Scripts\python.exe"
pythonwExe = currentDir & "\.venv\Scripts\pythonw.exe"

envReady = False
If fso.FileExists(pythonExe) And fso.FileExists(pythonwExe) Then
    rc = WshShell.Run("""" & pythonExe & """ -c ""import fastapi, uvicorn, webview, websockets""", 0, True)
    If rc = 0 Then envReady = True
End If

If envReady Then
    WshShell.Run """" & pythonwExe & """ """ & currentDir & "\run_overlay.py""", 0, False
Else
    ' Primeira execucao neste PC: roda o configurador automatico visivel e depois abre a HUD
    WshShell.Run "cmd.exe /c """"" & currentDir & "\iniciar_hud.bat""""", 1, False
End If
