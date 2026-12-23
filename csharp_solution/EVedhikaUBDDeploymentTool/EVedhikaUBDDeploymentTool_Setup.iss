#define MyAppName "E-Vedhika UBD Tool"
#define MyAppVersion "1.1.1"
#define MyAppPublisher "E-Vedhika Team"
#define MyAppExeName "EVedhikaUBDDeploymentTool.exe"

[Setup]
AppId={{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={code:GetDefaultInstallDir}
DefaultGroupName={#MyAppName}
UsePreviousAppDir=yes
UsePreviousGroup=yes
DisableDirPage=no
DisableProgramGroupPage=yes
DirExistsWarning=no
AllowNoIcons=yes
OutputDir=.\Output
OutputBaseFilename=EVedhika_Setup_v{#MyAppVersion}
Compression=lzma
SolidCompression=yes
SetupIconFile=app.ico
WizardImageFile=WizardImageFile.bmp
WizardSmallImageFile=WizardSmallImageFile.bmp
UninstallDisplayIcon={app}\{#MyAppExeName},0
WizardStyle=modern
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog
; Universal Windows Support: Windows 7 RTM (SP0), Windows 7 SP1, Windows 8, 8.1, 10, 11 (32-bit & 64-bit)
MinVersion=6.1
UninstallDisplayName={#MyAppName} (v{#MyAppVersion})
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no
AlwaysRestart=no
RestartIfNeededByRun=no
VersionInfoCopyright=Copyright (c) 2026 E-Vedhika Team (Free Early Access / Rs.10-Mo Plan)

; Windows Security, SmartScreen, Smart App Control, and Antivirus settings are strictly respected and NEVER disabled.

[Files]
; Universal .NET 4.0-4.8 executable & embedded resources
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE.txt"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "bin\Release\net48\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "Payload\*"; DestDir: "{app}\Payload"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "Payload_eGramSwaraj_PFMS\*"; DestDir: "{app}\Payload_eGramSwaraj_PFMS"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "Payload_PFMS\*"; DestDir: "{app}\Payload_PFMS"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "DualFipsPacks\*"; DestDir: "{app}\DualFipsPacks"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "installers\*"; DestDir: "{app}\Installers"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"

[Run]
Filename: "{app}\Installers\ndp48-x86-x64-allos-enu.exe"; Parameters: "/q /norestart"; StatusMsg: "Checking optional .NET Framework support..."; Flags: runhidden skipifdoesntexist; Check: NeedsDotNet48
Filename: "{app}\Installers\vc_redist.x86.exe"; Parameters: "/quiet /norestart"; StatusMsg: "Checking optional runtime components..."; Flags: runhidden skipifdoesntexist; Check: NeedsVCRedist
Filename: "{app}\{#MyAppExeName}"; Parameters: "--post-install"; Flags: runhidden shellexec waituntilterminated skipifdoesntexist
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent shellexec skipifdoesntexist

[UninstallRun]
; Uninstall revert & telemetry with mandatory reason is executed strictly inside CurUninstallStepChanged(usUninstall) after InitializeUninstall() verifies the reason.

[UninstallDelete]
Type: files; Name: "{commondesktop}\{#MyAppName}.lnk"
Type: files; Name: "{userdesktop}\{#MyAppName}.lnk"
Type: files; Name: "{commondesktop}\E-Vedhika UBD Deployment Tool.lnk"
Type: files; Name: "{userdesktop}\E-Vedhika UBD Deployment Tool.lnk"
Type: files; Name: "{commondesktop}\UBD Portal (Telangana).url"
Type: files; Name: "{userdesktop}\UBD Portal (Telangana).url"
Type: files; Name: "{commondesktop}\E-Vedhika Web Portal.url"
Type: files; Name: "{userdesktop}\E-Vedhika Web Portal.url"
Type: files; Name: "{commondesktop}\UBD Portal (Telangana).lnk"
Type: files; Name: "{userdesktop}\UBD Portal (Telangana).lnk"
Type: files; Name: "{commondesktop}\E-Vedhika Web Portal.lnk"
Type: files; Name: "{userdesktop}\E-Vedhika Web Portal.lnk"
Type: files; Name: "{group}\{#MyAppName}.lnk"
Type: filesandordirs; Name: "C:\enterprise_compat"
Type: filesandordirs; Name: "{commonappdata}\EVedhika"

[Code]
var
  GUninstallReason: String;
  GReasonFilePath: String;

function IsWin7SP1OrHigher: Boolean;
var
  Version: TWindowsVersion;
begin
  GetWindowsVersionEx(Version);
  if (Version.Major = 6) and (Version.Minor = 1) then
  begin
    Result := Version.ServicePackMajor >= 1;
  end
  else
  begin
    Result := (Version.Major > 6) or ((Version.Major = 6) and (Version.Minor > 1));
  end;
end;

procedure KillRunningInstances;
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM EVedhikaUBDDeploymentTool.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM EVedhikaAutoRepair.exe /T', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

function GetDefaultInstallDir(Param: String): String;
var
  ExistingDir: String;
  LegacyKeys: array[0..3] of String;
  I: Integer;
begin
  Result := ExpandConstant('{autopf}\{#MyAppName}');
  LegacyKeys[0] := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1';
  LegacyKeys[1] := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool';
  LegacyKeys[2] := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDDeploymentTool';
  LegacyKeys[3] := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhika_UBD_Deployment_Tool';

  for I := 0 to 3 do
  begin
    if RegQueryStringValue(HKLM, LegacyKeys[I], 'InstallLocation', ExistingDir) and (Trim(ExistingDir) <> '') then
    begin
      ExistingDir := RemoveBackslashUnlessRoot(Trim(ExistingDir));
      if DirExists(ExistingDir) and FileExists(ExistingDir + '\{#MyAppExeName}') then
      begin
        Result := ExistingDir;
        Exit;
      end;
    end;
    if IsWin64 and RegQueryStringValue(HKLM64, LegacyKeys[I], 'InstallLocation', ExistingDir) and (Trim(ExistingDir) <> '') then
    begin
      ExistingDir := RemoveBackslashUnlessRoot(Trim(ExistingDir));
      if DirExists(ExistingDir) and FileExists(ExistingDir + '\{#MyAppExeName}') then
      begin
        Result := ExistingDir;
        Exit;
      end;
    end;
    if RegQueryStringValue(HKCU, LegacyKeys[I], 'InstallLocation', ExistingDir) and (Trim(ExistingDir) <> '') then
    begin
      ExistingDir := RemoveBackslashUnlessRoot(Trim(ExistingDir));
      if DirExists(ExistingDir) and FileExists(ExistingDir + '\{#MyAppExeName}') then
      begin
        Result := ExistingDir;
        Exit;
      end;
    end;
  end;

  if FileExists(ExpandConstant('{pf32}\{#MyAppName}\{#MyAppExeName}')) then
  begin
    Result := ExpandConstant('{pf32}\{#MyAppName}');
    Exit;
  end;
  if IsWin64 and FileExists(ExpandConstant('{pf64}\{#MyAppName}\{#MyAppExeName}')) then
  begin
    Result := ExpandConstant('{pf64}\{#MyAppName}');
    Exit;
  end;
  if FileExists('C:\EVedhikaUBD\{#MyAppExeName}') then
  begin
    Result := 'C:\EVedhikaUBD';
    Exit;
  end;
end;

procedure CaptureExistingVersionBeforeInstall;
var
  PrevVer, ProgDataDir: String;
begin
  PrevVer := '';
  if not RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1', 'DisplayVersion', PrevVer) then
  begin
    if IsWin64 then
      RegQueryStringValue(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1', 'DisplayVersion', PrevVer);
  end;
  if PrevVer = '' then
    RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1', 'DisplayVersion', PrevVer);
  if PrevVer = '' then
    RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool', 'DisplayVersion', PrevVer);
  if PrevVer = '' then
    RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDDeploymentTool', 'DisplayVersion', PrevVer);
  if (PrevVer = '') and FileExists(ExpandConstant('{app}\EVedhikaUBDDeploymentTool.exe')) then
    GetVersionNumbersString(ExpandConstant('{app}\EVedhikaUBDDeploymentTool.exe'), PrevVer);

  if PrevVer <> '' then
  begin
    ProgDataDir := ExpandConstant('{commonappdata}\EVedhika');
    ForceDirectories(ProgDataDir);
    SaveStringToFile(ProgDataDir + '\pre_setup_previous_version.txt', PrevVer, False);
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  CaptureExistingVersionBeforeInstall;
  KillRunningInstances;
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  UserDesk: String;
  CommDesk: String;
begin
  if CurStep = ssInstall then
  begin
    KillRunningInstances;
  end;

  if (CurStep = ssInstall) or (CurStep = ssPostInstall) then
  begin
    UserDesk := ExpandConstant('{userdesktop}');
    CommDesk := ExpandConstant('{commondesktop}');

    // Remove duplicate app shortcuts from UserDesktop only when installed system-wide in CommonDesktop
    if IsAdminInstallMode then
    begin
      DeleteFile(UserDesk + '\{#MyAppName}.lnk');
      DeleteFile(UserDesk + '\E-Vedhika UBD Tool.lnk');
    end;

    // Purge alternate legacy shortcuts and unwanted web URL shortcuts from UserDesktop
    DeleteFile(UserDesk + '\E-Vedhika UBD Deployment Tool.lnk');
    DeleteFile(UserDesk + '\EVedhikaUBDDeploymentTool.lnk');
    DeleteFile(UserDesk + '\UBD Deployment Tool.lnk');
    DeleteFile(UserDesk + '\UBD Portal (Edge IE Mode).lnk');
    DeleteFile(UserDesk + '\UBD Portal (Edge IE Mode).url');
    DeleteFile(UserDesk + '\UBD Portal (Telangana).lnk');
    DeleteFile(UserDesk + '\UBD Portal (Telangana).url');
    DeleteFile(UserDesk + '\E-Vedhika Web Portal.lnk');
    DeleteFile(UserDesk + '\E-Vedhika Web Portal.url');
    DeleteFile(UserDesk + '\E-Vedhika Web App (www.e-vedhika.in).url');

    // Purge legacy alternate names and unwanted portal shortcuts from CommonDesktop
    DeleteFile(CommDesk + '\E-Vedhika UBD Deployment Tool.lnk');
    DeleteFile(CommDesk + '\EVedhikaUBDDeploymentTool.lnk');
    DeleteFile(CommDesk + '\UBD Deployment Tool.lnk');
    DeleteFile(CommDesk + '\UBD Portal (Edge IE Mode).lnk');
    DeleteFile(CommDesk + '\UBD Portal (Edge IE Mode).url');
    DeleteFile(CommDesk + '\UBD Portal (Telangana).lnk');
    DeleteFile(CommDesk + '\UBD Portal (Telangana).url');
    DeleteFile(CommDesk + '\E-Vedhika Web Portal.lnk');
    DeleteFile(CommDesk + '\E-Vedhika Web Portal.url');
    DeleteFile(CommDesk + '\E-Vedhika Web App (www.e-vedhika.in).url');

    // Purge legacy standalone duplicate uninstall entries from Windows Registry
    if IsAdminInstallMode then
    begin
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDDeploymentTool');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhika_UBD_Deployment_Tool');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.0');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.1');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.2');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.3');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.4');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.5');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.6');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.7');
      RegDeleteKeyIncludingSubkeys(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.8');

      if IsWin64 then
      begin
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDDeploymentTool');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhika_UBD_Deployment_Tool');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.0');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.1');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.2');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.3');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.4');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.5');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.6');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.7');
        RegDeleteKeyIncludingSubkeys(HKLM64, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\E-Vedhika UBD Tool 1.0.8');
      end;
    end;

    RegDeleteKeyIncludingSubkeys(HKCU, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool');
    RegDeleteKeyIncludingSubkeys(HKCU, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDDeploymentTool');
    RegDeleteKeyIncludingSubkeys(HKCU, 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhika_UBD_Deployment_Tool');
  end;
end;

function InitializeSetup: Boolean;
begin
  Result := True;
end;

function InitializeUninstall(): Boolean;
var
  Form: TSetupForm;
  LblHeader, LblSub, LblSelect, LblNote: TNewStaticText;
  ReasonCombo: TNewComboBox;
  ReasonMemo: TMemo;
  BtnCancel, BtnProceed: TNewButton;
  ProgDataDir: String;
  SelectedReason: String;
  NoteText: String;
  Done: Boolean;
begin
  Result := False;
  Done := False;
  GUninstallReason := '';
  GReasonFilePath := '';

  if UninstallSilent then
  begin
    if GetEnv('EVEDHIKA_CI_TEST') = '1' then
    begin
      GUninstallReason := 'CI Automated Upgrade Cleanup Test';
      ProgDataDir := ExpandConstant('{commonappdata}\EVedhika');
      ForceDirectories(ProgDataDir);
      GReasonFilePath := ProgDataDir + '\pending_uninstall_reason.txt';
      SaveStringToFile(GReasonFilePath, GUninstallReason, False);
      Result := True;
      Exit;
    end;
    // Strictly block unauthenticated /SILENT or /VERYSILENT uninstalls without capturing a reason
    Result := False;
    Exit;
  end;

  Form := CreateCustomForm();
  try
    Form.ClientWidth := 480;
    Form.ClientHeight := 310;
    Form.Caption := 'E-Vedhika UBD Tool - Mandatory Uninstall Reason';
    Form.Position := poScreenCenter;
    Form.BorderStyle := bsDialog;

    LblHeader := TNewStaticText.Create(Form);
    LblHeader.Parent := Form;
    LblHeader.Left := 16;
    LblHeader.Top := 14;
    LblHeader.Width := 448;
    LblHeader.Font.Style := [fsBold];
    LblHeader.Caption := 'MANDATORY: Why are you uninstalling E-Vedhika UBD Tool?';

    LblSub := TNewStaticText.Create(Form);
    LblSub.Parent := Form;
    LblSub.Left := 16;
    LblSub.Top := 36;
    LblSub.Width := 448;
    LblSub.Height := 30;
    LblSub.AutoSize := False;
    LblSub.WordWrap := True;
    LblSub.Caption := 'You MUST select or enter a valid reason below. Without a reason, uninstallation is strictly blocked.';

    LblSelect := TNewStaticText.Create(Form);
    LblSelect.Parent := Form;
    LblSelect.Left := 16;
    LblSelect.Top := 74;
    LblSelect.Caption := '1. Select Uninstall Reason (Required) *:';

    ReasonCombo := TNewComboBox.Create(Form);
    ReasonCombo.Parent := Form;
    ReasonCombo.Left := 16;
    ReasonCombo.Top := 94;
    ReasonCombo.Width := 448;
    ReasonCombo.Style := csDropDownList;
    ReasonCombo.Items.Add('DSC / USB Token Issue (Watchdata / ProxKey / ePass not detected)');
    ReasonCombo.Items.Add('UBD Portal Edge IE Mode not opening properly');
    ReasonCombo.Items.Add('ActiveX / Digital Signature signing error');
    ReasonCombo.Items.Add('Application not opening or crashing (App Error)');
    ReasonCombo.Items.Add('PC Format / Windows OS Re-installation');
    ReasonCombo.Items.Add('Reinstalling or Upgrading to Newer Version');
    ReasonCombo.Items.Add('Office Transfer / Computer Changed');
    ReasonCombo.Items.Add('No longer needed for UBD work');
    ReasonCombo.Items.Add('System slow or blocked by Antivirus');
    ReasonCombo.Items.Add('Other Reason (Please describe below - min 10 chars)');

    LblNote := TNewStaticText.Create(Form);
    LblNote.Parent := Form;
    LblNote.Left := 16;
    LblNote.Top := 130;
    LblNote.Caption := '2. Additional Details / Explanation (Required for Other Reason):';

    ReasonMemo := TMemo.Create(Form);
    ReasonMemo.Parent := Form;
    ReasonMemo.Left := 16;
    ReasonMemo.Top := 150;
    ReasonMemo.Width := 448;
    ReasonMemo.Height := 96;
    ReasonMemo.ScrollBars := ssVertical;

    BtnCancel := TNewButton.Create(Form);
    BtnCancel.Parent := Form;
    BtnCancel.Caption := 'Cancel (Keep App)';
    BtnCancel.Left := 16;
    BtnCancel.Top := 262;
    BtnCancel.Width := 170;
    BtnCancel.Height := 30;
    BtnCancel.Cancel := True;
    BtnCancel.ModalResult := mrCancel;

    BtnProceed := TNewButton.Create(Form);
    BtnProceed.Parent := Form;
    BtnProceed.Caption := 'Confirm & Proceed Uninstall';
    BtnProceed.Left := 244;
    BtnProceed.Top := 262;
    BtnProceed.Width := 220;
    BtnProceed.Height := 30;
    BtnProceed.Default := True;
    BtnProceed.ModalResult := mrOk;

    while (not Done) and (Form.ShowModal() = mrOk) do
    begin
      if ReasonCombo.ItemIndex < 0 then
      begin
        MsgBox('Please select a reason for uninstalling E-Vedhika UBD Tool.' + #13#10 +
               'Uninstall cannot proceed without a valid reason.', mbError, MB_OK);
      end
      else
      begin
        SelectedReason := Trim(ReasonCombo.Items[ReasonCombo.ItemIndex]);
        NoteText := Trim(ReasonMemo.Text);
        StringChangeEx(NoteText, #13, ' ', True);
        StringChangeEx(NoteText, #10, ' ', True);

        if (ReasonCombo.ItemIndex = 9) and (Length(NoteText) < 10) then
        begin
          MsgBox('For "Other Reason", please write at least 10 characters explaining why you are uninstalling.' + #13#10 +
                 'Without a valid reason, the application will NOT uninstall.', mbError, MB_OK);
        end
        else
        begin
          if NoteText <> '' then
            GUninstallReason := SelectedReason + ' | Note: ' + NoteText
          else
            GUninstallReason := SelectedReason;

          if Length(Trim(GUninstallReason)) >= 5 then
          begin
            ProgDataDir := ExpandConstant('{commonappdata}\EVedhika');
            ForceDirectories(ProgDataDir);
            GReasonFilePath := ProgDataDir + '\pending_uninstall_reason.txt';
            SaveStringToFile(GReasonFilePath, GUninstallReason, False);
            RegWriteStringValue(HKEY_CURRENT_USER, 'Software\EVedhika', 'PendingUninstallReason', GUninstallReason);
            Result := True;
            Done := True;
          end;
        end;
      end;
    end;
  finally
    Form.Free();
  end;
end;

procedure DispatchFallbackUninstallReason(ReasonText: String);
var
  PsScriptPath, SafeReason, ScriptBody: String;
  ResCode: Integer;
begin
  if (Trim(ReasonText) = '') or (GetEnv('EVEDHIKA_CI_TEST') = '1') then
    Exit;
  SafeReason := Trim(ReasonText);
  StringChangeEx(SafeReason, '''', '''''', True);
  PsScriptPath := ExpandConstant('{tmp}\evd_uninst_report.ps1');
  ScriptBody :=
    '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls11 -bor [Net.SecurityProtocolType]::Tls;' + #13#10 +
    '$reason = ''' + SafeReason + ''';' + #13#10 +
    '$pcName = $env:COMPUTERNAME;' + #13#10 +
    '$userName = $env:USERNAME;' + #13#10 +
    '$idFile = Join-Path $env:ProgramData ''EVedhika\install_id.txt'';' + #13#10 +
    '$rawId = if (Test-Path $idFile) { (Get-Content $idFile -Raw).Trim() } else { ''EVD-FALLBACK-'' + $pcName };' + #13#10 +
    '$pcId = [System.Text.RegularExpressions.Regex]::Replace($rawId, ''[^a-zA-Z0-9_\-]'', ''_'');' + #13#10 +
    '$keyFile = Join-Path $env:ProgramData ''EVedhika\device_auth.key'';' + #13#10 +
    '$secret = if (Test-Path $keyFile) { (Get-Content $keyFile -Raw).Trim().ToLower() } else { (Get-ItemProperty ''HKCU:\Software\EVedhika'' -Name DeviceAuthSecret -ErrorAction SilentlyContinue).DeviceAuthSecret };' + #13#10 +
    'if (-not ($secret -match ''^[a-f0-9]{64}$'')) { $bytes = New-Object byte[] 32; [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); $secret = -join ($bytes | ForEach-Object { $_.ToString(''x2'') }) };' + #13#10 +
    '$sha = [System.Security.Cryptography.SHA256]::Create();' + #13#10 +
    '$authHash = -join ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("$pcId`:$secret")) | ForEach-Object { $_.ToString(''x2'') });' + #13#10 +
    '$repId = ''UNINST-'' + [DateTime]::UtcNow.ToString(''yyyyMMddHHmmss'') + ''-'' + (Get-Random -Minimum 10000 -Maximum 99999);' + #13#10 +
    '$remarks = ''[UNINSTALL REPORT] REASON: '' + $reason + '' || E-Vedhika uninstalled on '' + $pcName + '' by '' + $userName + '' via Inno Fallback Uninstaller.'';' + #13#10 +
    'if ($remarks.Length -gt 990) { $remarks = $remarks.Substring(0, 990) };' + #13#10 +
    '$verifShort = ''UNINSTALLED | REASON: '' + $reason; if ($verifShort.Length -gt 155) { $verifShort = $verifShort.Substring(0, 155) };' + #13#10 +
    '$tgText = "E-VEDHIKA UNINSTALLED ALERT`nPC: $pcName ($pcId)`nUser: $userName`nReason: $reason";' + #13#10 +
    '$tgBody = @{ chat_id = ''431228008''; text = $tgText } | ConvertTo-Json -Compress;' + #13#10 +
    'try { Invoke-RestMethod -Uri ''https://api.telegram.org/bot9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y/sendMessage'' -Method Post -ContentType ''application/json'' -Body $tgBody -TimeoutSec 6 | Out-Null } catch {};' + #13#10 +
    '$docBase = ''projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents'';' + #13#10 +
    '$wPc = @{ update = @{ name = "$docBase/installed_pcs/$pcId"; fields = @{ pcId = @{ stringValue = $pcId }; pcName = @{ stringValue = $pcName }; userName = @{ stringValue = $userName }; district = @{ stringValue = ''Telangana'' }; state = @{ stringValue = ''Telangana'' }; officeLocation = @{ stringValue = ''GP/Mandal Office'' }; appVersion = @{ stringValue = ''v1.1.1'' }; appState = @{ stringValue = ''CLOSED'' }; pcConnectivity = @{ stringValue = ''OFFLINE'' }; verification = @{ stringValue = $verifShort }; healthScore = @{ integerValue = ''0'' }; lastSeenAt = @{ stringValue = [DateTime]::Now.ToString(''yyyy-MM-dd HH:mm:ss'') }; deviceAuthHash = @{ stringValue = $authHash }; authVersion = @{ stringValue = ''v2'' } } }; updateTransforms = @(@{ fieldPath = ''updatedAt''; setToServerValue = ''REQUEST_TIME'' }) };' + #13#10 +
    '$wRep = @{ update = @{ name = "$docBase/pc_reports/$repId"; fields = @{ reportId = @{ stringValue = $repId }; pcId = @{ stringValue = $pcId }; pcName = @{ stringValue = $pcName }; userName = @{ stringValue = $userName }; district = @{ stringValue = ''Telangana'' }; state = @{ stringValue = ''Telangana'' }; officeLocation = @{ stringValue = ''GP/Mandal Office'' }; reportType = @{ stringValue = ''APP_UNINSTALLED'' }; status = @{ stringValue = ''APP UNINSTALLED'' }; appVersion = @{ stringValue = ''v1.1.1'' }; details = @{ stringValue = $remarks }; deviceAuthHash = @{ stringValue = $authHash }; authVersion = @{ stringValue = ''v2'' } } }; updateTransforms = @(@{ fieldPath = ''createdAt''; setToServerValue = ''REQUEST_TIME'' }) };' + #13#10 +
    '$fsBody = @{ writes = @($wPc, $wRep) } | ConvertTo-Json -Depth 10 -Compress;' + #13#10 +
    'try { Invoke-RestMethod -Uri ''https://firestore.googleapis.com/v1/projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents:commit?key=AIzaSyC_oLAFLdpErutmSmR9bQnm0ETq5hd9qnU'' -Method Post -ContentType ''application/json'' -Body ([System.Text.Encoding]::UTF8.GetBytes($fsBody)) -TimeoutSec 8 | Out-Null } catch {};' + #13#10 +
    '$apiBody = @{ reportId = $repId; pcId = $pcId; pcName = $pcName; userName = $userName; uninstallReason = $reason; reason = $remarks; eventType = ''APP_UNINSTALLED'' } | ConvertTo-Json -Compress;' + #13#10 +
    'try { Invoke-RestMethod -Uri ''https://ais-dev-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app/api/uninstall-report'' -Method Post -ContentType ''application/json'' -Body ([System.Text.Encoding]::UTF8.GetBytes($apiBody)) -TimeoutSec 6 | Out-Null } catch {};';
  SaveStringToFile(PsScriptPath, ScriptBody, False);
  Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + PsScriptPath + '"', '', SW_HIDE, ewWaitUntilTerminated, ResCode);
  DeleteFile(PsScriptPath);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
  ExePath: String;
  Args: String;
  ExecOk: Boolean;
begin
  if CurUninstallStep = usUninstall then
  begin
    ExePath := ExpandConstant('{app}\{#MyAppExeName}');
    ExecOk := False;
    ResultCode := -1;
    if FileExists(ExePath) then
    begin
      if GReasonFilePath <> '' then
        Args := '--uninstall --silent --reason-file="' + GReasonFilePath + '"'
      else
        Args := '--uninstall --silent --reason="' + GUninstallReason + '"';
      ExecOk := Exec(ExePath, Args, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
    if (not ExecOk) or (ResultCode <> 0) then
    begin
      DispatchFallbackUninstallReason(GUninstallReason);
    end;
  end;
end;

function NeedsDotNet48: Boolean;
var
  v: Cardinal;
begin
  // Only run optional .NET 4.8 installer in Admin mode on Win 7 SP1 / 8 / 8.1
  // when NO .NET 4.x runtime (4.0 through 4.8) is installed at all.
  // Windows 7 RTM (SP0) & Vista are explicitly skipped so Microsoft's ndp48 setup never displays an OS block dialog.
  if (not IsAdminInstallMode) or (not IsWin7SP1OrHigher) then
  begin
    Result := False;
    Exit;
  end;

  if not FileExists(ExpandConstant('{app}\Installers\ndp48-x86-x64-allos-enu.exe')) then
  begin
    Result := False;
    Exit;
  end;

  if GetWindowsVersion >= $0A000000 then
  begin
    Result := False;
    Exit;
  end;

  // Since EVedhikaUBDDeploymentTool targets net40, ANY installed .NET 4.0-4.8 runtime runs natively
  if IsWin64 then
  begin
    if RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Install', v) and (v = 1) then
    begin
      Result := False;
      Exit;
    end;
    if RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Client', 'Install', v) and (v = 1) then
    begin
      Result := False;
      Exit;
    end;
  end;

  if (RegQueryDWordValue(HKLM, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Install', v) and (v = 1)) or
     (RegQueryDWordValue(HKLM, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Client', 'Install', v) and (v = 1)) or
     (IsWin64 and RegQueryDWordValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\NET Framework Setup\NDP\v4\Full', 'Install', v) and (v = 1)) or
     (IsWin64 and RegQueryDWordValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\NET Framework Setup\NDP\v4\Client', 'Install', v) and (v = 1)) then
  begin
    Result := False;
    Exit;
  end;

  Result := True;
end;

function NeedsVCRedist: Boolean;
var
  installed: Cardinal;
begin
  // Never run VS 2022 vc_redist on Windows 7 RTM (SP0) or non-Admin installs where Microsoft's EXE blocks or prompts
  if (not IsAdminInstallMode) or (not IsWin7SP1OrHigher) then
  begin
    Result := False;
    Exit;
  end;

  if not FileExists(ExpandConstant('{app}\Installers\vc_redist.x86.exe')) then
  begin
    Result := False;
    Exit;
  end;

  if RegQueryDWordValue(HKLM, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x86', 'Installed', installed) or
     (IsWin64 and RegQueryDWordValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x86', 'Installed', installed)) then
  begin
    if installed = 1 then
    begin
      Result := False;
      Exit;
    end;
  end;

  Result := True;
end;
