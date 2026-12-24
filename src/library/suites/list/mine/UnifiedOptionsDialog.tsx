import React from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { RotateCcw, Trash2 } from 'lucide-react';
import { Button, OrderList, Row, Segmented, Toggle } from '../../../../components/modal/settings/kit';
import ThemedDialog from '../../../../components/shared/ThemedDialog';
import { clearListening } from '../../../../services/listening/listeningDatabase';
import { useListeningStore } from '../../../../services/listening/listeningRecorder';
import { effectiveOrder, readySources, refreshUnifiedLibrary, startUnifiedTasks } from '../../../../services/unifiedLibrary/unifiedLibrary';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { setStatusMessage } from '../../../../stores/useStatusMessageStore';
import { useUnifiedLibrarySettingsStore } from '../../../../stores/useUnifiedLibrarySettingsStore';
import { placeInOrder } from '../../../../utils/unifiedLibrary';
import { useSourceLabel } from './ListVersionMarks';

// src/library/suites/list/mine/UnifiedOptionsDialog.tsx
// 「我的音乐」的选项：同一首有几处时放哪一处、平台的先后、收哪些歌、联网认同一首、国区叫法，以及主页的收听记录。改了立刻生效。

const UnifiedOptionsDialog: React.FC<{ isOpen: boolean; isDaylight: boolean; onClose: () => void }> = ({ isOpen, isDaylight, onClose }) => {
    const { t } = useTranslation();
    const labelOf = useSourceLabel();
    const settings = useUnifiedLibrarySettingsStore(useShallow(state => ({
        prefer: state.prefer, scope: state.scope, matchOnline: state.matchOnline, domesticNames: state.domesticNames, order: state.order,
        setPrefer: state.setPrefer, setScope: state.setScope, setMatchOnline: state.setMatchOnline, setDomesticNames: state.setDomesticNames, setOrder: state.setOrder,
    })));
    const quality = useAudioSettingsStore(state => state.audioQuality);
    const setQuality = useAudioSettingsStore(state => state.setAudioQuality);
    const hiddenHomeCount = useHiddenHomeSongsStore(state => Object.keys(state.hidden).length);
    const ready = new Set(readySources());
    const order = effectiveOrder();
    const shown = order.filter(source => ready.has(source));
    return (
        <ThemedDialog isOpen={isOpen} onClose={onClose} isDaylight={isDaylight} size="m" title={t('libraryList.optionsTitle')} description={t('libraryList.optionsIntro')}>
            <div className="overflow-hidden rounded-xl bg-[var(--st-card)]" data-unified-options>
                <Row label={t('libraryList.preferLabel')} hint={t(settings.prefer === 'quality' ? 'libraryList.preferQualityHint' : 'libraryList.preferOrderHint')}>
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
                    label={t('libraryList.orderLabel')}
                    hint={t('libraryList.orderHint')}
                    below={(
                        <OrderList
                            items={shown.map(source => ({ id: source, label: labelOf(source) }))}
                            onChange={next => settings.setOrder(placeInOrder(order, next))}
                        />
                    )}
                />
                <Row label={t('libraryList.qualityLabel')} hint={t('libraryList.qualityHint')}>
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
                <Row label={t('libraryList.scopeLabel')} hint={t('libraryList.scopeHint')}>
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
                <Row label={t('libraryList.matchLabel')} hint={t('libraryList.matchHint')} note={t('libraryList.matchNote')}>
                    <Toggle
                        checked={settings.matchOnline}
                        onChange={enable => {
                            settings.setMatchOnline(enable);
                            startUnifiedTasks();
                        }}
                    />
                </Row>
                <Row label={t('libraryList.namesLabel')} hint={t('libraryList.namesHint')} note={t('libraryList.namesNote')}>
                    <Toggle
                        checked={settings.domesticNames}
                        onChange={enable => {
                            settings.setDomesticNames(enable);
                            startUnifiedTasks();
                        }}
                    />
                </Row>
                {hiddenHomeCount > 0 && (
                    <Row label={t('libraryList.restoreHiddenHome')} hint={t('libraryList.restoreHiddenHomeHint', { n: hiddenHomeCount })}>
                        <Button
                            icon={RotateCcw}
                            onClick={() => {
                                useHiddenHomeSongsStore.getState().clearAll();
                                setStatusMessage({ type: 'info', text: t('libraryList.restoreHiddenHomeDone') });
                            }}
                        >
                            {t('libraryList.restoreHiddenHomeButton')}
                        </Button>
                    </Row>
                )}
                <Row label={t('libraryList.clearListening')} hint={t('libraryList.clearListeningHint')}>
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
            </div>
        </ThemedDialog>
    );
};

export default UnifiedOptionsDialog;
