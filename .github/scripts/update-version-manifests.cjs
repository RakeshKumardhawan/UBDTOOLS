const fs = require('fs');

const sha = String(process.env.INSTALLER_SHA256 || '').trim().toLowerCase();
const thumb = String(process.env.PUBLISHER_THUMBPRINT || '').trim().toUpperCase();
const sizeMb = String(process.env.INSTALLER_SIZE_MB || '').trim();

if (!/^[a-f0-9]{64}$/.test(sha)) {
  console.error(`CRITICAL: INSTALLER_SHA256 is missing or invalid: "${sha}"`);
  process.exit(1);
}

if (!/^[A-F0-9]{40}$/.test(thumb)) {
  console.error(`CRITICAL: PUBLISHER_THUMBPRINT is missing or invalid: "${thumb}"`);
  process.exit(1);
}

const files = [
  'public/version.json',
  'public/api/version.json',
  'public/exe/api/version.json'
];

let updatedCount = 0;

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.warn(`Skipping missing manifest file: ${file}`);
    continue;
  }
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);
  data.sha256 = sha;
  data.publisherThumbprint = thumb;
  if (sizeMb) {
    data.downloadSize = sizeMb;
    data.patchSize = sizeMb;
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Updated ${file} -> sha256=${sha} | thumbprint=${thumb} | size=${sizeMb || data.downloadSize}`);
  updatedCount++;
}

if (updatedCount === 0) {
  console.error('CRITICAL: No version.json manifest files were updated.');
  process.exit(1);
}
