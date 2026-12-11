param(
    [Parameter(Mandatory = $true)][string]$MainExePath,
    [Parameter(Mandatory = $true)][string]$InstallerExePath,
    [Parameter(Mandatory = $true)][string]$ExpectedSha256,
    [Parameter(Mandatory = $true)][string]$ExpectedThumbprint
)

$ErrorActionPreference = 'Stop'
$env:EVEDHIKA_CI_TEST = '1'

$resultsDir = Join-Path (Get-Location) "test-results"
if (-not (Test-Path $resultsDir)) { New-Item -ItemType Directory -Path $resultsDir -Force | Out-Null }
$summaryFile = Join-Path $resultsDir "automated_test_summary.txt"
$testLog = New-Object System.Collections.Generic.List[string]

function Log-Test {
    param([string]$Message)
    $line = "[$(Get-Date -Format 'HH:mm:ss')] $Message"
    Write-Host $line
    $testLog.Add($line)
}

function Assert-Condition {
    param([bool]$Condition, [string]$PassMessage, [string]$FailMessage)
    if ($Condition) {
        Log-Test "PASS: $PassMessage"
    } else {
        Log-Test "FAIL: $FailMessage"
        $testLog | Out-File -FilePath $summaryFile -Encoding utf8
        throw $FailMessage
    }
}

try {
    Log-Test "=== E-Vedhika Automated Build & Installation Test Suite Starting ==="

    # ------------------------------------------------------------------
    # TEST 1: Version Consistency, Signatures & Security Policy Audit
    # ------------------------------------------------------------------
    Assert-Condition (Test-Path $MainExePath) "Main executable present at $MainExePath" "Missing main executable: $MainExePath"
    Assert-Condition (Test-Path $InstallerExePath) "Setup installer present at $InstallerExePath" "Missing setup installer: $InstallerExePath"

    $actualHash = (Get-FileHash -Path $InstallerExePath -Algorithm SHA256).Hash.ToLowerInvariant()
    Assert-Condition ($actualHash -eq $ExpectedSha256.ToLowerInvariant()) `
        "Installer SHA-256 matches build metadata ($actualHash)" `
        "Installer SHA-256 mismatch: expected=$ExpectedSha256 actual=$actualHash"

    $sig = Get-AuthenticodeSignature -FilePath $InstallerExePath
    $sigThumb = if ($sig.SignerCertificate) { $sig.SignerCertificate.Thumbprint.ToUpperInvariant() } else { "" }
    Assert-Condition ($sigThumb -eq $ExpectedThumbprint.ToUpperInvariant() -and $sig.Status -ne 'HashMismatch' -and $sig.Status -ne 'NotSigned') `
        "Installer Authenticode signature matches publisher thumbprint ($sigThumb)" `
        "Installer Authenticode signature check failed: thumb=$sigThumb status=$($sig.Status)"

    # Static Security Audit: verify SmartScreen / Antivirus are NEVER disabled in installer or security modules
    $issContent = Get-Content "csharp_solution\EVedhikaUBDDeploymentTool\EVedhikaUBDDeploymentTool_Setup.iss" -Raw
    $browserSecContent = Get-Content "csharp_solution\EVedhikaUBDDeploymentTool\Engine\BrowserSecurityEngine.cs" -Raw
    $avContent = Get-Content "csharp_solution\EVedhikaUBDDeploymentTool\Helpers\AntivirusResolver.cs" -Raw
    Assert-Condition ($issContent -notmatch 'EnableSmartScreen|VerifiedAndReputablePolicyState|SaveZoneInformation') `
        "Inno Setup script does not disable SmartScreen or Attachment Manager" `
        "SECURITY POLICY VIOLATION in .iss: found SmartScreen/Zone disable entry"
    Assert-Condition ($browserSecContent -notmatch 'SmartScreenEnabled|SafeBrowsingProtectionLevel|VerifiedAndReputablePolicyState|Exclusions\\Paths') `
        "BrowserSecurityEngine does not disable SmartScreen, SafeBrowsing, or Defender" `
        "SECURITY POLICY VIOLATION in BrowserSecurityEngine.cs"
    Assert-Condition ($avContent -notmatch 'Add-MpPreference') `
        "AntivirusResolver does not inject Defender exclusions" `
        "SECURITY POLICY VIOLATION in AntivirusResolver.cs: found Add-MpPreference"

    # Verify version synchronization across manifests & source
    foreach ($manifestPath in @("public/version.json", "public/api/version.json", "public/exe/api/version.json")) {
        $m = Get-Content $manifestPath -Raw | ConvertFrom-Json
        Assert-Condition ($m.latestVersion -eq "v1.1.1" -and $m.versionCode -eq 10101 -and $m.latestResourceBuild -eq "2026.12.R10") `
            "$manifestPath synced (v1.1.1 / 10101 / 2026.12.R10)" `
            "$manifestPath out of sync: $($m.latestVersion) / $($m.versionCode) / $($m.latestResourceBuild)"
    }

    # ------------------------------------------------------------------
    # TEST 2: C# Runtime Security, Tamper Rejection & Rollback Unit Test
    # ------------------------------------------------------------------
    $ciSelfProc = Start-Process -FilePath $MainExePath -ArgumentList "--ci-self-test" -Wait -PassThru -NoNewWindow
    $selfTestLog = Join-Path $env:TEMP "evedhika_ci_selftest.log"
    if (Test-Path $selfTestLog) {
        Get-Content $selfTestLog | ForEach-Object { Log-Test "  [CI-SELF] $_" }
    }
    Assert-Condition ($ciSelfProc.ExitCode -eq 0) `
        "C# --ci-self-test passed (OS/TLS detection, signed pass, tamper reject, rollback snapshot)" `
        "C# --ci-self-test failed with exit code $($ciSelfProc.ExitCode)"

    # Clean up runner state before clean Fresh Install test
    $progDataDir = "C:\ProgramData\EVedhika"
    if (Test-Path $progDataDir) { Remove-Item -Path $progDataDir -Recurse -Force -ErrorAction SilentlyContinue }
    foreach ($pfDir in @("C:\Program Files (x86)\E-Vedhika UBD Tool", "C:\Program Files\E-Vedhika UBD Tool")) {
        if (Test-Path $pfDir) { Remove-Item -Path $pfDir -Recurse -Force -ErrorAction SilentlyContinue }
    }

    # ------------------------------------------------------------------
    # TEST 3: Fresh Silent Installation + Security Preservation + Launch
    # ------------------------------------------------------------------
    $smartScreenBefore = (Get-ItemProperty -Path "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" -Name "EnableSmartScreen" -ErrorAction SilentlyContinue).EnableSmartScreen
    $freshLog = Join-Path $resultsDir "fresh_install.log"
    $freshProc = Start-Process -FilePath $InstallerExePath -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /LOG=`"$freshLog`"" -Wait -PassThru
    Assert-Condition ($freshProc.ExitCode -eq 0) `
        "Fresh silent installation succeeded (ExitCode=0)" `
        "Fresh silent installation failed with ExitCode=$($freshProc.ExitCode)"

    $smartScreenAfter = (Get-ItemProperty -Path "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" -Name "EnableSmartScreen" -ErrorAction SilentlyContinue).EnableSmartScreen
    Assert-Condition ($smartScreenBefore -eq $smartScreenAfter) `
        "Windows SmartScreen registry state unchanged after install" `
        "Installer altered Windows SmartScreen policy ($smartScreenBefore -> $smartScreenAfter)"

    $installedDirs = @(@("C:\Program Files\E-Vedhika UBD Tool", "C:\Program Files (x86)\E-Vedhika UBD Tool") | Where-Object { Test-Path (Join-Path $_ "EVedhikaUBDDeploymentTool.exe") })
    Assert-Condition ($installedDirs.Count -eq 1) `
        "Strictly 1 installation directory created ($($installedDirs -join ', '))" `
        "Expected 1 installation directory, found $($installedDirs.Count): $($installedDirs -join ', ')"

    $installedExe = Join-Path $installedDirs[0] "EVedhikaUBDDeploymentTool.exe"
    $exeFileVer = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($installedExe).FileVersion
    Assert-Condition ($exeFileVer -eq "1.1.1.0") `
        "Installed binary FileVersion is 1.1.1.0" `
        "Installed binary FileVersion mismatch: $exeFileVer"

    $uninstallPaths = @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\{8A9C8F3E-4B2D-4C5A-9E7F-1D6B8A9C0D4F}_is1"
    )
    $foundUninstall = $uninstallPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    Assert-Condition (-not [string]::IsNullOrEmpty($foundUninstall)) `
        "Official Control Panel uninstall entry registered ($foundUninstall)" `
        "Missing official Control Panel uninstall entry after fresh install"

    $deskLnk = @(@("$env:PUBLIC\Desktop\E-Vedhika UBD Tool.lnk", "$env:USERPROFILE\Desktop\E-Vedhika UBD Tool.lnk") | Where-Object { Test-Path $_ })
    Assert-Condition ($deskLnk.Count -eq 1) `
        "Strictly 1 Desktop shortcut present ($($deskLnk[0]))" `
        "Expected 1 Desktop shortcut, found $($deskLnk.Count)"

    # Launch installed EXE in CI silent GUI smoke mode (auto-exits cleanly after MainForm init)
    $guiProc = Start-Process -FilePath $installedExe -ArgumentList "-silent" -Wait -PassThru
    Assert-Condition ($guiProc.ExitCode -eq 0) `
        "Installed MainForm application launched and exited cleanly (ExitCode=0)" `
        "Installed application failed launch/exit (ExitCode=$($guiProc.ExitCode))"

    $crashLog = Join-Path $installedDirs[0] "EVedhika_CrashLog.txt"
    Assert-Condition (-not (Test-Path $crashLog)) `
        "Zero startup crash logs detected" `
        "Startup crash log generated at $crashLog"

    # ------------------------------------------------------------------
    # TEST 4: Old-Version Direct Upgrade & Data Preservation Test
    # ------------------------------------------------------------------
    # Uninstall fresh test first, then simulate an existing v1.0.9 installation in x86 dir
    $uninsExe = (Get-ItemProperty -Path $foundUninstall).UninstallString.Trim('"')
    if (Test-Path $uninsExe) {
        Start-Process -FilePath $uninsExe -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART" -Wait | Out-Null
    }
    if (Test-Path $progDataDir) { Remove-Item -Path $progDataDir -Recurse -Force -ErrorAction SilentlyContinue }
    foreach ($pfDir in @("C:\Program Files (x86)\E-Vedhika UBD Tool", "C:\Program Files\E-Vedhika UBD Tool")) {
        if (Test-Path $pfDir) { Remove-Item -Path $pfDir -Recurse -Force -ErrorAction SilentlyContinue }
    }

    $legacyDir = "C:\Program Files (x86)\E-Vedhika UBD Tool"
    New-Item -ItemType Directory -Path $legacyDir -Force | Out-Null
    Copy-Item -Path $MainExePath -Destination (Join-Path $legacyDir "EVedhikaUBDDeploymentTool.exe") -Force

    # Legacy uninstall registry key from old version (different key name)
    $legacyReg = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\EVedhikaUBDTool"
    New-Item -Path $legacyReg -Force | Out-Null
    Set-ItemProperty -Path $legacyReg -Name "DisplayName" -Value "E-Vedhika UBD Tool"
    Set-ItemProperty -Path $legacyReg -Name "DisplayVersion" -Value "1.0.9"
    Set-ItemProperty -Path $legacyReg -Name "InstallLocation" -Value $legacyDir

    # Seed user Device ID, Device Auth Key, Office Profile, License Cache, and Reports
    New-Item -ItemType Directory -Path "$progDataDir\Reports" -Force | Out-Null
    $seedId = "EVD-PC-LEGACY-9901"
    $seedAuthKey = "a1b2c3d4e5f60708091011121314151617181920212223242526272829303132"
    $seedProfile = "STATE=Telangana`r`nDISTRICT=Warangal`r`nOFFICE=Test GP Legacy"
    $seedLicense = '{"isAllowed":true,"mode":"FREE_FOR_ALL","cachedAt":"2026-12-01T10:00:00Z"}'
    $seedReport = "UBD_TEST_REPORT_PRESERVED_OK"

    Set-Content -Path "$progDataDir\install_id.txt" -Value $seedId -NoNewline -Encoding UTF8
    Set-Content -Path "$progDataDir\device_auth.key" -Value $seedAuthKey -NoNewline -Encoding Ascii
    Set-Content -Path "$progDataDir\office_profile.txt" -Value $seedProfile -NoNewline -Encoding UTF8
    Set-Content -Path "$progDataDir\license_cache.json" -Value $seedLicense -NoNewline -Encoding UTF8
    Set-Content -Path "$progDataDir\Reports\legacy_report.txt" -Value $seedReport -NoNewline -Encoding UTF8

    $upgradeLog = Join-Path $resultsDir "upgrade_install.log"
    $upgProc = Start-Process -FilePath $InstallerExePath -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /LOG=`"$upgradeLog`"" -Wait -PassThru
    Assert-Condition ($upgProc.ExitCode -eq 0) `
        "Old-version (v1.0.9) direct silent upgrade completed (ExitCode=0)" `
        "Old-version silent upgrade failed (ExitCode=$($upgProc.ExitCode))"

    $upgDirs = @(@("C:\Program Files\E-Vedhika UBD Tool", "C:\Program Files (x86)\E-Vedhika UBD Tool") | Where-Object { Test-Path (Join-Path $_ "EVedhikaUBDDeploymentTool.exe") })
    Assert-Condition ($upgDirs.Count -eq 1 -and $upgDirs[0] -eq $legacyDir) `
        "Upgraded strictly in-place at existing legacy folder ($legacyDir) with zero duplicate installs" `
        "Upgrade created duplicate or mismatched path: $($upgDirs -join ', ')"

    Assert-Condition (-not (Test-Path $legacyReg)) `
        "Legacy Control Panel entry purged (zero duplicate Control Panel entries)" `
        "Legacy Control Panel entry EVedhikaUBDTool was not cleaned up"

    Assert-Condition ((Get-Content "$progDataDir\install_id.txt" -Raw) -eq $seedId) "Preserved install_id.txt byte-for-byte" "install_id.txt modified during upgrade!"
    Assert-Condition ((Get-Content "$progDataDir\device_auth.key" -Raw) -eq $seedAuthKey) "Preserved device_auth.key byte-for-byte" "device_auth.key modified during upgrade!"
    Assert-Condition ((Get-Content "$progDataDir\office_profile.txt" -Raw) -eq $seedProfile) "Preserved office_profile.txt byte-for-byte" "office_profile.txt modified during upgrade!"
    Assert-Condition ((Get-Content "$progDataDir\license_cache.json" -Raw) -eq $seedLicense) "Preserved license_cache.json byte-for-byte" "license_cache.json modified during upgrade!"
    Assert-Condition ((Get-Content "$progDataDir\Reports\legacy_report.txt" -Raw) -eq $seedReport) "Preserved existing Reports folder" "Reports folder modified during upgrade!"

    Assert-Condition (Test-Path "$progDataDir\pre_setup_previous_version.txt") `
        "Captured previous version before setup overwrite ($((Get-Content "$progDataDir\pre_setup_previous_version.txt" -Raw).Trim()))" `
        "pre_setup_previous_version.txt missing after upgrade"

    # ------------------------------------------------------------------
    # TEST 5: Failed Update Automatic Rollback Recovery Test
    # ------------------------------------------------------------------
    $upgradedExe = Join-Path $legacyDir "EVedhikaUBDDeploymentTool.exe"
    $rollbackDir = Join-Path $progDataDir "Rollback"
    New-Item -ItemType Directory -Path $rollbackDir -Force | Out-Null
    Copy-Item -Path $upgradedExe -Destination (Join-Path $rollbackDir "EVedhikaUBDDeploymentTool.exe.bak") -Force

    # Simulate pending OTA to v9.9.9 where installer failed (exit code 5) and restored working EXE
    $otaTempDir = Join-Path $env:TEMP "EVedhika_Update"
    New-Item -ItemType Directory -Path $otaTempDir -Force | Out-Null
    Set-Content -Path (Join-Path $otaTempDir "update_pending_state.json") -Value '{"isUpdateJustCompleted":true,"prevVersion":"v1.1.1","currVersion":"v9.9.9","prevBuild":"2026.12.R10","currBuild":"2099.01.R1"}' -Encoding UTF8
    Set-Content -Path (Join-Path $progDataDir "last_update_failed.flag") -Value "SETUP_FAILED_EXIT=5" -Encoding UTF8

    $rbProc = Start-Process -FilePath $upgradedExe -ArgumentList "--ci-verify-rollback" -Wait -PassThru
    Assert-Condition ($rbProc.ExitCode -eq 0) `
        "Rollback recovery verification ran cleanly (ExitCode=0)" `
        "Rollback verification failed (ExitCode=$($rbProc.ExitCode))"

    $histLogPath = Join-Path $legacyDir "update_history.log"
    $histContent = if (Test-Path $histLogPath) { Get-Content $histLogPath -Raw } else { "" }
    Assert-Condition ($histContent -match 'ROLLED_BACK' -and $histContent -notmatch '-> v9\.9\.9.*COMPLETED_100_VERIFIED') `
        "Rollback accurately recorded ROLLED_BACK status (never false Update Success)" `
        "Rollback history invalid or falsely marked failed update as success: $histContent"

    Assert-Condition (-not (Test-Path (Join-Path $progDataDir "last_update_failed.flag"))) `
        "Rollback failure flag consumed and cleared cleanly after recovery" `
        "last_update_failed.flag was not cleared after rollback recovery"

    Assert-Condition ((Get-Content "$progDataDir\install_id.txt" -Raw) -eq $seedId -and (Get-Content "$progDataDir\license_cache.json" -Raw) -eq $seedLicense) `
        "Critical Device ID & License data preserved after failed update rollback" `
        "Critical user data lost after failed update rollback"

    Log-Test "=== ALL AUTOMATED TESTS PASSED SUCCESSFULLY ==="
    $testLog | Out-File -FilePath $summaryFile -Encoding utf8
    exit 0
}
catch {
    Log-Test "FATAL TEST FAILURE: $($_.Exception.Message)"
    Write-Host "::error::E-Vedhika Automated Tests Failed: $($_.Exception.Message)"
    $testLog | Out-File -FilePath $summaryFile -Encoding utf8
    exit 1
}
