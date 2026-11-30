/** True when a loaded module has the `chromium.launch` and `chromium.executablePath` walk calls. */
export function isPlaywright(m) {
    if (typeof m !== 'object' || m === null || !('chromium' in m))
        return false;
    const c = m.chromium;
    return typeof c === 'object' && c !== null && 'launch' in c && typeof c.launch === 'function' && 'executablePath' in c && typeof c.executablePath === 'function';
}
