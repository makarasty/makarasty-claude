export declare const STRINGS: Record<'en' | 'ru', Record<string, string>>;
/** 'ru' when the profile's `Language:` line names Russian ("Language: Russian, plain and short", "Язык: русский"), else 'en'. */
export declare function langOf(profileText: string | undefined): 'en' | 'ru';
/** The text for `key` in `lang`, `{name}` filled from `vars`; a language or key that is missing falls back to en, then to the key. */
export declare function t(lang: string | undefined, key: string, vars?: Record<string, string | number>): string;
