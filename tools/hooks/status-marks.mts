// The five marks the separate title-status plugin puts before a chat's sidebar title, for the scripts here that read titles
// without loading a hooks module (inbox, compact-old, report): the inbox knew only 🟡 and 🔵 until 2026-12-14 and kept
// 🟣 🟠 🔴 in the names it matched.
export const STATUS_MARKS = /^(?:(?:🟡|🔵|🟣|🟠|🔴)\s*)+/u
