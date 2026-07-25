# Verification Record

Execution environment used for this package:

- Node.js: v22.16.0
- npm: 10.9.2
- Automated test command: `npm run check`
- Result: 11 tests passed, 0 failed
- DOM contract: 128 unique IDs, 87 JavaScript element references, 0 missing
- Shell parse: `install.sh` and `start.sh` passed `bash -n`
- Archive validation: run after packaging with `unzip -t`

| Contract | Exercised behavior | Result |
|---|---|---|
| Static application shell | `GET /` and app marker | PASS |
| Session/bootstrap | Version, root, mutation token | PASS |
| Directory browse | Metadata, root, internal-state hiding | PASS |
| Lexical traversal rejection | Path outside configured roots | PASS |
| Symlink escape rejection | In-root link targeting outside root | PASS |
| File creation | Exclusive new file creation | PASS |
| Text preview | UTF-8 text/category/version | PASS |
| Atomic save | Write and updated version | PASS |
| Stale-write protection | Old version returns HTTP 409 | PASS |
| UTF-16 preservation | BOM decode, edit, and BOM re-encode | PASS |
| Fuzzy filename search | Subsequence match | PASS |
| Bounded content search | Text content match and snippet | PASS |
| Stream upload | Raw request-body upload | PASS |
| Range streaming | HTTP 206 and exact Content-Range | PASS |
| Copy transfer | Recursive-safe destination copy | PASS |
| Recoverable delete | Trash list and restore round trip | PASS |
| Mutation authorization | Missing process token rejected | PASS |

## Scope boundary

The automated suite verifies server contracts and static client wiring. It does not claim physical-device validation on a Samsung Galaxy Fold 6 or every Android browser build. The CSS includes explicit unfolded, narrow/cover-screen, and short-height layouts, but final tactile evaluation should occur on the target phone.
