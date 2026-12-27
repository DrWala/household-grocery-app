// The admin tool runs only on the owner's computer, so development tools (the test clock) are on.
;(globalThis as { __DEV_TOOLS__?: boolean }).__DEV_TOOLS__ = true
