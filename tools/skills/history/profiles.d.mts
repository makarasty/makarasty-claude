export interface DesktopRecord {
    sessionId: string;
    cliSessionId?: string | undefined;
    title?: string | undefined;
    titleSource?: string | undefined;
    cwd?: string | undefined;
    model?: string | undefined;
    createdAt?: number | undefined;
    lastActivityAt?: number | undefined;
    isArchived?: boolean | undefined;
    isStarred?: boolean | undefined;
    worktreePath?: string | undefined;
    worktreeName?: string | undefined;
    lineageDetached?: boolean | undefined;
    spawnedFromSessionId?: string | undefined;
}
export interface Profile {
    name: string;
    dir: string;
}
export interface ProfileRecord {
    prof: Profile;
    rec: DesktopRecord;
}
export declare const profilesDir: () => string;
/** A profile's CLI the app bundled, newest version first; `claude` on PATH when there is none. INBOX_CLAUDE overrides it (tests). */
export declare function bundledCli(prof: Profile): string;
/** Every chat record of every profile (account folder) of the app; `sinceMs` skips records not touched since. */
export declare function profileRecords(sinceMs?: number): ProfileRecord[];
export interface DesktopChat {
    title: string | null;
    account: string;
    archived: boolean;
}
/** CLI session id -> the app's title, account (profile folder) and archived flag, for pages that name chats. */
export declare function desktopChats(sinceMs?: number): Map<string, DesktopChat>;
/**
 * The name of the account a chat runs under (its CLAUDE_CODE_ACCOUNT_UUID): the profile folder whose `claude-code-sessions`
 * holds that uuid. undefined when none does (unknown account, no profiles folder): callers leave the account out, never the uuid.
 */
export declare function accountName(uuid: string | undefined): string | undefined;
