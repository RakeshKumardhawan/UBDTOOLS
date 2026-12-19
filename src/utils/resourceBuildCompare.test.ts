import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LOCAL_BUILD_VERSION,
  compareResourceBuilds,
  legacyOrdinalCompareResourceBuild,
} from './updateEngine';

test('demonstrates why 2026.12.R10 was rejected by legacy R2-R9 clients', () => {
  for (const oldBuild of [
    '2026.12.R2',
    '2026.12.R4',
    '2026.12.R6',
    '2026.12.R8',
    '2026.12.R9',
  ]) {
    assert.ok(
      legacyOrdinalCompareResourceBuild('2026.12.R10', oldBuild) < 0,
      `Expected legacy string.Compare('2026.12.R10', '${oldBuild}') to be < 0`
    );
  }
});

test('2026.12.R99 triggers OTA update on EVERY legacy build (R1-R10), R91, R92, R93, R94, R95, R96, R97, and R98', () => {
  const target = LOCAL_BUILD_VERSION;
  assert.equal(target, '2026.12.R99');

  const allHistoricalBuilds = [
    '2026.11.11.R3',
    '2026.11.27.R1',
    '2026.11.29.R1',
    '2026.12.R1',
    '2026.12.R2',
    '2026.12.R3',
    '2026.12.R4',
    '2026.12.R5',
    '2026.12.R6',
    '2026.12.R7',
    '2026.12.R8',
    '2026.12.R9',
    '2026.12.R10',
    '2026.12.R91',
    '2026.12.R92',
    '2026.12.R93',
    '2026.12.R94',
    '2026.12.R95',
    '2026.12.R96',
    '2026.12.R97',
    '2026.12.R98',
  ];

  for (const oldBuild of allHistoricalBuilds) {
    assert.ok(
      legacyOrdinalCompareResourceBuild(target, oldBuild) > 0,
      `Legacy string.Compare failed for ${target} vs ${oldBuild}`
    );
    assert.ok(
      compareResourceBuilds(target, oldBuild) > 0,
      `Numeric CompareResourceBuilds failed for ${target} vs ${oldBuild}`
    );
  }

  assert.equal(compareResourceBuilds(target, target), 0);
  assert.ok(compareResourceBuilds('2026.12.R100', target) > 0);
  assert.ok(legacyOrdinalCompareResourceBuild('2026.13.R1', target) > 0);
});

test('all version manifests and C# source constants stay synced on v1.1.1 / 2026.12.R99', () => {
  const manifestPaths = [
    'public/version.json',
    'public/api/version.json',
    'public/exe/api/version.json',
  ];

  for (const p of manifestPaths) {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert.equal(data.latestVersion, 'v1.1.1', `${p} latestVersion mismatch`);
    assert.equal(data.versionCode, 10101, `${p} versionCode mismatch`);
    assert.equal(data.latestResourceBuild, '2026.12.R99', `${p} latestResourceBuild mismatch`);
    assert.equal(data.resourceBuild, '2026.12.R99', `${p} resourceBuild mismatch`);
    assert.equal(data.manifestVersion, '2026.12.R99', `${p} manifestVersion mismatch`);
  }

  const csSource = fs.readFileSync(
    'csharp_solution/EVedhikaUBDDeploymentTool/Engine/AutoUpdateEngine.cs',
    'utf8'
  );
  assert.match(csSource, /CurrentVersion\s*=\s*"v1\.1\.1"/);
  assert.match(csSource, /CurrentResourceBuild\s*=\s*"2026\.12\.R99"/);
});
