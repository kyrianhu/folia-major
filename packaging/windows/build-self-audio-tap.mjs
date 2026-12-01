import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

// packaging/windows/build-self-audio-tap.mjs
// Builds FoliaAudioTap.exe (packaging/windows/self-audio-tap/selfAudioTap.cpp: the sound of Folia's own players, for the
// visuals, issue #1326) for Windows x64 into build/win-helper/win32-x64/, which the win extraResources ship as
// resources/FoliaAudioTap.exe. Called from build/beforePack.cjs; run by itself it builds where a development run looks.
// Any host with a MinGW-w64 g++ for x86_64 (GitHub's Windows runners have one; `brew install mingw-w64` on a Mac).

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.join(ROOT, 'packaging', 'windows', 'self-audio-tap', 'selfAudioTap.cpp');
export const WINDOWS_SELF_AUDIO_TAP_NAME = 'FoliaAudioTap.exe';

/** The compiler and its arguments. Static, no console window; plain `g++` on a Windows host is the x86_64 one. */
export const windowsSelfAudioTapBuild = ({ out, platform = process.platform, compiler = process.env.FOLIA_MINGW_CXX }) => ({
    command: compiler || (platform === 'win32' ? 'g++' : 'x86_64-w64-mingw32-g++'),
    args: ['-std=c++17', '-O2', '-Wall', '-Wextra', '-fno-exceptions', '-fno-rtti', '-static', '-s', '-mwindows', SOURCE, '-o', out, '-lole32', '-luuid'],
});

export async function prepareWindowsSelfAudioTap({ arch, projectRoot = ROOT } = {}) {
    if (arch !== 'x64') throw new Error(`No self audio tap build for Windows/${arch}`);
    const outDir = path.join(projectRoot, 'build', 'win-helper', `win32-${arch}`);
    await mkdir(outDir, { recursive: true });
    const out = path.join(outDir, WINDOWS_SELF_AUDIO_TAP_NAME);
    const { command, args } = windowsSelfAudioTapBuild({ out });
    const { stderr } = await run(command, args);
    if (stderr) console.warn(stderr);
    return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(await prepareWindowsSelfAudioTap({ arch: 'x64' }));
}
