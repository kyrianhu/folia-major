import { useCallback, useEffect, useState } from 'react';
import { USER_GUIDE_AUTO_OPEN_VERSION } from '../components/modal/userGuideContent';
import { skipsStartupExperience } from '../dev/devLaunchFlags';
import { hasOnboardingLibrarySuiteChoice } from '../library/app/librarySuiteChoice';
import { requestPlaybackEntryViewPrompt, usePlaybackEntryViewStore } from '../stores/usePlaybackEntryViewStore';
import { loadSourcesOnboarding, useSourcesOnboardingStore } from '../components/modal/playback-entry-view/sourcesOnboarding';
import { loadLocalFolderAccessCheck, openLocalFolderAccessPrompt, useLocalFolderAccessStore } from '../components/local-folder-access/localFolderAccessCheck';

// src/hooks/useStartupExperienceGate.ts

const LAST_SEEN_RELEASE_NOTES_VERSION_STORAGE_KEY = 'folia_last_seen_guide_version';

export type StartupExperienceStep = 'release-notes' | 'playback-entry-view' | 'local-folder-access' | null;

type StartupExperienceState = {
    isCurrentRelease: boolean;
    hasSeenReleaseNotes: boolean;
    isReleaseNotesOpen: boolean;
    hasChosenPlaybackEntryView: boolean;
    /**
     * The library-interface page is still owed (both suites exist and it has never been shown). Unlike everything
     * else here it is not gated by the release: everyone is asked once (2026-10-10), whatever version they are on.
     */
    needsLibrarySuitePrompt: boolean;
    /**
     * The sources page is still owed (Folium 2.0 plan §5.3): the main process gave this fresh profile 'pending' and
     * it has not been answered. Like the library-interface page it is not gated by the release.
     */
    needsSourcesPrompt: boolean;
    isPlaybackEntryViewPromptOpen: boolean;
    /**
     * Imported folders can no longer be reached and the one-time page asking for them again is still owed
     * (localFolderAccessCheck.ts). Not gated by the release: it is the last step whenever it is owed.
     */
    needsLocalFolderAccessPrompt: boolean;
    isLocalFolderAccessPromptOpen: boolean;
};

/** Chooses the next blocking surface while ensuring that two startup dialogs never overlap. */
export const resolveStartupExperienceStep = ({
    isCurrentRelease,
    hasSeenReleaseNotes,
    isReleaseNotesOpen,
    hasChosenPlaybackEntryView,
    needsLibrarySuitePrompt,
    needsSourcesPrompt,
    isPlaybackEntryViewPromptOpen,
    needsLocalFolderAccessPrompt,
    isLocalFolderAccessPromptOpen,
}: StartupExperienceState): StartupExperienceStep => {
    if (isReleaseNotesOpen || isPlaybackEntryViewPromptOpen || isLocalFolderAccessPromptOpen) {
        return null;
    }
    // The release sequence (notes, then the playback choice) only runs on the release that auto-opens it. Release
    // notes are per version; the playback choice is once per install.
    const releaseDue = isCurrentRelease;
    if (releaseDue && !hasSeenReleaseNotes) {
        return 'release-notes';
    }
    // The library-interface page is owed once to every install, the sources page once to a fresh profile, both
    // outside the release gate.
    if ((releaseDue && !hasChosenPlaybackEntryView) || needsLibrarySuitePrompt || needsSourcesPrompt) {
        return 'playback-entry-view';
    }
    return needsLocalFolderAccessPrompt ? 'local-folder-access' : null;
};

const readLastSeenReleaseNotesVersion = (): string | null => (
    typeof window === 'undefined'
        ? null
        : localStorage.getItem(LAST_SEEN_RELEASE_NOTES_VERSION_STORAGE_KEY)
);

/**
 * Runs the first-launch sequence: release notes, the choice prompt (the sources a fresh profile uses, library
 * interface, then playback destination), and last the one-time page asking again for
 * imported folders that can no longer be reached. The prompt is gated by the playback
 * choice alone, so installs that answered the older single-page prompt are not asked again.
 */
export const useStartupExperienceGate = () => {
    const hasChosenPlaybackEntryView = usePlaybackEntryViewStore(state => state.hasChosenPlaybackEntryView);
    const hasSeenLibrarySuitePrompt = usePlaybackEntryViewStore(state => state.hasSeenLibrarySuitePrompt);
    const needsLibrarySuitePrompt = hasOnboardingLibrarySuiteChoice() && !hasSeenLibrarySuitePrompt;
    const isPlaybackEntryViewPromptOpen = usePlaybackEntryViewStore(state => state.isPlaybackEntryViewPromptOpen);
    const sourcesOnboardingStatus = useSourcesOnboardingStore(state => state.status);
    const needsSourcesPrompt = sourcesOnboardingStatus === 'owed';
    const needsLocalFolderAccessPrompt = useLocalFolderAccessStore(state => state.status === 'owed');
    const isLocalFolderAccessPromptOpen = useLocalFolderAccessStore(state => state.isOpen);
    const [lastSeenReleaseNotesVersion, setLastSeenReleaseNotesVersion] = useState(readLastSeenReleaseNotesVersion);
    const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);
    const appVersion = typeof __APP_VERSION__ === 'undefined' ? null : __APP_VERSION__;

    // Dev shortcut (devLaunchFlags.ts): nothing opens and nothing is marked seen, so turning it off brings the sequence back.
    const nextStep = skipsStartupExperience ? null : resolveStartupExperienceStep({
        isCurrentRelease: Boolean(appVersion && USER_GUIDE_AUTO_OPEN_VERSION === appVersion),
        hasSeenReleaseNotes: Boolean(appVersion && lastSeenReleaseNotesVersion === appVersion),
        isReleaseNotesOpen,
        hasChosenPlaybackEntryView,
        needsLibrarySuitePrompt,
        needsSourcesPrompt,
        isPlaybackEntryViewPromptOpen,
        needsLocalFolderAccessPrompt,
        isLocalFolderAccessPromptOpen,
    });

    // Whether a fresh profile owes the sources page, asked of the main process once (the web build: never). Not
    // asked under the dev shortcut: nothing opens and nothing is recorded, so a fresh profile runs no source until
    // one is switched in "Settings → Sources" (which counts as the answer).
    useEffect(() => {
        if (!skipsStartupExperience) {
            void loadSourcesOnboarding();
            void loadLocalFolderAccessCheck();
        }
    }, []);

    useEffect(() => {
        if (nextStep === 'release-notes') {
            setIsReleaseNotesOpen(true);
        } else if (nextStep === 'playback-entry-view') {
            // The prompt's pages are fixed when it opens: it waits for the main process's word on the sources page.
            if (sourcesOnboardingStatus === 'unknown') return;
            requestPlaybackEntryViewPrompt({
                withSources: sourcesOnboardingStatus === 'owed',
                withLibrarySuite: hasOnboardingLibrarySuiteChoice(),
            });
        } else if (nextStep === 'local-folder-access') {
            openLocalFolderAccessPrompt();
        }
    }, [nextStep, sourcesOnboardingStatus]);

    const closeReleaseNotes = useCallback(() => {
        if (appVersion) {
            localStorage.setItem(LAST_SEEN_RELEASE_NOTES_VERSION_STORAGE_KEY, appVersion);
            setLastSeenReleaseNotesVersion(appVersion);
        }
        setIsReleaseNotesOpen(false);
    }, [appVersion]);

    return { isReleaseNotesOpen, closeReleaseNotes };
};
