import type { LocalSong, SongResult } from '../../types';
import type { AudioQualityPreference } from '../../types/onlineMusic';
import type { NavidromeSong } from '../../types/navidrome';
import type { LibraryVersion } from '../../utils/unifiedLibrary';
import { omni } from '../onlineMusic/omni';
import { isSongShownUnplayable } from '../onlineMusic/songAvailability';

// src/services/unifiedLibrary/versionTier.ts
// 一处的这首歌放出来大概是什么音质。说的是应用里真放得出来的，不是平台标的：由平台自己的播放器放的（受保护的流）
// 最高只有有损，标着无损也一样。-1 放不了，0 不知道，1 标准，2 较高（有损），3 无损，4 高解析度。

export const TIER_LOSSY = 2;
export const TIER_LOSSLESS = 3;
export const TIER_HIRES = 4;

const LEVEL_TIERS: Record<AudioQualityPreference, number> = { standard: 1, high: 2, ultra: 2, lossless: 3, hires: 4 };
const LOSSLESS_FILE = /^(?:flac|wav|wave|aiff?|aifc|ape|wv|tta|alac|dsf|dff|caf)$/;
/** 16 bit / 44.1 kHz 的无损最多到 1411 kbps，再高就是高解析度。 */
const CD_BITRATE = 1500;

/** 一个音频文件：扩展名、码率（kbps）、位深、采样率。 */
export const fileTier = ({ extension, kbps, bitDepth, sampleRate }: {
    extension: string; kbps?: number; bitDepth?: number; sampleRate?: number;
}): number => {
    const kind = extension.toLowerCase();
    // m4a 里可能是 AAC，也可能是 ALAC：看码率。
    const lossless = LOSSLESS_FILE.test(kind) || (/^(?:m4a|mp4)$/.test(kind) && (kbps ?? 0) > 400);
    if (!lossless) return (kbps ?? 256) >= 192 ? TIER_LOSSY : 1;
    const hires = (bitDepth ?? 0) > 16 || (sampleRate ?? 0) > 48000 || (kbps ?? 0) > CD_BITRATE || /^(?:dsf|dff)$/.test(kind);
    return hires ? TIER_HIRES : TIER_LOSSLESS;
};

const extensionOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '';

export const localTier = (song: LocalSong): number => fileTier({
    extension: extensionOf(song.fileName) || extensionOf(song.filePath),
    ...(song.bitrate ? { kbps: song.bitrate / 1000 } : {}),
});

const navidromeTier = (song: NavidromeSong): number => {
    const data = song.navidromeData;
    return fileTier({
        extension: data.suffix || '',
        ...(data.bitRate ? { kbps: data.bitRate } : {}),
        ...(data.bitDepth ? { bitDepth: data.bitDepth } : {}),
        ...(data.samplingRate ? { sampleRate: data.samplingRate } : {}),
    });
};

/** 平台给这个账号的上限（歌自己带着才知道）：能放到多少 bps，0 是放不了。 */
const privilegeCap = (song: SongResult): number => {
    const ref = song.sourceRef;
    const privilege = (ref?.kind === 'online' ? ref.providerData?.privilege : undefined) ?? song.privilege;
    const rate = privilege && typeof privilege === 'object' && 'pl' in privilege ? privilege.pl : undefined;
    if (typeof rate !== 'number') return TIER_HIRES;
    if (rate <= 0) return -1;
    return rate >= 900_000 ? TIER_HIRES : rate >= 192_000 ? TIER_LOSSY : 1;
};

export type TierContext = {
    quality: AudioQualityPreference;
    localSong: (id: string) => LocalSong | undefined;
    /** 现在能不能用这个来源（登录着、开着）。 */
    isReady: (source: string) => boolean;
};

export const versionTier = (version: LibraryVersion, context: TierContext): number => {
    const { song, source } = version;
    if (source === 'local') {
        const id = version.key.slice('local:'.length);
        const file = context.localSong(id);
        return file ? localTier(file) : -1;
    }
    if (source === 'navidrome') return 'navidromeData' in song ? navidromeTier(song as NavidromeSong) : 0;
    if (!context.isReady(source) || isSongShownUnplayable(song) || !omni.canPlaySong(song)) return -1;
    if (omni.canPlayExternally(song)) return TIER_LOSSY;
    return Math.min(LEVEL_TIERS[omni.resolveAudioQuality(source, context.quality)], privilegeCap(song));
};
