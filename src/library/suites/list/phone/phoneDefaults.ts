import { usePlaybackEntryViewStore } from '../../../../stores/usePlaybackEntryViewStore';
import { usePonderStore } from '../../../../stores/usePonderStore';
import { getStoredBoolean, setStoredBoolean } from '../../../../stores/storagePrimitives';

// src/library/suites/list/phone/phoneDefaults.ts
// 手机排法第一次挂上时改一次的几项默认（用的人要的），之后照用的人自己改的来：
// - 点歌只放、不跳到播放页（播放页从迷你播放条进；设置里「点歌时打开播放页」能改回来）；
// - 右上角那颗「思索」提示按钮不要（触屏上点右上角会弹出来，看着像没用的按钮）。
// 装过之前的版本、答过开屏那一问的人也改这一次，所以用自己的标记，不靠构建时的缺省值。

const APPLIED_KEY = 'folia_ovo_phone_defaults_v1';

export const applyPhoneDefaultsOnce = (): void => {
    if (getStoredBoolean(APPLIED_KEY, false)) return;
    usePlaybackEntryViewStore.getState().setPlaybackEntryView('stay');
    usePonderStore.getState().setShowPonderTouchButton(false);
    setStoredBoolean(APPLIED_KEY, true);
};
