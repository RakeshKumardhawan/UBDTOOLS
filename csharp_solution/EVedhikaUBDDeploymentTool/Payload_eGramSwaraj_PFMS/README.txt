====================================================================
E-Vedhika e-GramSwaraj PFMS Separate Payload Folder (v1.1.1)
====================================================================
Folder Name: Payload_eGramSwaraj_PFMS\
(UBD Payload remains 100% separate in Payload\ and is never touched.)

Exact 4 Required Components for e-Gramaswaraj PFMS ONLY:
1. Payload_eGramSwaraj_PFMS\ (Standard / Pre-21-Sep Legacy FIPS 140-2):
   - DSCSigner.exe                (~18 MB)
   - NICDSign.exe                 (~18 MB)
   - rootCA.crt (or rootCA.cer)   (~2 KB)
   - jdk-8u191-windows-x64.exe    (~205 MB -> split into .part1, .part2... for GitHub!)
     (GitHub blocks >100 MB git push / >25 MB web upload, so place split chunks like:
      jdk-8u191-windows-x64.exe.part1, jdk-8u191-windows-x64.exe.part2, ...
      The tool automatically merges them back into jdk-8u191-windows-x64.exe offline!)

2. Payload_eGramSwaraj_PFMS\Pre21Sep\ (Optional specific Pre-21-Sep DSC drivers)
   - Place legacy FIPS 140-2 versions here if needed.

3. Payload_eGramSwaraj_PFMS\Post22Sep\ (Post-22-Sep FIPS 140-3 New DSC drivers)
   - Place updated FIPS 140-3 signer/drivers here if needed.
   - E-Vedhika automatically checks the connected DSC certificate's NotBefore date
     and selects the matching driver safely.
