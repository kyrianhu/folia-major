import type { LocalSong } from '../types';
import { getLocalSong, saveLocalSongs } from './db';
import { buildImportedMetadataSnapshot } from '../utils/localSongMetadata';
import { parseEmbeddedMetadataFromUrlAsync } from '../utils/localMetadataWorkerClient';
import { noteLibraryStep } from '../nativeBridge/api/libraryTrace.js';
import { repairLatin1DecodedText } from '../utils/legacyTagTextRepair';

// src/services/nativeLocalMusic.ts
/**
 * 安卓本地音乐。
 *
 * 网页那套「导入文件夹」用的是 File System Access API（`showDirectoryPicker` +
 * `navigator.storage.getDirectory`），**安卓 WebView 一个都不给** —— 于是本地曲库在 App 里
 * 直接被判成不可用，表现为「本地打不开」。这里改走原生：
 *
 * · 扫描设备音乐库（MediaStore）：读系统已经收录的音频，不用用户自己去翻文件管理器。
 * · 挑选文件 / 整个文件夹（Storage Access Framework）：挑中的由原生复制进 App 私有目录。
 *
 * 两种来源的音频都不能直接给 WebView：`content://` 播不了，私有目录它也不认。
 * 所以原生另起了一个只监听 127.0.0.1 的小服务（LocalAudioServer）把音频以 http 喂回来，
 * 而**端口每次启动都可能变** —— 因此歌里只存一个 ref，播放时按当前端口重新拼地址，
 * 绝不能把 URL 存死（否则重启后整库都播不了）。
 */

type NativeAudioTrack = {
    id: string;
    fileName: string;
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;
    fileSize?: number;
    mimeType?: string;
    url: string;
};

type NativePickResponse = {
    tracks?: NativeAudioTrack[];
    port?: number;
    cancelled?: boolean;
    picked?: number;
    copied?: number;
    resultCode?: number;
    error?: string;
    failures?: Array<{ uri?: string; message?: string }>;
};

type NativeScanResponse = {
    tracks?: NativeAudioTrack[];
    /** 媒体库一首都没有、又没开"所有文件访问"时置位：先去开权限，再扫一遍。 */
    needsAllFilesAccess?: boolean;
};

type NativeImportProgress = { phase?: string; done?: number; total?: number };

type NativePlugin = {
    addListener?: (
        eventName: 'audioImportProgress',
        listener: (event: NativeImportProgress) => void,
    ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
    scanLocalAudio?: () => Promise<NativeScanResponse>;
    pickAudioFiles?: () => Promise<NativePickResponse>;
    pickAudioFolder?: () => Promise<NativePickResponse>;
    deleteImportedAudio?: (options: { refs: string[] }) => Promise<{
        deleted?: string[];
        failed?: string[];
    }>;
    localAudioServerPort?: () => Promise<{ port?: number }>;
    requestAllFilesAccess?: () => Promise<{ granted?: boolean }>;
    /**
     * 把一个 ref 指向的音频复制一份进 App 私有目录，返回新的 `imported-` ref。
     * 只在该首歌真的播不出来时才调，不是扫描时整库复制。
     */
    copyLocalAudio?: (options: {
        ref: string;
        /** 原文件名。私有副本丢了的时候，原生靠它回媒体库把原文件找回来重拷。 */
        fileName?: string;
        fileSize?: number;
    }) => Promise<{
        copied?: boolean;
        ref?: string;
        error?: string;
    }>;
};


/**
 * 系统媒体库给的 WAV、MP3 标签字：RIFF INFO 与 ID3 没写编码时按 Latin-1 读，里面其实是 UTF-8 / GBK 中文的会读成乱码
 * （导入那条路由 metadataParser.worker 还原，这里是设备扫描那条）。别的格式的标签本来就是 UTF-8 / UTF-16，不动。
 */
const LATIN1_TAGGED = /\.(wav|wave|mp3)$/i;
const mediaStoreTagText = (fileName: string, mimeType: string | undefined) => (text: string | undefined): string => {
    // 媒体库读不到歌手、专辑时填的是字面的 <unknown>：当作没有。
    if (!text || text === '<unknown>') return '';
    const latin1Tagged = LATIN1_TAGGED.test(fileName) || /^audio\/(x-)?(wav|wave|mpeg)$/i.test(mimeType ?? '');
    return latin1Tagged ? repairLatin1DecodedText(text) : text;
};

export const ANDROID_MEDIA_FOLDER_NAME = 'Android 本地音乐';
export const ANDROID_IMPORTED_FOLDER_NAME = 'Android 文件导入';

export const isAndroidNativeRuntime = (): boolean => (
    typeof window !== 'undefined'
    && (window as any).Capacitor?.getPlatform?.() === 'android'
);

const getPlugin = (): NativePlugin | null => (
    (window as any).Capacitor?.Plugins?.FoliaNative ?? null
);

const titleFromFileName = (fileName: string): string => (
    String(fileName || 'Unknown Song').replace(/\.[^.]+$/, '')
);

let resolvedAudioServerPort = 0;

/** 取（并缓存）本机音频服务的端口。拿不到返回 0，调用方据此判定「原生不可用」。 */
export const resolveNativeAudioServerPort = async (): Promise<number> => {
    if (resolvedAudioServerPort > 0) return resolvedAudioServerPort;
    const plugin = getPlugin();
    if (!plugin?.localAudioServerPort) return 0;
    try {
        const response = await plugin.localAudioServerPort();
        const port = Number(response?.port) || 0;
        if (port > 0) resolvedAudioServerPort = port;
        return port;
    } catch {
        return 0;
    }
};

/** 挑选接口回包里带着端口，顺手记下来，省掉一次往返。 */
const noteAudioServerPort = (port: unknown): void => {
    const value = Number(port) || 0;
    if (value > 0) resolvedAudioServerPort = value;
};

/**
 * 把 ref 指向的音频**自己复制一份**进 App 私有目录，返回新 ref（失败返回 null）。
 *
 * 用它的理由很直接：MediaStore 那一路是按 id 现读用户原文件的，
 * 文件被搬走、媒体库没刷新、或者某个 ROM 不给读，播放就只剩一句
 * 「无法访问文件，请重新导入」—— 而用户的原文件根本没动过，
 * 让人重新导入整个文件夹毫无道理。复制一份之后，播放只认 App 自己的副本，
 * 和「挑选导入」那条路一样，与 MediaStore 和权限彻底脱钩。
 *
 * 只在真播不出来时调一次，之后那首歌就用新 ref，不会再回到原文件。
 */
export const copyAndroidLocalAudio = async (
    ref: string,
    fileName?: string,
    fileSize?: number,
): Promise<string | null> => {
    const plugin = getPlugin();
    if (!ref || !plugin?.copyLocalAudio) return null;
    try {
        const response = await plugin.copyLocalAudio({
            ref,
            fileName: fileName || undefined,
            fileSize: Number(fileSize) > 0 ? Number(fileSize) : 0,
        });
        if (!response?.copied) {
            noteLibraryStep('local', 'copy:failed', { ref, error: response?.error });
            return null;
        }
        const next = response.ref;
        if (!next) return null;
        noteLibraryStep('local', 'copy:ok', { from: ref, to: next });
        return next;
    } catch (error) {
        noteLibraryStep('local', 'copy:error', {
            ref,
            message: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
};

export const nativeAudioUrlForRef = async (ref: string): Promise<string | null> => {
    if (!ref) return null;
    const port = await resolveNativeAudioServerPort();
    if (port <= 0) return null;
    return `http://127.0.0.1:${port}/audio/${encodeURIComponent(ref)}`;
};

/**
 * 带用户去系统设置开「所有文件访问」。
 *
 * 这是受限权限，App 弹窗要不来，只能跳设置页让用户手动开；回来的结果由原生回包告知。
 * 没有对应的插件方法（旧包 / 非安卓）时返回 false，调用方按"没授权"继续走。
 */
export const requestAndroidAllFilesAccess = async (): Promise<boolean> => {
    const plugin = getPlugin();
    if (!plugin?.requestAllFilesAccess) return false;
    try {
        const response = await plugin.requestAllFilesAccess();
        return response?.granted === true;
    } catch {
        return false;
    }
};

/**
 * 扫描设备音乐库（MediaStore）导入。
 *
 * 这是文件选择器之外的备用入口：选择器需要用户在系统文件管理器里自己找到文件，
 * 而音乐库扫描直接把系统已经收录的音频全部读进来，不需要逐首挑选。
 * 因此它依赖 READ_MEDIA_AUDIO 权限，插件会自行申请。
 *
 * 媒体库一首都没有时（有的 ROM 收录不全），原生会在没开"所有文件访问"的
 * 情况下置 needsAllFilesAccess —— 这里带用户去开一次，然后重扫（这次原生
 * 会按目录走文件系统兜底）；用户拒绝就按空结果收场，不再反复打扰。
 */
export const scanAndroidDeviceMusic = async (): Promise<LocalSong[]> => {
    const plugin = getPlugin();
    if (!plugin?.scanLocalAudio) {
        noteLibraryStep('local', 'scan:no-plugin');
        throw new Error('Android media scan is unavailable');
    }

    noteLibraryStep('local', 'scan:start');
    try {
        let response = await plugin.scanLocalAudio();
        if (response.needsAllFilesAccess) {
            noteLibraryStep('local', 'scan:needs-all-files');
            if (await requestAndroidAllFilesAccess()) {
                noteLibraryStep('local', 'scan:all-files-granted');
                response = await plugin.scanLocalAudio();
            } else {
                noteLibraryStep('local', 'scan:all-files-denied');
            }
        }
        const now = Date.now();
        const songs = (response.tracks || []).map((track): LocalSong => {
            const fileName = track.fileName || `track-${track.id}`;
            const tagText = mediaStoreTagText(fileName, track.mimeType);
            const title = tagText(track.title) || titleFromFileName(fileName);
            return {
                id: `android-media-${track.id}`,
                fileName,
                filePath: `Android/MediaStore/${track.id}`,
                // 只记 ref：端口每次启动都变，存 URL 重启后就播不了。
                nativeAudioRef: track.id,
                duration: Number(track.duration) || 0,
                fileSize: Number(track.fileSize) || 0,
                fileLastModified: now,
                mimeType: track.mimeType || 'audio/*',
                addedAt: now,
                title,
                titleOrigin: 'import',
                importedMetadata: buildImportedMetadataSnapshot({
                    fileName,
                    fallbackTitle: title,
                    fallbackArtist: tagText(track.artist),
                    fallbackAlbum: tagText(track.album),
                }),
                folderName: ANDROID_MEDIA_FOLDER_NAME,
                hasManualLyricSelection: false,
                noAutoMatch: false,
            };
        });

        if (songs.length > 0) {
            await saveLocalSongs(songs);
        }
        noteLibraryStep('local', 'scan:done', { songs: songs.length });
        return songs;
    } catch (error) {
        noteLibraryStep('local', 'scan:error', {
            message: error instanceof Error ? error.message : String(error),
        });
        throw error;
    }
};

/** 导入进度：复制与读标签各占一半（completed / total 给「扫描进度 N%」用）。 */
export type AndroidImportProgress = { active: boolean; completed: number; total: number };

/** 同时解析几首：工作线程里是异步的取数据 + 解析，几首交错着走，回环取数据的等待就被盖住了。 */
const METADATA_CONCURRENCY = 4;

const mapInPool = async <T, R>(items: readonly T[], limit: number, run: (item: T, index: number) => Promise<R>): Promise<R[]> => {
    const results = new Array<R>(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const index = next;
            next += 1;
            results[index] = await run(items[index], index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
};

/**
 * 用系统文件管理器（Storage Access Framework）挑选音频文件。
 *
 * 优先挑整个文件夹（用户一次选一张专辑 / 一个目录），原生侧递归扫出里面的音频；
 * 旧设备上没有这个方法时退回逐个挑文件。
 *
 * 选中的文件由原生侧复制进 App 私有目录，之后通过本机回环地址流式播放，
 * 所以不依赖 MediaStore 是否收录过这些文件，也不需要整盘存储权限。
 *
 * 快慢：原生那边后台线程遍历、三个线程并行复制（已经拷过、大小没变的不再拷）；回到这里读标签时，
 * 工作线程按字节区间只取标签那几段（不再把整首下成 Blob），四首并行；曲库里已经有、大小也没变的歌
 * 直接沿用原来的记录（不重读，也不冲掉用户改过的东西）。全程把进度报给 onProgress。
 */
export const pickAndroidLocalMusic = async (onProgress?: (progress: AndroidImportProgress) => void): Promise<LocalSong[]> => {
    const plugin = getPlugin();
    const source = plugin?.pickAudioFolder ? 'folder' : 'files';
    const picker = plugin?.pickAudioFolder ?? plugin?.pickAudioFiles;
    if (!picker) {
        noteLibraryStep('local', 'pick:no-plugin', {
            hasPlugin: Boolean(plugin),
            methods: plugin ? Object.keys(plugin).join(',') : 'none',
        });
        throw new Error('Android audio picker is unavailable');
    }

    noteLibraryStep('local', 'pick:start', { source });
    const startedAt = Date.now();
    let copyTotal = 0;
    // 原生复制时的进度（旧包没有这个事件也照常导入，只是没有进度）。
    let progressHandle: { remove: () => Promise<void> | void } | null = null;
    try {
        progressHandle = (await plugin?.addListener?.('audioImportProgress', (event) => {
            const total = Number(event?.total) || 0;
            if (total <= 0) return;
            copyTotal = total;
            onProgress?.({ active: true, completed: Math.min(total, Number(event?.done) || 0), total: total * 2 });
        })) ?? null;
    } catch {
        progressHandle = null;
    }

    let response: NativePickResponse;
    try {
        response = await picker();
    } catch (error) {
        noteLibraryStep('local', 'pick:error', {
            message: error instanceof Error ? error.message : String(error),
        });
        onProgress?.({ active: false, completed: 0, total: 0 });
        throw error;
    } finally {
        void Promise.resolve(progressHandle?.remove()).catch(() => undefined);
    }

    const failures = Array.isArray(response.failures) ? response.failures : [];
    const copiedAt = Date.now();
    noteLibraryStep('local', 'pick:result', {
        cancelled: response.cancelled === true,
        picked: response.picked ?? (response.tracks || []).length,
        copied: response.copied ?? (response.tracks || []).length,
        tracks: (response.tracks || []).length,
        resultCode: response.resultCode,
        error: response.error,
        failures: failures.length,
        firstFailure: failures[0]?.message,
        port: response.port,
        ms: copiedAt - startedAt,
    });

    if (response.cancelled) {
        onProgress?.({ active: false, completed: 0, total: 0 });
        return [];
    }
    noteAudioServerPort(response.port);

    const now = Date.now();
    const tracks = response.tracks || [];
    const half = Math.max(copyTotal, tracks.length);
    let parsed = 0;
    let reused = 0;
    if (tracks.length > 0) onProgress?.({ active: true, completed: half, total: half * 2 });

    const results = await mapInPool(tracks, METADATA_CONCURRENCY, async (track): Promise<{ song: LocalSong; fresh: boolean }> => {
        const fileName = track.fileName || `track-${track.id}`;
        const id = `android-imported-${track.id}`;
        const fileSize = Number(track.fileSize) || 0;
        try {
            // 同一个文件之前导入过（同名同大小落到同一个副本）：沿用原来那条记录。
            const existing = await getLocalSong(id);
            if (existing && existing.nativeAudioRef === track.id && (Number(existing.fileSize) || 0) === fileSize) {
                reused += 1;
                return { song: existing, fresh: false };
            }

            const fallbackTitle = titleFromFileName(fileName);
            let metadata: Awaited<ReturnType<typeof parseEmbeddedMetadataFromUrlAsync>> = null;
            // 回环地址是跨源的，LocalAudioServer 那边带 `Access-Control-Allow-Origin: *`，也认 Range。
            const metadataUrl = await nativeAudioUrlForRef(track.id) ?? track.url;
            metadata = await parseEmbeddedMetadataFromUrlAsync(metadataUrl, fileName, fileSize, track.mimeType || 'audio/*');
            if (!metadata) console.warn('[NativeLocalMusic] Failed to parse embedded metadata', fileName);
            noteLibraryStep('local', 'pick:track', {
                fileName,
                fileSize: track.fileSize,
                metadata: metadata ? 'ok' : 'none',
            });

            const title = metadata?.title || fallbackTitle;
            return {
                fresh: true,
                song: {
                    id,
                    fileName,
                    filePath: `Android/Imported/${track.id}`,
                    nativeAudioRef: track.id,
                    duration: Number(metadata?.duration) || Number(track.duration) || 0,
                    fileSize,
                    fileLastModified: now,
                    mimeType: track.mimeType || 'audio/*',
                    addedAt: now,
                    title,
                    titleOrigin: 'import',
                    importedMetadata: buildImportedMetadataSnapshot({
                        fileName,
                        embeddedTitle: metadata?.title,
                        fallbackTitle,
                        embeddedArtist: metadata?.artist,
                        embeddedArtists: metadata?.artists,
                        fallbackArtist: track.artist || '',
                        embeddedAlbum: metadata?.album,
                        fallbackAlbum: track.album || '',
                    }),
                    folderName: ANDROID_IMPORTED_FOLDER_NAME,
                    hasManualLyricSelection: false,
                    noAutoMatch: false,
                },
            };
        } finally {
            parsed += 1;
            onProgress?.({ active: true, completed: half + parsed, total: half * 2 });
        }
    });

    const songs = results.map(result => result.song);
    const freshSongs = results.filter(result => result.fresh).map(result => result.song);
    try {
        if (freshSongs.length > 0) {
            await saveLocalSongs(freshSongs);
        }
    } finally {
        onProgress?.({ active: false, completed: half * 2, total: half * 2 });
    }
    noteLibraryStep('local', 'pick:saved', {
        songs: songs.length,
        fresh: freshSongs.length,
        reused,
        copyMs: copiedAt - startedAt,
        metadataMs: Date.now() - copiedAt,
    });
    if (songs.length === 0 && failures.length > 0) {
        // 选了文件却一个都没进来：把原生侧的原因抛出去，界面至少会报错，
        // 而不是像以前那样静默什么都不做。
        throw new Error(`Imported 0 of ${failures.length} picked file(s): ${failures[0]?.message || 'unknown error'}`);
    } else if (songs.length === 0 && response.error) {
        // RESULT_OK 却没给出任何可读的 uri：这是原生侧明确的异常，同样要报出来。
        throw new Error(response.error);
    }
    return songs;
};

/**
 * 删除安卓导入时复制进 App 私有目录的音频副本。
 *
 * 「从库中删除」以前只删数据库记录，私有目录里的副本会一直留着占空间；这里把副本也清掉。
 * 只处理 `imported-*` 这种 App 自己写出的文件名，扫描设备音乐库得到的歌是引用用户原文件，
 * 永远不走这个入口。
 */
export const deleteAndroidImportedAudio = async (
    refs: string[],
): Promise<{ deleted: string[]; failed: string[] }> => {
    const candidates = Array.from(new Set(
        refs.filter((ref): ref is string => typeof ref === 'string' && ref.startsWith('imported-')),
    ));
    if (candidates.length === 0) return { deleted: [], failed: [] };

    const plugin = getPlugin();
    if (!plugin?.deleteImportedAudio) {
        noteLibraryStep('local', 'delete:no-plugin', { refs: candidates.length });
        return { deleted: [], failed: candidates };
    }

    try {
        const response = await plugin.deleteImportedAudio({ refs: candidates });
        const deleted = Array.isArray(response?.deleted) ? response.deleted : [];
        const failed = Array.isArray(response?.failed) ? response.failed : [];
        noteLibraryStep('local', 'delete:done', {
            requested: candidates.length,
            deleted: deleted.length,
            failed: failed.length,
        });
        return { deleted, failed };
    } catch (error) {
        noteLibraryStep('local', 'delete:error', {
            requested: candidates.length,
            message: error instanceof Error ? error.message : String(error),
        });
        return { deleted: [], failed: candidates };
    }
};
