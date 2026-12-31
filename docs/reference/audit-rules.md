# Audit rules

Built-in rules for `addonova audit`. Rule IDs are stable.

## Security

| ID | Default | Notes |
| --- | --- | --- |
| `no-eval` | error | `eval()` / `window.eval()` |
| `no-new-function` | error | `Function()` constructor |
| `no-string-timer` | error | String callback in `setTimeout/setInterval` (safe fix) |
| `no-unsafe-innerhtml` | error | Dynamic `innerHTML` assignment (taint-aware) |
| `no-unsafe-outerhtml` | error | Dynamic `outerHTML` assignment (taint-aware) |
| `no-unsafe-insert-adjacent-html` | error | Dynamic `insertAdjacentHTML()` (taint-aware) |
| `no-document-write` | error | `document.write/writeln()` |
| `no-unsafe-script-injection` | error | Dynamic `src` on created script elements |
| `no-hardcoded-secrets` | error | Provider tokens / secret-like literals (skips tests) |
| `no-hardcoded-private-keys` | error | PEM private key blocks (skips tests) |
| `no-weak-crypto` | error | MD5/SHA-1/weak cipher APIs |
| `no-insecure-random` | warning | `Math.random()` for sensitive values |
| `no-sensitive-data-logging` | warning | Logging passwords/tokens/cookies |
| `no-unsafe-url-scheme` | error | `javascript:` / `data:text/html` URLs |
| `no-insecure-http` | warning | Plain `http://` (localhost and standard namespace URIs allowed) |
| `no-unsafe-postmessage` | warning | `postMessage(..., "*")` |

## Browser extension

| ID | Default | Notes |
| --- | --- | --- |
| `no-excessive-permissions` | warning | Dangerous manifest permissions |
| `no-broad-host-permissions` | warning | Broad host patterns |
| `no-all-urls` | warning | `<all_urls>` / `*://*/*` |
| `no-broad-content-script-matches` | warning | Broad content script matches |
| `no-unsafe-externally-connectable` | error | Wildcard externally_connectable |
| `no-unsafe-csp` | warning | unsafe-eval / remote script CSP |
| `no-unvalidated-message-sender` | warning | Message listener missing sender validation |
| `no-unvalidated-message-payload` | warning | Message listener missing payload checks |
| `no-privileged-message-handler` | error | Privileged action without sender validation |
| `no-unsafe-main-world-injection` | warning | `world: "MAIN"` injection |

## Reliability

| ID | Default | Notes |
| --- | --- | --- |
| `no-empty-catch` | warning | Empty catch block |
| `no-unhandled-promise` | warning | Obvious unhandled promise call (heuristic) |
| `no-unreachable-code` | warning | Code after return/throw/break/continue |
| `no-constant-condition` | warning | Constant if/loop/conditional test |
| `no-duplicate-declaration` | error | Duplicate same-scope declaration |
| `no-missing-listener-cleanup` | warning | addListener without remove (file heuristic) |
| `no-missing-timer-cleanup` | warning | timer without clear (file heuristic) |

## Quality

| ID | Default | Notes |
| --- | --- | --- |
| `no-unused-import` | warning | Heuristic unused import |
| `no-unused-variable` | warning | Heuristic unused variable |
| `no-debug-console` | off | `console.log/debug` (safe fix) |
| `no-deprecated-api` | info | Deprecated extension/DOM APIs |

## Performance

| ID | Default | Notes |
| --- | --- | --- |
| `no-sync-work-in-event-handler` | info | Heuristic, low confidence |
| `no-expensive-work-in-loop` | info | Heuristic, low confidence |

## Notes

- Detection is AST-based (TypeScript parser). No regex-only security scanner.
- Taint analysis is intra-procedural/local and conservative; it reports confidence/related locations where available.
- Rules may be disabled/overridden in `addonova.config.*` via `audit.rules` and `audit.overrides`.
- Suppressions: `// addonova-audit-disable-next-line <rule> -- reason`.
