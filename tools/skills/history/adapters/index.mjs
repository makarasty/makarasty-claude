import { claudeAdapter } from './claude.mjs';
import { codexAdapter } from './codex.mjs';
export const allAdapters = () => [claudeAdapter(), codexAdapter()];
