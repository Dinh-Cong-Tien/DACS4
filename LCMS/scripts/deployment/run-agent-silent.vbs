Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
currentDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(fso.GetParentFolderName(currentDir))
jarPath = rootDir & "\Client_Agent\target\lcms-agent.jar"

cmd = "javaw -jar """ & jarPath & """"
WshShell.Run cmd, 0, False
