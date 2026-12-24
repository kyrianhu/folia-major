import { useEffect } from 'react';
import i18n, { isSupportedManualLanguage, showLanguage } from '../../i18n/config';

// src/components/obs/useObsSourceLanguage.ts
// Puts an OBS browser source in Folia's UI language. OBS's browser has none of the app's saved
// settings, so it would otherwise follow its own system language for the text it draws (the card).

/** Switches to the given language when it is one Folia ships; anything else leaves OBS's own. */
export const useObsSourceLanguage = (language: string | null | undefined) => {
    useEffect(() => {
        if (!isSupportedManualLanguage(language) || language === i18n.resolvedLanguage) return;
        // Not applyAppLanguagePreference: the source must not save a preference.
        showLanguage(language).catch((error: unknown) => console.warn('[ObsSource] could not switch the language', error));
    }, [language]);
};
