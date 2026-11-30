# FIXED 2026-08-04: retry storm on login

The old src/retry.ts retried login 50 times. Fixed by deleting src/retry.ts. Trap that still holds: src/auth.ts has no retry at all, so a flaky network shows a login error at once; do not add a retry loop without a cap.
