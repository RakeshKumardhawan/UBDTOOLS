const fs = require('fs');
const path = require('path');

function getType(filename) {
  if (filename.endsWith('.sln')) return 'sln';
  if (filename.endsWith('.csproj')) return 'csproj';
  if (filename.endsWith('.manifest')) return 'manifest';
  if (filename.endsWith('.config')) return 'config';
  if (filename.endsWith('.md')) return 'md';
  if (filename.endsWith('.iss')) return 'iss';
  return 'cs';
}

function getId(filename) {
  return filename.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function readDirRecursive(dir, relPath = '') {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(readDirRecursive(fullPath, path.join(relPath, file)));
    } else {
      if (file.endsWith('.dll') || file.endsWith('.exe')) return;
      const content = fs.readFileSync(fullPath, 'utf8');
      const normRel = path.join(relPath, file).replace(/\\/g, '/');
      results.push({
        id: getId(normRel),
        name: file,
        path: `csharp_solution/EVedhikaUBDDeploymentTool/${normRel}`,
        type: getType(file),
        content: content
      });
    }
  });
  return results;
}

// Read Solution file too
let allFiles = [];
if (fs.existsSync('./csharp_solution/EVedhikaUBDDeploymentTool.sln')) {
  allFiles.push({
    id: 'sln',
    name: 'EVedhikaUBDDeploymentTool.sln',
    path: 'csharp_solution/EVedhikaUBDDeploymentTool.sln',
    type: 'sln',
    content: fs.readFileSync('./csharp_solution/EVedhikaUBDDeploymentTool.sln', 'utf8')
  });
}

allFiles = allFiles.concat(readDirRecursive('./csharp_solution/EVedhikaUBDDeploymentTool'));

let reactCode = fs.readFileSync('./src/components/CSharpSolutionView.tsx', 'utf8');

const curatedFiles = [
  'MainForm.cs',
  'Engine/AutoUpdateEngine.cs',
  'Helpers/OtaNotificationService.cs',
  'Engine/EasyAdditionsEngine.cs',
  'PCBoostEngine.cs',
  'Engine/UBDSigningFixEngine.cs',
  'Engine/DiagnosticsEngine.cs'
];

let recordEntries = [];
curatedFiles.forEach(rel => {
  const full = path.join('./csharp_solution/EVedhikaUBDDeploymentTool', rel);
  if (fs.existsSync(full)) {
    const raw = fs.readFileSync(full, 'utf8');
    // Take first 120 lines for high-performance preview in the browser
    const lines = raw.split(/\r?\n/).slice(0, 120).join('\n');
    const safeContent = lines.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$');
    const baseName = path.basename(rel);
    recordEntries.push(`    '${baseName}': \`${safeContent}\``);
  }
});

const newRecordCode = 'const csharpFiles: Record<string, string> = {\n' + recordEntries.join(',\n') + '\n  };';

const startIdx = reactCode.indexOf('const csharpFiles: Record<string, string> = {');
const endIdx = reactCode.indexOf('\n  };', startIdx);

if (startIdx !== -1 && endIdx !== -1) {
  const updatedReactCode = reactCode.substring(0, startIdx) + newRecordCode + reactCode.substring(endIdx + 5);
  fs.writeFileSync('./src/components/CSharpSolutionView.tsx', updatedReactCode);
  console.log('Updated CSharpSolutionView.tsx successfully.');
} else {
  console.log('CSharpSolutionView.tsx already formatted correctly.');
}
