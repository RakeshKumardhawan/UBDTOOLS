# Dual-FIPS Bundled Driver Packs (`Payload/DualFips`)

Drop `FIPS_140_2.evfips` and/or `FIPS_140_3.evfips` (or extracted `FIPS_140_2/` & `FIPS_140_3/` folders) here so the E-Vedhika installer automatically embeds them inside the application.
Any PC installing E-Vedhika will immediately load these stored DLL packs into `C:\ProgramData\EVedhika\DualFipsVault\` on first launch.
