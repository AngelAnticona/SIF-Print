; Script opcional para Inno Setup 6 (si prefieres generar el instalador con Inno Setup).
; Primero ejecuta: powershell -ExecutionPolicy Bypass -File scripts/crear-instalador.ps1
; Luego abre este archivo con Inno Setup Compiler y compílalo.

#define MyAppName "SIF-Print"
#define MyAppVersion "1.0.0"
#define MyAppExeName "SIF-Print.exe"

[Setup]
AppId={{8D6B2A1E-5B72-4F8C-9E3A-2F9B4E3C1D10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=SIF-Print
DefaultDirName={localappdata}\Programs\{#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\entregable
OutputBaseFilename=SIF-Print-Setup-Inno
SetupIconFile=sif-print.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "build\payload\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\sif-print.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\sif-print.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
