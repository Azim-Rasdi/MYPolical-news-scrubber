// Run by the GitHub builds. Takes the app's version from the release being published,
// or from the latest release for any other build.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { toVersion, versionCode } from '../shared/version.ts';

function latestReleaseTag(): string {
  try {
    return execFileSync('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/releases/latest`, '--jq', '.tag_name'], {
      encoding: 'utf8',
    });
  } catch {
    return '0.0.1'; // Nothing has been released yet.
  }
}

const tag = (process.env.RELEASE_TAG || latestReleaseTag()).trim();
const version = toVersion(tag);
if (!version || versionCode(version) === 0) {
  console.log(`::error::The release tag "${tag}" needs a version number, for example PantauMY_v0.4`);
  process.exit(1);
}

const tauriConfig = 'src-tauri/tauri.conf.json';
writeFileSync(tauriConfig, readFileSync(tauriConfig, 'utf8').replace(/"version": "[^"]*"/, `"version": "${version}"`));
if (process.env.GITHUB_ENV) {
  appendFileSync(process.env.GITHUB_ENV, `VITE_APP_VERSION=${version}\nAPP_VERSION_CODE=${versionCode(version)}\n`);
}
console.log(`Version ${version} (from ${tag})`);
