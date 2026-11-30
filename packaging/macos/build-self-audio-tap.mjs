import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// packaging/macos/build-self-audio-tap.mjs
// Builds FoliaAudioTap (packaging/macos/self-audio-tap/SelfAudioTap.swift: the sound of Folia's own players, for the
// visuals, issue #1326) for one target CPU into build/mac-helper/darwin-<arch>/, which the mac extraResources ship as
// Resources/FoliaAudioTap. Called from build/beforePack.cjs; run by itself it builds for this machine, which is where
// a development run looks.

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.join(ROOT, 'packaging', 'macos', 'self-audio-tap', 'SelfAudioTap.swift');
const TARGETS = { arm64: 'arm64-apple-macos14.2', x64: 'x86_64-apple-macos14.2' };
export const SELF_AUDIO_TAP_NAME = 'FoliaAudioTap';

export async function prepareSelfAudioTap({ arch, projectRoot = ROOT } = {}) {
    const target = TARGETS[arch];
    if (!target) throw new Error(`No self audio tap build for macOS/${arch}`);
    const outDir = path.join(projectRoot, 'build', 'mac-helper', `darwin-${arch}`);
    await mkdir(outDir, { recursive: true });
    const out = path.join(outDir, SELF_AUDIO_TAP_NAME);
    await run('xcrun', ['swiftc', '-O', '-module-name', 'FoliaAudioTap', '-target', target, SOURCE, '-o', out]);
    return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(await prepareSelfAudioTap({ arch: process.arch }));
}
