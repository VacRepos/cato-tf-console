; Inno Setup script for Cato TF Console. Built by packaging/build.js (which defines AppVersion,
; StageDir and OutDir); not meant to be compiled by hand.
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{270DFE2D-0E42-4E20-B338-9B9693B6ED27}
AppName=Cato TF Console
AppVersion={#AppVersion}
AppVerName=Cato TF Console {#AppVersion}
AppPublisher=VacRepos
AppPublisherURL=https://github.com/VacRepos/cato-tf-console
; Per-user install: no admin rights needed, and the in-app updater can write to the folder.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Cato TF Console
DisableProgramGroupPage=yes
OutputDir={#OutDir}
OutputBaseFilename=CatoTFConsole-Setup-{#AppVersion}
SetupIconFile={#StageDir}\icon.ico
UninstallDisplayIcon={app}\icon.ico
UninstallDisplayName=Cato TF Console
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Cato TF Console"; Filename: "{app}\Cato TF Console.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{autodesktop}\Cato TF Console"; Filename: "{app}\Cato TF Console.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\Cato TF Console.cmd"; Description: "Start Cato TF Console now"; Flags: postinstall nowait skipifsilent shellexec

[UninstallDelete]
; Removes the app folder, including Terraform downloaded into bin\ and files added by updates.
; Your data (accounts, keys, templates, Terraform state) is in %LOCALAPPDATA%\CatoTFConsole and stays.
Type: filesandordirs; Name: "{app}"
