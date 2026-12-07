import React from 'react';
import { useTranslation } from 'react-i18next';
import {
    PHONE_HOME_LIKED_AUTO_SCROLL_OPTIONS,
    usePhoneHomeSettingsStore,
    type PhoneHomeLikedAutoScrollSeconds,
} from '../../../../stores/usePhoneHomeSettingsStore';
import { Group, Row, Select, option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';

// src/components/modal/settings/pages/PhoneHomePage.tsx
// 设置 → 主页（位于「播放页」与「资料库」之间）：管理主页展示行为（如「我的喜欢」卡片自动右划时间）。

const LIKED_CARD: SettingsGroupDef = { id: 'phoneHomeLiked', titleKey: 'options.settingsHeadingPhoneHomeLiked' };

const O = {
    likedAutoScrollSeconds: option(LIKED_CARD, 'likedAutoScrollSeconds', 'options.phoneHomeLikedAutoScroll'),
};

export const OPTIONS: SettingsOptionDef[] = Object.values(O);

const PhoneHomePage: React.FC = () => {
    const { t } = useTranslation();
    const seconds = usePhoneHomeSettingsStore(state => state.likedAutoScrollSeconds);
    const setSeconds = usePhoneHomeSettingsStore(state => state.setLikedAutoScrollSeconds);

    return (
        <Group def={LIKED_CARD} bare>
            <Row
                option={O.likedAutoScrollSeconds}
                hint={t('options.phoneHomeLikedAutoScrollDesc')}
            >
                <Select
                    value={String(seconds)}
                    options={PHONE_HOME_LIKED_AUTO_SCROLL_OPTIONS.map(value => ({
                        value: String(value),
                        label: value === 0
                            ? t('options.phoneHomeLikedAutoScrollOff')
                            : t('options.phoneHomeLikedAutoScrollSeconds', { n: value }),
                    }))}
                    onChange={raw => setSeconds(Number(raw) as PhoneHomeLikedAutoScrollSeconds)}
                />
            </Row>
        </Group>
    );
};

export default PhoneHomePage;
