import { useEffect } from 'react';
import { PlayerState } from '../../../../types';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { installSelfAudioTap, setSelfAudioTapActive, useSelfAudioTapStore } from '../../../../services/selfAudioTap/selfAudioTap';

// src/components/app/playback/bridges/useSelfAudioTap.ts
// 什么时候采 Folia 自己的播放器出的声音：设置开着、系统上有助手、声音正不经过页面（外部播放器或 HiFi）而且在放。
// 页面自己放的声音有分析节点，用不着它。

export function useSelfAudioTap() {
    const enabled = useAudioSettingsStore(state => state.selfAudioTap);
    const supported = useSelfAudioTapStore(state => state.supported);
    const outside = usePlaybackStore(state => state.playbackRoute !== 'web');
    const playing = usePlaybackStore(state => state.playerState === PlayerState.PLAYING);

    useEffect(() => { installSelfAudioTap(); }, []);
    useEffect(() => {
        setSelfAudioTapActive(enabled && supported && outside && playing);
    }, [enabled, outside, playing, supported]);
    useEffect(() => () => setSelfAudioTapActive(false), []);
}
