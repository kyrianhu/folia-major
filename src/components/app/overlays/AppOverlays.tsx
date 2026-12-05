import React, { useMemo } from 'react';
import FloatingPlayerControls from '../../FloatingPlayerControls';
import DockedPlayerBar from '../../docked-player/DockedPlayerBar';
import { useUsesDockedPlayerBar } from '../../docked-player/dockedPlayerLayout';
import PhoneNowPlaying from '../../phone-player/PhoneNowPlaying';
import { usePhonePlayerInUse, usePhonePlayerStore } from '../../phone-player/phonePlayerStore';
import { useAllSearchSourcesRegistration } from '../search/useAllSearchSourcesRegistration';
import SearchWorkspace from '../search/SearchWorkspace';
import DevDebugOverlay from '../../DevDebugOverlay';
import MemoryMonitorWindow from '../../debug/MemoryMonitorWindow';
import NowPlayingToast from './NowPlayingToast';
import HifiSignalPathPanel from '../../hifi/HifiSignalPathPanel';
import PerfCheckOverlay from '../../perfCheck/PerfCheckOverlay';
import UpdateDialog from '../../appUpdate/UpdateDialog';
import type { AppOverlaysModel } from './buildAppOverlaysModel';
import { countRender } from '../../../dev/renderCount';
import { useLatticeControlsStore } from '../../../stores/useLatticeControlsStore';
import { useBottomDockStore } from '../../../stores/useBottomDockStore';
import { useBottomLayoutTracking } from '../../../hooks/useBottomLayoutTracking';
import { useNowPlayingCardLayoutStore } from './now-playing-toast/nowPlayingCardLayoutStore';
import { useTrackEndCountdownStore, withTrackEndCountdown } from './now-playing-toast/trackEndCountdownStore';
import { useTransitionBorderCue } from './now-playing-toast/useTransitionBorderCue';

// Centralized app-level overlay renderer so App.tsx does not mount leaf overlays directly.
type AppOverlaysProps = {
    model: AppOverlaysModel;
};

const AppOverlays: React.FC<AppOverlaysProps> = ({ model }) => {
    countRender('AppOverlays');
    const isCurrentSongPosterVisible = useLatticeControlsStore(state => state.isCurrentSongPosterVisible);
    // 主窗口按宽度在紧凑档和桌面档之间切换（progress-bar v3）。紧凑档里卡片收进胶囊左端，这里不再单独画它；
    // 拖卡片位置的时候例外（那是给宽屏用的位置，得让人看见卡片才能拖）。
    useBottomLayoutTracking();
    useAllSearchSourcesRegistration(model.searchOverlay?.hasLocalSongs);
    const isCompact = useBottomDockStore(state => state.layout === 'compact');
    const isPositioningCard = useNowPlayingCardLayoutStore(state => state.isPositioning);
    const { searchOverlay, debugOverlay, memoryMonitor } = model;
    // 模型里的 isNextUp 只算混音。普通曲末的倒计时每首歌翻两次，放在 App 里每翻一次整棵重渲染一遍，
    // 所以在这里读，合进卡片和胶囊拿到的 props；没在倒计时就原样传下去。
    const isTrackEndCountdownActive = useTrackEndCountdownStore(state => state.active);
    const nowPlayingToast = useMemo(
        () => withTrackEndCountdown(model.nowPlayingToast, isTrackEndCountdownActive),
        [model.nowPlayingToast, isTrackEndCountdownActive],
    );
    const floatingControls = useMemo(() => {
        const controls = model.floatingControls;
        const card = withTrackEndCountdown(controls?.card, isTrackEndCountdownActive);
        return controls && card !== controls.card ? { ...controls, card } : controls;
    }, [model.floatingControls, isTrackEndCountdownActive]);

    // 手机上所有资料库界面（列表 / 网格 / 布拉维晶格）统一使用移动端底部迷你条与视觉播放页，
    // 迷你条与底部四页签在播放页打开期间保持常驻挂载（位于播放抽屉 z-[94] 之下），关闭抽屉零重建零重绘。
    const usesDockedBar = useUsesDockedPlayerBar();
    const phonePlayerInUse = usePhonePlayerInUse();
    const drawerPhase = usePhonePlayerStore(state => state.drawerPhase);
    const showsDockedBar = (usesDockedBar || phonePlayerInUse) && floatingControls?.currentView !== 'lattice';
    const showsPhonePlayer = phonePlayerInUse && (floatingControls?.currentView === 'player' || drawerPhase !== 'closed');
    const showsCapsule = !showsDockedBar
        && !showsPhonePlayer
        && Boolean(floatingControls)
        && (floatingControls?.currentView !== 'lattice' || !isCurrentSongPosterVisible);
    // 紧凑档里卡片在胶囊左端；胶囊不在（播放页关掉了进度条、Lattice 上当前歌海报盖着）时卡片退回宽屏的样子，
    // 不能两边都不画。胶囊在但隐身了（播放页控件自动隐藏、纯歌词页）时，卡片必须在场的几种情况（常驻、
    // 预告下一首、混音描边）也退回宽屏的样子；限时显示的那次报幕不退，否则每次控件一隐藏卡片就重新弹一次。
    const transitionCue = useTransitionBorderCue();
    const cardMustStay = nowPlayingToast !== null && nowPlayingToast !== undefined
        && (nowPlayingToast.mode === 'always' || nowPlayingToast.isNextUp === true || transitionCue !== null);
    const capsuleCarriesCard = isCompact && showsCapsule && !floatingControls?.hideControlBar
        && !(floatingControls?.isHidden && cardMustStay);

    return (
        <>
            {searchOverlay && <SearchWorkspace {...searchOverlay} />}

            {debugOverlay && <DevDebugOverlay {...debugOverlay} />}

            {memoryMonitor && <MemoryMonitorWindow {...memoryMonitor} />}

            {floatingControls && showsCapsule && <FloatingPlayerControls {...floatingControls} />}

            {floatingControls && showsDockedBar && <DockedPlayerBar {...floatingControls} hasTabDock={usesDockedBar || phonePlayerInUse} />}

            {floatingControls && showsPhonePlayer && <PhoneNowPlaying key="phone-now-playing" {...floatingControls} />}

            {/* 手机上不画正在播放卡片：主页有迷你条、播放页有 HUD、Lattice 有正中那张海报；它在 Lattice 上会盖住左下角的格子。 */}
            {nowPlayingToast && !showsDockedBar && !showsPhonePlayer && !phonePlayerInUse && (!capsuleCarriesCard || isPositioningCard) && <NowPlayingToast {...nowPlayingToast} />}

            {/* The one HiFi signal-path sheet: the badge, the controls tab tile and the palette command open it through hifiPanelStore. */}
            <HifiSignalPathPanel />

            {/* GitHub Release 更新弹窗：发现新版本且开启提示时出现。 */}
            <UpdateDialog />

            {/* 性能检测在安卓上的全屏浮层：桌面上走独立窗口，这里什么都不画。 */}
            <PerfCheckOverlay />
        </>
    );
};

export default React.memo(AppOverlays);
