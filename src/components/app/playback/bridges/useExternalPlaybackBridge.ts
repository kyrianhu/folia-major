import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { NextTrackOptions } from '../../../../types/appPlayback';
import { installExternalPlayback, subscribeExternalPlayback } from '../../../../services/onlineMusic/externalPlayback';
import { onlineFailureOf, type OnlineFailure } from '../../../../services/onlineMusic/failure/onlineFailureCase';
import { setStatusMessage } from '../../../../stores/useStatusMessageStore';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { onlineFailureToast } from '../source/onlineFailureToast';
import type { PlaybackFailureSkipOptions } from '../start/usePlaybackQueueController';

// src/components/app/playback/bridges/useExternalPlaybackBridge.ts
// The React side of the external playback route: mounts its guard and shim, moves the queue on
// when the provider's player reports the end of a track, and tells the listener what it could not
// do. Transport controls live with the other routes' (usePlaybackTransportController).

type UseExternalPlaybackBridgeParams = {
    handleNextTrack: (options?: NextTrackOptions) => Promise<void> | void;
    /** Says a failure in the middle of a song and decides whether to look elsewhere, stop, or count down to the next. */
    skipAfterPlaybackFailure: (shown?: OnlineFailure, options?: PlaybackFailureSkipOptions) => void;
};

export function useExternalPlaybackBridge({ handleNextTrack, skipAfterPlaybackFailure }: UseExternalPlaybackBridgeParams) {
    // Read here rather than passed in: the callback and i18n are the newest at the moment of an event.
    const { t } = useTranslation();
    const latestRef = useRef({ handleNextTrack, skipAfterPlaybackFailure, t });
    useEffect(() => {
        latestRef.current = { handleNextTrack, skipAfterPlaybackFailure, t };
    });

    useEffect(() => {
        installExternalPlayback();
        return subscribeExternalPlayback(event => {
            if (event.type === 'ended') {
                // As <audio>'s ended handler does: nothing after this when the queue is over.
                void latestRef.current.handleNextTrack({ allowStopOnMissing: true, playedToEnd: true, shouldNavigateToPlayer: false });
                return;
            }
            if (event.type === 'foreign-track') {
                setStatusMessage({ type: 'info', text: latestRef.current.t('status.externalPlayerMovedOn') });
                return;
            }
            if (event.type === 'stalled') {
                // Said at once, not on a timer: the toast about a stream that stopped moving is what
                // tells the listener the silence is not their pause, and whether it is being retried.
                setStatusMessage(event.paused
                    ? { type: 'error', text: latestRef.current.t('status.externalPlaybackStalled'), durationMs: 6000 }
                    : { type: 'info', text: latestRef.current.t('status.externalPlaybackStalledRetrying') });
                return;
            }
            if (event.type === 'unplayable') {
                // The platform's own player refuses this very song: the same road as a file that cannot be decoded,
                // which looks for the song on another platform, then says why and steps past it.
                const song = usePlaybackStore.getState().currentSong;
                const providerId = song?.sourceRef?.kind === 'online' ? song.sourceRef.providerId : undefined;
                latestRef.current.skipAfterPlaybackFailure(
                    onlineFailureOf({ operation: 'audio', providerId }, { detail: { case: event.reason } }),
                    { failedSongKey: song ? getPlaybackSongKey(song) : undefined },
                );
                return;
            }
            if (event.type === 'failure') {
                const song = usePlaybackStore.getState().currentSong;
                const providerId = song?.sourceRef?.kind === 'online' ? song.sourceRef.providerId : undefined;
                setStatusMessage(onlineFailureToast(
                    onlineFailureOf({ operation: 'audio', providerId }, { error: event.error }),
                    latestRef.current.t,
                ));
            }
        });
    }, []);
}
