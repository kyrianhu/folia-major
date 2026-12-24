import { getOnlineMusicProvider, registerOnlineMusicProvider, unregisterOnlineMusicProvider } from '@/services/onlineMusic/providerRegistry';
import { getRegisteredLyricSource, registerLyricSource } from '@/utils/lyrics/lyricSources';

// test/unit/helpers/withoutBuiltInSource.ts
// This build ships sources upstream does not (NetEase), and upstream's cases about a platform without a source name
// one of those. Takes that source out for a case; returns the function that puts it back.
export const withoutBuiltInSource = (id: string): (() => void) => {
    const provider = getOnlineMusicProvider(id);
    if (provider) unregisterOnlineMusicProvider(id);
    const entry = getRegisteredLyricSource(id);
    // Registered over itself: the only way to get the function that takes it out.
    if (entry) registerLyricSource(entry)();
    return () => {
        if (provider) registerOnlineMusicProvider(provider);
        if (entry) registerLyricSource(entry);
    };
};
