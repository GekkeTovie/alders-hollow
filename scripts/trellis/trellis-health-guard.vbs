' Draait de TRELLIS healthcheck met guard verborgen (taak AldersHollow-TrellisHealth, elke 15 min).
Dim fso, sh, here
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run """D:\trellis2\venv\Scripts\python.exe"" """ & here & "\trellis-health.py"" --guard --quiet", 0, True
