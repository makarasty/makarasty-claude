#!/usr/bin/env node
declare global {
    interface Window {
        walkAddedDark?: boolean;
        walkMutations?: number;
        walkObserver?: MutationObserver;
        walkResources?: number;
        walkFocus?: Element | null;
        walkHref?: string;
        walkLastMutation?: number;
    }
}
export {};
