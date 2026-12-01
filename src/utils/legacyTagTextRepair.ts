// src/utils/legacyTagTextRepair.ts
// Old Chinese rippers wrote GBK bytes into ID3v1 tags and into ID3v2 frames that declare
// ISO-8859-1 (encoding byte 0). music-metadata decodes those bytes as Latin-1, which shows up as
// "¸ÃËÀµÄÎÂÈá" instead of "该死的温柔". This recovers the original bytes and decodes them as GBK.
//
// Real Latin-1 text must survive untouched, so the gate is strict: every non-ASCII byte has to sit
// in a pair that lies entirely in the GB2312 range 0xA1–0xFE. "Björk" fails it (0xF6 is followed by
// ASCII "r", which GBK would otherwise accept as a trail byte), and so does "Café" (a lone 0xE9).
// The cost is that rare GBK-extension characters whose trail byte is below 0x80 stay unrepaired.

const GB2312_BYTE_MIN = 0xa1;
const GB2312_BYTE_MAX = 0xfe;
const CJK_TEXT_PATTERN = /[　-〿぀-ヿ㐀-鿿豈-﫿＀-￯]/u;

let gbkDecoder: TextDecoder | null | undefined;

const getGbkDecoder = (): TextDecoder | null => {
    if (gbkDecoder === undefined) {
        try {
            gbkDecoder = new TextDecoder('gbk', { fatal: true });
        } catch {
            gbkDecoder = null;
        }
    }
    return gbkDecoder;
};

const isGb2312Byte = (code: number): boolean => code >= GB2312_BYTE_MIN && code <= GB2312_BYTE_MAX;

/** Returns the GBK reading of a Latin-1-decoded tag string, or the input when it does not qualify. */
export const repairLatin1DecodedGbkText = (text: string): string => {
    let hasHighByte = false;
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code < 0x80) continue;
        if (code > 0xff) return text;
        if (!isGb2312Byte(code) || !isGb2312Byte(text.charCodeAt(index + 1))) return text;
        hasHighByte = true;
        index += 1;
    }
    if (!hasHighByte) return text;

    const decoder = getGbkDecoder();
    if (!decoder) return text;

    const bytes = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index += 1) {
        bytes[index] = text.charCodeAt(index);
    }

    try {
        const decoded = decoder.decode(bytes);
        return CJK_TEXT_PATTERN.test(decoded) ? decoded : text;
    } catch {
        return text;
    }
};

// Together with CJK_TEXT_PATTERN: scripts no Latin-1 text decodes to by accident.
const HANGUL_TEXT_PATTERN = /\p{Script=Hangul}/u;
/** One accented letter inside a word ("BeyoncÃ©"): the same bytes are also a GBK character, which would not sit there. */
const LONE_ACCENT_PATTERN = /(?:[A-Za-z][\u00c0-\u024f](?![^\x00-\x7f]))|(?:(?<![^\x00-\x7f])[\u00c0-\u024f][A-Za-z])/gu;

let utf8Decoder: TextDecoder | undefined;

/** The UTF-8 reading of a Latin-1-decoded string, or null when the bytes are not valid UTF-8. */
const decodeLatin1AsUtf8 = (text: string): string | null => {
    const bytes = new Uint8Array(text.length);
    let hasHighByte = false;
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code > 0xff) return null;
        if (code >= 0x80) hasHighByte = true;
        bytes[index] = code;
    }
    if (!hasHighByte) return null;

    utf8Decoder ??= new TextDecoder('utf-8', { fatal: true });
    try {
        return utf8Decoder.decode(bytes);
    } catch {
        return null;
    }
};

const onlyLoneAccents = (text: string): boolean => (
    (text.match(LONE_ACCENT_PATTERN) ?? []).length === (text.match(/[^\x00-\x7f]/gu) ?? []).length
);

/**
 * Undoes a Latin-1 decode of text that was really UTF-8 or GBK. Writers such as FFmpeg put plain UTF-8
 * into RIFF INFO chunks, whose spec says ISO-8859-1. UTF-8 goes first: real Latin-1 is practically never
 * valid UTF-8. Two-byte UTF-8 can also be GBK; there GBK wins unless it is a single accent inside a word.
 */
export const repairLatin1DecodedText = (text: string): string => {
    const utf8 = decodeLatin1AsUtf8(text);
    if (utf8 === null) return repairLatin1DecodedGbkText(text);
    if (CJK_TEXT_PATTERN.test(utf8) || HANGUL_TEXT_PATTERN.test(utf8) || onlyLoneAccents(utf8)) return utf8;
    const gbk = repairLatin1DecodedGbkText(text);
    return gbk === text ? utf8 : gbk;
};

/**
 * ID3 and RIFF INFO (music-metadata files it under 'exif') fall back to ISO-8859-1 and can carry this
 * mojibake. Vorbis comments, APE and MP4 atoms are defined as UTF-8/UTF-16.
 */
export const hasLatin1FallbackTags = (tagTypes: readonly string[] | undefined): boolean => (
    tagTypes?.some(tagType => tagType === 'ID3v1' || tagType.startsWith('ID3v2') || tagType === 'exif') ?? false
);
