import React from 'react';
import { useTranslation } from 'react-i18next';
import { useGraphicsSettingsStore } from '../../../../../stores/useGraphicsSettingsStore';
import { useVisualizerSettingsStore } from '../../../../../stores/useVisualizerSettingsStore';
import { GRAPHICS_CHOICES, type GraphicsDetailId } from '../../../../../utils/graphicsQuality';
import { modesOfGraphicsDetail } from '../../../../visualizer/graphics/graphicsRules';
import { getVisualizerModeLabel } from '../../../../visualizer/registry';
import { Row, Segmented, type SettingsOptionDef } from '../../kit';

// src/components/modal/settings/pages/graphics/GraphicsDetailRow.tsx
// 画质的一个细项：从省到费的几档。说明里写影响哪些歌词样式；现在用的样式不受它影响时标出来，免得调了半天看不出变化。

/** 背景那一项对所有样式的背景都起作用，不列样式。 */
const EVERY_STYLE: readonly GraphicsDetailId[] = ['background'];

const GraphicsDetailRow: React.FC<{ id: GraphicsDetailId; option: SettingsOptionDef; hintKey: string }> = ({ id, option, hintKey }) => {
    const { t } = useTranslation();
    const value = useGraphicsSettingsStore(state => state.detail[id]);
    const setDetail = useGraphicsSettingsStore(state => state.setDetail);
    const mode = useVisualizerSettingsStore(state => state.visualizerMode);
    const modes = modesOfGraphicsDetail(id);
    const everywhere = EVERY_STYLE.includes(id);
    return (
        <Row
            option={option}
            hint={t(hintKey)}
            note={everywhere ? undefined : t('options.graphicsAffects', { styles: modes.map(entry => getVisualizerModeLabel(entry, t)).join(t('options.graphicsListSeparator')) })}
            tag={everywhere || modes.includes(mode) ? undefined : t('options.graphicsNotThisStyle')}
        >
            <Segmented<string>
                value={value}
                options={GRAPHICS_CHOICES[id].map(choice => ({ value: choice, label: t(`options.graphicsLevel_${choice}`) }))}
                onChange={choice => setDetail({ [id]: choice })}
            />
        </Row>
    );
};

export default GraphicsDetailRow;
