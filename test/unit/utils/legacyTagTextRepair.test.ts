import { describe, expect, it } from 'vitest';
import { hasLatin1FallbackTags, repairLatin1DecodedGbkText, repairLatin1DecodedText } from '../../../src/utils/legacyTagTextRepair';

// What music-metadata hands back for GBK bytes inside an ISO-8859-1 ID3 frame.
const latin1 = (...bytes: number[]) => String.fromCharCode(...bytes);

describe('repairLatin1DecodedGbkText', () => {
    it('recovers GBK text that was decoded as Latin-1', () => {
        expect(repairLatin1DecodedGbkText(latin1(0xb8, 0xc3, 0xcb, 0xc0, 0xb5, 0xc4, 0xce, 0xc2, 0xc8, 0xe1))).toBe('该死的温柔');
        expect(repairLatin1DecodedGbkText(latin1(0xc2, 0xed, 0xcc, 0xec, 0xd3, 0xee))).toBe('马天宇');
    });

    it('keeps ASCII mixed into the GBK text', () => {
        // "过火 (Live)"
        expect(repairLatin1DecodedGbkText(`${latin1(0xb9, 0xfd, 0xbb, 0xf0)} (Live)`)).toBe('过火 (Live)');
    });

    it.each([
        'Björk',
        'Homogénic',
        'Café del Mar',
        'Sigur Rós',
        'Mötley Crüe',
        'Sold Out',
    ])('leaves real Latin-1 text %s untouched', (text) => {
        expect(repairLatin1DecodedGbkText(text)).toBe(text);
    });

    it('leaves text that is already Unicode untouched', () => {
        expect(repairLatin1DecodedGbkText('该死的温柔')).toBe('该死的温柔');
        expect(repairLatin1DecodedGbkText('扉をあけて')).toBe('扉をあけて');
    });
});

// What music-metadata hands back for UTF-8 bytes inside a RIFF INFO chunk without a CSET chunk.
const utf8AsLatin1 = (text: string) => String.fromCharCode(...new TextEncoder().encode(text));

describe('repairLatin1DecodedText', () => {
    it.each([
        '火星，战争使者 - Mars, the Bringer of War',
        '海王星，神秘主义者 - Neptune, the Mystic',
        '紅蓮華',
        '扉をあけて',
        '사랑',
        'Beyoncé',
        'Édith Piaf',
        'Sigur Rós',
        'Кино',
    ])('recovers UTF-8 text %s that was decoded as Latin-1', (text) => {
        expect(repairLatin1DecodedText(utf8AsLatin1(text))).toBe(text);
    });

    it('still recovers GBK, including bytes that also happen to be valid UTF-8', () => {
        expect(repairLatin1DecodedText(latin1(0xb8, 0xc3, 0xcb, 0xc0, 0xb5, 0xc4, 0xce, 0xc2, 0xc8, 0xe1))).toBe('该死的温柔');
        // "模" is C4 A3 in GBK, which is also UTF-8 for "ģ".
        expect(repairLatin1DecodedText(latin1(0xc4, 0xa3))).toBe('模');
    });

    it.each(['Björk', 'Homogénic', 'Café del Mar', 'Sigur Rós', 'Mötley Crüe', 'Señorita', 'Sold Out', '', '该死的温柔'])(
        'leaves correctly decoded text %s untouched',
        (text) => {
            expect(repairLatin1DecodedText(text)).toBe(text);
        },
    );
});

describe('hasLatin1FallbackTags', () => {
    it('matches ID3v1, every ID3v2 revision and RIFF INFO only', () => {
        expect(hasLatin1FallbackTags(['ID3v2.3', 'ID3v1'])).toBe(true);
        expect(hasLatin1FallbackTags(['ID3v1'])).toBe(true);
        expect(hasLatin1FallbackTags(['ID3v2.4'])).toBe(true);
        expect(hasLatin1FallbackTags(['exif'])).toBe(true);
        expect(hasLatin1FallbackTags(['vorbis'])).toBe(false);
        expect(hasLatin1FallbackTags(['iTunes'])).toBe(false);
        expect(hasLatin1FallbackTags(undefined)).toBe(false);
    });
});
