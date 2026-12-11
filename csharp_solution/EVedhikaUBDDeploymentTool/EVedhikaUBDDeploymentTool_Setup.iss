#define MyAppName "E-Vedhika UBD Tool"
#define MyAppVersion "1.1.1"
#define MyAppPublisher "E-Vedhika Development Community"
#define MyAppExeName "EVedhikaUBDDeploymentTool.exe"

[Setup]
AppId={{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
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
; Universal Windows Support: Windows 7 RTM (SP0), Windows 7 SP1, Windows 8, 8.1, 10, 11 (32-bit & 64-bit)
MinVersion=6.1
UninstallDisplayName={#MyAppName} (v{#MyAppVersion})
CloseApplications=yes
CloseApplicationsFilter=*.exe
RestartApplications=no
AlwaysRestart=no
RestartIfNeededByRun=no
VersionInfoCopyright=Copyright (c) 2026 Rakesh Kumar Dhawan (Free Early Access / Rs.10-Mo Plan)

[Registry]
; Prevent Windows 11 Smart App Control & Error 4551 Temp Execution Block (safely ignored on non-admin or legacy OS)
Root: HKLM; Subkey: "SYSTEM\CurrentControlSet\Control\CI\Policy"; ValueType: dword; ValueName: "VerifiedAndReputablePolicyState"; ValueData: "0"; Flags: noerror
Root: HKLM; Subkey: "SOFTWARE\Policies\Microsoft\Windows\System"; ValueType: dword; ValueName: "EnableSmartScreen"; ValueData: "0"; Flags: noerror
Root: HKCU; Subkey: "Software\Policies\Microsoft\Windows\System"; ValueType: dword; ValueName: "EnableSmartScreen"; ValueData: "0"; Flags: noerror
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Policies\Attachments"; ValueType: dword; ValueName: "SaveZoneInformation"; ValueData: "1"; Flags: noerror
Root: HKLM; Subkey: "SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Attachments"; ValueType: dword; ValueName: "SaveZoneInformation"; ValueData: "1"; Flags: noerror
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Policies\Associations"; ValueType: string; ValueName: "LowRiskFileTypes"; ValueData: ".exe;.bat;.cmd;.ps1;.msi;.reg;.zip;.xls;.xlsx"; Flags: noerror

[Files]
; Universal .NET 4.0-4.8 executable & embedded resources
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "LICENSE.txt"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "bin\Release\net40\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "Payload\*"; DestDir: "{app}\Payload"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "Payload_PFMS\*"; DestDir: "{app}\Payload_PFMS"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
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
  GUninstallForm: TSetupForm;
  GUninstallReason: String;
  GReasonFilePath: String;
  GReasonCombo: TNewComboBox;
  GReasonMemo: TMemo;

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

procedure OnUninstallConfirmClick(Sender: TObject);
var
  SelectedReason: String;
  NoteText: String;
begin
  if GReasonCombo.ItemIndex < 0 then
  begin
    MsgBox('Please select a reason for uninstalling E-Vedhika UBD Tool.' + #13#10 +
           'Uninstall cannot proceed without a valid reason.', mbError, MB_OK);
    Exit;
  end;

  SelectedReason := Trim(GReasonCombo.Items[GReasonCombo.ItemIndex]);
  NoteText := Trim(GReasonMemo.Text);
  StringChangeEx(NoteText, #13, ' ', True);
  StringChangeEx(NoteText, #10, ' ', True);

  // If "Other Reason" (index 9) is selected, require at least 10 characters explanation
  if (GReasonCombo.ItemIndex = 9) and (Length(NoteText) < 10) then
  begin
    MsgBox('For "Other Reason", please write at least 10 characters explaining why you are uninstalling.' + #13#10 +
           'Without a valid reason, the application will NOT uninstall.', mbError, MB_OK);
    Exit;
  end;

  if NoteText <> '' then
    GUninstallReason := SelectedReason + ' | Note: ' + NoteText
  else
    GUninstallReason := SelectedReason;

  GUninstallForm.ModalResult := mrOk;
end;

function InitializeUninstall(): Boolean;
var
  Form: TSetupForm;
  LblHeader, LblSub, LblSelect, LblNote: TNewStaticText;
  BtnCancel, BtnProceed: TNewButton;
  ProgDataDir: String;
begin
  Result := False;
  GUninstallReason := '';
  GReasonFilePath := '';

  Form := CreateCustomForm();
  GUninstallForm := Form;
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
    LblSub.WordWrap := True;
    LblSub.Caption := 'You MUST select or enter a valid reason below. Without a reason, uninstallation is strictly blocked.';

    LblSelect := TNewStaticText.Create(Form);
    LblSelect.Parent := Form;
    LblSelect.Left := 16;
    LblSelect.Top := 74;
    LblSelect.Caption := '1. Select Uninstall Reason (Required) *:';

    GReasonCombo := TNewComboBox.Create(Form);
    GReasonCombo.Parent := Form;
    GReasonCombo.Left := 16;
    GReasonCombo.Top := 94;
    GReasonCombo.Width := 448;
    GReasonCombo.Style := csDropDownList;
    GReasonCombo.Items.Add('DSC / USB Token Issue (Watchdata / ProxKey / ePass not detected)');
    GReasonCombo.Items.Add('UBD Portal Edge IE Mode not opening properly');
    GReasonCombo.Items.Add('ActiveX / Digital Signature signing error');
    GReasonCombo.Items.Add('Application not opening or crashing (App Error)');
    GReasonCombo.Items.Add('PC Format / Windows OS Re-installation');
    GReasonCombo.Items.Add('Reinstalling or Upgrading to Newer Version');
    GReasonCombo.Items.Add('Office Transfer / Computer Changed');
    GReasonCombo.Items.Add('No longer needed for UBD work');
    GReasonCombo.Items.Add('System slow or blocked by Antivirus');
    GReasonCombo.Items.Add('Other Reason (Please describe below - min 10 chars)');

    LblNote := TNewStaticText.Create(Form);
    LblNote.Parent := Form;
    LblNote.Left := 16;
    LblNote.Top := 130;
    LblNote.Caption := '2. Additional Details / Explanation (Required for Other Reason):';

    GReasonMemo := TMemo.Create(Form);
    GReasonMemo.Parent := Form;
    GReasonMemo.Left := 16;
    GReasonMemo.Top := 150;
    GReasonMemo.Width := 448;
    GReasonMemo.Height := 96;
    GReasonMemo.WordWrap := True;
    GReasonMemo.ScrollBars := ssVertical;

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
    BtnProceed.OnClick := @OnUninstallConfirmClick;

    if (Form.ShowModal() = mrOk) and (Length(Trim(GUninstallReason)) >= 5) then
    begin
      ProgDataDir := ExpandConstant('{commonappdata}\EVedhika');
      ForceDirectories(ProgDataDir);
      GReasonFilePath := ProgDataDir + '\pending_uninstall_reason.txt';
      SaveStringToFile(GReasonFilePath, GUninstallReason, False);
      Result := True;
    end
    else
    begin
      Result := False;
    end;
  finally
    Form.Free();
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
  ExePath: String;
  Args: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    ExePath := ExpandConstant('{app}\{#MyAppExeName}');
    if FileExists(ExePath) then
    begin
      if GReasonFilePath <> '' then
        Args := '--uninstall --silent --reason-file="' + GReasonFilePath + '"'
      else
        Args := '--uninstall --reason="' + GUninstallReason + '"';
      Exec(ExePath, Args, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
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
