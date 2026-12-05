import { PlayerState } from '../types';
import { currentTime } from '../stores/motionSignals';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import {
  selectDisplayDuration,
  selectDisplayPlayerState,
  selectDisplaySong,
  usePlaybackStore,
} from '../stores/usePlaybackStore';

type NativePlaybackPlugin = {
  updatePlaybackState: (state: Record<string, unknown>) => Promise<unknown>;
  clearPlaybackState: () => Promise<unknown>;
  addListener: (
    eventName: string,
    listener: (event: { action?: string; position?: number }) => void,
  ) => Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
};

let installed = false;

type NativePlaybackPayload = {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  songKey: string;
  playing: boolean;
  position: number;
  duration: number;
};

const readPayload = (): NativePlaybackPayload | null => {
  const state = usePlaybackStore.getState();
  const song = selectDisplaySong(state);
  if (!song) return null;
  return {
    title: song.name || 'Unknown Song',
    artist: song.artists?.map((artist) => artist.name).filter(Boolean).join(' / ') || '',
    album: song.album?.name || '',
    coverUrl: song.album?.coverUrl || (song as unknown as { coverUrl?: string }).coverUrl || '',
    songKey: getPlaybackSongKey(song),
    playing: selectDisplayPlayerState(state) === PlayerState.PLAYING,
    position: Math.max(0, Math.round(currentTime.get() * 1000)),
    duration: Math.max(0, Math.round(selectDisplayDuration(state) * 1000)),
  };
};

/**
 * 锁屏元数据里真正会变的东西。
 *
 * store 的订阅回调对任何一次写入都会跑，而每次推送都会让原生侧重走一遍前台服务启动
 * （构建通知 + `startForeground` + 写诊断）——现场报告里 4 秒内攒了 20 次 `service-start`，
 * 就是这个订阅在没有去重的情况下被播放中的状态写入反复触发。
 *
 * 位置不在 store 里（走 motionSignals），所以这里按内容去重：只有这些字段变化才立刻重发。
 * 播放进度不用推：系统按上一次 PlaybackState 的位置、速度和时间戳自己往前走。每秒的检查只在实际位置和
 * 系统推算的位置差出 1.5 秒以上（拖了进度、缓冲卡住、换了源）时才重发一次。原来每秒都强制重发，原生侧
 * 每秒重写一遍歌曲信息，ColorOS 流体云每秒被刷新一次，就是「流体云经常卡住」。
 */
export const buildNativePlaybackIdentity = (payload: NativePlaybackPayload): string => JSON.stringify([
  payload.title,
  payload.artist,
  payload.album,
  payload.coverUrl,
  payload.songKey,
  payload.playing,
]);

let lastPushedIdentity = '';
/** 上一次推给系统的位置（毫秒）、推的时刻、当时在不在放：系统据此往前推算进度。 */
let lastPushed: { position: number; at: number; playing: boolean } | null = null;

/** 实际位置和系统推算的位置差出这么多才重发。 */
export const NATIVE_POSITION_DRIFT_MS = 1500;

/** 系统此刻以为放到哪儿了（毫秒）：在放就从上次推的位置按真实时间往前走。 */
export const expectedNativePosition = (
  pushed: { position: number; at: number; playing: boolean },
  now: number,
): number => pushed.position + (pushed.playing ? Math.max(0, now - pushed.at) : 0);

const pushState = (plugin: NativePlaybackPlugin, options: { force?: boolean } = {}) => {
  const payload = readPayload();
  if (!payload) {
    lastPushedIdentity = '';
    lastPushed = null;
    void plugin.clearPlaybackState().catch(() => undefined);
    return;
  }
  const identity = buildNativePlaybackIdentity(payload);
  if (!options.force && identity === lastPushedIdentity) return;
  lastPushedIdentity = identity;
  lastPushed = { position: payload.position, at: performance.now(), playing: payload.playing };
  void plugin.updatePlaybackState({
    ...payload,
  }).catch(() => undefined);
};

/** 每秒看一眼：系统推算的进度和实际差太多（拖了进度、缓冲卡住）才重发。 */
const pushIfDrifted = (plugin: NativePlaybackPlugin) => {
  const pushed = lastPushed;
  if (!pushed) return;
  const actual = Math.max(0, Math.round(currentTime.get() * 1000));
  if (Math.abs(actual - expectedNativePosition(pushed, performance.now())) > NATIVE_POSITION_DRIFT_MS) {
    pushState(plugin, { force: true });
  }
};

export const installNativePlaybackBridge = async (
  plugin: NativePlaybackPlugin,
): Promise<void> => {
  if (installed) return;
  installed = true;

  try {
    await plugin.addListener('mediaAction', ({ action, position }) => {
      if (!action) return;
      window.dispatchEvent(new CustomEvent('folia-native-media-action', {
        detail: { action, position },
      }));
    });
  } catch (error) {
    console.warn('[FoliaNativePlayback] Failed to listen for media actions', error);
  }

  usePlaybackStore.subscribe(() => pushState(plugin));
  window.setInterval(() => pushIfDrifted(plugin), 1000);
  pushState(plugin);
};
