====================================================================
E-Vedhika e-GramSwaraj PFMS Separate Payload Folder (v1.1.1)
====================================================================
This folder is dedicated ONLY to e-GramSwaraj PFMS drivers & prerequisites.
(UBD Payload remains 100% separate in Payload\ and is never touched.)

Folder Layout:
1. Payload_PFMS\ (Common / Pre-21-Sep Legacy FIPS 140-2 Drivers):
   - JavaSetup8u341.exe  (or jdk-8u191-windows-x64.exe)
   - NICDSign.exe        (or DSCSigner.exe)
   - rootCA.crt

2. Payload_PFMS\Pre21Sep\ (Optional specific Pre-21-September DSC drivers)
   - Place legacy FIPS 140-2 drivers here if needed.

3. Payload_PFMS\Post22Sep\ (Post-22-September FIPS 140-3 New DSC drivers)
   - Place new FIPS 140-3 drivers here (e.g. DSCSigner.exe / HYP2003 / ProxKey).
   - E-Vedhika automatically checks the connected DSC certificate's NotBefore date
     and selects the matching driver safely.
