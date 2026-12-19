====================================================================
E-Vedhika e-GramSwaraj PFMS Separate Payload Folder (v1.1.1)
====================================================================
Folder Name: Payload_eGramSwaraj_PFMS\
(UBD Payload remains 100% separate in Payload\ and is never touched.)

Organized Separate Subfolders (Update any component independently on GitHub!):

1. 01_Java_JDK_8u191\
   -> Upload jdk-8u191-windows-x64.exe (or .part1, .part2... chunks for GitHub)

2. 02_DSCSigner\
   -> Upload DSCSigner.exe

3. 03_NICDSign\
   -> Upload NICDSign.exe

4. 04_RootCA_Certificate\
   -> Upload rootCA.crt  (or rootCA.cer)

5. 05_FIPS_140_2_Pre21Sep\
   -> Upload Pre-21-Sep (FIPS 140-2) Token Drivers:
      FIPS_140_2.evfips  (OR loose .dlls / token driver .exe)

6. 06_FIPS_140_3_Post22Sep\
   -> Upload Post-22-Sep (FIPS 140-3) Token Drivers:
      FIPS_140_3.evfips  (OR loose .dlls / token driver .exe)
