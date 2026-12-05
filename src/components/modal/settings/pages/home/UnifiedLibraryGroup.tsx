import React from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { RotateCcw, Trash2 } from 'lucide-react';
import { clearListening } from '../../../../../services/listening/listeningDatabase';
import { useListeningStore } from '../../../../../services/listening/listeningRecorder';
import { omni } from '../../../../../services/onlineMusic/omni';
import { effectiveOrder, readySources, refreshUnifiedLibrary, startUnifiedTasks } from '../../../../../services/unifiedLibrary/unifiedLibrary';
import { useAudioSettingsStore } from '../../../../../stores/useAudioSettingsStore';
import { useHiddenHomeSongsStore } from '../../../../../stores/useHiddenHomeSongsStore';
import { usePlaybackEntryViewStore } from '../../../../../stores/usePlaybackEntryViewStore';
import { setStatusMessage } from '../../../../../stores/useStatusMessageStore';
import { useUnifiedLibrarySettingsStore } from '../../../../../stores/useUnifiedLibrarySettingsStore';
import { placeInOrder } from '../../../../../utils/unifiedLibrary';
import { Button, Group, OrderList, Row, Segmented, Toggle, option, type SettingsGroupDef, type SettingsOptionDef } from '../../kit';

// src/components/modal/settings/pages/home/UnifiedLibraryGroup.tsx
// 「主页与歌单」页里的一组：各平台、本地、音乐服务器合成一张的资料库怎么合（同一首放哪一处、平台先后、收哪些歌、
// 联网认同一首、国区叫法），以及点歌时去不去播放页、主页推荐用的收听记录。原来在列表界面「我的音乐」右上角的
// 选项弹窗里；手机上那颗按钮拿掉了，搬到设置里（用的人要的）。改了立刻生效。

const UNIFIED: SettingsGroupDef = { id: 'unifiedLibrary', titleKey: 'libraryList.optionsTitle' };

const O = {
    prefer: option(UNIFIED, 'unifiedPrefer', 'libraryList.preferLabel'),
    order: option(UNIFIED, 'unifiedOrder', 'libraryList.orderLabel'),
    quality: option(UNIFIED, 'unifiedQuality', 'libraryList.qualityLabel'),
    scope: option(UNIFIED, 'unifiedScope', 'libraryList.scopeLabel'),
    match: option(UNIFIED, 'unifiedMatchOnline', 'libraryList.matchLabel'),
    names: option(UNIFIED, 'unifiedDomesticNames', 'libraryList.namesLabel'),
    openPlayer: option(UNIFIED, 'playOpensPlayer', 'libraryList.playOpensPlayer'),
    restoreHiddenHome: option(UNIFIED, 'restoreHiddenHomeSongs', 'libraryList.restoreHiddenHome'),
    clearHistory: option(UNIFIED, 'clearListeningHistory', 'libraryList.clearListening'),
};

export const UNIFIED_LIBRARY_OPTIONS: SettingsOptionDef[] = Object.values(O);

const labelOf = (t: (key: string) => string, source: string): string => (
    source === 'local' ? t('search.sourceLocal') : source === 'navidrome' ? t('search.sourceNavidrome') : omni.getProviderLabel(source)
);

export const UnifiedLibraryGroup: React.FC = () => {
    const { t } = useTranslation();
    const settings = useUnifiedLibrarySettingsStore(useShallow(state => ({
        prefer: state.prefer, scope: state.scope, matchOnline: state.matchOnline, domesticNames: state.domesticNames,
        setPrefer: state.setPrefer, setScope: state.setScope, setMatchOnline: state.setMatchOnline, setDomesticNames: state.setDomesticNames, setOrder: state.setOrder,
    })));
    // 平台先后跟着设置变（effectiveOrder 读 store）。
    useUnifiedLibrarySettingsStore(state => state.order);
    const quality = useAudioSettingsStore(state => state.audioQuality);
    const setQuality = useAudioSettingsStore(state => state.setAudioQuality);
    const entryView = usePlaybackEntryViewStore(state => state.playbackEntryView);
    const setEntryView = usePlaybackEntryViewStore(state => state.setPlaybackEntryView);
    const hiddenHomeCount = useHiddenHomeSongsStore(state => Object.keys(state.hidden).length);
    const clearHiddenHomeSongs = useHiddenHomeSongsStore(state => state.clearAll);
    const ready = new Set(readySources());
    const order = effectiveOrder();
    const shown = order.filter(source => ready.has(source));

    return (
        <Group def={UNIFIED}>
            <Row option={O.prefer} hint={t(settings.prefer === 'quality' ? 'libraryList.preferQualityHint' : 'libraryList.preferOrderHint')}>
                <Segmented
                    value={settings.prefer}
                    onChange={settings.setPrefer}
                    options={[
                        { value: 'quality', label: t('libraryList.preferQuality') },
                        { value: 'order', label: t('libraryList.preferOrder') },
                    ]}
                />
            </Row>
            <Row
                option={O.order}
                hint={t('libraryList.orderHint')}
                below={(
                    <OrderList
                        items={shown.map(source => ({ id: source, label: labelOf(t, source) }))}
                        onChange={next => settings.setOrder(placeInOrder(order, next))}
                    />
                )}
            />
            <Row option={O.quality} hint={t('libraryList.qualityHint')}>
                <Segmented
                    value={quality}
                    onChange={level => {
                        setQuality(level);
                        startUnifiedTasks();
                    }}
                    options={[
                        { value: 'high', label: t('libraryList.qualityHigh') },
                        { value: 'lossless', label: t('libraryList.qualityLossless') },
                        { value: 'hires', label: t('libraryList.qualityHires') },
                    ]}
                />
            </Row>
            <Row option={O.scope} hint={t('libraryList.scopeHint')}>
                <Segmented
                    value={settings.scope}
                    onChange={scope => {
                        settings.setScope(scope);
                        void refreshUnifiedLibrary(true);
                    }}
                    options={[
                        { value: 'liked', label: t('libraryList.scopeLiked') },
                        { value: 'owned', label: t('libraryList.scopeOwned') },
                    ]}
                />
            </Row>
            <Row option={O.match} hint={t('libraryList.matchHint')} note={t('libraryList.matchNote')}>
                <Toggle
                    checked={settings.matchOnline}
                    onChange={enable => {
                        settings.setMatchOnline(enable);
                        startUnifiedTasks();
                    }}
                />
            </Row>
            <Row option={O.names} hint={t('libraryList.namesHint')} note={t('libraryList.namesNote')}>
                <Toggle
                    checked={settings.domesticNames}
                    onChange={enable => {
                        settings.setDomesticNames(enable);
                        startUnifiedTasks();
                    }}
                />
            </Row>
            {/* 「播放页」那一页的「播放后进入」有三档（播放页、拼贴墙、留在原处）；这里只管常用的两档。 */}
            <Row option={O.openPlayer} hint={t('libraryList.playOpensPlayerHint')}>
                <Toggle checked={entryView !== 'stay'} onChange={enable => setEntryView(enable ? 'player' : 'stay')} />
            </Row>
            {hiddenHomeCount > 0 && (
                <Row option={O.restoreHiddenHome} hint={t('libraryList.restoreHiddenHomeHint', { n: hiddenHomeCount })}>
                    <Button
                        icon={RotateCcw}
                        onClick={() => {
                            clearHiddenHomeSongs();
                            setStatusMessage({ type: 'info', text: t('libraryList.restoreHiddenHomeDone') });
                        }}
                    >
                        {t('libraryList.restoreHiddenHomeButton')}
                    </Button>
                </Row>
            )}
            <Row option={O.clearHistory} hint={t('libraryList.clearListeningHint')}>
                <Button
                    icon={Trash2}
                    onClick={() => {
                        void clearListening().then(() => {
                            useListeningStore.getState().bump();
                            setStatusMessage({ type: 'info', text: t('libraryList.clearListeningDone') });
                        });
                    }}
                >
                    {t('libraryList.clearListeningButton')}
                </Button>
            </Row>
        </Group>
    );
};
