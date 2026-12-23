E-Vedhika One-Click Custom USB DSC Driver Drop Folder (eGramSwaraj DSK)
========================================================================

Place any custom USB DSC token driver installer here:
  - Silent / vendor EXE installers (.exe)
  - MSI packages (.msi)
  - Hardware INF driver folders (.inf + .cat/.sys/.dll)

During 1-Click Setup (eGramSwaraj DSK Setup / UBD) and "1-Click Sync & Fix All Drivers",
E-Vedhika automatically scans and installs every driver placed in this folder.

For Pre-21-Sep (FIPS 140-2) and Post-21-Sep (FIPS 140-3) drivers that conflict with each other:
  - Put Pre-21-Sep (FIPS 140-2) installers inside:  ..\05_FIPS_140_2_Pre21Sep\
  - Put Post-21-Sep (FIPS 140-3) installers inside: ..\06_FIPS_140_3_Post22Sep\
E-Vedhika automatically isolates & installs both into its Dual-FIPS Vault without uninstalling
and auto-adapts silently whenever you plug in a Pre-21-Sep or Post-21-Sep USB token!
