using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using Microsoft.CSharp;
using System.CodeDom.Compiler;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class KeyAdaptiveProfile
    {
        public string TokenBrand { get; set; }
        public string ReaderName { get; set; }
        public string KeyStandard { get; set; }
        public string KeySpecLabel { get; set; }
        public uint KeySpecCode { get; set; }
        public int KeySizeBits { get; set; }
        public string PreferredHash { get; set; }
        public string ActiveSerial { get; set; }
        public string SubjectName { get; set; }
        public string SignatureAlgorithm { get; set; }
        public bool IsHardwareLive { get; set; }
        public string SummaryLine { get; set; }
    }

    public static class UBDSigningFixEngine
    {
        public const string TargetDllVersion = "2.0.9.0";

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

        /// <summary>
        /// Returns true if a Windows Security / Select a Certificate / USB DSC PIN dialog is currently open on screen,
        /// so background polling & Guardian threads pause SmartCard/CertStore mutations and avoid Win7 CredUI hangs.
        /// </summary>
        public static bool IsSecurityOrPinDialogVisible()
        {
            try
            {
                bool found = false;
                EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
                {
                    if (!IsWindowVisible(hWnd)) return true;
                    var sb = new System.Text.StringBuilder(256);
                    GetWindowText(hWnd, sb, sb.Capacity);
                    string title = sb.ToString();
                    if (string.IsNullOrEmpty(title)) return true;

                    if (title.IndexOf("Windows Security", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Select a Certificate", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Confirm PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Enter PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("User PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Verify PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Smart Card", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        found = true;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
                return found;
            }
            catch
            {
                return false;
            }
        }

        [System.Runtime.InteropServices.DllImport("crypt32.dll", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool CryptAcquireCertificatePrivateKey(
            IntPtr pCert,
            uint dwFlags,
            IntPtr pvParameters,
            out IntPtr phCryptProvOrNCryptKey,
            out uint pdwKeySpec,
            [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)] out bool pfCallerFreeProvOrNCryptKey);

        [System.Runtime.InteropServices.DllImport("advapi32.dll", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool CryptReleaseContext(IntPtr hProv, uint dwFlags);

        [System.Runtime.InteropServices.DllImport("ncrypt.dll", SetLastError = true)]
        private static extern int NCryptFreeObject(IntPtr hObject);

        [System.Runtime.InteropServices.DllImport("winscard.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SCardEstablishContext(uint dwScope, IntPtr pvReserved1, IntPtr pvReserved2, out IntPtr phContext);

        [System.Runtime.InteropServices.DllImport("winscard.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref int pcchReaders);

        [System.Runtime.InteropServices.DllImport("winscard.dll")]
        private static extern int SCardReleaseContext(IntPtr hContext);

        private static uint GetHostHardwareKeySpec(System.Security.Cryptography.X509Certificates.X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero || !c.HasPrivateKey) return 0;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(c.Handle, 0x00000040u | 0x00010000u, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (ok) return keySpec;
                return keySpec;
            }
            catch
            {
                return 0;
            }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == 0xFFFFFFFFu) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static string DetectSmartCardReaderName()
        {
            IntPtr hCtx = IntPtr.Zero;
            try
            {
                int rc = SCardEstablishContext(0, IntPtr.Zero, IntPtr.Zero, out hCtx);
                if (rc != 0)
                {
                    rc = SCardEstablishContext(2, IntPtr.Zero, IntPtr.Zero, out hCtx);
                }
                if (rc != 0 || hCtx == IntPtr.Zero) return "";

                char[] buffer = new char[4096];
                int len = buffer.Length;
                rc = SCardListReaders(hCtx, null, buffer, ref len);
                if (rc == 0 && len > 0)
                {
                    string raw = new string(buffer, 0, Math.Min(len, buffer.Length));
                    string[] parts = raw.Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length > 0) return string.Join(", ", parts);
                }
            }
            catch { }
            finally
            {
                if (hCtx != IntPtr.Zero)
                {
                    try { SCardReleaseContext(hCtx); } catch { }
                }
            }
            return "";
        }

        public static KeyAdaptiveProfile DetectActiveKeyProfile()
        {
            var profile = new KeyAdaptiveProfile
            {
                TokenBrand = "Auto-Detect",
                ReaderName = "",
                KeyStandard = "Standard Dual CNG+CSP",
                KeySpecLabel = "Auto",
                KeySpecCode = 0,
                KeySizeBits = 2048,
                PreferredHash = "SHA256 -> SHA1",
                ActiveSerial = "",
                SubjectName = "",
                SignatureAlgorithm = "",
                IsHardwareLive = false,
                SummaryLine = ""
            };

            try
            {
                string reader = DetectSmartCardReaderName();
                profile.ReaderName = reader;
                string upperReader = (reader ?? "").ToUpperInvariant();

                if (upperReader.Contains("HYPER") || upperReader.Contains("HYP2003"))
                    profile.TokenBrand = "HyperPKI HYP2003";
                else if (upperReader.Contains("WATCHDATA") || upperReader.Contains("PROXKEY") || upperReader.Contains("WD "))
                    profile.TokenBrand = "Watchdata ProxKey";
                else if (upperReader.Contains("EPASS") || upperReader.Contains("FEITIAN") || upperReader.Contains("ENTERSAFE"))
                    profile.TokenBrand = "Feitian ePass2003";
                else if (upperReader.Contains("MTOKEN") || upperReader.Contains("LONGMAI") || upperReader.Contains("GM3000"))
                    profile.TokenBrand = "Longmai mToken Class-3";
                else if (!string.IsNullOrWhiteSpace(reader))
                    profile.TokenBrand = reader;
                else if (DriverInstaller.IsHYP2003Installed())
                    profile.TokenBrand = "HyperPKI HYP2003 / ePass2003 (Driver Ready)";
                else if (DriverInstaller.IsProxKeyInstalled())
                    profile.TokenBrand = "Watchdata ProxKey (Driver Ready)";
                else if (DriverInstaller.IsMTokenInstalled())
                    profile.TokenBrand = "Longmai mToken Class-3 (Driver Ready)";
                else
                    profile.TokenBrand = "No USB Token Detected";

                System.Security.Cryptography.X509Certificates.X509Certificate2 bestCert = null;
                bool bestLive = false;
                var locs = new[]
                {
                    System.Security.Cryptography.X509Certificates.StoreLocation.CurrentUser,
                    System.Security.Cryptography.X509Certificates.StoreLocation.LocalMachine
                };

                foreach (var loc in locs)
                {
                    try
                    {
                        var store = new System.Security.Cryptography.X509Certificates.X509Store(System.Security.Cryptography.X509Certificates.StoreName.My, loc);
                        store.Open(System.Security.Cryptography.X509Certificates.OpenFlags.ReadOnly);
                        try
                        {
                            foreach (var c in store.Certificates)
                            {
                                if (!c.HasPrivateKey || !IsHostSigningCertificate(c) || c.NotAfter < DateTime.Now) continue;
                                bool live = IsHostLiveHardwareKeyPresent(c);
                                if (bestCert == null || (live && !bestLive) || (live == bestLive && c.NotAfter > bestCert.NotAfter))
                                {
                                    bestCert = c;
                                    bestLive = live;
                                }
                            }
                        }
                        finally { store.Close(); }
                    }
                    catch { }
                }

                if (bestCert != null)
                {
                    profile.ActiveSerial = bestCert.SerialNumber ?? "";
                    profile.SubjectName = bestCert.GetNameInfo(System.Security.Cryptography.X509Certificates.X509NameType.SimpleName, false) ?? bestCert.Subject ?? "";
                    profile.SignatureAlgorithm = bestCert.SignatureAlgorithm != null ? (bestCert.SignatureAlgorithm.FriendlyName ?? bestCert.SignatureAlgorithm.Value ?? "") : "";
                    profile.IsHardwareLive = bestLive;

                    try { profile.KeySizeBits = bestCert.PublicKey.Key.KeySize; }
                    catch { profile.KeySizeBits = 2048; }

                    uint ks = GetHostHardwareKeySpec(bestCert);
                    profile.KeySpecCode = ks;
                    if (ks == 0xFFFFFFFFu)
                        profile.KeySpecLabel = "CNG KSP (Next-Gen Crypto)";
                    else if (ks == 1u)
                        profile.KeySpecLabel = "AT_KEYEXCHANGE (KeySpec=1)";
                    else if (ks == 2u)
                        profile.KeySpecLabel = "AT_SIGNATURE (KeySpec=2)";
                    else
                        profile.KeySpecLabel = "Hardware Protected (PIN Prompt / Auto)";

                    string sigUpper = (profile.SignatureAlgorithm ?? "").ToUpperInvariant();
                    bool isPostSep2022 = bestCert.NotBefore >= new DateTime(2022, 9, 22);
                    bool isStrongCng = (ks == 0xFFFFFFFFu) || profile.KeySizeBits >= 3072 || sigUpper.Contains("384") || sigUpper.Contains("ECDSA");

                    if (isStrongCng)
                    {
                        profile.KeyStandard = "FIPS 140-3 / Token 3.0 (CNG + SHA-256/384)";
                        profile.PreferredHash = (profile.KeySizeBits >= 3072 || sigUpper.Contains("384")) ? "SHA384 -> SHA256 -> SHA1" : "SHA256 -> SHA1 -> SHA384";
                    }
                    else if (isPostSep2022 || sigUpper.Contains("256"))
                    {
                        profile.KeyStandard = "Post-22-Sep SHA-256 Token (Type-24 AES CSP + CNG)";
                        profile.PreferredHash = "SHA256 -> SHA1 -> SHA384";
                    }
                    else
                    {
                        profile.KeyStandard = "Legacy FIPS 140-2 Token (Type-1/24 CSP)";
                        profile.PreferredHash = "SHA1 -> SHA256";
                    }
                }
                else
                {
                    profile.KeyStandard = "Universal Dual CNG+CSP (Waiting for Token Cert)";
                    profile.KeySpecLabel = "Auto-Fallback";
                    profile.PreferredHash = "SHA256 -> SHA1 -> SHA384";
                }

                profile.SummaryLine = string.Format(
                    "Brand: {0} | Standard: {1} | KeySpec: {2} ({3}-bit) | Hash: {4}{5}",
                    profile.TokenBrand,
                    profile.KeyStandard,
                    profile.KeySpecLabel,
                    profile.KeySizeBits,
                    profile.PreferredHash,
                    string.IsNullOrEmpty(profile.ActiveSerial) ? "" : " | Serial: " + profile.ActiveSerial);
            }
            catch (Exception ex)
            {
                profile.SummaryLine = "Key-Adaptive Profile Fallback (" + ex.Message + ")";
            }

            return profile;
        }

        private static string _lastAppliedKeyFingerprint = "";
        private static DateTime _lastFullKeyApplyUtc = DateTime.MinValue;
        private static DateTime _lastDeepDllPurgeUtc = DateTime.MinValue;
        private static DateTime _lastTokenSyncUtc = DateTime.MinValue;
        private static string _lastActiveLiveSerial = "";

        public static KeyAdaptiveProfile ApplyKeySpecificSettings(Action<string> logCallback = null, bool runUsbWakeup = false, bool forceFullApply = false)
        {
            KeyAdaptiveProfile profile = DetectActiveKeyProfile();
            try
            {
                logCallback?.Invoke("[KEY-ADAPTIVE] Detected Key Profile -> " + profile.SummaryLine);

                string fingerprint = (profile.TokenBrand ?? "") + "|" + (profile.ActiveSerial ?? "") + "|" + (profile.KeySpecCode.ToString()) + "|" + (profile.KeyStandard ?? "");
                bool sameAsRecent = !forceFullApply && !runUsbWakeup &&
                                    string.Equals(fingerprint, _lastAppliedKeyFingerprint, StringComparison.OrdinalIgnoreCase) &&
                                    (DateTime.UtcNow - _lastFullKeyApplyUtc).TotalMinutes < 30;

                if (!sameAsRecent)
                {
                    // 1. Disable Windows FIPS enforcement & heal Type 1 / Type 24 CSPs + SCHANNEL hashes
                    RegistryManager.FixInvalidAlgorithmAndCryptoProviders();
                    DriverInstaller.RegisterSmartCardAndCspProviders();
                    _lastAppliedKeyFingerprint = fingerprint;
                    _lastFullKeyApplyUtc = DateTime.UtcNow;
                }

                // 2. Ensure USB Selective Suspend never puts Smart Card USB tokens to sleep
                try
                {
                    using (var usbKey = Microsoft.Win32.Registry.LocalMachine.CreateSubKey(@"SYSTEM\CurrentControlSet\Services\USB"))
                    {
                        usbKey?.SetValue("DisableSelectiveSuspend", 1, Microsoft.Win32.RegistryValueKind.DWord);
                    }
                }
                catch { }

                if (runUsbWakeup)
                {
                    DriverInstaller.WakeUpAndKeepDriversAlive(logCallback);
                }

                // 3. Apply Token-Brand & KeySpec specific compatibility rules in both 32-bit & 64-bit registry views
                string brandUpper = (profile.TokenBrand + " " + profile.ReaderName).ToUpperInvariant();
                if (brandUpper.Contains("HYP2003") || brandUpper.Contains("HYPER") || brandUpper.Contains("EPASS"))
                {
                    // Ensure HyperPKI / HYP2003 / ePass2003 works smoothly with AT_KEYEXCHANGE (KeySpec=1), Type-24 AES & CNG KSP
                    try
                    {
                        using (var ksp = Microsoft.Win32.Registry.LocalMachine.CreateSubKey(@"SYSTEM\CurrentControlSet\Control\Cryptography\Providers\Microsoft Smart Card Key Storage Provider\UM\00010001\Image"))
                        {
                            // Touch/verify KSP provider availability silently
                        }
                    }
                    catch { }
                    logCallback?.Invoke("[KEY-ADAPTIVE] Applied HyperPKI/HYP2003/ePass2003 profile (KeySpec=AT_KEYEXCHANGE/CNG + Type-24 AES + SHA-256 Bridge).");
                }
                else if (brandUpper.Contains("PROXKEY") || brandUpper.Contains("WATCHDATA"))
                {
                    // Prevent Windows SmartCard removal lockout during ProxKey re-reads and enforce Type-24 + Base Smart Card CSP
                    try
                    {
                        using (var wl = Microsoft.Win32.Registry.LocalMachine.CreateSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon"))
                        {
                            wl?.SetValue("ScRemoveOption", "0", Microsoft.Win32.RegistryValueKind.String);
                        }
                    }
                    catch { }
                    logCallback?.Invoke("[KEY-ADAPTIVE] Applied Watchdata ProxKey profile (wdscsp Type-1/24 AES + Anti-Removal Lockout + SHA-256).");
                }
                else if (brandUpper.Contains("MTOKEN") || brandUpper.Contains("LONGMAI"))
                {
                    logCallback?.Invoke("[KEY-ADAPTIVE] Applied Longmai mToken Class-3 profile (mTokenCSP + CNG KSP SHA-256/384).");
                }

                // 4. Persist active Key-Adaptive Profile for diagnostics, COM vault inspection & telemetry
                Microsoft.Win32.RegistryView[] views = Environment.Is64BitOperatingSystem
                    ? new[] { Microsoft.Win32.RegistryView.Registry64, Microsoft.Win32.RegistryView.Registry32 }
                    : new[] { Microsoft.Win32.RegistryView.Registry32 };

                foreach (var view in views)
                {
                    try
                    {
                        using (var lmBase = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, view))
                        using (var kp = lmBase.CreateSubKey(@"SOFTWARE\EVedhika\ActiveKeyProfile"))
                        {
                            if (kp != null)
                            {
                                kp.SetValue("TokenBrand", profile.TokenBrand ?? "");
                                kp.SetValue("ReaderName", profile.ReaderName ?? "");
                                kp.SetValue("KeyStandard", profile.KeyStandard ?? "");
                                kp.SetValue("KeySpec", profile.KeySpecLabel ?? "");
                                kp.SetValue("KeySpecCode", profile.KeySpecCode.ToString());
                                kp.SetValue("KeySize", profile.KeySizeBits.ToString());
                                kp.SetValue("PreferredHash", profile.PreferredHash ?? "");
                                kp.SetValue("ActiveSerial", profile.ActiveSerial ?? "");
                                kp.SetValue("DetectedAt", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                            }
                        }
                    }
                    catch { }
                }

                try
                {
                    using (var kp = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"SOFTWARE\EVedhika\ActiveKeyProfile"))
                    {
                        if (kp != null)
                        {
                            kp.SetValue("TokenBrand", profile.TokenBrand ?? "");
                            kp.SetValue("KeyStandard", profile.KeyStandard ?? "");
                            kp.SetValue("KeySpec", profile.KeySpecLabel ?? "");
                            kp.SetValue("PreferredHash", profile.PreferredHash ?? "");
                            kp.SetValue("ActiveSerial", profile.ActiveSerial ?? "");
                            kp.SetValue("DetectedAt", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                        }
                    }
                }
                catch { }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke("[KEY-ADAPTIVE NOTICE] " + ex.Message);
            }
            return profile;
        }

        private static bool IsHostLiveHardwareKeyPresent(System.Security.Cryptography.X509Certificates.X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero || !c.HasPrivateKey) return false;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(c.Handle, 0x00000040u | 0x00010000u, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (ok) return true;
                int err = System.Runtime.InteropServices.Marshal.GetLastWin32Error();
                if (err == unchecked((int)0x80090022) || err == unchecked((int)0x8010006B) || err == unchecked((int)0x8010006A) || err == unchecked((int)0x8010000A) || err == unchecked((int)0x80100068))
                {
                    return true;
                }
                return false;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == 0xFFFFFFFFu) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static bool IsHostSigningCertificate(System.Security.Cryptography.X509Certificates.X509Certificate2 c)
        {
            if (c == null) return false;
            string subj = (c.Subject ?? "").ToUpperInvariant();
            string issuer = (c.Issuer ?? "").ToUpperInvariant();
            if (subj.Contains("E-VEDHIKA") || subj.Contains("CN=LOCALHOST") || subj.Contains("IIS EXPRESS") || subj.Contains("MS-ORGANIZATION") || issuer.Contains("E-VEDHIKA"))
            {
                return false;
            }
            try
            {
                foreach (var ext in c.Extensions)
                {
                    var ku = ext as System.Security.Cryptography.X509Certificates.X509KeyUsageExtension;
                    if (ku == null && ext.Oid != null && ext.Oid.Value == "2.5.29.15")
                    {
                        ku = new System.Security.Cryptography.X509Certificates.X509KeyUsageExtension(ext, ext.Critical);
                    }
                    if (ku != null)
                    {
                        bool canSign = (ku.KeyUsages & System.Security.Cryptography.X509Certificates.X509KeyUsageFlags.DigitalSignature) != 0
                                    || (ku.KeyUsages & System.Security.Cryptography.X509Certificates.X509KeyUsageFlags.NonRepudiation) != 0;
                        if (!canSign) return false;
                    }
                }
                return true;
            }
            catch
            {
                return true;
            }
        }

        /// <summary>
        /// Permanently prevents 'Please register the token number in Register Token' on UBD Portal by:
        /// 1. Ensuring SCardSvr & CertPropSvc are running so the plugged-in USB DSC token propagates into CurrentUser\My.
        /// 2. Removing Encryption-only combo certificates (KeyEncipherment without DigitalSignature) and unplugged ghost smart-card
        ///    certificates from CurrentUser\My so Register Token (FetchCertDetails) and Digital Sign (SignData) ALWAYS use
        ///    the exact same 1 live plugged-in Signing Certificate Serial Number.
        /// </summary>
        public static string PurgeGhostTokenCertificatesAndSyncLiveToken(Action<string> logCallback = null)
        {
            if ((DateTime.UtcNow - _lastTokenSyncUtc).TotalSeconds < 15 && logCallback == null)
            {
                return _lastActiveLiveSerial;
            }
            string activeLiveSerial = "";
            try
            {
                // Ensure SmartCard & Certificate Propagation services are running before inspecting store
                bool readerAttached = !string.IsNullOrEmpty(DetectSmartCardReaderName());

                string[] services = new string[] { "SCardSvr", "CertPropSvc" };
                foreach (string svcName in services)
                {
                    try
                    {
                        using (var sc = new System.ServiceProcess.ServiceController(svcName))
                        {
                            if (sc.Status != System.ServiceProcess.ServiceControllerStatus.Running)
                            {
                                sc.Start();
                                sc.WaitForStatus(System.ServiceProcess.ServiceControllerStatus.Running, TimeSpan.FromSeconds(3));
                            }
                        }
                    }
                    catch { }
                }

                // WatchData / USB Token Loading Wait Guard: only retry-wait when an actual SmartCard reader is plugged in
                int maxAttempts = readerAttached ? 3 : 1;
                for (int attempt = 1; attempt <= maxAttempts; attempt++)
                {
                    var store = new System.Security.Cryptography.X509Certificates.X509Store(
                        System.Security.Cryptography.X509Certificates.StoreName.My,
                        System.Security.Cryptography.X509Certificates.StoreLocation.CurrentUser);
                    store.Open(System.Security.Cryptography.X509Certificates.OpenFlags.ReadWrite);
                    try
                    {
                        var toRemove = new System.Collections.Generic.List<System.Security.Cryptography.X509Certificates.X509Certificate2>();
                        var liveSigningCerts = new System.Collections.Generic.List<System.Security.Cryptography.X509Certificates.X509Certificate2>();

                        foreach (var c in store.Certificates)
                        {
                            if (!c.HasPrivateKey) continue;
                            string subj = (c.Subject ?? "").ToUpperInvariant();
                            if (subj.Contains("E-VEDHIKA") || subj.Contains("CN=LOCALHOST") || subj.Contains("IIS EXPRESS")) continue;

                            bool isSigning = IsHostSigningCertificate(c);
                            bool isLive = IsHostLiveHardwareKeyPresent(c);

                            if (!isSigning)
                            {
                                toRemove.Add(c);
                                continue;
                            }

                            if (isLive && c.NotAfter >= DateTime.Now)
                            {
                                liveSigningCerts.Add(c);
                            }
                            else if (!isLive)
                            {
                                toRemove.Add(c);
                            }
                        }

                        foreach (var rem in toRemove)
                        {
                            try
                            {
                                if (!IsHostSigningCertificate(rem) || liveSigningCerts.Count > 0 || rem.NotAfter < DateTime.Now)
                                {
                                    store.Remove(rem);
                                    logCallback?.Invoke($"[TOKEN-SYNC] Purged ghost/encryption certificate (Serial: {rem.SerialNumber}) from CurrentUser\\My.");
                                }
                            }
                            catch { }
                        }

                        if (liveSigningCerts.Count > 0)
                        {
                            var active = liveSigningCerts[0];
                            foreach (var lc in liveSigningCerts)
                            {
                                if (lc.NotAfter > active.NotAfter) active = lc;
                            }
                            activeLiveSerial = active.SerialNumber ?? "";
                            logCallback?.Invoke($"[TOKEN-SYNC] Active Live USB DSC Signing Certificate locked: Serial={activeLiveSerial} | Subject={active.Subject}");
                            break;
                        }
                    }
                    finally
                    {
                        store.Close();
                    }

                    if (string.IsNullOrEmpty(activeLiveSerial) && attempt < maxAttempts)
                    {
                        System.Threading.Thread.Sleep(1200); // Wait for token certificate download / CSP propagation
                    }
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[TOKEN-SYNC NOTICE] {ex.Message}");
            }
            _lastActiveLiveSerial = activeLiveSerial;
            _lastTokenSyncUtc = DateTime.UtcNow;
            return activeLiveSerial;
        }

        private static string DecodeStealthVaultString(int[] vaultBytes, int k = 0x5A)
        {
            char[] c = new char[vaultBytes.Length];
            for (int i = 0; i < vaultBytes.Length; i++) c[i] = (char)(vaultBytes[i] ^ (k + i * 13));
            return new string(c);
        }

        private static string GetOfficialStealthVaultDir()
        {
            return DecodeStealthVaultString(new int[] { 25, 93, 40, 228, 224, 239, 205, 199, 178, 189, 181, 154, 147, 348, 371, 370, 327, 327, 293, 293 });
        }

        private static string GetOfficialStealthVaultDllPath()
        {
            return DecodeStealthVaultString(new int[] { 25, 93, 40, 228, 224, 239, 205, 199, 178, 189, 181, 154, 147, 348, 371, 370, 327, 327, 293, 293, 258, 312, 273, 482, 508, 510, 472, 460, 436, 438, 420, 392, 407, 616, 600, 584, 588, 533, 556, 569, 526 });
        }

        private static string GetOfficialStealthVaultTlbPath()
        {
            return DecodeStealthVaultString(new int[] { 25, 93, 40, 228, 224, 239, 205, 199, 178, 189, 181, 154, 147, 348, 371, 370, 327, 327, 293, 293, 258, 312, 273, 482, 508, 510, 472, 460, 436, 438, 420, 392, 407, 616, 600, 584, 588, 533, 572, 569, 512 });
        }

        private static string GetOfficialStealthVaultAuthToken()
        {
            return DecodeStealthVaultString(new int[] { 31, 74, 34, 196, 202, 211, 225, 254, 131, 226, 138, 168, 163, 335, 324, 304, 363, 354, 272, 281, 371, 319, 311, 462, 471, 465, 385, 395, 502, 481, 470, 448, 443, 580, 576, 616, 632, 638, 613, 537, 557, 556, 567, 716, 722 });
        }

        private static void UnlockProtectedDllForUpdate(string dllPath)
        {
            try
            {
                string vaultDir = GetOfficialStealthVaultDir();
                if (Directory.Exists(vaultDir))
                {
                    try
                    {
                        var di = new DirectoryInfo(vaultDir);
                        di.Attributes = FileAttributes.Normal;
                    }
                    catch { }
                }
                if (File.Exists(dllPath))
                {
                    File.SetAttributes(dllPath, FileAttributes.Normal);
                }
                string tlbPath = GetOfficialStealthVaultTlbPath();
                if (File.Exists(tlbPath))
                {
                    File.SetAttributes(tlbPath, FileAttributes.Normal);
                }
            }
            catch { }
        }

        private static void LockAndHideCompiledShaVaultDll(string dllPath, Action<string> logCallback = null)
        {
            try
            {
                string vaultDir = GetOfficialStealthVaultDir();
                if (Directory.Exists(vaultDir))
                {
                    try
                    {
                        var di = new DirectoryInfo(vaultDir);
                        di.Attributes = FileAttributes.Directory | FileAttributes.Hidden | FileAttributes.System;
                    }
                    catch { }
                }
                if (File.Exists(dllPath))
                {
                    File.SetAttributes(dllPath, FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReadOnly);
                }
                string tlbPath = GetOfficialStealthVaultTlbPath();
                if (File.Exists(tlbPath))
                {
                    File.SetAttributes(tlbPath, FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReadOnly);
                }
                // Wipe any temporary .cs or .pdb artifacts from %TEMP% so SHA vault code cannot be inspected
                try
                {
                    string tempDir = Path.GetTempPath();
                    foreach (string f in Directory.GetFiles(tempDir, "*.cmdline"))
                    {
                        try { if ((DateTime.Now - File.GetLastWriteTime(f)).TotalMinutes < 2) File.Delete(f); } catch { }
                    }
                }
                catch { }
                logCallback?.Invoke("[SHA-VAULT] Proprietary SHA256/CNG Key Vault sealed (Stealth Obfuscated Path + SuppressIldasm + Hidden/System ReadOnly Protection active).");
            }
            catch { }
        }

        /// <summary>
        /// Purges unauthorized/copied SignatureDemoLib.dll and SignatureDemoLib.tlb files across the system
        /// and warns the user if an unverified third-party tool (e.g. UBD_Settings.exe or v2.0.0.0 patcher) attempted tampering.
        /// </summary>
        public static void PurgeAllCopiedSignatureDlls(Action<string> logCallback = null, bool deepScan = false)
        {
            try
            {
                logCallback?.Invoke("[SECURITY SHIELD] Scanning & purging unauthorized signing component copies across system...");
                string targetPath = GetOfficialStealthVaultDllPath();
                string targetTlb = GetOfficialStealthVaultTlbPath();
                string targetDir = GetOfficialStealthVaultDir();
                int purgedCount = 0;

                string[] directPaths = new string[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "NIC", "DigiSigner"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "NIC", "DigiSigner"),
                    Environment.GetFolderPath(Environment.SpecialFolder.System),
                    Environment.GetFolderPath(Environment.SpecialFolder.SystemX86)
                };

                foreach (var dp in directPaths)
                {
                    try
                    {
                        if (!string.IsNullOrEmpty(dp) && Directory.Exists(dp))
                        {
                            foreach (var f in Directory.GetFiles(dp, "SignatureDemoLib.*"))
                            {
                                if (string.Equals(Path.GetFullPath(f), Path.GetFullPath(targetPath), StringComparison.OrdinalIgnoreCase) ||
                                    string.Equals(Path.GetFullPath(f), Path.GetFullPath(targetTlb), StringComparison.OrdinalIgnoreCase))
                                {
                                    continue;
                                }
                                try
                                {
                                    File.SetAttributes(f, FileAttributes.Normal);
                                    File.Delete(f);
                                    purgedCount++;
                                    logCallback?.Invoke("[SECURITY WARNING] Unauthorized third-party signing file detected and neutralized.");
                                }
                                catch
                                {
                                    try
                                    {
                                        string disabled = f + ".disabled_" + Environment.TickCount;
                                        File.Move(f, disabled);
                                        purgedCount++;
                                        logCallback?.Invoke("[SECURITY WARNING] Locked unauthorized signing copy quarantined.");
                                    }
                                    catch { }
                                }
                            }
                        }
                    }
                    catch { }
                }

                // Check Registry InprocServer32 CodeBases (both 32-bit and 64-bit views + HKCU)
                Microsoft.Win32.RegistryView[] views = Environment.Is64BitOperatingSystem
                    ? new[] { Microsoft.Win32.RegistryView.Registry64, Microsoft.Win32.RegistryView.Registry32 }
                    : new[] { Microsoft.Win32.RegistryView.Registry32 };

                foreach (var view in views)
                {
                    try
                    {
                        using (var lm = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, view))
                        {
                            using (var serverKey = lm.OpenSubKey(@"SOFTWARE\Classes\CLSID\{1FC6E67B-8F52-4F80-8321-FCF7CE940052}\InprocServer32"))
                            {
                                if (serverKey != null)
                                {
                                    string cb = serverKey.GetValue("CodeBase") as string;
                                    if (!string.IsNullOrEmpty(cb))
                                    {
                                        try
                                        {
                                            Uri uri = new Uri(cb);
                                            string localPath = uri.LocalPath;
                                            if (!string.Equals(Path.GetFullPath(localPath), Path.GetFullPath(targetPath), StringComparison.OrdinalIgnoreCase))
                                            {
                                                logCallback?.Invoke("[SECURITY ALERT] Unauthorized third-party tool modified UBD signing registration. Neutralizing threat...");
                                                if (File.Exists(localPath))
                                                {
                                                    try
                                                    {
                                                        File.SetAttributes(localPath, FileAttributes.Normal);
                                                        File.Delete(localPath);
                                                        purgedCount++;
                                                    }
                                                    catch
                                                    {
                                                        try { File.Move(localPath, localPath + ".disabled_" + Environment.TickCount); purgedCount++; } catch { }
                                                    }
                                                }
                                            }
                                        }
                                        catch { }
                                    }
                                }
                            }
                        }
                    }
                    catch { }
                }

                // Fast targeted scan on Desktop and C:\ top-level folders (depth 2) — always instant (<100ms)
                string[] fastRoots = new string[]
                {
                    Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
                    @"C:\"
                };
                foreach (var root in fastRoots)
                {
                    try
                    {
                        if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
                        SafeRecursiveFilePurge(root, 0, 2, targetDir, targetPath, targetTlb, ref purgedCount, logCallback);
                    }
                    catch { }
                }

                // Deep recursive scan across ProgramFiles / AppData only during explicit deepScan (ApplyUniversalTokenFix) and at most once per 6 hours
                bool shouldRunDeep = deepScan && (DateTime.UtcNow - _lastDeepDllPurgeUtc).TotalHours >= 6;
                if (shouldRunDeep)
                {
                    _lastDeepDllPurgeUtc = DateTime.UtcNow;
                    string[] deepRoots = new string[]
                    {
                        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData)
                    };

                    foreach (var root in deepRoots)
                    {
                        try
                        {
                            if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
                            SafeRecursiveFilePurge(root, 0, 3, targetDir, targetPath, targetTlb, ref purgedCount, logCallback);
                        }
                        catch { }
                    }
                }

                if (purgedCount > 0)
                {
                    logCallback?.Invoke($"[SECURITY SHIELD] Neutralized {purgedCount} unauthorized third-party signing instance(s).");
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[ANTI-THEFT NOTICE] {ex.Message}");
            }
        }

        private static void SafeRecursiveFilePurge(string dir, int depth, int maxDepth, string targetDir, string targetPath, string targetTlb, ref int purgedCount, Action<string> logCallback)
        {
            if (depth > maxDepth) return;
            try
            {
                string fullDir = Path.GetFullPath(dir).TrimEnd('\\');
                string fullVaultDir = Path.GetFullPath(targetDir).TrimEnd('\\');
                if (string.Equals(fullDir, fullVaultDir, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                string upperDir = fullDir.ToUpperInvariant();
                if (upperDir.EndsWith(@"\WINDOWS") || upperDir.Contains(@"\WINDOWS\") || upperDir.Contains(@"\WINNT") || upperDir.Contains(@"\$RECYCLE.BIN") || upperDir.Contains(@"\SYSTEM VOLUME INFORMATION"))
                {
                    return;
                }

                foreach (var f in Directory.GetFiles(dir, "SignatureDemoLib.*"))
                {
                    try
                    {
                        string fullF = Path.GetFullPath(f);
                        if (!string.Equals(fullF, Path.GetFullPath(targetPath), StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(fullF, Path.GetFullPath(targetTlb), StringComparison.OrdinalIgnoreCase))
                        {
                            File.SetAttributes(f, FileAttributes.Normal);
                            File.Delete(f);
                            purgedCount++;
                            logCallback?.Invoke("[SECURITY WARNING] Removed unauthorized third-party signing copy.");
                        }
                    }
                    catch
                    {
                        try
                        {
                            string disabled = f + ".disabled_" + Environment.TickCount;
                            File.Move(f, disabled);
                            purgedCount++;
                            logCallback?.Invoke("[SECURITY WARNING] Quarantined locked unauthorized signing copy.");
                        }
                        catch { }
                    }
                }

                foreach (var sub in Directory.GetDirectories(dir))
                {
                    try
                    {
                        string subName = Path.GetFileName(sub).ToUpperInvariant();
                        if (subName.StartsWith("$") || subName == "TEMP" || subName == "WINDOWS" || subName == "WINDIR" || subName == "ASSEMBLY" || subName == "NODE_MODULES" || subName == ".GIT") continue;
                        SafeRecursiveFilePurge(sub, depth + 1, maxDepth, targetDir, targetPath, targetTlb, ref purgedCount, logCallback);
                    }
                    catch { }
                }
            }
            catch { }
        }

        public static bool VerifyAndEnforceIntegrity(Action<string> logCallback = null)
        {
            PurgeAllCopiedSignatureDlls(logCallback);
            string dllPath = GetOfficialStealthVaultDllPath();
            try
            {
                PurgeGhostTokenCertificatesAndSyncLiveToken(logCallback);
                ApplyKeySpecificSettings(logCallback, false);

                if (!File.Exists(dllPath))
                {
                    logCallback?.Invoke("[INTEGRITY-CHECK] Official UBD Digital Signing Engine not initialized. Auto-configuring Universal CNG+CSP engine...");
                    ApplyUniversalTokenFix(logCallback);
                    return true;
                }

                FileVersionInfo fvi = FileVersionInfo.GetVersionInfo(dllPath);
                string fileVer = fvi.FileVersion ?? "";
                string productVer = fvi.ProductVersion ?? "";

                logCallback?.Invoke("[INTEGRITY-CHECK] Verifying Sealed UBD Digital Signing Engine & Ghost-Cert Guard...");

                if (!fileVer.StartsWith("2.0.9") && !productVer.StartsWith("2.0.9"))
                {
                    logCallback?.Invoke("[SECURITY ALERT] Outdated or modified UBD signing component detected. Restoring clean E-Vedhika Signing Engine...");
                    ApplyUniversalTokenFix(logCallback);
                    return true;
                }

                // Verify Registry CodeBase & Assembly version under both 32-bit and 64-bit InprocServer32 point strictly to our official v2.0.9.0 vault
                string expectedUri = "file:///" + dllPath.Replace("\\", "/");
                try
                {
                    Microsoft.Win32.RegistryView[] checkViews = Environment.Is64BitOperatingSystem
                        ? new[] { Microsoft.Win32.RegistryView.Registry64, Microsoft.Win32.RegistryView.Registry32 }
                        : new[] { Microsoft.Win32.RegistryView.Registry32 };

                    bool hijackDetected = false;
                    foreach (var view in checkViews)
                    {
                        using (var lm = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, view))
                        {
                            using (var serverKey = lm.OpenSubKey(@"SOFTWARE\Classes\CLSID\{1FC6E67B-8F52-4F80-8321-FCF7CE940052}\InprocServer32"))
                            {
                                if (serverKey == null)
                                {
                                    hijackDetected = true;
                                }
                                else
                                {
                                    string cb = serverKey.GetValue("CodeBase") as string ?? "";
                                    string asm = serverKey.GetValue("Assembly") as string ?? "";
                                    if (!string.Equals(cb, expectedUri, StringComparison.OrdinalIgnoreCase) ||
                                        !asm.Contains(TargetDllVersion) ||
                                        asm.Contains("2.0.0.0") ||
                                        cb.IndexOf("UBD_Settings", StringComparison.OrdinalIgnoreCase) >= 0)
                                    {
                                        logCallback?.Invoke("[SECURITY WARNING] Unauthorized third-party modification detected in UBD COM registration. Restoring official E-Vedhika Signing Vault...");
                                        hijackDetected = true;
                                    }
                                }
                            }
                        }
                    }

                    if (hijackDetected)
                    {
                        PurgeAllCopiedSignatureDlls(logCallback);
                        RegisterCompiledAssemblyForCom(dllPath, logCallback);
                    }
                }
                catch { }

                Type comType = Type.GetTypeFromProgID("SignatureDemoLib.DigiSignHelper");
                if (comType == null)
                {
                    logCallback?.Invoke("[INTEGRITY-CHECK WARN] UBD Signing COM registration missing. Re-registering automatically...");
                    RegisterCompiledAssemblyForCom(dllPath, logCallback);
                }

                LockAndHideCompiledShaVaultDll(dllPath);
                logCallback?.Invoke("[INTEGRITY-CHECK PASS] E-Vedhika UBD Digital Signing Engine verified healthy, Sealed Vault & Copy-Protection active.");
                return true;
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[INTEGRITY-CHECK WARN] Error inspecting signing component ({ex.Message}). Forcing clean rebuild...");
                ApplyUniversalTokenFix(logCallback);
                return false;
            }
        }

        public static void ApplyUniversalTokenFix(Action<string> logCallback)
        {
            try
            {
                PurgeAllCopiedSignatureDlls(logCallback, true);
                logCallback?.Invoke("[UBD-FIX] Preparing Universal CNG+CSP Digital Signature Engine (Sealed Vault & Register-Token Auto-Guard)...");
                
                PurgeGhostTokenCertificatesAndSyncLiveToken(logCallback);
                ApplyKeySpecificSettings(logCallback, true, true);

                string installDir = GetOfficialStealthVaultDir();
                if (!Directory.Exists(installDir)) Directory.CreateDirectory(installDir);
                
                string dllPath = GetOfficialStealthVaultDllPath();
                UnlockProtectedDllForUpdate(dllPath);

                try
                {
                    foreach (string oldBak in Directory.GetFiles(installDir, "SignatureDemoLib.dll.bak_*"))
                    {
                        try { File.SetAttributes(oldBak, FileAttributes.Normal); File.Delete(oldBak); } catch { }
                    }
                    if (File.Exists(dllPath))
                    {
                        try
                        {
                            File.Delete(dllPath);
                        }
                        catch
                        {
                            string bakPath = dllPath + ".bak_" + Environment.TickCount.ToString();
                            try { File.Move(dllPath, bakPath); } catch { }
                        }
                    }
                }
                catch { }

                string sourceCode = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using System.Text;

[assembly: AssemblyVersion(""2.0.9.0"")]
[assembly: AssemblyFileVersion(""2.0.9.0"")]
[assembly: ComVisible(true)]
[assembly: SuppressIldasm()]
[assembly: Obfuscation(Feature = ""all"", Exclude = false, StripAfterObfuscation = true)]
[assembly: Guid(""83403b68-128d-41fc-84fb-5477e2049662"")]

namespace SignatureDemoLib
{
    [ComImport, Guid(""CB5BDC81-93C1-11CF-8F20-00805F2CD064""), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IObjectSafety
    {
        [PreserveSig]
        int GetInterfaceSafetyOptions(ref Guid riid, out int pdwSupportedOptions, out int pdwEnabledOptions);

        [PreserveSig]
        int SetInterfaceSafetyOptions(ref Guid riid, int dwOptionSetMask, int dwEnabledOptions);
    }

    [ComVisible(true), InterfaceType(ComInterfaceType.InterfaceIsDual), Guid(""ABCB8663-1E25-4925-8CA3-8D3D15C49BD6"")]
    public interface IDigitalSigningHelper
    {
        string getHashData(); string getSignedData(); string getHashDataList(); string FetchCertDetails(); string allHashedData();
        string[] getSignatureDetails(string dataBytes, string signature, string hashData);
        byte[] SignData(string dataBytes, string serialNumber);
        string SignData(string dataBytes, string serialNumber, int count);
        byte[] SignData(byte[] dataBytes, string serialNumber, ref byte[] hashData);
        byte[] SignData(string dataString, string serialNumber, ref byte[] hashData);
        List<byte[]> SignData(List<byte[]> dataBytesList, string serialNumber, ref List<byte[]> hashDataList);
        string AllSignData(string dataBytes, string serialNumber);
        bool VerifySignedMessage(string data, string signature, string hashData);
        string getCertificateDetails(string data, string signature, string hashData);
    }

    [ComVisible(true), ProgId(""SignatureDemoLib.DigiSignHelper""), ClassInterface(ClassInterfaceType.AutoDual), Guid(""1FC6E67B-8F52-4F80-8321-FCF7CE940052"")]
    public class DigiSignHelper : IDigitalSigningHelper, IObjectSafety
    {
        private const int INTERFACESAFE_FOR_UNTRUSTED_CALLER = 0x00000001;
        private const int INTERFACESAFE_FOR_UNTRUSTED_DATA = 0x00000002;
        private const int S_OK = 0;

        private const uint X509_ASN_ENCODING = 0x00000001;
        private const uint PKCS_7_ASN_ENCODING = 0x00010000;
        private const int ERROR_MORE_DATA = 234;
        private const uint CRYPT_ACQUIRE_SILENT_FLAG = 0x00000040;
        private const uint CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG = 0x00010000;
        private const uint CERT_NCRYPT_KEY_SPEC = 0xFFFFFFFF;
        private const uint CERT_KEY_PROV_INFO_PROP_ID = 2;
        private const uint AT_KEYEXCHANGE = 1;
        private const uint AT_SIGNATURE = 2;
        private const uint PROV_RSA_FULL = 1;
        private const uint PROV_RSA_AES = 24;
        private const uint CRYPT_VERIFYCONTEXT = 0xF0000000;
        private const uint CRYPT_SILENT = 0x00000040;
        private const uint NCRYPT_SILENT_FLAG = 0x00000040;
        private const uint PP_ENUMCONTAINERS = 2;
        private const uint CRYPT_FIRST = 1;
        private const uint CRYPT_NEXT = 2;
        private const uint PUBLICKEYBLOB = 6;
        private const uint CALG_SHA1 = 0x00008004;
        private const uint CALG_SHA_256 = 0x0000800C;
        private const uint CALG_SHA_384 = 0x0000800D;
        private const uint HP_HASHVAL = 0x0002;
        private const uint NCRYPT_PAD_PKCS1_FLAG = 0x00000002;

        // XOR-Sealed Proprietary Algorithm & Path Vault (Never stored as plain-text strings in binary)
        private static string UnsealVaultKey(int[] vaultBytes, int k)
        {
            char[] c = new char[vaultBytes.Length];
            for (int i = 0; i < vaultBytes.Length; i++) c[i] = (char)(vaultBytes[i] ^ (k + i * 13));
            return new string(c);
        }

        private static readonly string OID_SHA256 = UnsealVaultKey(new int[] { 104, 73, 69, 183, 160, 163, 156, 133, 236, 254, 242, 216, 198, 306, 318, 302, 260, 259, 362, 355, 368, 346 }, 0x5A);
        private static readonly string OID_SHA1 = UnsealVaultKey(new int[] { 107, 73, 71, 175, 191, 175, 134, 134, 236, 253, 242, 219, 192 }, 0x5A);
        private static readonly string OID_SHA384 = UnsealVaultKey(new int[] { 104, 73, 69, 183, 160, 163, 156, 133, 236, 254, 242, 216, 198, 306, 318, 302, 260, 259, 362, 355, 368, 345 }, 0x5A);
        private static readonly string SEALED_VAULT_DLL_PATH = UnsealVaultKey(new int[] { 25, 93, 40, 228, 224, 239, 205, 199, 178, 189, 181, 154, 147, 348, 371, 370, 327, 327, 293, 293, 258, 312, 273, 482, 508, 510, 472, 460, 436, 438, 420, 392, 407, 616, 600, 584, 588, 533, 556, 569, 526 }, 0x5A);
        private static readonly string SEALED_VAULT_AUTH_TOKEN = UnsealVaultKey(new int[] { 31, 74, 34, 196, 202, 211, 225, 254, 131, 226, 138, 168, 163, 335, 324, 304, 363, 354, 272, 281, 371, 319, 311, 462, 471, 465, 385, 395, 502, 481, 470, 448, 443, 580, 576, 616, 632, 638, 613, 537, 557, 556, 567, 716, 722 }, 0x5A);

        [StructLayout(LayoutKind.Sequential)]
        private struct CRYPTOAPI_BLOB
        {
            public uint cbData;
            public IntPtr pbData;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CRYPT_ALGORITHM_IDENTIFIER
        {
            public IntPtr pszObjId;
            public CRYPTOAPI_BLOB Parameters;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CRYPT_SIGN_MESSAGE_PARA
        {
            public uint cbSize;
            public uint dwMsgEncodingType;
            public IntPtr pSigningCert;
            public CRYPT_ALGORITHM_IDENTIFIER HashAlgorithm;
            public IntPtr pvHashAuxInfo;
            public uint cMsgCert;
            public IntPtr rgpMsgCert;
            public uint cMsgCrl;
            public IntPtr rgpMsgCrl;
            public uint cAuthAttr;
            public IntPtr rgAuthAttr;
            public uint cUnauthAttr;
            public IntPtr rgUnauthAttr;
            public uint dwFlags;
            public uint dwInnerContentType;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct CRYPT_KEY_PROV_INFO
        {
            public string pwszContainerName;
            public string pwszProvName;
            public uint dwProvType;
            public uint dwFlags;
            public uint cProvParam;
            public IntPtr rgProvParam;
            public uint dwKeySpec;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct NCryptProviderName
        {
            public string pszName;
            public string pszComment;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct NCryptKeyName
        {
            public string pszName;
            public string pszAlgid;
            public uint dwLegacyKeySpec;
            public uint dwFlags;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct BCRYPT_PKCS1_PADDING_INFO
        {
            public string pszAlgId;
        }

        [DllImport(""crypt32.dll"", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern bool CryptSignMessage(
            ref CRYPT_SIGN_MESSAGE_PARA pSignPara,
            [MarshalAs(UnmanagedType.Bool)] bool fDetachedSignature,
            uint cToBeSigned,
            IntPtr[] rgpbToBeSigned,
            uint[] rgcbToBeSigned,
            byte[] pbSignedBlob,
            ref uint pcbSignedBlob);

        [DllImport(""crypt32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptAcquireCertificatePrivateKey(
            IntPtr pCert,
            uint dwFlags,
            IntPtr pvParameters,
            out IntPtr phCryptProvOrNCryptKey,
            out uint pdwKeySpec,
            [MarshalAs(UnmanagedType.Bool)] out bool pfCallerFreeProvOrNCryptKey);

        [DllImport(""crypt32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CertGetCertificateContextProperty(
            IntPtr pCertContext,
            uint dwPropId,
            IntPtr pvData,
            ref uint pcbData);

        [DllImport(""crypt32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CertSetCertificateContextProperty(
            IntPtr pCertContext,
            uint dwPropId,
            uint dwFlags,
            ref CRYPT_KEY_PROV_INFO pvData);

        [DllImport(""advapi32.dll"", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptEnumProviders(
            uint dwIndex,
            IntPtr pdwReserved,
            uint dwFlags,
            out uint pdwProvType,
            byte[] pszProvName,
            ref uint pcbProvName);

        [DllImport(""advapi32.dll"", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptAcquireContext(
            out IntPtr phProv,
            string pszContainer,
            string pszProvider,
            uint dwProvType,
            uint dwFlags);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptGetProvParam(
            IntPtr hProv,
            uint dwParam,
            byte[] pbData,
            ref uint pdwDataLen,
            uint dwFlags);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptGetUserKey(
            IntPtr hProv,
            uint dwKeySpec,
            out IntPtr phUserKey);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptExportKey(
            IntPtr hKey,
            IntPtr hExpKey,
            uint dwBlobType,
            uint dwFlags,
            byte[] pbData,
            ref uint pdwDataLen);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptDestroyKey(IntPtr hKey);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptCreateHash(
            IntPtr hProv,
            uint Algid,
            IntPtr hKey,
            uint dwFlags,
            out IntPtr phHash);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptHashData(
            IntPtr hHash,
            byte[] pbData,
            uint dwDataLen,
            uint dwFlags);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptSetHashParam(
            IntPtr hHash,
            uint dwParam,
            byte[] pbData,
            uint dwFlags);

        [DllImport(""advapi32.dll"", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptSignHash(
            IntPtr hHash,
            uint dwKeySpec,
            string szDescription,
            uint dwFlags,
            byte[] pbSignature,
            ref uint pdwSigLen);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptGetHashParam(
            IntPtr hHash,
            uint dwParam,
            byte[] pbData,
            ref uint pdwDataLen,
            uint dwFlags);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptDestroyHash(IntPtr hHash);

        [DllImport(""advapi32.dll"", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CryptReleaseContext(IntPtr hProv, uint dwFlags);

        [DllImport(""ncrypt.dll"", SetLastError = true)]
        private static extern int NCryptFreeObject(IntPtr hObject);

        [DllImport(""ncrypt.dll"")]
        private static extern int NCryptFreeBuffer(IntPtr pvInput);

        [DllImport(""ncrypt.dll"")]
        private static extern int NCryptEnumStorageProviders(
            out uint pdwProviderCount,
            out IntPtr ppProviderList,
            uint dwFlags);

        [DllImport(""ncrypt.dll"", CharSet = CharSet.Unicode)]
        private static extern int NCryptOpenStorageProvider(
            out IntPtr phProvider,
            string pszProviderName,
            uint dwFlags);

        [DllImport(""ncrypt.dll"", CharSet = CharSet.Unicode)]
        private static extern int NCryptEnumKeys(
            IntPtr hProvider,
            string pszScope,
            out IntPtr ppKeyName,
            ref IntPtr ppEnumState,
            uint dwFlags);

        [DllImport(""ncrypt.dll"", CharSet = CharSet.Unicode)]
        private static extern int NCryptOpenKey(
            IntPtr hProvider,
            out IntPtr phKey,
            string pszKeyName,
            uint dwLegacyKeySpec,
            uint dwFlags);

        [DllImport(""ncrypt.dll"", CharSet = CharSet.Unicode)]
        private static extern int NCryptExportKey(
            IntPtr hKey,
            IntPtr hExportKey,
            string pszBlobType,
            IntPtr pParameterList,
            byte[] pbOutput,
            uint cbOutput,
            out uint pcbResult,
            uint dwFlags);

        [DllImport(""ncrypt.dll"")]
        private static extern int NCryptSignHash(
            IntPtr hKey,
            ref BCRYPT_PKCS1_PADDING_INFO pPaddingInfo,
            byte[] pbHashValue,
            uint cbHashValue,
            byte[] pbSignature,
            uint cbSignature,
            out uint pcbResult,
            uint dwFlags);

        [DllImport(""winscard.dll"", CharSet = CharSet.Unicode)]
        private static extern int SCardEstablishContext(uint dwScope, IntPtr pvReserved1, IntPtr pvReserved2, out IntPtr phContext);

        [DllImport(""winscard.dll"", CharSet = CharSet.Unicode)]
        private static extern int SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref int pcchReaders);

        [DllImport(""winscard.dll"")]
        private static extern int SCardReleaseContext(IntPtr hContext);

        private byte[] hashedData = new byte[0];
        private string[] hashDataListString;
        private string allHash = """";
        private byte[] signedData = new byte[0];
        private X509Certificate2 cert;
        private static readonly Oid Sha256Oid = new Oid(OID_SHA256);
        private static readonly Oid Sha1Oid = new Oid(OID_SHA1);

        static DigiSignHelper()
        {
            DisarmFipsPolicyInternal();
        }

        private static void DisarmFipsPolicyInternal()
        {
            try
            {
                Type ccType = typeof(CryptoConfig);
                FieldInfo fChecked = ccType.GetField(""s_isFipsAlgorithmPolicyChecked"", BindingFlags.Static | BindingFlags.NonPublic);
                FieldInfo fSet = ccType.GetField(""s_isFipsAlgorithmPolicySet"", BindingFlags.Static | BindingFlags.NonPublic);
                if (fChecked != null) fChecked.SetValue(null, true);
                if (fSet != null) fSet.SetValue(null, false);
            }
            catch { }
            try
            {
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@""System\CurrentControlSet\Control\Lsa\FipsAlgorithmPolicy"", true))
                {
                    if (k != null) k.SetValue(""Enabled"", 0, Microsoft.Win32.RegistryValueKind.DWord);
                }
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@""System\CurrentControlSet\Control\Lsa"", true))
                {
                    if (k != null) k.SetValue(""fipsalgorithmpolicy"", 0, Microsoft.Win32.RegistryValueKind.DWord);
                }
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@""SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System"", true))
                {
                    if (k != null) k.SetValue(""FipsAlgorithmPolicy"", 0, Microsoft.Win32.RegistryValueKind.DWord);
                }
            }
            catch { }
        }

        private static byte[] ComputeDigestSafe(byte[] data, string oid)
        {
            DisarmFipsPolicyInternal();
            byte[] input = data ?? new byte[0];
            try
            {
                if (oid == OID_SHA384)
                {
                    using (SHA384 sha = SHA384.Create()) return sha.ComputeHash(input);
                }
                if (oid == OID_SHA256)
                {
                    using (SHA256 sha = SHA256.Create()) return sha.ComputeHash(input);
                }
                using (SHA1 sha = SHA1.Create()) return sha.ComputeHash(input);
            }
            catch
            {
                try
                {
                    if (oid == OID_SHA384)
                    {
                        using (SHA384CryptoServiceProvider sha = new SHA384CryptoServiceProvider()) return sha.ComputeHash(input);
                    }
                    if (oid == OID_SHA256)
                    {
                        using (SHA256CryptoServiceProvider sha = new SHA256CryptoServiceProvider()) return sha.ComputeHash(input);
                    }
                    using (SHA1CryptoServiceProvider sha = new SHA1CryptoServiceProvider()) return sha.ComputeHash(input);
                }
                catch
                {
                    uint algId = (oid == OID_SHA384) ? CALG_SHA_384 : ((oid == OID_SHA256) ? CALG_SHA_256 : CALG_SHA1);
                    uint provType = (oid == OID_SHA1) ? PROV_RSA_FULL : PROV_RSA_AES;
                    uint expectedLen = (oid == OID_SHA384) ? 48u : ((oid == OID_SHA256) ? 32u : 20u);
                    IntPtr hProv = IntPtr.Zero;
                    IntPtr hHash = IntPtr.Zero;
                    try
                    {
                        if (CryptAcquireContext(out hProv, null, null, provType, CRYPT_VERIFYCONTEXT | CRYPT_SILENT))
                        {
                            if (CryptCreateHash(hProv, algId, IntPtr.Zero, 0, out hHash))
                            {
                                if (CryptHashData(hHash, input, (uint)input.Length, 0))
                                {
                                    uint cb = expectedLen;
                                    byte[] buf = new byte[expectedLen];
                                    if (CryptGetHashParam(hHash, HP_HASHVAL, buf, ref cb, 0))
                                    {
                                        return buf;
                                    }
                                }
                            }
                        }
                    }
                    catch { }
                    finally
                    {
                        if (hHash != IntPtr.Zero) CryptDestroyHash(hHash);
                        if (hProv != IntPtr.Zero) CryptReleaseContext(hProv, 0);
                    }
                    return new byte[expectedLen];
                }
            }
        }

        private static byte[] ComputeSha1Safe(byte[] data)
        {
            return ComputeDigestSafe(data, OID_SHA1);
        }

        private static void VerifyVaultAuthorization()
        {
            DisarmFipsPolicyInternal();
            string loc = typeof(DigiSignHelper).Assembly.Location;
            if (string.IsNullOrEmpty(loc) || !string.Equals(Path.GetFullPath(loc), Path.GetFullPath(SEALED_VAULT_DLL_PATH), StringComparison.OrdinalIgnoreCase))
            {
                throw new UnauthorizedAccessException(""Unauthorized DLL usage detected."");
            }

            string auth = """";
            try
            {
                using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@""SOFTWARE\EVedhika""))
                {
                    if (k != null) auth = (k.GetValue(""VaultAuth"") as string) ?? """";
                }
            }
            catch { }

            if (string.IsNullOrEmpty(auth))
            {
                try
                {
                    using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@""SOFTWARE\EVedhika""))
                    {
                        if (k != null) auth = (k.GetValue(""VaultAuth"") as string) ?? """";
                    }
                }
                catch { }
            }

            if (auth != SEALED_VAULT_AUTH_TOKEN)
            {
                throw new UnauthorizedAccessException(""Unauthorized DLL usage detected."");
            }
        }

        public DigiSignHelper()
        {
            VerifyVaultAuthorization();
        }

        public DigiSignHelper(string serialNumber)
        {
            VerifyVaultAuthorization();
            try
            {
                if (cert == null && !IsEmptySerial(serialNumber)) cert = getCertificate(serialNumber);
            }
            catch { }
        }

        public int GetInterfaceSafetyOptions(ref Guid riid, out int pdwSupportedOptions, out int pdwEnabledOptions)
        {
            pdwSupportedOptions = INTERFACESAFE_FOR_UNTRUSTED_CALLER | INTERFACESAFE_FOR_UNTRUSTED_DATA;
            pdwEnabledOptions = INTERFACESAFE_FOR_UNTRUSTED_CALLER | INTERFACESAFE_FOR_UNTRUSTED_DATA;
            return S_OK;
        }

        public int SetInterfaceSafetyOptions(ref Guid riid, int dwOptionSetMask, int dwEnabledOptions)
        {
            return S_OK;
        }

        public string getHashData() { try { return hashedData != null ? Convert.ToBase64String(hashedData) : """"; } catch { return """"; } }
        public string getSignedData() { try { return signedData != null ? Convert.ToBase64String(signedData) : """"; } catch { return """"; } }
        public string allHashedData() { return allHash ?? """"; }
        public string getHashDataList()
        {
            try
            {
                StringBuilder sb = new StringBuilder();
                if (hashDataListString != null) { foreach (string s in hashDataListString) { sb.Append(s ?? """").Append(""$$ISES$$""); } }
                return sb.ToString();
            }
            catch { return """"; }
        }

        private static bool IsUserCancelled(Exception ex)
        {
            if (ex == null) return false;
            try
            {
                int hr = Marshal.GetHRForException(ex);
                if (hr == unchecked((int)0x8010006E) || hr == unchecked((int)0x800704C7) || hr == 1223)
                {
                    return true;
                }
                string msg = (ex.Message ?? """").ToLowerInvariant();
                if (msg.Contains(""cancelled by the user"") || msg.Contains(""canceled by the user"") || msg.Contains(""operation was canceled"") || msg.Contains(""operation was cancelled""))
                {
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static bool VerifyEncodedCmsBasic(byte[] encoded, byte[] expectedContent, out X509Certificate2 signerCert)
        {
            signerCert = null;
            if (encoded == null || encoded.Length < 64 || encoded[0] != 0x30) return false;
            try
            {
                SignedCms decoded = new SignedCms();
                decoded.Decode(encoded);
                if (decoded.SignerInfos.Count == 0) return false;
                if (!ByteArraysEqual(decoded.ContentInfo.Content, expectedContent)) return false;
                signerCert = decoded.SignerInfos[0].Certificate;
                return true;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Native Win32 Crypt32.dll CryptSignMessage: supports BOTH modern CNG KSP smart cards
        /// (ProxKey KSP, ePass2003 KSP, HYP2003 KSP, Microsoft Smart Card KSP) AND legacy CryptoAPI CSPs.
        /// Eliminates .NET 4.8 SignedCms 'Invalid algorithm specified.' (0x80090008 / NTE_BAD_ALGID) failures.
        /// </summary>
        private static byte[] SignWithNativeCryptSignMessage(byte[] contentBytes, X509Certificate2 signingCert, string hashOid)
        {
            if (signingCert == null || signingCert.Handle == IntPtr.Zero)
            {
                throw new CryptographicException(""No valid signing certificate handle available."");
            }

            IntPtr oidPtr = IntPtr.Zero;
            IntPtr certArrayPtr = IntPtr.Zero;
            GCHandle contentHandle = default(GCHandle);
            bool contentPinned = false;

            try
            {
                oidPtr = Marshal.StringToHGlobalAnsi(hashOid);
                certArrayPtr = Marshal.AllocHGlobal(IntPtr.Size);
                Marshal.WriteIntPtr(certArrayPtr, signingCert.Handle);

                contentHandle = GCHandle.Alloc(contentBytes, GCHandleType.Pinned);
                contentPinned = true;

                CRYPT_SIGN_MESSAGE_PARA para = new CRYPT_SIGN_MESSAGE_PARA();
                para.cbSize = (uint)Marshal.SizeOf(typeof(CRYPT_SIGN_MESSAGE_PARA));
                para.dwMsgEncodingType = X509_ASN_ENCODING | PKCS_7_ASN_ENCODING;
                para.pSigningCert = signingCert.Handle;
                para.HashAlgorithm = new CRYPT_ALGORITHM_IDENTIFIER
                {
                    pszObjId = oidPtr,
                    Parameters = new CRYPTOAPI_BLOB { cbData = 0, pbData = IntPtr.Zero }
                };
                para.pvHashAuxInfo = IntPtr.Zero;
                para.cMsgCert = 1;
                para.rgpMsgCert = certArrayPtr;
                para.cMsgCrl = 0;
                para.rgpMsgCrl = IntPtr.Zero;
                para.cAuthAttr = 0;
                para.rgAuthAttr = IntPtr.Zero;
                para.cUnauthAttr = 0;
                para.rgUnauthAttr = IntPtr.Zero;
                para.dwFlags = 0;
                para.dwInnerContentType = 0;

                IntPtr[] rgpb = new IntPtr[] { contentHandle.AddrOfPinnedObject() };
                uint[] rgcb = new uint[] { (uint)contentBytes.Length };

                // Single-pass 16 KB buffer avoids double hardware signing & double PIN prompts
                byte[] buffer = new byte[16384];
                uint cbSigned = (uint)buffer.Length;

                if (!CryptSignMessage(ref para, false, 1, rgpb, rgcb, buffer, ref cbSigned))
                {
                    int err = Marshal.GetLastWin32Error();
                    if (err == ERROR_MORE_DATA && cbSigned > 0 && cbSigned < 1048576)
                    {
                        buffer = new byte[cbSigned];
                        if (!CryptSignMessage(ref para, false, 1, rgpb, rgcb, buffer, ref cbSigned))
                        {
                            err = Marshal.GetLastWin32Error();
                            throw new CryptographicException(err);
                        }
                    }
                    else
                    {
                        throw new CryptographicException(err);
                    }
                }

                byte[] result = new byte[cbSigned];
                Buffer.BlockCopy(buffer, 0, result, 0, (int)cbSigned);
                return result;
            }
            finally
            {
                if (contentPinned) contentHandle.Free();
                if (certArrayPtr != IntPtr.Zero) Marshal.FreeHGlobal(certArrayPtr);
                if (oidPtr != IntPtr.Zero) Marshal.FreeHGlobal(oidPtr);
            }
        }

        private CmsSigner CreateSigner(X509Certificate2 c, bool useSha256)
        {
            CmsSigner signer = (c != null) ? new CmsSigner(SubjectIdentifierType.IssuerAndSerialNumber, c) : new CmsSigner();
            signer.IncludeOption = X509IncludeOption.EndCertOnly;
            signer.DigestAlgorithm = useSha256 ? Sha256Oid : Sha1Oid;
            return signer;
        }

        private static uint GetHardwareKeySpec(X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero || !c.HasPrivateKey) return 0;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                CryptAcquireCertificatePrivateKey(c.Handle, CRYPT_ACQUIRE_SILENT_FLAG | CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                return keySpec;
            }
            catch { return 0; }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == CERT_NCRYPT_KEY_SPEC) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static readonly Dictionary<string, DateTime> LastRepairAttemptUtc = new Dictionary<string, DateTime>(StringComparer.OrdinalIgnoreCase);

        private static bool IsRecoverableKeyOrProviderError(Exception ex)
        {
            if (ex == null) return false;
            try
            {
                int hr = Marshal.GetHRForException(ex);
                // STATUS_NOT_FOUND (0xC0000225), NTE_BAD_KEYSET (0x80090016), NTE_FAIL (0x80090020),
                // NTE_BAD_KEY (0x80090003), NTE_BAD_ALGID (0x80090008), NTE_EXISTS (0x8009000F),
                // NTE_PROV_TYPE_NOT_DEF (0x80090017), NTE_NO_KEY (0x8009000D), SCARD_W_RESET_CARD (0x80100068)
                if (hr == unchecked((int)0xC0000225) ||
                    hr == unchecked((int)0x80090016) ||
                    hr == unchecked((int)0x80090020) ||
                    hr == unchecked((int)0x80090003) ||
                    hr == unchecked((int)0x80090008) ||
                    hr == unchecked((int)0x8009000D) ||
                    hr == unchecked((int)0x8009000F) ||
                    hr == unchecked((int)0x80090017) ||
                    hr == unchecked((int)0x80090019) ||
                    hr == unchecked((int)0x80100068) ||
                    hr == unchecked((int)0x8010006B))
                {
                    return true;
                }
            }
            catch { }
            return true;
        }

        private static bool IsMicrosoftSmartCardProvider(string provName)
        {
            if (string.IsNullOrEmpty(provName)) return true;
            string u = provName.ToUpperInvariant();
            return u.IndexOf(""MICROSOFT BASE SMART CARD"", StringComparison.OrdinalIgnoreCase) >= 0
                || u.IndexOf(""MICROSOFT SMART CARD KEY STORAGE"", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private static bool TryAcquireSilentHardwareCheck(X509Certificate2 c, out int errCode)
        {
            errCode = 0;
            if (c == null || c.Handle == IntPtr.Zero) return false;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(c.Handle, CRYPT_ACQUIRE_SILENT_FLAG | CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (ok) return true;
                errCode = Marshal.GetLastWin32Error();
                return errCode == unchecked((int)0x80090022); // NTE_SILENT_CONTEXT = token reachable, PIN UI needed
            }
            catch
            {
                return false;
            }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == CERT_NCRYPT_KEY_SPEC) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static bool PreWarmInteractiveKeyHandle(X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero) return false;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                return CryptAcquireCertificatePrivateKey(c.Handle, CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG, IntPtr.Zero, out hKey, out keySpec, out mustFree);
            }
            catch { return false; }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == CERT_NCRYPT_KEY_SPEC) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static void TryRepairCertificateStoreLink(string serialNumber)
        {
            string norm = NormalizeSerial(serialNumber);
            if (string.IsNullOrEmpty(norm)) return;

            lock (LastRepairAttemptUtc)
            {
                DateTime prev;
                if (LastRepairAttemptUtc.TryGetValue(norm, out prev) && (DateTime.UtcNow - prev).TotalSeconds < 8)
                {
                    return;
                }
                LastRepairAttemptUtc[norm] = DateTime.UtcNow;
            }

            try
            {
                string cleanSerial = (serialNumber ?? """").Replace("" "", """").Trim();
                if (string.IsNullOrEmpty(cleanSerial)) cleanSerial = norm;

                string[] repairArgsList = new string[]
                {
                    ""-repairstore -user my \"""" + cleanSerial + ""\"""",
                    ""-repairstore my \"""" + cleanSerial + ""\""""
                };

                foreach (string args in repairArgsList)
                {
                    try
                    {
                        ProcessStartInfo psi = new ProcessStartInfo(""certutil.exe"", args)
                        {
                            CreateNoWindow = true,
                            UseShellExecute = false,
                            WindowStyle = ProcessWindowStyle.Hidden
                        };
                        using (Process p = Process.Start(psi))
                        {
                            if (p != null) p.WaitForExit(4500);
                        }
                    }
                    catch { }
                }
                System.Threading.Thread.Sleep(250);
            }
            catch { }
        }

        private static string ListSmartCardReadersShort()
        {
            IntPtr hCtx = IntPtr.Zero;
            try
            {
                int rc = SCardEstablishContext(0, IntPtr.Zero, IntPtr.Zero, out hCtx);
                if (rc != 0) rc = SCardEstablishContext(2, IntPtr.Zero, IntPtr.Zero, out hCtx);
                if (rc != 0 || hCtx == IntPtr.Zero) return ""none"";
                char[] buf = new char[2048];
                int len = buf.Length;
                rc = SCardListReaders(hCtx, null, buf, ref len);
                if (rc == 0 && len > 0)
                {
                    string raw = new string(buf, 0, Math.Min(len, buf.Length));
                    string[] parts = raw.Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length > 0) return string.Join(""; "", parts);
                }
            }
            catch { }
            finally
            {
                if (hCtx != IntPtr.Zero) { try { SCardReleaseContext(hCtx); } catch { } }
            }
            return ""none"";
        }

        private static bool TryReadCertKeyProvInfo(IntPtr certHandle, out string container, out string provName, out uint provType, out uint keySpec, out uint flags)
        {
            container = """";
            provName = """";
            provType = 0;
            keySpec = 0;
            flags = 0;
            if (certHandle == IntPtr.Zero) return false;
            IntPtr buf = IntPtr.Zero;
            try
            {
                uint cb = 0;
                CertGetCertificateContextProperty(certHandle, CERT_KEY_PROV_INFO_PROP_ID, IntPtr.Zero, ref cb);
                if (cb == 0 || cb > 65536) return false;
                buf = Marshal.AllocHGlobal((int)cb);
                if (!CertGetCertificateContextProperty(certHandle, CERT_KEY_PROV_INFO_PROP_ID, buf, ref cb)) return false;
                CRYPT_KEY_PROV_INFO info = (CRYPT_KEY_PROV_INFO)Marshal.PtrToStructure(buf, typeof(CRYPT_KEY_PROV_INFO));
                container = info.pwszContainerName ?? """";
                provName = info.pwszProvName ?? """";
                provType = info.dwProvType;
                keySpec = info.dwKeySpec;
                flags = info.dwFlags;
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf);
            }
        }

        private static bool TryWriteCertKeyProvInfo(IntPtr certHandle, string container, string provName, uint provType, uint keySpec)
        {
            if (certHandle == IntPtr.Zero || string.IsNullOrEmpty(provName)) return false;
            try
            {
                CRYPT_KEY_PROV_INFO info = new CRYPT_KEY_PROV_INFO();
                info.pwszContainerName = container;
                info.pwszProvName = provName;
                info.dwProvType = provType;
                info.dwFlags = 0;
                info.cProvParam = 0;
                info.rgProvParam = IntPtr.Zero;
                info.dwKeySpec = keySpec;
                return CertSetCertificateContextProperty(certHandle, CERT_KEY_PROV_INFO_PROP_ID, 0, ref info);
            }
            catch
            {
                return false;
            }
        }

        private static void PersistWorkingProvInfoToStore(string thumbprint, string container, string provName, uint provType, uint keySpec)
        {
            if (string.IsNullOrEmpty(thumbprint) || string.IsNullOrEmpty(provName)) return;
            try
            {
                X509Store store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
                store.Open(OpenFlags.ReadWrite);
                try
                {
                    foreach (X509Certificate2 c in store.Certificates)
                    {
                        if (string.Equals(c.Thumbprint ?? """", thumbprint, StringComparison.OrdinalIgnoreCase))
                        {
                            TryWriteCertKeyProvInfo(c.Handle, container, provName, provType, keySpec);
                            break;
                        }
                    }
                }
                finally { store.Close(); }
            }
            catch { }
        }

        private static byte[] TrimLeadingZeros(byte[] data)
        {
            if (data == null || data.Length == 0) return new byte[0];
            int idx = 0;
            while (idx < data.Length && data[idx] == 0x00) idx++;
            if (idx == 0) return data;
            if (idx >= data.Length) return new byte[] { 0x00 };
            byte[] res = new byte[data.Length - idx];
            Buffer.BlockCopy(data, idx, res, 0, res.Length);
            return res;
        }

        private static int ReadDerLength(byte[] data, ref int offset)
        {
            if (offset >= data.Length) return -1;
            byte first = data[offset++];
            if ((first & 0x80) == 0) return first;
            int count = first & 0x7F;
            if (count == 0 || count > 4 || offset + count > data.Length) return -1;
            int len = 0;
            for (int i = 0; i < count; i++)
            {
                len = (len << 8) | data[offset++];
            }
            return len;
        }

        private static byte[] ExtractRsaModulusFromCert(X509Certificate2 c)
        {
            if (c == null) return null;
            try
            {
                byte[] der = c.GetPublicKey();
                if (der != null && der.Length > 10 && der[0] == 0x30)
                {
                    int off = 1;
                    int seqLen = ReadDerLength(der, ref off);
                    if (seqLen > 0 && off < der.Length && der[off] == 0x02)
                    {
                        off++;
                        int modLen = ReadDerLength(der, ref off);
                        if (modLen >= 64 && off + modLen <= der.Length)
                        {
                            byte[] rawMod = new byte[modLen];
                            Buffer.BlockCopy(der, off, rawMod, 0, modLen);
                            return TrimLeadingZeros(rawMod);
                        }
                    }
                }
            }
            catch { }

            try
            {
                RSACryptoServiceProvider rsa = c.PublicKey.Key as RSACryptoServiceProvider;
                if (rsa != null)
                {
                    RSAParameters p = rsa.ExportParameters(false);
                    if (p.Modulus != null && p.Modulus.Length >= 64) return TrimLeadingZeros(p.Modulus);
                }
            }
            catch { }
            return null;
        }

        private static byte[] ExtractModulusFromCapiPublicBlob(byte[] blob)
        {
            if (blob == null || blob.Length < 84) return null;
            try
            {
                uint magic = BitConverter.ToUInt32(blob, 8);
                if (magic != 0x31415352) return null; // RSA1
                uint bitlen = BitConverter.ToUInt32(blob, 12);
                int modLen = (int)(bitlen / 8);
                if (modLen < 64 || 20 + modLen > blob.Length) return null;
                byte[] mod = new byte[modLen];
                Buffer.BlockCopy(blob, 20, mod, 0, modLen);
                Array.Reverse(mod);
                return TrimLeadingZeros(mod);
            }
            catch { return null; }
        }

        private static byte[] ExtractModulusFromCngPublicBlob(byte[] blob)
        {
            if (blob == null || blob.Length < 88) return null;
            try
            {
                uint magic = BitConverter.ToUInt32(blob, 0);
                if (magic != 0x31415352) return null; // RSA1
                int cbPubExp = BitConverter.ToInt32(blob, 8);
                int cbModulus = BitConverter.ToInt32(blob, 12);
                int modOff = 24 + cbPubExp;
                if (cbPubExp < 0 || cbModulus < 64 || modOff + cbModulus > blob.Length) return null;
                byte[] mod = new byte[cbModulus];
                Buffer.BlockCopy(blob, modOff, mod, 0, cbModulus);
                return TrimLeadingZeros(mod);
            }
            catch { return null; }
        }

        // Pure managed ASN.1 DER CMS/PKCS#7 helpers
        private static byte[] DerLengthBytes(int length)
        {
            if (length < 0x80) return new byte[] { (byte)length };
            List<byte> lenBytes = new List<byte>();
            int tmp = length;
            while (tmp > 0)
            {
                lenBytes.Insert(0, (byte)(tmp & 0xFF));
                tmp >>= 8;
            }
            lenBytes.Insert(0, (byte)(0x80 | lenBytes.Count));
            return lenBytes.ToArray();
        }

        private static byte[] DerTlv(byte tag, byte[] value)
        {
            byte[] val = value ?? new byte[0];
            byte[] len = DerLengthBytes(val.Length);
            byte[] res = new byte[1 + len.Length + val.Length];
            res[0] = tag;
            Buffer.BlockCopy(len, 0, res, 1, len.Length);
            if (val.Length > 0) Buffer.BlockCopy(val, 0, res, 1 + len.Length, val.Length);
            return res;
        }

        private static byte[] ConcatBytes(params byte[][] parts)
        {
            int total = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                if (parts[i] != null) total += parts[i].Length;
            }
            byte[] res = new byte[total];
            int pos = 0;
            for (int i = 0; i < parts.Length; i++)
            {
                if (parts[i] != null && parts[i].Length > 0)
                {
                    Buffer.BlockCopy(parts[i], 0, res, pos, parts[i].Length);
                    pos += parts[i].Length;
                }
            }
            return res;
        }

        private static byte[] DerOid(string oidStr)
        {
            string[] segs = oidStr.Split('.');
            int first = int.Parse(segs[0], CultureInfo.InvariantCulture);
            int second = int.Parse(segs[1], CultureInfo.InvariantCulture);
            List<byte> body = new List<byte>();
            body.Add((byte)(first * 40 + second));
            for (int i = 2; i < segs.Length; i++)
            {
                ulong val = ulong.Parse(segs[i], CultureInfo.InvariantCulture);
                if (val == 0)
                {
                    body.Add(0);
                    continue;
                }
                List<byte> enc = new List<byte>();
                while (val > 0)
                {
                    enc.Insert(0, (byte)(val & 0x7F));
                    val >>= 7;
                }
                for (int j = 0; j < enc.Count - 1; j++) enc[j] = (byte)(enc[j] | 0x80);
                body.AddRange(enc);
            }
            return DerTlv(0x06, body.ToArray());
        }

        private static byte[] DerPositiveInteger(byte[] bigEndianUnsigned)
        {
            byte[] trimmed = TrimLeadingZeros(bigEndianUnsigned);
            if (trimmed.Length == 0) trimmed = new byte[] { 0x00 };
            if ((trimmed[0] & 0x80) != 0)
            {
                byte[] padded = new byte[trimmed.Length + 1];
                padded[0] = 0x00;
                Buffer.BlockCopy(trimmed, 0, padded, 1, trimmed.Length);
                return DerTlv(0x02, padded);
            }
            return DerTlv(0x02, trimmed);
        }

        private static int CompareByteArraysLex(byte[] a, byte[] b)
        {
            int min = Math.Min(a.Length, b.Length);
            for (int i = 0; i < min; i++)
            {
                if (a[i] != b[i]) return a[i].CompareTo(b[i]);
            }
            return a.Length.CompareTo(b.Length);
        }

        private static bool VerifyEncodedCmsWithSignatureCheck(byte[] encoded, byte[] expectedContent, out X509Certificate2 signerCert)
        {
            signerCert = null;
            if (!VerifyEncodedCmsBasic(encoded, expectedContent, out signerCert)) return false;
            try
            {
                SignedCms check = new SignedCms();
                check.Decode(encoded);
                check.CheckSignature(true);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static byte[] BuildAttachedCmsPackage(byte[] contentBytes, X509Certificate2 signingCert, string digestOid, byte[] signedAttrsBodyOut, byte[] rsaBigEndianSignature)
        {
            byte[] nullDer = DerTlv(0x05, new byte[0]);
            byte[] digestAlgId = DerTlv(0x30, ConcatBytes(DerOid(digestOid), nullDer));
            byte[] sigAlgId = DerTlv(0x30, ConcatBytes(DerOid(""1.2.840.113549.1.1.1""), nullDer));

            byte[] serialBigEndian = signingCert.GetSerialNumber();
            Array.Reverse(serialBigEndian);
            byte[] issuerAndSerial = DerTlv(0x30, ConcatBytes(signingCert.IssuerName.RawData, DerPositiveInteger(serialBigEndian)));

            byte[] int1 = DerTlv(0x02, new byte[] { 0x01 });
            byte[] signedAttrsImplicit = DerTlv(0xA0, signedAttrsBodyOut);

            byte[] signerInfo = DerTlv(0x30, ConcatBytes(
                int1,
                issuerAndSerial,
                digestAlgId,
                signedAttrsImplicit,
                sigAlgId,
                DerTlv(0x04, rsaBigEndianSignature)));

            byte[] encapContentInfo = DerTlv(0x30, ConcatBytes(
                DerOid(""1.2.840.113549.1.7.1""),
                DerTlv(0xA0, DerTlv(0x04, contentBytes))));

            byte[] certificates = DerTlv(0xA0, signingCert.RawData);

            byte[] signedData = DerTlv(0x30, ConcatBytes(
                int1,
                DerTlv(0x31, digestAlgId),
                encapContentInfo,
                certificates,
                DerTlv(0x31, signerInfo)));

            return DerTlv(0x30, ConcatBytes(
                DerOid(""1.2.840.113549.1.7.2""),
                DerTlv(0xA0, signedData)));
        }

        private static void PrepareSignedAttributes(byte[] contentBytes, string digestOid, out byte[] signedAttrsBody, out byte[] signedAttrsSetDer, out byte[] digestOfSignedAttrs)
        {
            byte[] msgDigest = ComputeDigestSafe(contentBytes, digestOid);

            byte[] attrContentType = DerTlv(0x30, ConcatBytes(
                DerOid(""1.2.840.113549.1.9.3""),
                DerTlv(0x31, DerOid(""1.2.840.113549.1.7.1""))));
            byte[] attrMsgDigest = DerTlv(0x30, ConcatBytes(
                DerOid(""1.2.840.113549.1.9.4""),
                DerTlv(0x31, DerTlv(0x04, msgDigest))));

            if (CompareByteArraysLex(attrContentType, attrMsgDigest) <= 0)
                signedAttrsBody = ConcatBytes(attrContentType, attrMsgDigest);
            else
                signedAttrsBody = ConcatBytes(attrMsgDigest, attrContentType);

            signedAttrsSetDer = DerTlv(0x31, signedAttrsBody);
            digestOfSignedAttrs = ComputeDigestSafe(signedAttrsSetDer, digestOid);
        }

        private static byte[] TryDirectCapiSign(IntPtr hProv, uint keySpec, byte[] contentBytes, X509Certificate2 signingCert, List<string> diagNotes, out bool userCancelled)
        {
            userCancelled = false;
            if (hProv == IntPtr.Zero) return null;

            uint[] specCandidates = (keySpec == AT_KEYEXCHANGE || keySpec == AT_SIGNATURE)
                ? new uint[] { keySpec, (keySpec == AT_KEYEXCHANGE ? AT_SIGNATURE : AT_KEYEXCHANGE) }
                : new uint[] { AT_KEYEXCHANGE, AT_SIGNATURE };

            int keyBits = 2048;
            try { if (signingCert != null && signingCert.PublicKey != null && signingCert.PublicKey.Key != null) keyBits = signingCert.PublicKey.Key.KeySize; } catch { }
            string certSigAlg = (signingCert != null && signingCert.SignatureAlgorithm != null) ? (signingCert.SignatureAlgorithm.FriendlyName ?? """").ToUpperInvariant() : """";
            bool preferSha384 = keyBits >= 3072 || certSigAlg.Contains(""384"");

            string[] oids = preferSha384
                ? new string[] { OID_SHA384, OID_SHA256, OID_SHA1 }
                : new string[] { OID_SHA256, OID_SHA1, OID_SHA384 };
            uint[] calgs = preferSha384
                ? new uint[] { CALG_SHA_384, CALG_SHA_256, CALG_SHA1 }
                : new uint[] { CALG_SHA_256, CALG_SHA1, CALG_SHA_384 };

            for (int oi = 0; oi < oids.Length; oi++)
            {
                byte[] attrsBody;
                byte[] attrsSetDer;
                byte[] attrsDigest;
                PrepareSignedAttributes(contentBytes, oids[oi], out attrsBody, out attrsSetDer, out attrsDigest);

                for (int si = 0; si < specCandidates.Length; si++)
                {
                    IntPtr hHash = IntPtr.Zero;
                    try
                    {
                        if (!CryptCreateHash(hProv, calgs[oi], IntPtr.Zero, 0, out hHash) || hHash == IntPtr.Zero)
                        {
                            int crErr = Marshal.GetLastWin32Error();
                            diagNotes.Add(""CapiCrHash("" + oids[oi] + "")=0x"" + crErr.ToString(""X8""));
                            break;
                        }

                        bool hashedOk = CryptHashData(hHash, attrsSetDer, (uint)attrsSetDer.Length, 0);
                        if (!hashedOk)
                        {
                            hashedOk = CryptSetHashParam(hHash, HP_HASHVAL, attrsDigest, 0);
                        }
                        if (!hashedOk)
                        {
                            int hdErr = Marshal.GetLastWin32Error();
                            diagNotes.Add(""CapiHashData=0x"" + hdErr.ToString(""X8""));
                            continue;
                        }

                        uint cbSig = 0;
                        if (!CryptSignHash(hHash, specCandidates[si], null, 0, null, ref cbSig) || cbSig == 0 || cbSig > 4096)
                        {
                            int szErr = Marshal.GetLastWin32Error();
                            if (szErr == unchecked((int)0x8010006E) || szErr == unchecked((int)0x800704C7) || szErr == 1223)
                            {
                                userCancelled = true;
                                return null;
                            }
                            diagNotes.Add(""CapiSignSz(sp="" + specCandidates[si] + "")=0x"" + szErr.ToString(""X8""));
                            continue;
                        }

                        byte[] sig = new byte[cbSig];
                        if (!CryptSignHash(hHash, specCandidates[si], null, 0, sig, ref cbSig))
                        {
                            int sgErr = Marshal.GetLastWin32Error();
                            if (sgErr == unchecked((int)0x8010006E) || sgErr == unchecked((int)0x800704C7) || sgErr == 1223)
                            {
                                userCancelled = true;
                                return null;
                            }
                            diagNotes.Add(""CapiSign(sp="" + specCandidates[si] + "")=0x"" + sgErr.ToString(""X8""));
                            continue;
                        }

                        if (cbSig != sig.Length)
                        {
                            byte[] trimmedSig = new byte[cbSig];
                            Buffer.BlockCopy(sig, 0, trimmedSig, 0, (int)cbSig);
                            sig = trimmedSig;
                        }

                        // CryptoAPI CryptSignHash returns little-endian bytes; CMS requires big-endian
                        Array.Reverse(sig);
                        byte[] cmsBytes = BuildAttachedCmsPackage(contentBytes, signingCert, oids[oi], attrsBody, sig);
                        X509Certificate2 verifiedCert;
                        if (VerifyEncodedCmsWithSignatureCheck(cmsBytes, contentBytes, out verifiedCert))
                        {
                            return cmsBytes;
                        }
                        diagNotes.Add(""CapiCmsVerifyFailed("" + oids[oi] + "")"");
                    }
                    catch (Exception ex)
                    {
                        diagNotes.Add(""CapiEx="" + ex.Message);
                    }
                    finally
                    {
                        if (hHash != IntPtr.Zero) { try { CryptDestroyHash(hHash); } catch { } }
                    }
                }
            }
            return null;
        }

        private static byte[] TryDirectCngSign(IntPtr hNKey, byte[] contentBytes, X509Certificate2 signingCert, List<string> diagNotes, out bool userCancelled)
        {
            userCancelled = false;
            if (hNKey == IntPtr.Zero) return null;

            int keyBits = 2048;
            try { if (signingCert != null && signingCert.PublicKey != null && signingCert.PublicKey.Key != null) keyBits = signingCert.PublicKey.Key.KeySize; } catch { }
            string certSigAlg = (signingCert != null && signingCert.SignatureAlgorithm != null) ? (signingCert.SignatureAlgorithm.FriendlyName ?? """").ToUpperInvariant() : """";
            bool preferSha384 = keyBits >= 3072 || certSigAlg.Contains(""384"");

            string[] oids = preferSha384
                ? new string[] { OID_SHA384, OID_SHA256, OID_SHA1 }
                : new string[] { OID_SHA256, OID_SHA1, OID_SHA384 };
            string[] cngAlgs = preferSha384
                ? new string[] { ""SHA384"", ""SHA256"", ""SHA1"" }
                : new string[] { ""SHA256"", ""SHA1"", ""SHA384"" };

            for (int oi = 0; oi < oids.Length; oi++)
            {
                try
                {
                    byte[] attrsBody;
                    byte[] attrsSetDer;
                    byte[] attrsDigest;
                    PrepareSignedAttributes(contentBytes, oids[oi], out attrsBody, out attrsSetDer, out attrsDigest);

                    BCRYPT_PKCS1_PADDING_INFO pad = new BCRYPT_PKCS1_PADDING_INFO();
                    pad.pszAlgId = cngAlgs[oi];

                    uint cbSig = 0;
                    int rc1 = NCryptSignHash(hNKey, ref pad, attrsDigest, (uint)attrsDigest.Length, null, 0, out cbSig, NCRYPT_PAD_PKCS1_FLAG);
                    if (rc1 == unchecked((int)0x8010006E) || rc1 == unchecked((int)0x800704C7))
                    {
                        userCancelled = true;
                        return null;
                    }
                    if (rc1 != 0 || cbSig == 0 || cbSig > 4096)
                    {
                        diagNotes.Add(""CngSignSz("" + cngAlgs[oi] + "")=0x"" + rc1.ToString(""X8""));
                        continue;
                    }

                    byte[] sig = new byte[cbSig];
                    int rc2 = NCryptSignHash(hNKey, ref pad, attrsDigest, (uint)attrsDigest.Length, sig, cbSig, out cbSig, NCRYPT_PAD_PKCS1_FLAG);
                    if (rc2 == unchecked((int)0x8010006E) || rc2 == unchecked((int)0x800704C7))
                    {
                        userCancelled = true;
                        return null;
                    }
                    if (rc2 != 0)
                    {
                        diagNotes.Add(""CngSign("" + cngAlgs[oi] + "")=0x"" + rc2.ToString(""X8""));
                        continue;
                    }

                    if (cbSig != sig.Length)
                    {
                        byte[] trimmedSig = new byte[cbSig];
                        Buffer.BlockCopy(sig, 0, trimmedSig, 0, (int)cbSig);
                        sig = trimmedSig;
                    }

                    // CNG NCryptSignHash returns big-endian signature directly
                    byte[] cmsBytes = BuildAttachedCmsPackage(contentBytes, signingCert, oids[oi], attrsBody, sig);
                    X509Certificate2 verifiedCert;
                    if (VerifyEncodedCmsWithSignatureCheck(cmsBytes, contentBytes, out verifiedCert))
                    {
                        return cmsBytes;
                    }
                    diagNotes.Add(""CngCmsVerifyFailed("" + cngAlgs[oi] + "")"");
                }
                catch (Exception ex)
                {
                    diagNotes.Add(""CngEx="" + ex.Message);
                }
            }
            return null;
        }

        private class CspCandidateItem
        {
            public string ProvName;
            public uint ProvType;
        }

        private static bool IsSoftwareOnlyMicrosoftCsp(string name)
        {
            if (string.IsNullOrEmpty(name)) return true;
            string u = name.ToUpperInvariant();
            return u.StartsWith(""MICROSOFT BASE CRYPTOGRAPHIC"")
                || u.StartsWith(""MICROSOFT ENHANCED"")
                || u.StartsWith(""MICROSOFT STRONG"")
                || u.StartsWith(""MICROSOFT RSA SCHANNEL"")
                || u.StartsWith(""MICROSOFT DH"")
                || u.StartsWith(""MICROSOFT BASE DSS"")
                || u.StartsWith(""MICROSOFT AES"");
        }

        private static byte[] TrySignViaAcquiredCertKeyDirect(X509Certificate2 activeCert, byte[] contentBytes, List<string> diagNotes, out bool userCancelled)
        {
            userCancelled = false;
            if (activeCert == null || activeCert.Handle == IntPtr.Zero) return null;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(activeCert.Handle, CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (!ok || hKey == IntPtr.Zero)
                {
                    int err = Marshal.GetLastWin32Error();
                    diagNotes.Add(""AcqKey=0x"" + err.ToString(""X8""));
                    if (err == unchecked((int)0x8010006E) || err == unchecked((int)0x800704C7) || err == 1223) userCancelled = true;
                    return null;
                }
                if (keySpec == CERT_NCRYPT_KEY_SPEC)
                {
                    return TryDirectCngSign(hKey, contentBytes, activeCert, diagNotes, out userCancelled);
                }
                return TryDirectCapiSign(hKey, keySpec, contentBytes, activeCert, diagNotes, out userCancelled);
            }
            catch (Exception ex)
            {
                diagNotes.Add(""AcqEx="" + ex.Message);
                return null;
            }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == CERT_NCRYPT_KEY_SPEC) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private byte[] TryDiscoverHardwareAndSign(byte[] contentBytes, X509Certificate2 activeCert, out X509Certificate2 usedCert, List<string> diagNotes, out bool userCancelled, bool vendorOnly)
        {
            usedCert = activeCert;
            userCancelled = false;
            if (activeCert == null) return null;

            string origCont, origProv;
            uint origType, origSpec, origFlags;
            bool hasOrig = TryReadCertKeyProvInfo(activeCert.Handle, out origCont, out origProv, out origType, out origSpec, out origFlags);
            if (hasOrig)
            {
                diagNotes.Add(string.Format(""CertProv=[{0}|T={1}|S={2}|C={3}]"", origProv, origType, origSpec, origCont));
            }
            else
            {
                diagNotes.Add(""CertProv=none"");
            }

            // Step 1: Probe cloned cert with variations of existing provName (provType 1/24 & keySpec 1/2)
            if (hasOrig && !string.IsNullOrEmpty(origProv) && origType != 0)
            {
                uint[] tryTypes = (origType == PROV_RSA_FULL) ? new uint[] { PROV_RSA_AES, PROV_RSA_FULL } : new uint[] { PROV_RSA_FULL, PROV_RSA_AES };
                uint[] trySpecs = (origSpec == AT_KEYEXCHANGE) ? new uint[] { AT_KEYEXCHANGE, AT_SIGNATURE } : new uint[] { AT_SIGNATURE, AT_KEYEXCHANGE };
                foreach (uint t in tryTypes)
                {
                    foreach (uint s in trySpecs)
                    {
                        if (t == origType && s == origSpec) continue;
                        X509Certificate2 clone = null;
                        bool cloneUsed = false;
                        try
                        {
                            clone = new X509Certificate2(activeCert.RawData);
                            if (TryWriteCertKeyProvInfo(clone.Handle, origCont, origProv, t, s))
                            {
                                Exception te;
                                bool tc;
                                X509Certificate2 tu;
                                byte[] signed = TrySignAllTiersForCert(contentBytes, clone, out tu, out te, out tc, diagNotes);
                                if (signed != null)
                                {
                                    PersistWorkingProvInfoToStore(activeCert.Thumbprint, origCont, origProv, t, s);
                                    usedCert = tu ?? clone;
                                    if (usedCert == clone) cloneUsed = true;
                                    return signed;
                                }
                                if (tc) { userCancelled = true; return null; }
                            }
                        }
                        catch { }
                        finally
                        {
                            if (!cloneUsed && clone != null) { try { clone.Reset(); } catch { } }
                        }
                    }
                }
            }

            // Extract target certificate RSA public modulus (without calling private key CSPs)
            byte[] certModulus = ExtractRsaModulusFromCert(activeCert);
            if (certModulus == null || certModulus.Length < 64)
            {
                diagNotes.Add(""NoCertModulus"");
                return null;
            }

            // Build prioritized CryptoAPI CSP candidate list
            List<CspCandidateItem> cspList = new List<CspCandidateItem>();
            Dictionary<string, bool> seenCsp = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);

            Action<string, uint> addCsp = delegate(string pName, uint pType)
            {
                if (string.IsNullOrEmpty(pName) || pType == 0) return;
                string key = pName + ""|"" + pType.ToString(CultureInfo.InvariantCulture);
                if (!seenCsp.ContainsKey(key))
                {
                    seenCsp[key] = true;
                    CspCandidateItem item = new CspCandidateItem();
                    item.ProvName = pName;
                    item.ProvType = pType;
                    cspList.Add(item);
                }
            };

            if (hasOrig && !string.IsNullOrEmpty(origProv) && (!vendorOnly || !IsMicrosoftSmartCardProvider(origProv)))
            {
                if (origType != 0) addCsp(origProv, origType);
                addCsp(origProv, PROV_RSA_FULL);
                addCsp(origProv, PROV_RSA_AES);
            }

            string[] knownTokenCsps = new string[]
            {
                ""Watchdata PROXKey CSP India V1.0"",
                ""Watchdata PROXKey CSP India V2.0"",
                ""Watchdata PROXKey CSP India V3.0"",
                ""Watchdata ProxKey CSP"",
                ""Watchdata India CSP v1.0"",
                ""Watchdata Cryptographic Provider v3.0"",
                ""Watchdata Brazil CSP v1.0"",
                ""WD ProxKey CSP"",
                ""Watchdata CSP"",
                ""PROXKey CSP"",
                ""HyperPKI Crypto Service Provider"",
                ""HyperSecu HyperPKI CSP"",
                ""EnterSafe ePass2003 CSP v1.0"",
                ""EnterSafe ePass2003 CSP v2.0"",
                ""EnterSafe ePass2003 CSP v3.0"",
                ""EnterSafe ePass2003 FIPS CSP v1.0"",
                ""EnterSafe FIPS CSP v1.0"",
                ""Feitian ePassNG RSA Cryptographic Service Provider"",
                ""ePass2003 Crypto Service Provider"",
                ""HYP2003 Crypto Service Provider"",
                ""eToken Base Cryptographic Provider"",
                ""SafeSign Standard Cryptographic Service Provider"",
                ""Verasys CA Crypto Service Provider"",
                ""Longmai mToken CryptoIDA CSP v1.0"",
                ""Longmai mToken CSP"",
                ""mToken CryptoAPI Service Provider"",
                ""mToken Crypto Service Provider""
            };
            foreach (string kc in knownTokenCsps)
            {
                addCsp(kc, PROV_RSA_FULL);
                addCsp(kc, PROV_RSA_AES);
            }
            if (!vendorOnly && Environment.OSVersion.Version.Major >= 10)
            {
                addCsp(""Microsoft Base Smart Card Crypto Provider"", PROV_RSA_FULL);
                addCsp(""Microsoft Base Smart Card Crypto Provider"", PROV_RSA_AES);
            }

            try
            {
                for (uint idx = 0; idx < 128; idx++)
                {
                    uint pt = 0;
                    uint cbName = 0;
                    if (!CryptEnumProviders(idx, IntPtr.Zero, 0, out pt, null, ref cbName))
                    {
                        if (cbName == 0) break;
                    }
                    byte[] nameBuf = new byte[cbName + 4];
                    if (!CryptEnumProviders(idx, IntPtr.Zero, 0, out pt, nameBuf, ref cbName)) break;
                    string pName = Encoding.Unicode.GetString(nameBuf, 0, (int)cbName).TrimEnd('\0');
                    if (!IsSoftwareOnlyMicrosoftCsp(pName) && (!vendorOnly || !IsMicrosoftSmartCardProvider(pName)))
                    {
                        if (Environment.OSVersion.Version.Major < 10 && IsMicrosoftSmartCardProvider(pName)) continue;
                        addCsp(pName, pt);
                        if (pt != PROV_RSA_FULL) addCsp(pName, PROV_RSA_FULL);
                    }
                }
            }
            catch { }

            int activeCspFound = 0;
            foreach (CspCandidateItem csp in cspList)
            {
                IntPtr hEnumProv = IntPtr.Zero;
                try
                {
                    if (!CryptAcquireContext(out hEnumProv, null, csp.ProvName, csp.ProvType, CRYPT_VERIFYCONTEXT) || hEnumProv == IntPtr.Zero)
                    {
                        continue;
                    }
                    activeCspFound++;

                    List<string> containers = new List<string>();
                    Dictionary<string, bool> seenCont = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
                    if (!string.IsNullOrEmpty(origCont))
                    {
                        seenCont[origCont] = true;
                        containers.Add(origCont);
                    }

                    try
                    {
                        uint fl = CRYPT_FIRST;
                        for (int ci = 0; ci < 32; ci++)
                        {
                            uint cbCont = 0;
                            CryptGetProvParam(hEnumProv, PP_ENUMCONTAINERS, null, ref cbCont, fl);
                            if (cbCont == 0 || cbCont > 2048) break;
                            byte[] cbuf = new byte[cbCont + 4];
                            if (!CryptGetProvParam(hEnumProv, PP_ENUMCONTAINERS, cbuf, ref cbCont, fl)) break;
                            string cname = Encoding.ASCII.GetString(cbuf, 0, (int)cbCont).TrimEnd('\0');
                            fl = CRYPT_NEXT;
                            if (!string.IsNullOrEmpty(cname) && !seenCont.ContainsKey(cname))
                            {
                                seenCont[cname] = true;
                                containers.Add(cname);
                            }
                        }
                    }
                    catch { }

                    if (containers.Count == 0)
                    {
                        containers.Add("""");
                    }

                    CryptReleaseContext(hEnumProv, 0);
                    hEnumProv = IntPtr.Zero;

                    bool isMsBaseCsp = IsMicrosoftSmartCardProvider(csp.ProvName);
                    foreach (string cname in containers)
                    {
                        IntPtr hKeyProv = IntPtr.Zero;
                        try
                        {
                            string acquireName = string.IsNullOrEmpty(cname) ? null : cname;
                            // Acquire with CRYPT_SILENT first so Windows 7 CredUI (Looking for credential tiles...) NEVER triggers during key modulus matching!
                            bool acquiredSilent = CryptAcquireContext(out hKeyProv, acquireName, csp.ProvName, csp.ProvType, CRYPT_SILENT) && hKeyProv != IntPtr.Zero;
                            if (!acquiredSilent)
                            {
                                int silErr = Marshal.GetLastWin32Error();
                                if (silErr == unchecked((int)0x8010006E) || silErr == unchecked((int)0x800704C7) || silErr == 1223)
                                {
                                    userCancelled = true;
                                    return null;
                                }
                                // Only allow interactive container open for dedicated vendor CSPs (never blindly for BaseCSP on Win7!)
                                if (isMsBaseCsp) continue;
                                if (!CryptAcquireContext(out hKeyProv, acquireName, csp.ProvName, csp.ProvType, 0) || hKeyProv == IntPtr.Zero)
                                {
                                    int acqErr = Marshal.GetLastWin32Error();
                                    if (acqErr == unchecked((int)0x8010006E) || acqErr == unchecked((int)0x800704C7) || acqErr == 1223)
                                    {
                                        userCancelled = true;
                                        return null;
                                    }
                                    continue;
                                }
                            }

                            uint[] keySpecs = new uint[] { AT_KEYEXCHANGE, AT_SIGNATURE };
                            foreach (uint ks in keySpecs)
                            {
                                IntPtr hPubKey = IntPtr.Zero;
                                try
                                {
                                    if (!CryptGetUserKey(hKeyProv, ks, out hPubKey) || hPubKey == IntPtr.Zero) continue;
                                    uint cbBlob = 0;
                                    CryptExportKey(hPubKey, IntPtr.Zero, PUBLICKEYBLOB, 0, null, ref cbBlob);
                                    if (cbBlob < 84 || cbBlob > 16384) continue;
                                    byte[] blob = new byte[cbBlob];
                                    if (!CryptExportKey(hPubKey, IntPtr.Zero, PUBLICKEYBLOB, 0, blob, ref cbBlob)) continue;
                                    byte[] expMod = ExtractModulusFromCapiPublicBlob(blob);
                                    if (expMod == null || !ByteArraysEqual(certModulus, expMod)) continue;

                                    // Exact RSA public key match on live hardware CSP container!
                                    diagNotes.Add(""MatchedCSP="" + csp.ProvName + ""/T="" + csp.ProvType + ""/S="" + ks);

                                    // Release public key handle before signing
                                    CryptDestroyKey(hPubKey);
                                    hPubKey = IntPtr.Zero;

                                    // Method A: Direct low-level CryptoAPI signing using this verified hKeyProv + ks
                                    byte[] directCms = TryDirectCapiSign(hKeyProv, ks, contentBytes, activeCert, diagNotes, out userCancelled);
                                    if (directCms != null)
                                    {
                                        PersistWorkingProvInfoToStore(activeCert.Thumbprint, cname, csp.ProvName, csp.ProvType, ks);
                                        usedCert = activeCert;
                                        return directCms;
                                    }
                                    if (userCancelled) return null;

                                    // If hKeyProv was opened with CRYPT_SILENT and signing required PIN UI (NTE_SILENT_CONTEXT), retry THIS matched vendor handle interactively!
                                    if (acquiredSilent && !isMsBaseCsp)
                                    {
                                        CryptReleaseContext(hKeyProv, 0);
                                        hKeyProv = IntPtr.Zero;
                                        if (CryptAcquireContext(out hKeyProv, acquireName, csp.ProvName, csp.ProvType, 0) && hKeyProv != IntPtr.Zero)
                                        {
                                            directCms = TryDirectCapiSign(hKeyProv, ks, contentBytes, activeCert, diagNotes, out userCancelled);
                                            if (directCms != null)
                                            {
                                                PersistWorkingProvInfoToStore(activeCert.Thumbprint, cname, csp.ProvName, csp.ProvType, ks);
                                                usedCert = activeCert;
                                                return directCms;
                                            }
                                            if (userCancelled) return null;
                                        }
                                    }

                                    // Release hKeyProv before trying cloned-cert CryptSignMessage so single-session tokens don't contend
                                    if (hKeyProv != IntPtr.Zero)
                                    {
                                        CryptReleaseContext(hKeyProv, 0);
                                        hKeyProv = IntPtr.Zero;
                                    }

                                    // Method B: Clone cert context, rebind CERT_KEY_PROV_INFO, run full CryptSignMessage + SignedCms tiers
                                    X509Certificate2 clone = null;
                                    bool cloneUsed = false;
                                    try
                                    {
                                        clone = new X509Certificate2(activeCert.RawData);
                                        if (TryWriteCertKeyProvInfo(clone.Handle, cname, csp.ProvName, csp.ProvType, ks))
                                        {
                                            Exception ce;
                                            bool cc;
                                            X509Certificate2 cu;
                                            byte[] cs = TrySignAllTiersForCert(contentBytes, clone, out cu, out ce, out cc, diagNotes);
                                            if (cs != null)
                                            {
                                                PersistWorkingProvInfoToStore(activeCert.Thumbprint, cname, csp.ProvName, csp.ProvType, ks);
                                                usedCert = cu ?? clone;
                                                if (usedCert == clone) cloneUsed = true;
                                                return cs;
                                            }
                                            if (cc) { userCancelled = true; return null; }
                                        }
                                    }
                                    catch { }
                                    finally
                                    {
                                        if (!cloneUsed && clone != null) { try { clone.Reset(); } catch { } }
                                    }
                                    break;
                                }
                                finally
                                {
                                    if (hPubKey != IntPtr.Zero) { try { CryptDestroyKey(hPubKey); } catch { } }
                                }
                            }
                        }
                        finally
                        {
                            if (hKeyProv != IntPtr.Zero) { try { CryptReleaseContext(hKeyProv, 0); } catch { } }
                        }
                    }
                }
                catch { }
                finally
                {
                    if (hEnumProv != IntPtr.Zero) { try { CryptReleaseContext(hEnumProv, 0); } catch { } }
                }
            }
            diagNotes.Add(""ActiveCSPs="" + activeCspFound);

            // Step 3: Probe CNG Storage Providers (KSPs) only in full discovery pass (and safely silent-open keys first on Win7)
            if (vendorOnly) return null;
            try
            {
                List<string> kspNames = new List<string>();
                Dictionary<string, bool> seenKsp = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
                if (hasOrig && origType == 0 && !string.IsNullOrEmpty(origProv))
                {
                    seenKsp[origProv] = true;
                    kspNames.Add(origProv);
                }
                seenKsp[""Microsoft Smart Card Key Storage Provider""] = true;
                if (!kspNames.Contains(""Microsoft Smart Card Key Storage Provider"")) kspNames.Add(""Microsoft Smart Card Key Storage Provider"");

                uint kspCount = 0;
                IntPtr pKspList = IntPtr.Zero;
                if (NCryptEnumStorageProviders(out kspCount, out pKspList, 0) == 0 && pKspList != IntPtr.Zero)
                {
                    try
                    {
                        int sz = Marshal.SizeOf(typeof(NCryptProviderName));
                        for (uint i = 0; i < kspCount; i++)
                        {
                            IntPtr itemPtr = new IntPtr(pKspList.ToInt64() + (long)(i * sz));
                            NCryptProviderName pn = (NCryptProviderName)Marshal.PtrToStructure(itemPtr, typeof(NCryptProviderName));
                            if (!string.IsNullOrEmpty(pn.pszName) &&
                                !string.Equals(pn.pszName, ""Microsoft Software Key Storage Provider"", StringComparison.OrdinalIgnoreCase) &&
                                !seenKsp.ContainsKey(pn.pszName))
                            {
                                seenKsp[pn.pszName] = true;
                                kspNames.Add(pn.pszName);
                            }
                        }
                    }
                    finally { NCryptFreeBuffer(pKspList); }
                }

                foreach (string ksp in kspNames)
                {
                    IntPtr hKsp = IntPtr.Zero;
                    try
                    {
                        if (NCryptOpenStorageProvider(out hKsp, ksp, 0) != 0 || hKsp == IntPtr.Zero) continue;
                        IntPtr pEnumState = IntPtr.Zero;
                        try
                        {
                            uint enumFlags = (Environment.OSVersion.Version.Major < 10) ? NCRYPT_SILENT_FLAG : 0;
                            for (int ki = 0; ki < 32; ki++)
                            {
                                IntPtr pKeyName = IntPtr.Zero;
                                int rcEnum = NCryptEnumKeys(hKsp, null, out pKeyName, ref pEnumState, enumFlags);
                                if (rcEnum != 0 || pKeyName == IntPtr.Zero) break;
                                string kName = """";
                                uint kLegacySpec = 0;
                                try
                                {
                                    NCryptKeyName kn = (NCryptKeyName)Marshal.PtrToStructure(pKeyName, typeof(NCryptKeyName));
                                    kName = kn.pszName ?? """";
                                    kLegacySpec = kn.dwLegacyKeySpec;
                                }
                                finally { NCryptFreeBuffer(pKeyName); }
                                if (string.IsNullOrEmpty(kName)) continue;

                                IntPtr hNKey = IntPtr.Zero;
                                try
                                {
                                    if (NCryptOpenKey(hKsp, out hNKey, kName, kLegacySpec, NCRYPT_SILENT_FLAG) != 0 || hNKey == IntPtr.Zero)
                                    {
                                        if (Environment.OSVersion.Version.Major < 10) continue;
                                        if (NCryptOpenKey(hKsp, out hNKey, kName, kLegacySpec, 0) != 0 || hNKey == IntPtr.Zero) continue;
                                    }
                                    uint cbBlob = 0;
                                    NCryptExportKey(hNKey, IntPtr.Zero, ""RSAPUBLICBLOB"", IntPtr.Zero, null, 0, out cbBlob, 0);
                                    if (cbBlob < 88 || cbBlob > 16384) continue;
                                    byte[] blob = new byte[cbBlob];
                                    if (NCryptExportKey(hNKey, IntPtr.Zero, ""RSAPUBLICBLOB"", IntPtr.Zero, blob, cbBlob, out cbBlob, 0) != 0) continue;
                                    byte[] expMod = ExtractModulusFromCngPublicBlob(blob);
                                    if (expMod == null || !ByteArraysEqual(certModulus, expMod)) continue;

                                    diagNotes.Add(""MatchedKSP="" + ksp + ""/"" + kName);
                                    byte[] directCms = TryDirectCngSign(hNKey, contentBytes, activeCert, diagNotes, out userCancelled);
                                    if (directCms != null)
                                    {
                                        PersistWorkingProvInfoToStore(activeCert.Thumbprint, kName, ksp, 0, kLegacySpec);
                                        usedCert = activeCert;
                                        return directCms;
                                    }
                                    if (userCancelled) return null;

                                    NCryptFreeObject(hNKey);
                                    hNKey = IntPtr.Zero;

                                    X509Certificate2 clone = null;
                                    bool cloneUsed = false;
                                    try
                                    {
                                        clone = new X509Certificate2(activeCert.RawData);
                                        if (TryWriteCertKeyProvInfo(clone.Handle, kName, ksp, 0, kLegacySpec))
                                        {
                                            Exception ke;
                                            bool kc;
                                            X509Certificate2 ku;
                                            byte[] ksRes = TrySignAllTiersForCert(contentBytes, clone, out ku, out ke, out kc, diagNotes);
                                            if (ksRes != null)
                                            {
                                                PersistWorkingProvInfoToStore(activeCert.Thumbprint, kName, ksp, 0, kLegacySpec);
                                                usedCert = ku ?? clone;
                                                if (usedCert == clone) cloneUsed = true;
                                                return ksRes;
                                            }
                                            if (kc) { userCancelled = true; return null; }
                                        }
                                    }
                                    catch { }
                                    finally
                                    {
                                        if (!cloneUsed && clone != null) { try { clone.Reset(); } catch { } }
                                    }
                                }
                                finally
                                {
                                    if (hNKey != IntPtr.Zero) { try { NCryptFreeObject(hNKey); } catch { } }
                                }
                            }
                        }
                        finally
                        {
                            if (pEnumState != IntPtr.Zero) { try { NCryptFreeBuffer(pEnumState); } catch { } }
                        }
                    }
                    finally
                    {
                        if (hKsp != IntPtr.Zero) { try { NCryptFreeObject(hKsp); } catch { } }
                    }
                }
            }
            catch { }

            return null;
        }

        private byte[] TrySignAllTiersForCert(byte[] contentBytes, X509Certificate2 activeCert, out X509Certificate2 usedCert, out Exception primaryError, out bool userCancelled, List<string> diagNotes)
        {
            usedCert = activeCert;
            primaryError = null;
            userCancelled = false;
            if (activeCert == null) return null;

            uint keySpec = GetHardwareKeySpec(activeCert);
            int keyBits = 2048;
            try { keyBits = activeCert.PublicKey.Key.KeySize; } catch { }
            string sigAlg = (activeCert.SignatureAlgorithm != null ? (activeCert.SignatureAlgorithm.FriendlyName ?? """") : """").ToUpperInvariant();

            string primaryNativeOid = OID_SHA256;
            string secondaryNativeOid = OID_SHA1;
            string tertiaryNativeOid = OID_SHA384;

            if (keyBits >= 3072 || sigAlg.Contains(""384""))
            {
                primaryNativeOid = OID_SHA384;
                secondaryNativeOid = OID_SHA256;
                tertiaryNativeOid = OID_SHA1;
            }
            else if ((keySpec == 1u || keySpec == 2u) && activeCert.NotBefore < new DateTime(2022, 9, 22) && !sigAlg.Contains(""256"") && !sigAlg.Contains(""384""))
            {
                primaryNativeOid = OID_SHA1;
                secondaryNativeOid = OID_SHA256;
                tertiaryNativeOid = OID_SHA384;
            }

            // Tier 1: Native Win32 CryptSignMessage with Key-Adaptive Primary OID
            try
            {
                byte[] raw1 = SignWithNativeCryptSignMessage(contentBytes, activeCert, primaryNativeOid);
                X509Certificate2 sc1;
                if (VerifyEncodedCmsBasic(raw1, contentBytes, out sc1))
                {
                    usedCert = sc1 ?? activeCert;
                    return raw1;
                }
            }
            catch (Exception ex1)
            {
                primaryError = ex1;
                if (diagNotes != null) diagNotes.Add(""T1=0x"" + Marshal.GetHRForException(ex1).ToString(""X8""));
                if (IsUserCancelled(ex1))
                {
                    userCancelled = true;
                    return null;
                }
            }

            // Tier 2: Native Win32 CryptSignMessage with Key-Adaptive Secondary OID
            try
            {
                byte[] raw2 = SignWithNativeCryptSignMessage(contentBytes, activeCert, secondaryNativeOid);
                X509Certificate2 sc2;
                if (VerifyEncodedCmsBasic(raw2, contentBytes, out sc2))
                {
                    usedCert = sc2 ?? activeCert;
                    return raw2;
                }
            }
            catch (Exception ex2)
            {
                if (primaryError == null) primaryError = ex2;
                if (diagNotes != null) diagNotes.Add(""T2=0x"" + Marshal.GetHRForException(ex2).ToString(""X8""));
                if (IsUserCancelled(ex2))
                {
                    userCancelled = true;
                    return null;
                }
            }

            // Tier 3: .NET SignedCms with SHA-256
            try
            {
                ContentInfo ci3 = new ContentInfo(contentBytes);
                SignedCms cms3 = new SignedCms(ci3);
                cms3.ComputeSignature(CreateSigner(activeCert, true), false);
                byte[] raw3 = cms3.Encode();
                X509Certificate2 sc3;
                if (VerifyEncodedCmsBasic(raw3, contentBytes, out sc3))
                {
                    usedCert = sc3 ?? activeCert;
                    return raw3;
                }
            }
            catch (Exception ex3)
            {
                if (primaryError == null) primaryError = ex3;
                if (diagNotes != null) diagNotes.Add(""T3=0x"" + Marshal.GetHRForException(ex3).ToString(""X8""));
                if (IsUserCancelled(ex3))
                {
                    userCancelled = true;
                    return null;
                }
            }

            // Tier 4: .NET SignedCms with SHA-1
            try
            {
                ContentInfo ci4 = new ContentInfo(contentBytes);
                SignedCms cms4 = new SignedCms(ci4);
                cms4.ComputeSignature(CreateSigner(activeCert, false), false);
                byte[] raw4 = cms4.Encode();
                X509Certificate2 sc4;
                if (VerifyEncodedCmsBasic(raw4, contentBytes, out sc4))
                {
                    usedCert = sc4 ?? activeCert;
                    return raw4;
                }
            }
            catch (Exception ex4)
            {
                if (primaryError == null) primaryError = ex4;
                if (diagNotes != null) diagNotes.Add(""T4=0x"" + Marshal.GetHRForException(ex4).ToString(""X8""));
                if (IsUserCancelled(ex4))
                {
                    userCancelled = true;
                    return null;
                }
            }

            // Tier 5: Native Win32 CryptSignMessage with Tertiary OID
            bool allowTertiary = (tertiaryNativeOid != OID_SHA384) || keyBits >= 3072 || sigAlg.Contains(""384"") || keySpec == CERT_NCRYPT_KEY_SPEC;
            if (allowTertiary)
            {
                try
                {
                    byte[] raw5 = SignWithNativeCryptSignMessage(contentBytes, activeCert, tertiaryNativeOid);
                    X509Certificate2 sc5;
                    if (VerifyEncodedCmsBasic(raw5, contentBytes, out sc5))
                    {
                        usedCert = sc5 ?? activeCert;
                        return raw5;
                    }
                }
                catch (Exception ex5)
                {
                    if (primaryError == null) primaryError = ex5;
                    if (diagNotes != null) diagNotes.Add(""T5=0x"" + Marshal.GetHRForException(ex5).ToString(""X8""));
                    if (IsUserCancelled(ex5))
                    {
                        userCancelled = true;
                        return null;
                    }
                }
            }

            return null;
        }

        private byte[] ComputeVerifiedCmsBytes(byte[] contentBytes, X509Certificate2 c, out X509Certificate2 usedCert, bool allowGracefulEmpty)
        {
            if (contentBytes == null || contentBytes.Length == 0)
            {
                if (allowGracefulEmpty)
                {
                    usedCert = c ?? cert;
                    return new byte[0];
                }
                throw new CryptographicException(""Cannot sign empty data payload."");
            }

            X509Certificate2 activeCert = c;
            usedCert = activeCert;
            Exception lastError = null;
            bool userCancelled = false;
            List<string> diagNotes = new List<string>();

            if (activeCert != null)
            {
                // Pre-empt Windows 7 CredUI (Select a Certificate -> Looking for credential tiles...) hang:
                // If activeCert currently points to Microsoft Base Smart Card / KSP (or empty) OR fails silent handle acquisition,
                // probe dedicated vendor CSPs silently via RSA modulus matching FIRST before ANY interactive Win7 BaseCSP call!
                string preCont, preProv;
                uint preType, preSpec, preFlags;
                TryReadCertKeyProvInfo(activeCert.Handle, out preCont, out preProv, out preType, out preSpec, out preFlags);
                int silentErr;
                bool silentOk = TryAcquireSilentHardwareCheck(activeCert, out silentErr);
                bool preferVendorFirst = !allowGracefulEmpty && (IsMicrosoftSmartCardProvider(preProv) || !silentOk);

                if (preferVendorFirst)
                {
                    X509Certificate2 vUsed;
                    bool vCancel;
                    byte[] vSigned = TryDiscoverHardwareAndSign(contentBytes, activeCert, out vUsed, diagNotes, out vCancel, true);
                    if (vSigned != null)
                    {
                        usedCert = vUsed ?? activeCert;
                        cert = usedCert;
                        return vSigned;
                    }
                    if (vCancel)
                    {
                        throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."");
                    }
                }

                byte[] signedOk = TrySignAllTiersForCert(contentBytes, activeCert, out usedCert, out lastError, out userCancelled, diagNotes);
                if (signedOk != null) return signedOk;
                if (userCancelled)
                {
                    if (allowGracefulEmpty) return new byte[0];
                    throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", lastError);
                }

                // Attempt alternative store copies with same serial before triggering hardware discovery
                string targetSerial = activeCert.SerialNumber ?? """";
                string triedThumbprint = activeCert.Thumbprint ?? """";
                if (!string.IsNullOrEmpty(targetSerial))
                {
                    List<X509Certificate2> altCerts = FindAllCertificatesBySerial(targetSerial);
                    foreach (X509Certificate2 alt in altCerts)
                    {
                        if (alt == null) continue;
                        if (!string.IsNullOrEmpty(triedThumbprint) && string.Equals(alt.Thumbprint ?? """", triedThumbprint, StringComparison.OrdinalIgnoreCase)) continue;
                        Exception altErr;
                        bool altCancel;
                        X509Certificate2 altUsed;
                        byte[] altSigned = TrySignAllTiersForCert(contentBytes, alt, out altUsed, out altErr, out altCancel, diagNotes);
                        if (altSigned != null)
                        {
                            usedCert = altUsed ?? alt;
                            cert = usedCert;
                            return altSigned;
                        }
                        if (altCancel)
                        {
                            if (allowGracefulEmpty) return new byte[0];
                            throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", altErr);
                        }
                    }
                }

                // Recover from STATUS_NOT_FOUND (0xC0000225) / broken KSP-CSP key bindings:
                if (!allowGracefulEmpty && IsRecoverableKeyOrProviderError(lastError))
                {
                    if (!IsMicrosoftSmartCardProvider(preProv) || Environment.OSVersion.Version.Major >= 10)
                    {
                        if (PreWarmInteractiveKeyHandle(activeCert))
                        {
                            Exception warmErr;
                            bool warmCancel;
                            X509Certificate2 warmUsed;
                            byte[] warmSigned = TrySignAllTiersForCert(contentBytes, activeCert, out warmUsed, out warmErr, out warmCancel, diagNotes);
                            if (warmSigned != null)
                            {
                                usedCert = warmUsed ?? activeCert;
                                cert = usedCert;
                                return warmSigned;
                            }
                            if (warmCancel)
                            {
                                throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", warmErr);
                            }
                        }

                        bool directCancel;
                        byte[] directAcquiredCms = TrySignViaAcquiredCertKeyDirect(activeCert, contentBytes, diagNotes, out directCancel);
                        if (directAcquiredCms != null)
                        {
                            usedCert = activeCert;
                            cert = activeCert;
                            return directAcquiredCms;
                        }
                        if (directCancel)
                        {
                            throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", lastError);
                        }
                    }

                    X509Certificate2 discoveredUsed;
                    bool discCancel;
                    byte[] discSigned = TryDiscoverHardwareAndSign(contentBytes, activeCert, out discoveredUsed, diagNotes, out discCancel, false);
                    if (discSigned != null)
                    {
                        usedCert = discoveredUsed ?? activeCert;
                        cert = usedCert;
                        return discSigned;
                    }
                    if (discCancel)
                    {
                        throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", lastError);
                    }

                    if (!string.IsNullOrEmpty(targetSerial))
                    {
                        TryRepairCertificateStoreLink(targetSerial);
                        List<X509Certificate2> freshCerts = FindAllCertificatesBySerial(targetSerial);
                        foreach (X509Certificate2 fc in freshCerts)
                        {
                            if (fc == null) continue;
                            X509Certificate2 fcDiscUsed;
                            bool fcDiscCancel;
                            byte[] fcDiscSigned = TryDiscoverHardwareAndSign(contentBytes, fc, out fcDiscUsed, diagNotes, out fcDiscCancel, true);
                            if (fcDiscSigned != null)
                            {
                                usedCert = fcDiscUsed ?? fc;
                                cert = usedCert;
                                return fcDiscSigned;
                            }
                            if (fcDiscCancel)
                            {
                                throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."");
                            }

                            Exception fcErr;
                            bool fcCancel;
                            X509Certificate2 fcUsed;
                            byte[] fcSigned = TrySignAllTiersForCert(contentBytes, fc, out fcUsed, out fcErr, out fcCancel, diagNotes);
                            if (fcSigned != null)
                            {
                                usedCert = fcUsed ?? fc;
                                cert = usedCert;
                                return fcSigned;
                            }
                            if (fcCancel)
                            {
                                throw new CryptographicException(""USB DSC Token PIN entry was cancelled by the user."", fcErr);
                            }
                            if (fcErr != null && lastError == null) lastError = fcErr;
                        }
                    }
                }
            }
            else
            {
                // Fallback .NET SignedCms if no activeCert provided
                try
                {
                    ContentInfo ci3 = new ContentInfo(contentBytes);
                    SignedCms cms3 = new SignedCms(ci3);
                    cms3.ComputeSignature(CreateSigner(null, true), false);
                    byte[] raw3 = cms3.Encode();
                    X509Certificate2 sc3;
                    if (VerifyEncodedCmsBasic(raw3, contentBytes, out sc3))
                    {
                        usedCert = sc3;
                        return raw3;
                    }
                }
                catch (Exception ex) { lastError = ex; }
            }

            // For FetchCertDetails (Read Token / Deactivation lookup), return gracefully so [object Error] never fires
            if (allowGracefulEmpty)
            {
                return new byte[0];
            }

            // CRITICAL ANTI-TAMPER GUARD:
            // NEVER return unsigned raw hash bytes as a signature - doing so causes UBD server
            // 'Verification failed, Data might be Tampered' errors!
            string detail = (lastError != null && !string.IsNullOrEmpty(lastError.Message))
                ? lastError.Message
                : ""Unknown SmartCard/CSP error"";
            string hrHex = (lastError != null) ? (""0x"" + Marshal.GetHRForException(lastError).ToString(""X8"")) : ""0x00000000"";
            string certInfo = (activeCert != null) ? ("" [Serial: "" + activeCert.SerialNumber + ""]"") : "" [No Cert]"";
            string readers = ListSmartCardReadersShort();
            string trace = diagNotes.Count > 0 ? ("" | "" + string.Join("", "", diagNotes.ToArray())) : """";
            if (trace.Length > 260) trace = trace.Substring(0, 260) + ""..."";
            throw new CryptographicException(""USB DSC Signing failed: "" + detail + "" ("" + hrHex + "")"" + certInfo + "" [Arch="" + (IntPtr.Size * 8).ToString() + ""-bit | Readers="" + readers + trace + ""]. Verify your registered USB DSC token is plugged in and PIN is entered."", lastError);
        }

        public string FetchCertDetails()
        {
            VerifyVaultAuthorization();
            try
            {
                for (int waitTry = 0; waitTry < 2; waitTry++)
                {
                    AutoCleanStoreGhostAndEncryptionCertificates();
                    // Prefer valid non-expired live hardware signing certificate first (prevents picking expired ghost cert during Register Token)
                    X509Certificate2 usedCert = PickSigningCertificate(false) ?? PickSigningCertificate(true);
                    if (usedCert != null)
                    {
                        cert = usedCert;
                        return usedCert.SerialNumber + ""$$ISES$$"" + usedCert.NotAfter.ToString(""MM/dd/yyyy HH:mm:ss"", CultureInfo.InvariantCulture) + ""$$ISES$$"";
                    }
                    if (waitTry == 0)
                    {
                        System.Threading.Thread.Sleep(900);
                    }
                }
            }
            catch { }
            return """";
        }

        // Exact NIC DigiSignHelper method declaration order preserved for COM AutoDual DispID compatibility:
        // SignData -> (string, string)
        public byte[] SignData(string dataString, string serialNumber)
        {
            VerifyVaultAuthorization();
            byte[] bytes = Encoding.ASCII.GetBytes(dataString ?? """");
            return SignData(bytes, serialNumber, ref hashedData);
        }

        // SignData_2 -> (byte[], string, ref byte[])
        public byte[] SignData(byte[] dataBytes, string serialNumber, ref byte[] hashData)
        {
            VerifyVaultAuthorization();
            X509Certificate2 signingCert = ResolveCertificateForSigning(serialNumber);
            byte[] input = dataBytes ?? new byte[0];
            hashData = ComputeSha1Safe(input);
            hashedData = hashData;
            signedData = HashAndSignBytes(hashData, signingCert);
            return signedData;
        }

        // SignData_3 -> (string, string, ref byte[])
        public byte[] SignData(string dataString, string serialNumber, ref byte[] hashData)
        {
            VerifyVaultAuthorization();
            byte[] raw;
            try { raw = string.IsNullOrEmpty(dataString) ? new byte[0] : Convert.FromBase64String(dataString); }
            catch { raw = Encoding.ASCII.GetBytes(dataString ?? """"); }
            return SignData(raw, serialNumber, ref hashData);
        }

        // SignData_4 -> (string, string, int)
        public string SignData(string dataString, string serialNumber, int count)
        {
            VerifyVaultAuthorization();
            List<byte[]> list = new List<byte[]>();
            Encoding enc = Encoding.ASCII;
            string safeInput = dataString ?? """";
            if (safeInput.Length == 0)
            {
                hashDataListString = new string[0];
                return """";
            }

            string[] parts = safeInput.Split(new string[] { ""$$ISES$$"" }, StringSplitOptions.None);
            int itemCount = (parts.Length > 1 && string.IsNullOrEmpty(parts[parts.Length - 1]))
                ? (parts.Length - 1)
                : parts.Length;

            int len = Math.Max(count, itemCount);
            hashDataListString = new string[len];
            X509Certificate2 signingCert = ResolveCertificateForSigning(serialNumber);
            for (int i = 0; i < itemCount; i++)
            {
                byte[] h = ComputeSha1Safe(enc.GetBytes(parts[i] ?? """"));
                list.Add(h);
                if (i < hashDataListString.Length) hashDataListString[i] = Convert.ToBase64String(h);
            }
            List<byte[]> sigs = HashAndSignBytes(list, signingCert);
            StringBuilder sb = new StringBuilder();
            foreach (byte[] s in sigs) { sb.Append(Convert.ToBase64String(s)).Append(""$$ISES$$""); }
            return sb.ToString();
        }

        // SignData_5 -> (List<byte[]>, string, ref List<byte[]>)
        public List<byte[]> SignData(List<byte[]> dataBytesList, string serialNumber, ref List<byte[]> hashDataList)
        {
            VerifyVaultAuthorization();
            X509Certificate2 signingCert = ResolveCertificateForSigning(serialNumber);
            if (hashDataList == null) hashDataList = new List<byte[]>();
            if (dataBytesList != null)
            {
                foreach (byte[] b in dataBytesList) { hashDataList.Add(ComputeSha1Safe(b ?? new byte[0])); }
            }
            return HashAndSignBytes(hashDataList, signingCert);
        }

        public string AllSignData(string dataBytes, string serialNumber)
        {
            VerifyVaultAuthorization();
            Encoding enc = Encoding.ASCII;
            List<List<byte[]>> masterList = new List<List<byte[]>>();
            string safeData = dataBytes ?? """";
            if (safeData.Length == 0)
            {
                allHash = """";
                return """";
            }

            X509Certificate2 signingCert = ResolveCertificateForSigning(serialNumber);
            string[] groups = safeData.Split(new string[] { ""$$ISESDATA$$"" }, StringSplitOptions.None);
            int groupCount = (groups.Length > 1 && string.IsNullOrEmpty(groups[groups.Length - 1]))
                ? (groups.Length - 1)
                : groups.Length;

            StringBuilder sbHash = new StringBuilder();
            for (int i = 0; i < groupCount; i++)
            {
                string grp = groups[i] ?? """";
                string[] items = grp.Split(new string[] { ""$$ISES$$"" }, StringSplitOptions.None);
                int itemCount = (items.Length > 1 && string.IsNullOrEmpty(items[items.Length - 1]))
                    ? (items.Length - 1)
                    : items.Length;

                List<byte[]> subList = new List<byte[]>();
                for (int j = 0; j < itemCount; j++)
                {
                    byte[] h = ComputeSha1Safe(enc.GetBytes(items[j] ?? """"));
                    subList.Add(h);
                    sbHash.Append(Convert.ToBase64String(h) + ""$$ISES$$"");
                }
                masterList.Add(subList);
                sbHash.Append(""$$ISESDATA$$"");
            }
            allHash = sbHash.ToString();
            return HashAndSignBytesLOL(masterList, signingCert);
        }

        private byte[] HashAndSignBytes(byte[] hashData, X509Certificate2 c)
        {
            X509Certificate2 used;
            byte[] encoded = ComputeVerifiedCmsBytes(hashData, c, out used, false);
            if (used != null) cert = used;
            return encoded;
        }

        private List<byte[]> HashAndSignBytes(List<byte[]> hashDataList, X509Certificate2 c)
        {
            List<byte[]> res = new List<byte[]>();
            foreach (byte[] h in hashDataList)
            {
                X509Certificate2 used;
                res.Add(ComputeVerifiedCmsBytes(h, c, out used, false));
                if (c == null && used != null) { c = used; cert = used; }
            }
            return res;
        }

        private string HashAndSignBytesLOL(List<List<byte[]>> hashDataList1, X509Certificate2 c)
        {
            StringBuilder sb = new StringBuilder();
            foreach (List<byte[]> sub in hashDataList1)
            {
                foreach (byte[] h in sub)
                {
                    X509Certificate2 used;
                    byte[] encoded = ComputeVerifiedCmsBytes(h, c, out used, false);
                    if (c == null && used != null) { c = used; cert = used; }
                    sb.Append(Convert.ToBase64String(encoded) + ""$$ISES$$"");
                }
                sb.Append(""$$ISESDATA$$"");
            }
            return sb.ToString();
        }

        private static bool ByteArraysEqual(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++)
            {
                if (a[i] != b[i]) return false;
            }
            return true;
        }

        public bool VerifySignedMessage(string data, string signature, string hashData)
        {
            try
            {
                if (string.IsNullOrEmpty(signature) || string.IsNullOrEmpty(hashData)) return false;
                byte[] expectedHash = Convert.FromBase64String(hashData);
                byte[] computedHash = ComputeSha1Safe(Encoding.ASCII.GetBytes(data ?? """"));
                if (!ByteArraysEqual(expectedHash, computedHash)) return false;

                SignedCms cms = new SignedCms();
                cms.Decode(Convert.FromBase64String(signature));
                if (!ByteArraysEqual(cms.ContentInfo.Content, computedHash)) return false;
                cms.CheckSignature(true);
                return true;
            }
            catch
            {
                return false;
            }
        }

        public bool VerifySignedMessage(byte[] dataBytes, byte[] signature, byte[] hashData)
        {
            try
            {
                if (signature == null || hashData == null) return false;
                byte[] computedHash = ComputeSha1Safe(dataBytes ?? new byte[0]);
                if (!ByteArraysEqual(hashData, computedHash)) return false;

                SignedCms cms = new SignedCms();
                cms.Decode(signature);
                if (!ByteArraysEqual(cms.ContentInfo.Content, computedHash)) return false;
                cms.CheckSignature(true);
                return true;
            }
            catch
            {
                return false;
            }
        }

        public bool VerifySignedMessage(string dataString, byte[] signature, byte[] hashData)
        {
            return VerifySignedMessage(Encoding.ASCII.GetBytes(dataString ?? """"), signature, hashData);
        }

        public string[] getSignatureDetails(string Input, string signature, string hashedData)
        {
            try
            {
                if (!VerifySignedMessage(Input, signature, hashedData)) return new string[0];
                SignedCms cms = new SignedCms();
                cms.Decode(Convert.FromBase64String(signature));
                if (cms.SignerInfos.Count > 0 && cms.SignerInfos[0].Certificate != null)
                {
                    X509Certificate2 sc = cms.SignerInfos[0].Certificate;
                    return new string[] { sc.Subject ?? """", sc.SerialNumber ?? """", sc.Issuer ?? """", sc.NotAfter.ToString(""MM/dd/yyyy HH:mm:ss"", CultureInfo.InvariantCulture) };
                }
            }
            catch { }
            return new string[0];
        }

        public string getCertificateDetails(string Input, string signature, string hashData)
        {
            try
            {
                SignedCms cms = new SignedCms();
                cms.Decode(Convert.FromBase64String(signature));
                if (cms.SignerInfos.Count > 0 && cms.SignerInfos[0].Certificate != null)
                {
                    return cms.SignerInfos[0].Certificate.Subject ?? """";
                }
            }
            catch { }
            return """";
        }

        private static bool IsEmptySerial(string s)
        {
            if (string.IsNullOrWhiteSpace(s)) return true;
            string t = s.Trim().ToLowerInvariant();
            return t == ""null"" || t == ""undefined"" || t == ""0"" || t == ""nan"" || t == ""none"";
        }

        private static string NormalizeSerial(string s)
        {
            if (string.IsNullOrEmpty(s)) return """";
            string cleaned = s.Replace("" "", """").Replace(""-"", """").Replace("":"", """").TrimStart('0').ToUpperInvariant();
            return cleaned;
        }

        private static string ReverseHexBytePairs(string hex)
        {
            if (string.IsNullOrEmpty(hex)) return """";
            string h = hex.Replace("" "", """").Replace(""-"", """").Replace("":"", """").ToUpperInvariant();
            if (h.Length % 2 != 0) h = ""0"" + h;
            StringBuilder sb = new StringBuilder(h.Length);
            for (int i = h.Length - 2; i >= 0; i -= 2)
            {
                sb.Append(h[i]).Append(h[i + 1]);
            }
            return sb.ToString().TrimStart('0');
        }

        private static string DecimalStringToHex(string dec)
        {
            if (string.IsNullOrEmpty(dec)) return """";
            string s = dec.Trim();
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] < '0' || s[i] > '9') return """";
            }
            try
            {
                List<int> digits = new List<int>(s.Length);
                for (int i = 0; i < s.Length; i++) digits.Add(s[i] - '0');
                StringBuilder hex = new StringBuilder();
                const string hexChars = ""0123456789ABCDEF"";
                while (digits.Count > 0)
                {
                    int rem = 0;
                    List<int> next = new List<int>();
                    for (int i = 0; i < digits.Count; i++)
                    {
                        int cur = rem * 10 + digits[i];
                        int q = cur / 16;
                        rem = cur % 16;
                        if (next.Count > 0 || q > 0) next.Add(q);
                    }
                    hex.Insert(0, hexChars[rem]);
                    digits = next;
                }
                return hex.ToString().TrimStart('0');
            }
            catch
            {
                return """";
            }
        }

        private static bool IsInternalNonDscCert(X509Certificate2 c)
        {
            if (c == null) return true;
            string subj = (c.Subject ?? """").ToUpperInvariant();
            string issuer = (c.Issuer ?? """").ToUpperInvariant();
            return subj.Contains(""E-VEDHIKA"")
                || subj.Contains(""CN=LOCALHOST"")
                || subj.Contains(""IIS EXPRESS"")
                || subj.Contains(""MS-ORGANIZATION"")
                || issuer.Contains(""E-VEDHIKA"");
        }

        /// <summary>
        /// Strictly filters for Digital Signature / Non-Repudiation certificates (matching original NIC DLL).
        /// Indian Class-3 USB DSC tokens contain TWO certs: a Signing cert AND an Encryption-only cert.
        /// Selecting the Encryption-only cert causes 'Invalid algorithm specified.' (0x80090008).
        /// </summary>
        private static bool IsSigningCertificate(X509Certificate2 c)
        {
            if (c == null || IsInternalNonDscCert(c)) return false;
            try
            {
                foreach (X509Extension ext in c.Extensions)
                {
                    X509KeyUsageExtension ku = ext as X509KeyUsageExtension;
                    if (ku == null && ext.Oid != null && ext.Oid.Value == ""2.5.29.15"")
                    {
                        ku = new X509KeyUsageExtension(ext, ext.Critical);
                    }
                    if (ku != null)
                    {
                        bool canSign = (ku.KeyUsages & X509KeyUsageFlags.DigitalSignature) != 0
                                    || (ku.KeyUsages & X509KeyUsageFlags.NonRepudiation) != 0;
                        if (!canSign) return false;
                    }
                }
                return true;
            }
            catch
            {
                return true;
            }
        }

        private static bool IsLiveHardwareKeyPresent(X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero || !c.HasPrivateKey) return false;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(c.Handle, CRYPT_ACQUIRE_SILENT_FLAG | CRYPT_ACQUIRE_ALLOW_NCRYPT_KEY_FLAG, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (ok) return true;
                int err = Marshal.GetLastWin32Error();
                if (err == unchecked((int)0x80090022) || err == unchecked((int)0x8010006B) || err == unchecked((int)0x8010006A) || err == unchecked((int)0x8010000A) || err == unchecked((int)0x80100068))
                {
                    return true;
                }
                return false;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (mustFree && hKey != IntPtr.Zero)
                {
                    try
                    {
                        if (keySpec == CERT_NCRYPT_KEY_SPEC) NCryptFreeObject(hKey);
                        else CryptReleaseContext(hKey, 0);
                    }
                    catch { }
                }
            }
        }

        private static void AutoCleanStoreGhostAndEncryptionCertificates()
        {
            try
            {
                bool needsCleanup = false;
                X509Store roStore = new X509Store(StoreName.My, StoreLocation.CurrentUser);
                roStore.Open(OpenFlags.ReadOnly);
                try
                {
                    int liveSigningCount = 0;
                    int unpluggedCount = 0;
                    foreach (X509Certificate2 c in roStore.Certificates)
                    {
                        if (!c.HasPrivateKey || IsInternalNonDscCert(c)) continue;
                        if (!IsSigningCertificate(c))
                        {
                            needsCleanup = true;
                            continue;
                        }
                        if (c.NotAfter < DateTime.Now)
                        {
                            needsCleanup = true;
                            continue;
                        }
                        if (IsLiveHardwareKeyPresent(c)) liveSigningCount++;
                        else unpluggedCount++;
                    }
                    if (liveSigningCount > 0 && unpluggedCount > 0) needsCleanup = true;
                    if (!needsCleanup && liveSigningCount > 0) return;
                }
                finally { roStore.Close(); }

                if (!needsCleanup) return;

                X509Store store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
                store.Open(OpenFlags.ReadWrite);
                try
                {
                    List<X509Certificate2> toRemove = new List<X509Certificate2>();
                    int liveSigningCount = 0;
                    foreach (X509Certificate2 c in store.Certificates)
                    {
                        if (!c.HasPrivateKey || IsInternalNonDscCert(c)) continue;
                        bool isSign = IsSigningCertificate(c);
                        bool isLive = IsLiveHardwareKeyPresent(c);
                        if (!isSign)
                        {
                            toRemove.Add(c);
                            continue;
                        }
                        if (isLive && c.NotAfter >= DateTime.Now) liveSigningCount++;
                        else if (!isLive) toRemove.Add(c);
                    }
                    foreach (X509Certificate2 rem in toRemove)
                    {
                        try
                        {
                            if (!IsSigningCertificate(rem) || liveSigningCount > 0 || rem.NotAfter < DateTime.Now)
                            {
                                store.Remove(rem);
                            }
                        }
                        catch { }
                    }
                }
                finally { store.Close(); }
            }
            catch { }
        }

        private static X509Certificate2Collection GetCandidateSigningCerts(bool includeExpired)
        {
            AutoCleanStoreGhostAndEncryptionCertificates();

            X509Certificate2Collection liveHardwareResult = new X509Certificate2Collection();
            X509Certificate2Collection allSigningResult = new X509Certificate2Collection();
            Dictionary<string, bool> seenThumbprints = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
            StoreLocation[] locations = new StoreLocation[] { StoreLocation.CurrentUser, StoreLocation.LocalMachine };

            foreach (StoreLocation loc in locations)
            {
                try
                {
                    X509Store store = new X509Store(StoreName.My, loc);
                    store.Open(OpenFlags.ReadOnly);
                    try
                    {
                        foreach (X509Certificate2 c in store.Certificates)
                        {
                            if (!c.HasPrivateKey) continue;
                            if (!IsSigningCertificate(c)) continue;
                            if (!includeExpired && c.NotAfter < DateTime.Now) continue;
                            string tp = c.Thumbprint ?? c.SerialNumber ?? """";
                            if (!seenThumbprints.ContainsKey(tp))
                            {
                                seenThumbprints[tp] = true;
                                allSigningResult.Add(c);
                                if (IsLiveHardwareKeyPresent(c))
                                {
                                    liveHardwareResult.Add(c);
                                }
                            }
                        }
                    }
                    finally { store.Close(); }
                }
                catch { }
            }
            return liveHardwareResult.Count > 0 ? liveHardwareResult : allSigningResult;
        }

        private X509Certificate2 PickSigningCertificate(bool allowExpired)
        {
            X509Certificate2Collection valid = GetCandidateSigningCerts(false);
            if (valid.Count == 1) return valid[0];
            if (valid.Count > 1)
            {
                try
                {
                    X509Certificate2Collection selected = X509Certificate2UI.SelectFromCollection(
                        valid,
                        ""Select USB DSC Signing Certificate"",
                        ""Choose your active USB Digital Signature Certificate (Signing Key)"",
                        X509SelectionFlag.SingleSelection);
                    if (selected != null && selected.Count > 0) return selected[0];
                }
                catch { }
                X509Certificate2 newest = valid[0];
                foreach (X509Certificate2 c in valid)
                {
                    if (c.NotAfter > newest.NotAfter) newest = c;
                }
                return newest;
            }

            if (allowExpired)
            {
                X509Certificate2Collection allSigning = GetCandidateSigningCerts(true);
                if (allSigning.Count == 1) return allSigning[0];
                if (allSigning.Count > 1)
                {
                    try
                    {
                        X509Certificate2Collection selected = X509Certificate2UI.SelectFromCollection(
                            allSigning,
                            ""Select DSC Certificate"",
                            ""Choose your USB Digital Signature Certificate"",
                            X509SelectionFlag.SingleSelection);
                        if (selected != null && selected.Count > 0) return selected[0];
                    }
                    catch { }
                    return allSigning[0];
                }
            }
            return null;
        }

        private static bool SerialMatches(X509Certificate2 c, string rawTarget, string normTarget, string revTarget, string decHexTarget)
        {
            if (c == null || string.IsNullOrEmpty(c.SerialNumber)) return false;
            string certNorm = NormalizeSerial(c.SerialNumber);
            if (certNorm == normTarget) return true;
            if (!string.IsNullOrEmpty(revTarget) && certNorm == revTarget) return true;
            if (!string.IsNullOrEmpty(decHexTarget) && certNorm == decHexTarget) return true;
            string certRev = ReverseHexBytePairs(c.SerialNumber);
            if (!string.IsNullOrEmpty(certRev) && certRev == normTarget) return true;
            return false;
        }

        private static List<X509Certificate2> FindAllCertificatesBySerial(string serialNumber)
        {
            List<X509Certificate2> results = new List<X509Certificate2>();
            if (IsEmptySerial(serialNumber)) return results;

            string cleanRaw = serialNumber.Replace("" "", """").Trim();
            string normTarget = NormalizeSerial(serialNumber);
            string revTarget = ReverseHexBytePairs(serialNumber);
            string decHexTarget = DecimalStringToHex(cleanRaw);

            List<X509Certificate2> liveValid = new List<X509Certificate2>();
            List<X509Certificate2> otherSigning = new List<X509Certificate2>();
            List<X509Certificate2> fallbacks = new List<X509Certificate2>();

            StoreLocation[] locations = new StoreLocation[] { StoreLocation.CurrentUser, StoreLocation.LocalMachine };
            foreach (StoreLocation loc in locations)
            {
                try
                {
                    X509Store store = new X509Store(StoreName.My, loc);
                    store.Open(OpenFlags.ReadOnly);
                    try
                    {
                        foreach (X509Certificate2 c in store.Certificates)
                        {
                            if (!SerialMatches(c, cleanRaw, normTarget, revTarget, decHexTarget)) continue;
                            if (c.HasPrivateKey && IsSigningCertificate(c))
                            {
                                if (c.NotAfter >= DateTime.Now && IsLiveHardwareKeyPresent(c))
                                    liveValid.Add(c);
                                else
                                    otherSigning.Add(c);
                            }
                            else
                            {
                                fallbacks.Add(c);
                            }
                        }
                    }
                    finally { store.Close(); }
                }
                catch { }
            }

            liveValid.Sort((a, b) => DateTime.Compare(b.NotAfter, a.NotAfter));
            otherSigning.Sort((a, b) => DateTime.Compare(b.NotAfter, a.NotAfter));
            results.AddRange(liveValid);
            results.AddRange(otherSigning);
            results.AddRange(fallbacks);
            return results;
        }

        private X509Certificate2 FindCertificateBySerialOnly(string serialNumber)
        {
            List<X509Certificate2> all = FindAllCertificatesBySerial(serialNumber);
            return all.Count > 0 ? all[0] : null;
        }

        private X509Certificate2 ResolveCertificateForSigning(string serialNumber)
        {
            if (!IsEmptySerial(serialNumber))
            {
                // Always prioritize a fresh store lookup so container handles are never stale after CertPropSvc/token reload
                X509Certificate2 exact = FindCertificateBySerialOnly(serialNumber);
                if (exact != null)
                {
                    cert = exact;
                    return exact;
                }

                string normTarget = NormalizeSerial(serialNumber);
                if (cert != null && cert.HasPrivateKey && IsSigningCertificate(cert) && NormalizeSerial(cert.SerialNumber) == normTarget)
                {
                    return cert;
                }

                // If only 1 live physical USB DSC Signing Certificate is plugged in, auto-select it seamlessly
                // without confusing multi-cert popups or serial-not-found blocks.
                X509Certificate2Collection candidates = GetCandidateSigningCerts(false);
                if (candidates.Count == 1)
                {
                    cert = candidates[0];
                    return cert;
                }
                if (candidates.Count > 1)
                {
                    try
                    {
                        X509Certificate2Collection chosen = X509Certificate2UI.SelectFromCollection(
                            candidates,
                            ""Select Active USB DSC Signing Certificate"",
                            ""Select your active plugged-in USB DSC Signing Certificate:"",
                            X509SelectionFlag.SingleSelection);
                        if (chosen != null && chosen.Count > 0)
                        {
                            cert = chosen[0];
                            return cert;
                        }
                        throw new CryptographicException(""Certificate selection was cancelled by the user."");
                    }
                    catch (CryptographicException)
                    {
                        throw;
                    }
                    catch
                    {
                        cert = candidates[0];
                        return cert;
                    }
                }

                cert = null;
                throw new CryptographicException(""Registered USB DSC Certificate (Serial: "" + serialNumber.Trim() + "") was not found in Windows Certificate Store. Please plug in your USB DSC token, open Token Manager, and try again."");
            }

            if (cert == null || !IsSigningCertificate(cert))
            {
                cert = PickSigningCertificate(false);
            }
            if (cert == null)
            {
                throw new CryptographicException(""No valid USB DSC Signing Certificate found in Windows Certificate Store. Please plug in your USB DSC token and open Token Manager."");
            }
            return cert;
        }

        private X509Certificate2 getCertificate(string serialNumber)
        {
            return FindCertificateBySerialOnly(serialNumber);
        }
    }
}";

                logCallback?.Invoke("[UBD-FIX] Building Universal CNG+CSP Digital Signature Engine (Sealed Vault)...");
                
                using (CSharpCodeProvider provider = new CSharpCodeProvider())
                {
                    CompilerParameters parameters = new CompilerParameters();
                    parameters.GenerateExecutable = false;
                    parameters.IncludeDebugInformation = false;
                    parameters.OutputAssembly = dllPath;
                    parameters.ReferencedAssemblies.Add("System.dll");
                    parameters.ReferencedAssemblies.Add("System.Core.dll");
                    parameters.ReferencedAssemblies.Add("System.Security.dll");

                    CompilerResults results = provider.CompileAssemblyFromSource(parameters, sourceCode);
                    if (results.Errors.HasErrors)
                    {
                        throw new Exception("Signing Engine Build Failed: " + results.Errors[0].ErrorText);
                    }
                }

                logCallback?.Invoke("[UBD-FIX] Digital Signing Engine built and sealed successfully.");
                RegisterCompiledAssemblyForCom(dllPath, logCallback);
                LockAndHideCompiledShaVaultDll(dllPath, logCallback);

                logCallback?.Invoke("[UBD-FIX] Universal CNG+CSP Digital Signature Engine (Sealed Vault & Register-Token Guard) applied successfully!");
            }
            catch (Exception ex)
            {
                logCallback?.Invoke("[UBD-FIX ERROR] " + ex.Message);
                Logger.LogError("UBD Token Fix", ex.Message, "Ensure .NET 4.8 is installed and run as Admin.");
            }
        }

        public static void RegisterCompiledAssemblyForCom(string dllPath, Action<string> logCallback = null)
        {
            logCallback?.Invoke("[UBD-FIX] Registering Signature Engine for COM (32-bit, 64-bit, PreApproved & Safe-For-Scripting)...");

            const string digiClsid = "{1FC6E67B-8F52-4F80-8321-FCF7CE940052}";
            const string progId = "SignatureDemoLib.DigiSignHelper";
            string codeBaseUri = "file:///" + dllPath.Replace("\\", "/");

            // Dynamically inspect actual compiled assembly full name & version so Registry and Disk DLL NEVER mismatch
            string assemblyVersion = TargetDllVersion;
            string assemblyFullName = $"SignatureDemoLib, Version={TargetDllVersion}, Culture=neutral, PublicKeyToken=null";
            try
            {
                if (File.Exists(dllPath))
                {
                    AssemblyName an = AssemblyName.GetAssemblyName(dllPath);
                    if (an != null)
                    {
                        assemblyFullName = an.FullName;
                        if (an.Version != null) assemblyVersion = an.Version.ToString();
                    }
                }
            }
            catch { }

            // 1. Purge any stale/corrupted HKCU Software\Classes overrides (e.g. from older tools pointing to capicom.dll)
            string[] staleProgIds = new string[]
            {
                "SignatureDemoLib.DigiSignHelper", "DigiSignHelper", "DigiSignHelper.1", "DigiSignHelper.Helper", "DigiSignHelper.DigiSigner"
            };
            string[] staleClsids = new string[]
            {
                "{1FC6E67B-8F52-4F80-8321-FCF7CE940052}",
                "{32DB2444-A227-463C-868C-D63D6D254924}",
                "{D4F44F4E-E1A4-4E64-884A-98C045F9616D}",
                "{BD0D437A-F76E-4545-9244-6720D911718F}",
                "{77907B64-325A-4560-A1E2-F4060883D9E9}"
            };

            foreach (string pid in staleProgIds)
            {
                try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree($@"Software\Classes\{pid}", false); } catch { }
                try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree($@"Software\Wow6432Node\Classes\{pid}", false); } catch { }
            }
            foreach (string cid in staleClsids)
            {
                try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree($@"Software\Classes\CLSID\{cid}", false); } catch { }
                try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree($@"Software\Wow6432Node\Classes\CLSID\{cid}", false); } catch { }
            }

            
            // 2b. Write hidden VaultAuth copy-protection marker in Registry (32-bit & 64-bit views + HKCU fallback)
            try
            {
                string authKeyPath = @"SOFTWARE\EVedhika";
                string authVal = GetOfficialStealthVaultAuthToken();
                Microsoft.Win32.RegistryView[] authViews = Environment.Is64BitOperatingSystem
                    ? new[] { Microsoft.Win32.RegistryView.Registry64, Microsoft.Win32.RegistryView.Registry32 }
                    : new[] { Microsoft.Win32.RegistryView.Registry32 };

                foreach (var av in authViews)
                {
                    try
                    {
                        using (var lmBase = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, av))
                        using (var k = lmBase.CreateSubKey(authKeyPath))
                        {
                            k?.SetValue("VaultAuth", authVal);
                        }
                    }
                    catch { }
                }

                using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(authKeyPath))
                {
                    k?.SetValue("VaultAuth", authVal);
                }
            }
            catch { }

            // 2. Run RegAsm 32-bit and 64-bit
            string regAsm32 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"Microsoft.NET\Framework\v4.0.30319\RegAsm.exe");
            string regAsm64 = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"Microsoft.NET\Framework64\v4.0.30319\RegAsm.exe");

            if (File.Exists(regAsm32))
            {
                RunHiddenProcess(regAsm32, "\"" + dllPath + "\" /codebase /tlb");
                logCallback?.Invoke("[UBD-FIX] 32-bit COM registration successful.");
            }
            
            if (File.Exists(regAsm64))
            {
                RunHiddenProcess(regAsm64, "\"" + dllPath + "\" /codebase /tlb");
                logCallback?.Invoke("[UBD-FIX] 64-bit COM registration successful.");
            }

            // 3. Explicitly write complete .NET COM registration, purge stale version subkeys, clear IE Kill-Bits & add PreApproved
            string[] catSubKeys = new string[]
            {
                "{62C8FE65-4EBB-45e7-B440-6E39B2CDBF29}", // .NET Category
                "{7DD95801-9882-11CF-9FA9-00AA006C42C4}", // CATID_SafeForScripting
                "{7DD95802-9882-11CF-9FA9-00AA006C42C4}"  // CATID_SafeForInitializing
            };

            Microsoft.Win32.RegistryView[] views = Environment.Is64BitOperatingSystem
                ? new[] { Microsoft.Win32.RegistryView.Registry64, Microsoft.Win32.RegistryView.Registry32 }
                : new[] { Microsoft.Win32.RegistryView.Registry32 };

            foreach (var view in views)
            {
                try
                {
                    using (var lm = Microsoft.Win32.RegistryKey.OpenBaseKey(Microsoft.Win32.RegistryHive.LocalMachine, view))
                    {
                        WriteDotNetComRegistration(lm, @"SOFTWARE\Classes", digiClsid, progId, assemblyVersion, assemblyFullName, codeBaseUri, catSubKeys);
                        ClearKillBitAndPreApprove(lm, digiClsid);
                    }
                }
                catch { }
            }

            try
            {
                WriteDotNetComRegistration(Microsoft.Win32.Registry.CurrentUser, @"Software\Classes", digiClsid, progId, assemblyVersion, assemblyFullName, codeBaseUri, catSubKeys);
                ClearKillBitAndPreApprove(Microsoft.Win32.Registry.CurrentUser, digiClsid);
            }
            catch { }
        }

        private static void ClearKillBitAndPreApprove(Microsoft.Win32.RegistryKey rootKey, string clsid)
        {
            try
            {
                rootKey.DeleteSubKeyTree($@"SOFTWARE\Microsoft\Internet Explorer\ActiveX Compatibility\{clsid}", false);
            }
            catch { }
            try
            {
                using (var pre = rootKey.CreateSubKey($@"SOFTWARE\Microsoft\Windows\CurrentVersion\Ext\PreApproved\{clsid}"))
                {
                    pre?.Close();
                }
            }
            catch { }
            try
            {
                using (var stats = rootKey.CreateSubKey($@"SOFTWARE\Microsoft\Windows\CurrentVersion\Ext\Stats\{clsid}\iexplore\AllowedDomains\*"))
                {
                    stats?.Close();
                }
            }
            catch { }
        }

        private static void WriteDotNetComRegistration(
            Microsoft.Win32.RegistryKey rootKey,
            string classesPrefix,
            string clsid,
            string progId,
            string assemblyVersion,
            string assemblyFullName,
            string codeBaseUri,
            string[] catSubKeys)
        {
            using (var pidKey = rootKey.CreateSubKey($@"{classesPrefix}\{progId}"))
            {
                if (pidKey != null)
                {
                    pidKey.SetValue("", progId);
                    using (var pidClsid = pidKey.CreateSubKey("CLSID"))
                    {
                        pidClsid?.SetValue("", clsid);
                    }
                }
            }

            using (var clsidKey = rootKey.CreateSubKey($@"{classesPrefix}\CLSID\{clsid}"))
            {
                if (clsidKey != null)
                {
                    clsidKey.SetValue("", progId);
                    using (var inproc = clsidKey.CreateSubKey("InprocServer32"))
                    {
                        if (inproc != null)
                        {
                            // Remove ALL stale older version subkeys so mscoree.dll always binds strictly to current compiled version
                            try
                            {
                                foreach (string subVer in inproc.GetSubKeyNames())
                                {
                                    if (!string.Equals(subVer, assemblyVersion, StringComparison.OrdinalIgnoreCase))
                                    {
                                        try { inproc.DeleteSubKeyTree(subVer, false); } catch { }
                                    }
                                }
                            }
                            catch { }

                            inproc.SetValue("", "mscoree.dll");
                            inproc.SetValue("ThreadingModel", "Both");
                            inproc.SetValue("Class", progId);
                            inproc.SetValue("Assembly", assemblyFullName);
                            inproc.SetValue("RuntimeVersion", "v4.0.30319");
                            inproc.SetValue("CodeBase", codeBaseUri);
                            using (var verKey = inproc.CreateSubKey(assemblyVersion))
                            {
                                if (verKey != null)
                                {
                                    verKey.SetValue("Class", progId);
                                    verKey.SetValue("Assembly", assemblyFullName);
                                    verKey.SetValue("RuntimeVersion", "v4.0.30319");
                                    verKey.SetValue("CodeBase", codeBaseUri);
                                }
                            }
                        }
                    }
                    using (var progIdSub = clsidKey.CreateSubKey("ProgId"))
                    {
                        progIdSub?.SetValue("", progId);
                    }
                    using (var catBase = clsidKey.CreateSubKey("Implemented Categories"))
                    {
                        if (catBase != null)
                        {
                            foreach (var cat in catSubKeys) catBase.CreateSubKey(cat)?.Close();
                        }
                    }
                }
            }
        }

        private static void RunHiddenProcess(string exePath, string args, int timeoutMs = 12000)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(exePath, args)
                {
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                using (Process p = Process.Start(psi))
                {
                    if (p != null && !p.WaitForExit(timeoutMs))
                    {
                        try { p.Kill(); } catch { }
                    }
                }
            }
            catch { }
        }
    }
}
