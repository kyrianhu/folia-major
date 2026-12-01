import { toSimplifiedChinese } from './chineseText';

// src/utils/sameSong.ts
// 两个平台上的两条是不是同一首歌（纯函数）。一首歌可以有几种写法（外区的、国区的、译名），任何一种对上就算写法对上；
// 版本（现场、伴奏、重混……）必须一样，时长要相近。拿不准就不算：多一行不碍事，把伴奏并进原唱就找不到原唱了。

/** 一种写法。 */
export type SongNaming = { title: string; artists: readonly string[]; album?: string };

/** 认一首歌要看的。 */
export type SongFacts = { namings: readonly SongNaming[]; durationMs: number; isrc?: string };

/** 算好的比对键：同一首歌要和很多首比，只算一次。 */
export type SongKeys = {
    /** 去掉版本和说明以后的歌名。 */
    titles: ReadonlySet<string>;
    /** 版本记号，排好序连起来；原版是空串。 */
    version: string;
    /** 括号里看不懂的字：两边都有且不同，就是两首。 */
    notes: ReadonlySet<string>;
    artists: readonly string[];
    albums: ReadonlySet<string>;
    /** 歌手名里有没有汉字：一边全是假名 / 拉丁字母、另一边是汉字，可能是同一个人的两种叫法。 */
    hanArtist: boolean;
    durationMs: number;
    isrc: string;
};

/** 两边都知道时长时，差不超过这么多才可能是同一首。 */
const SAME_DURATION_MS = 3000;
/** 歌手名对不上（两种文字）、靠专辑认的时候，时长要更近。 */
const CLOSE_DURATION_MS = 1500;
/** 国际标准录音代码相同时，各家的头尾静音可以差这么多。 */
const ISRC_DURATION_MS = 8000;

const VERSION_MARKS: readonly (readonly [string, RegExp])[] = [
    ['inst', /伴奏|纯音乐|無人聲|无人声|instrumental|\binst\b|off\s*vocal|karaoke|カラオケ|インスト/i],
    ['live', /\blive\b|现场|現場|演唱会|演唱會|音乐会|ライブ|concert/i],
    ['remix', /\bremix\b|\bmix\b|混音|リミックス|\bdj\b|\bbootleg\b|\bedit\b/i],
    ['acoustic', /acoustic|unplugged|不插电|不插電|アコースティック/i],
    ['demo', /\bdemo\b|小样|デモ/i],
    ['cover', /\bcover\b|翻唱|翻自|原唱|カバー/i],
    ['tempo', /sped\s*up|slowed|nightcore|加速|减速|變速|变速|\d(?:\.\d+)?\s*[x倍]/i],
    ['remaster', /remaster/i],
    ['acappella', /a\s*cappella|acapella|清唱/i],
    ['guitar', /guitar|吉他/i],
    ['piano', /piano|钢琴|鋼琴|ピアノ/i],
    ['strings', /orchestra|strings|弦乐|弦樂|管弦|交响/i],
    ['cn', /国语|國語|普通话|中文版|mandarin|chinese\s*ver/i],
    ['yue', /粤语|粵語|cantonese/i],
    ['jp', /日文|日语|日語|japanese/i],
    ['en', /英文|英语|英語|english/i],
    ['kr', /韩文|韓文|韩语|korean/i],
    ['short', /\bshort\b|tv\s*(?:size|ver)|片段|剪辑|铃声|\bintro\b|\boutro\b|\binterlude\b|reprise/i],
    ['new', /新版|new\s*ver|\d{4}\s*(?:版|ver)|alternate|\balt\b|taylor'?s\s*version|重录|重唱|重新演绎/i],
];
/** 只是说明、不改变录音的括号：影视曲、合作者。 */
const PLAIN_NOTE = /电影|電影|电视剧|電視劇|网剧|網劇|动画|動畫|游戏|遊戲|综艺|主题曲|主題曲|片尾曲|片头曲|插曲|推广曲|宣传曲|原声|原聲|\bost\b|soundtrack|original\s+(?:song|version)|^(?:feat|ft|with|prod|by|from)\b|テーマ|主題歌/i;
const BRACKETED = /[（([【「『<〈]([^）)\]】」』>〉]*)[）)\]】」』>〉]/g;
const TRAILING_FEAT = /\s(?:feat|ft|featuring)\.?\s.+$/i;
/** 「歌名 - Live at ...」这种写在横杠后面的说明。 */
const DASHED_NOTE = /\s[-–—]\s+(.+)$/;
/** 没有括号、直接跟在歌名后面的版本记号。 */
const BARE_SUFFIX = /\s(伴奏|伴奏版|现场版?|live版?|remix|dj版|demo|instrumental)$/i;

/** 比对用的写法：全半角、大小写、繁简统一，去掉空白与标点。 */
export const normalizeSongText = (text: string): string => (
    toSimplifiedChinese(text.normalize('NFKC')).toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '')
);

type TitleParts = { base: string; marks: string[]; notes: string[] };

const splitTitle = (title: string): TitleParts => {
    const text = title.normalize('NFKC');
    const marks = new Set<string>();
    const notes: string[] = [];
    const readNote = (note: string) => {
        const found = VERSION_MARKS.filter(([, pattern]) => pattern.test(note)).map(([mark]) => mark);
        if (found.length > 0) found.forEach(mark => marks.add(mark));
        else if (!PLAIN_NOTE.test(note.trim())) {
            const kept = normalizeSongText(note);
            if (kept) notes.push(kept);
        }
    };
    let base = text;
    // 影视曲的书名号里可能带着括号，先把书名号里的摘掉再认括号。
    base = base.replace(/《[^》]*》/g, match => ` ${match.slice(1, -1).replace(/[（(）)[\]【】]/g, ' ')} `);
    const stripped = base.replace(BRACKETED, (_match, note: string) => {
        readNote(note);
        return ' ';
    });
    // 整个歌名都在括号里（「(Untitled)」）时不剥。
    base = normalizeSongText(stripped) ? stripped : base;
    const dashed = DASHED_NOTE.exec(base);
    if (dashed && (VERSION_MARKS.some(([, pattern]) => pattern.test(dashed[1])) || PLAIN_NOTE.test(dashed[1].trim()))) {
        readNote(dashed[1]);
        base = base.slice(0, dashed.index);
    }
    base = base.replace(TRAILING_FEAT, '').trim();
    const bare = BARE_SUFFIX.exec(base);
    if (bare) {
        readNote(bare[1]);
        base = base.slice(0, bare.index);
    }
    return { base: normalizeSongText(base) || normalizeSongText(text), marks: [...marks], notes };
};

const ARTIST_SEPARATOR = /\s*(?:\/|、|,|，|;|；|&|×|\bfeat\.?\s|\bft\.?\s|\bwith\s)\s*/i;

const splitArtists = (names: readonly string[]): string[] => (
    names.flatMap(name => {
        // 「BLACKPINK (블랙핑크)」「タニア・チュア(蔡健雅)」：括号里外是同一个人的两种写法。
        const inner = [...name.normalize('NFKC').matchAll(BRACKETED)].map(match => match[1]);
        const outer = name.normalize('NFKC').replace(BRACKETED, ' ');
        return [outer, ...inner].flatMap(part => part.split(ARTIST_SEPARATOR));
    }).map(normalizeSongText).filter(Boolean)
);

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

export const songKeysOf = (facts: SongFacts): SongKeys => {
    const titles = new Set<string>();
    const marks = new Set<string>();
    const notes = new Set<string>();
    const artists = new Set<string>();
    const albums = new Set<string>();
    facts.namings.forEach(naming => {
        const parts = splitTitle(naming.title);
        if (parts.base) titles.add(parts.base);
        parts.marks.forEach(mark => marks.add(mark));
        parts.notes.forEach(note => notes.add(note));
        splitArtists(naming.artists).forEach(artist => artists.add(artist));
        const album = naming.album ? splitTitle(naming.album.replace(/\s-\s(?:single|ep)$/i, '')).base : '';
        if (album) albums.add(album);
    });
    const names = facts.namings.flatMap(naming => naming.artists).join('');
    return {
        titles,
        version: [...marks].sort().join('+'),
        notes,
        artists: [...artists],
        albums,
        hanArtist: HAN.test(names) && !KANA.test(names),
        durationMs: facts.durationMs > 0 ? facts.durationMs : 0,
        isrc: (facts.isrc ?? '').toUpperCase(),
    };
};

const overlaps = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean => {
    for (const value of left) if (right.has(value)) return true;
    return false;
};

/** 同一个人：写法一样，或者一边是另一边的一部分（「小宇」和「小宇 宋念宇」）。太短的不按部分算。 */
const isSameArtist = (left: string, right: string): boolean => {
    if (left === right) return true;
    const [short, long] = left.length <= right.length ? [left, right] : [right, left];
    return (HAN.test(short) ? short.length >= 2 : short.length >= 5) && long.includes(short);
};

export const isSameSong = (left: SongKeys, right: SongKeys): boolean => {
    const bothTimed = left.durationMs > 0 && right.durationMs > 0;
    const apart = bothTimed ? Math.abs(left.durationMs - right.durationMs) : 0;
    if (left.version !== right.version) return false;
    if (left.isrc && left.isrc === right.isrc) return apart <= ISRC_DURATION_MS;
    if (!overlaps(left.titles, right.titles) || apart > SAME_DURATION_MS) return false;
    if (left.notes.size > 0 && right.notes.size > 0 && !overlaps(left.notes, right.notes)) return false;
    if (left.artists.some(artist => right.artists.some(other => isSameArtist(artist, other)))) return true;
    // 外区把歌手名写成假名或拉丁字母：歌名、专辑、时长都对得上才认。
    return left.hanArtist !== right.hanArtist
        && bothTimed && apart <= CLOSE_DURATION_MS
        && overlaps(left.albums, right.albums);
};

/** 拿去搜的歌名：去掉说明，留着版本（「(Live)」）。 */
export const searchTitleOf = (title: string): string => {
    const text = title.normalize('NFKC');
    const kept = text.replace(/《[^》]*》/g, ' ').replace(BRACKETED, (match, note: string) => (
        VERSION_MARKS.some(([, pattern]) => pattern.test(note)) ? match : ' '
    )).replace(TRAILING_FEAT, '').replace(/\s+/g, ' ').trim();
    return kept || text.trim();
};
