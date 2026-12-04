import React from 'react';
import type { RowComponentProps } from 'react-window';
import { useTranslation } from 'react-i18next';
import { ListPlus, Loader2, Pause, Play, SearchCheck, Star, Trash2 } from 'lucide-react';
import type { SongResult, UnifiedSong } from '../../../types';
import { PlayerState } from '../../../types';
import { isSongUnavailable } from '../../../services/onlineMusic/songAvailability';
import { getSongArtistLabel, getSongCoverUrl } from '../../../services/onlineMusic/songMetadata';
import { canResolveSongCatalogRef } from '../../../services/onlineMusic/catalogRefs';
import { formatTime } from '../../../utils/appPlaybackHelpers';
import { formatSongName } from '../../../utils/songNameFormatter';
import { getPlaybackSongKey } from '../../../utils/appPlaybackGuards';
import { selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../../stores/usePlaybackStore';
import { resolveTrackAlbumLink, resolveTrackArtistLinks, type TrackArtistLink } from '../../core/shared/trackLinks';
import ListCover from './ListCover';
import ListSourceMark from './ListSourceMark';

// src/library/suites/list/ListTrackRow.tsx
// 歌曲表格的一行：序号（悬停变播放键，正在放的那首是跳动的柱子）、封面与歌名、歌手、专辑、来源、时长，
// 行尾悬停出现的操作（收藏到歌单、加入队列、匹配信息、删除）。双击播放。歌手名、专辑名能打开时是链接。
// 手机上一行两层字：封面、歌名，下面是来源记号与歌手 · 专辑；点一下就放，行尾常驻加入队列（没有悬停）。

export const LIST_TRACK_ROW_HEIGHT = 52;
export const LIST_TRACK_PHONE_ROW_HEIGHT = 62;

/** 表格的列：有没有专辑、来源两列由外面按集合与宽度决定，所以用 CSS 变量给。 */
export const LIST_TRACK_GRID = 'grid grid-cols-[40px_minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)_var(--list-source-col,0px)_56px_128px] items-center gap-x-3 px-5';

export type ListTrackRowProps = {
    tracks: SongResult[];
    rowDisplayIndexes: number[];
    rowKeys: string[];
    focusedRow: number;
    pendingKeys: ReadonlySet<string>;
    showSource: boolean;
    /** 整个专辑同一张封面时不必逐行重复。 */
    showCover: boolean;
    removeLabel: string;
    /** 总表：一行不止一处，来源那一格由它画。 */
    renderSource?: (displayIndex: number) => React.ReactNode;
    /** 总表：这一行各处的身份，放的是哪一处都算在放这一行。 */
    rowSongKeys?: (displayIndex: number) => readonly string[];
    onFocusRow: (row: number) => void;
    onPlayRow: (row: number) => void;
    onTogglePlayback?: () => void;
    onEnqueueRow: (row: number) => void;
    canSaveTrack: (track: SongResult) => boolean;
    onSaveRow?: (row: number) => void;
    onMatchRow?: (row: number) => void;
    onRemoveRow?: (row: number) => void;
    onOpenAlbumRow?: (row: number) => void;
    onOpenArtistRow?: (row: number, link: TrackArtistLink) => void;
    /** 手机排法（表格按窗口宽度给）。 */
    phone?: boolean;
};

const ActionButton: React.FC<{ label: string; onClick: () => void; children: React.ReactNode; name: string }> = ({ label, onClick, children, name }) => (
    <button
        type="button"
        title={label}
        aria-label={label}
        data-list-row-action={name}
        onClick={event => {
            event.stopPropagation();
            onClick();
        }}
        onDoubleClick={event => event.stopPropagation()}
        className="grid h-7 w-7 place-items-center rounded-full opacity-60 transition hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] hover:opacity-100"
    >
        {children}
    </button>
);

/** 正在放的那首的标记：三根柱子；暂停时停住。 */
const PlayingBars: React.FC<{ paused: boolean }> = ({ paused }) => (
    <span aria-hidden className={`list-playing-bars ${paused ? 'is-paused' : ''}`} style={{ color: 'var(--text-accent)' }}>
        <i /><i /><i />
    </span>
);

const ListTrackRow = ({
    index,
    style,
    tracks,
    rowDisplayIndexes,
    rowKeys,
    focusedRow,
    pendingKeys,
    showSource,
    showCover,
    removeLabel,
    renderSource,
    rowSongKeys,
    onFocusRow,
    onPlayRow,
    onTogglePlayback,
    onEnqueueRow,
    canSaveTrack,
    onSaveRow,
    onMatchRow,
    onRemoveRow,
    onOpenAlbumRow,
    onOpenArtistRow,
    phone,
}: RowComponentProps<ListTrackRowProps>): React.ReactElement | null => {
    const { t } = useTranslation();
    const displayIndex = rowDisplayIndexes[index];
    const track = displayIndex === undefined ? undefined : tracks[displayIndex];
    const trackKey = track ? getPlaybackSongKey(track) : '';
    // 只有「是不是正在放的这首」变了的两行重渲染，不是整张表。
    const isCurrent = usePlaybackStore(state => {
        const playing = selectDisplaySong(state);
        if (!playing || !trackKey) return false;
        const playingKey = getPlaybackSongKey(playing);
        return rowSongKeys ? rowSongKeys(displayIndex).includes(playingKey) : playingKey === trackKey;
    });
    const isPaused = usePlaybackStore(state => isCurrent && selectDisplayPlayerState(state) !== PlayerState.PLAYING);
    if (!track) return null;

    const unavailable = isSongUnavailable(track);
    const entryKey = rowKeys[index];
    const isPending = pendingKeys.has(entryKey);
    const isFocused = index === focusedRow;
    const canMatch = Boolean(onMatchRow && (track as UnifiedSong).localRef?.songId);
    const artistLinks = onOpenArtistRow ? resolveTrackArtistLinks(track, canResolveSongCatalogRef) : [];
    const hasArtistLink = artistLinks.some(link => link.targetId !== undefined);
    const albumName = track.album?.name || '';
    const canOpenAlbum = Boolean(onOpenAlbumRow && albumName && resolveTrackAlbumLink(track, canResolveSongCatalogRef));
    const tag = unavailable ? t('status.songUnavailableTag') : track.isVideo ? t('status.songVideoTag') : '';
    const playOrToggle = () => (isCurrent && onTogglePlayback ? onTogglePlayback() : onPlayRow(index));

    if (phone) {
        const source = renderSource ? renderSource(displayIndex) : showSource ? <ListSourceMark track={track} /> : null;
        const subtitle = [getSongArtistLabel(track), albumName].filter(Boolean).join(' · ');
        return (
            <div
                role="option"
                aria-selected={isFocused}
                aria-busy={isPending || undefined}
                data-list-row={index}
                data-library-entry={entryKey}
                data-list-current={isCurrent || undefined}
                onClick={() => {
                    onFocusRow(index);
                    if (!unavailable) playOrToggle();
                }}
                style={{ ...style, opacity: unavailable || isPending ? 0.4 : undefined }}
                className="px-2"
            >
                <div className="flex h-full cursor-default select-none items-center gap-3 rounded-lg px-2 active:bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]">
                    <span className="relative grid h-11 w-11 shrink-0 place-items-center">
                        {showCover
                            ? <ListCover url={getSongCoverUrl(track)} size={44} className="h-11 w-11" />
                            : <span className="tabular-nums text-[13px] opacity-45">{displayIndex + 1}</span>}
                        {(isCurrent || isPending) && (
                            <span className={`absolute inset-0 grid place-items-center rounded-md ${showCover ? 'bg-black/45 text-white' : ''}`}>
                                {isPending ? <Loader2 size={16} className="animate-spin" /> : <PlayingBars paused={isPaused} />}
                            </span>
                        )}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2 text-[15px]" style={{ color: isCurrent ? 'var(--text-accent)' : undefined }}>
                            <span className="truncate font-medium">{formatSongName(track)}</span>
                            {tag ? <span className="shrink-0 rounded border border-current/20 px-1 text-[10px] opacity-60">{tag}</span> : null}
                        </span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
                            {source ? <span className="flex shrink-0 items-center">{source}</span> : null}
                            <span className="truncate opacity-60">{subtitle}</span>
                        </span>
                    </span>
                    {!unavailable && (
                        <ActionButton name="enqueue" label={t('libraryTui.enqueue')} onClick={() => onEnqueueRow(index)}><ListPlus size={17} /></ActionButton>
                    )}
                    {onRemoveRow && (
                        <ActionButton name="remove" label={removeLabel} onClick={() => onRemoveRow(index)}><Trash2 size={16} /></ActionButton>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div
            role="option"
            aria-selected={isFocused}
            aria-busy={isPending || undefined}
            data-list-row={index}
            data-library-entry={entryKey}
            data-list-current={isCurrent || undefined}
            onClick={() => onFocusRow(index)}
            onDoubleClick={() => { if (!unavailable) onPlayRow(index); }}
            style={{ ...style, opacity: unavailable || isPending ? 0.4 : undefined }}
            className="px-3"
        >
            <div
                className={`group h-full cursor-default select-none rounded-lg text-[13px] ${LIST_TRACK_GRID} !px-2 ${
                    isFocused
                        ? 'bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)]'
                        : 'hover:bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)]'
                }`}
            >
                <span className="grid place-items-center">
                    <span className="col-start-1 row-start-1 tabular-nums opacity-45 group-hover:invisible">
                        {isPending ? <Loader2 size={14} className="animate-spin" /> : isCurrent ? <PlayingBars paused={isPaused} /> : displayIndex + 1}
                    </span>
                    {!unavailable && (
                        <button
                            type="button"
                            data-list-row-action="play"
                            aria-label={isCurrent && !isPaused ? t('ui.pause') : t('search.playTrack')}
                            onClick={event => {
                                event.stopPropagation();
                                playOrToggle();
                            }}
                            onDoubleClick={event => event.stopPropagation()}
                            className="invisible col-start-1 row-start-1 grid h-8 w-8 place-items-center rounded-full group-hover:visible"
                        >
                            {isCurrent && !isPaused ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                        </button>
                    )}
                </span>
                <span className="flex min-w-0 items-center gap-3">
                    {showCover && <ListCover url={getSongCoverUrl(track)} size={38} className="h-[38px] w-[38px]" />}
                    <span className="min-w-0 truncate" style={{ color: isCurrent ? 'var(--text-accent)' : undefined }}>
                        <span className="font-medium">{formatSongName(track)}</span>
                        {tag ? <span className="ml-2 rounded border border-current/20 px-1 text-[10px] opacity-60">{tag}</span> : null}
                    </span>
                </span>
                <span className="truncate opacity-70">
                    {hasArtistLink ? artistLinks.map((link, linkIndex) => (
                        <React.Fragment key={`${link.artist.id ?? 'artist'}-${linkIndex}`}>
                            {linkIndex > 0 ? ' / ' : ''}
                            {link.targetId !== undefined ? (
                                <button
                                    type="button"
                                    data-list-link="artist"
                                    onClick={event => {
                                        event.stopPropagation();
                                        onOpenArtistRow?.(index, link);
                                    }}
                                    className="hover:underline"
                                >
                                    {link.artist.name}
                                </button>
                            ) : link.artist.name}
                        </React.Fragment>
                    )) : getSongArtistLabel(track)}
                </span>
                <span className="truncate opacity-55">
                    {canOpenAlbum ? (
                        <button
                            type="button"
                            data-list-link="album"
                            onClick={event => {
                                event.stopPropagation();
                                onOpenAlbumRow?.(index);
                            }}
                            className="max-w-full truncate hover:underline"
                        >
                            {albumName}
                        </button>
                    ) : albumName}
                </span>
                <span className="truncate">{renderSource ? renderSource(displayIndex) : showSource ? <ListSourceMark track={track} /> : null}</span>
                <span className="text-right tabular-nums opacity-50">{track.durationMs ? formatTime(track.durationMs / 1000) : ''}</span>
                <span className="invisible flex justify-end group-focus-within:visible group-hover:visible">
                    {canMatch && (
                        <ActionButton name="match" label={t('localMusic.manualMetadataMatch')} onClick={() => onMatchRow?.(index)}><SearchCheck size={15} /></ActionButton>
                    )}
                    {!unavailable && onSaveRow && canSaveTrack(track) && (
                        <ActionButton name="save" label={t('playlist.saveToPlaylist')} onClick={() => onSaveRow(index)}><Star size={15} /></ActionButton>
                    )}
                    {!unavailable && (
                        <ActionButton name="enqueue" label={t('libraryTui.enqueue')} onClick={() => onEnqueueRow(index)}><ListPlus size={15} /></ActionButton>
                    )}
                    {onRemoveRow && (
                        <ActionButton name="remove" label={removeLabel} onClick={() => onRemoveRow(index)}><Trash2 size={15} /></ActionButton>
                    )}
                </span>
            </div>
        </div>
    );
};

export default ListTrackRow;
