import { useEffect } from 'react';

type NativeMediaActions = {
  play: () => void | Promise<void>;
  pause: () => void | Promise<void>;
  toggle: () => void | Promise<void>;
  next: () => void | Promise<void>;
  previous: () => void | Promise<void>;
  /** 系统媒体控件（流体云、通知卡、锁屏）拖了进度：秒。 */
  seek?: (seconds: number) => void;
};

export const useNativeMediaActions = (actions: NativeMediaActions) => {
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string; position?: number }>).detail;
      const action = detail?.action;
      if (action === 'play') void actions.play();
      else if (action === 'pause') void actions.pause();
      else if (action === 'toggle') void actions.toggle();
      else if (action === 'next') void actions.next();
      else if (action === 'previous') void actions.previous();
      else if (action === 'seek' && typeof detail?.position === 'number' && Number.isFinite(detail.position)) {
        actions.seek?.(Math.max(0, detail.position / 1000));
      }
    };
    window.addEventListener('folia-native-media-action', listener);
    return () => window.removeEventListener('folia-native-media-action', listener);
  }, [actions.next, actions.pause, actions.play, actions.previous, actions.toggle, actions.seek]);
};
