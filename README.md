# Aura Notes — Modern Desktop Application

A high-performance, privacy-first desktop notes and knowledge application built with **React 19**, **Vite 6**, and **TypeScript**, supporting dual desktop runtimes: **Electron 34** (with `sql.js` WebAssembly SQLite) and **Tauri v2** (with Rust + bundled native `rusqlite`).

Aura Notes features multi-tenant SQLite workspaces, optional Google OAuth 2.0 PKCE authentication, Screen Share Privacy protection, interactive Mermaid diagrams, locked notes, voice recording & speech-to-text dictation, backup/restore workflows, a Command Palette, and an intelligent in-memory search engine with responsive dark and light themes.

![Aura Notes — Desktop App Overview](screenshots/1.png)

---

## ✨ Key Features

- **Dual Desktop Runtimes (Electron 34 & Tauri v2)**: Run or package the same React frontend via Electron or the lightweight Rust-based Tauri v2 backend (`src-tauri/`), connected transparently through `src/utils/tauriBridge.ts`.
- **Multi-Tenant SQLite Workspaces**: Partitioned ACID SQLite schema (`users`, `tenants`, `tenant_members`, `notes`, `tags`, `note_tags`, `audit_log`) with workspace creation, switching, audit logs, and legacy database analysis/migration.
- **Google OAuth 2.0 (PKCE)**: Ephemeral loopback callback authentication in Electron (`electron/auth/googleAuth.ts`) using RFC 7636 SHA-256 PKCE and `safeStorage`-backed session persistence (`auth.vault`).
- **Screen Share Privacy Shield**: Uses OS window content protection (`setContentProtection`) to hide Aura Notes from screen shares and recorders. Supports **Always On** and **Smart Detection** modes covering Zoom, Microsoft Teams, Zoho Meeting, Cisco Webex, Slack, Discord, Skype, AnyDesk, TeamViewer, OBS Studio, Snipping Tool, WebRTC browsers (optional), and custom process rules.
- **Frameless Window Controls**: Custom draggable TitleBar with live version badge, active workspace indicator, Always-on-Top pin toggle, Screen Protection shield toggle, Light/Dark theme switch, and window opacity presets/slider (30%–100%, Electron).
- **Rich Markdown Editor & Productivity**:
  - Live Markdown preview with syntax-highlighted code blocks and one-click copy.
  - **Command Palette (`Ctrl+P`)** to jump between notes, switch workspaces, and run actions.
  - **Slash Commands (`/`)** inside the editor for headings (`H1`–`H3`), TypeScript code blocks, task lists, bullet lists, tables, blockquotes, and Mermaid diagrams.
  - **Find & Replace (`Ctrl+F` / `Ctrl+H`)** with match case and whole-word options.
  - **Per-Note Undo/Redo History** (`useNoteHistory`, up to 100 snapshots with 500ms edit coalescing) preserved across note switches.
  - **Private / Locked Notes** protected by salted SHA-256 passphrase/PIN verification (`src/utils/noteLock.ts`).
- **Interactive Mermaid Previewer**: Detects and renders flowcharts, sequence, class, state, ER, mindmap, Gantt, pie, git graph, user journey, quadrant, timeline, C4, and architecture block diagrams with zoom, copy, view modes, and export controls.
- **Schema Visualizer & Backup/Restore**:
  - Visual ER schema diagram, workspace/tenant manager, legacy DB analyzer & migration tool, and audit log viewer inside Settings (`src/components/SchemaVisualizer.tsx`).
  - Export/import JSON backups with `append`, `merge`, and `replace` strategies and a recent backup history list (`src/components/BackupRestoreView.tsx`).
- **Voice Memos, Dictation & Meeting Pipeline**:
  - Record microphone audio with live timer and 24-bar equalizer waveform (`VoiceRecorder.tsx`).
  - Embedded playback with waveform scrubber, speed toggles (`1.0x`, `1.25x`, `1.5x`, `2.0x`), transcript actions, and export (`VoicePlayer.tsx`).
  - Live speech-to-text dictation via the Web Speech API and a meeting pipeline summary modal (`MeetingPipelineModal.tsx`).
- **Smart In-Memory Search Engine**: Multi-facet query lexer (`"exact phrase"`, `tag:`, `#tag`, `category:`, `cat:`, `is:pinned`), weighted relevance scoring, contextual snippet extraction, and live match highlighting.

---

## ⚡ Quick Start

### 1. Prerequisites
- **Node.js**: v18+ (tested on Node v22 and v24)
- **OS**: Windows 10/11 (primary packaging target), or macOS / Linux
- **Rust & Tauri Prerequisites** *(only required for `dev:tauri` / `build:tauri`)*: Rust toolchain (edition 2021) and WebView2 on Windows

### 2. Install Dependencies
```bash
npm install
```

### 3. Development Mode

**Electron (Vite HMR + Electron shell):**
```bash
npm run dev
```

**Tauri v2 (Vite HMR + Rust backend):**
```bash
npm run dev:tauri
```

**Frontend only (Vite dev server):**
```bash
npm run dev:vite
```

### 4. Production Builds

**Electron (TypeScript + Vite + esbuild):**
```bash
npm run build
```

**Run built Electron bundle locally:**
```bash
npm run dev:electron
```

**Tauri v2 (Vite + Rust NSIS bundle):**
```bash
npm run build:tauri
```

### 5. Run Test Suite
Runs the Vitest unit and integration suite (17 test files covering audio, dictation, meeting pipeline, Mermaid, screen protection, Google PKCE auth, multi-tenant migration, backup/restore, schema visualizer, locked notes, command palette & slash commands, find & replace, undo/redo, shortcuts, settings, and theme switching):
```bash
npm run test
```

---

## 🖥️ Electron vs. Tauri v2 Runtime

Both shells share the same React UI and expose compatible `window.electronAPI` and `window.api` interfaces. In Tauri, `src/utils/tauriBridge.ts` adapts those calls to Tauri commands defined in `src-tauri/src/lib.rs`.

| Capability | Electron (`electron/`) | Tauri v2 (`src-tauri/`) |
|---|---|---|
| **Database Engine** | `sql.js` (SQLite WASM) | `rusqlite` `0.32` (bundled native SQLite) |
| **Multi-Tenant Workspaces & Audit Logs** | Supported | Supported |
| **Backup / Import / List Backups** | Supported | Supported |
| **Content Protection & Running Processes** | Supported | Supported |
| **Always-on-Top** | Supported | Supported |
| **Window Opacity** | Supported (30%–100%) | No-op stub in bridge |
| **Google OAuth 2.0 PKCE Login** | Supported (`GOOGLE_CLIENT_ID` env var or default) | Local workspace / logout / getUser only |
| **Legacy DB Migration** | Supported | Analysis supported; migration call is a no-op stub |
| **Native `Ctrl+N` IPC Shortcut** | Main-process `before-input-event` + DOM listener | DOM listener |
| **Packaging Config** | `electron-builder.json` (`2.0.0` via `package.json`) | `src-tauri/tauri.conf.json` (`1.2.3`) |

> **Note:** `scripts/bump-version.js` updates `package.json` and `package-lock.json` (`2.0.0`). If cutting a Tauri release, update the version in `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` as well.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+N` / `Cmd+N` | Create a new note |
| `Ctrl+P` / `Cmd+P` | Open Command Palette (notes, workspaces, actions) |
| `Ctrl+K` / `Cmd+K` or `/` *(outside inputs)* | Focus smart search bar |
| `Ctrl+F` / `Cmd+F` | Open Find bar in editor |
| `Ctrl+H` / `Cmd+H` | Open Find & Replace bar in editor |
| `Ctrl+Z` / `Cmd+Z` | Undo edit (per-note history) |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo edit (per-note history) |
| `Ctrl+,` / `Cmd+,` | Toggle Settings modal |
| `Esc` | Close active Find bar / modal |
| `/` *(in note editor)* | Open inline Slash Commands menu |

---

## 📦 Windows Release Packaging & Version Maintenance

The repository includes an automated Windows Electron release pipeline with SemVer version bumping, SHA-256 checksums, and NSIS installer generation. Bundle size is optimized by keeping `mermaid` in `devDependencies` (bundled into Vite output) and restricting `electronLanguages` to `["en-US"]` in `electron-builder.json`.

### Release Commands

```bash
# Full release with automated patch version bump:
npm run release

# Release with minor or major bump:
npm run release -- --bump minor
npm run release -- --bump major

# Release with an explicit version:
npm run release -- --version 2.1.0

# Rebuild release keeping the existing version:
npm run release -- --no-bump

# Quick release (skips test suite):
npm run release:quick

# Standalone portable .exe (no installer):
npm run release:portable

# Quick unpacked directory build:
npm run release:dir
```

### Native Windows Scripts
```powershell
# Command Prompt:
.\release.bat
.\release.bat --bump minor

# PowerShell:
.\release.ps1
.\release.ps1 -Bump minor
.\release.ps1 -Version 2.1.0
.\release.ps1 -SkipTests
.\release.ps1 -NoBump
```

### Output Distributables (`release/`)
- **NSIS Setup Installer**: `release/Aura Notes-Setup-<version>.exe`
- **Portable Binary**: `release/Aura Notes-Portable-<version>.exe` *(via `release:portable`)*
- **Standalone Unpacked Binary**: `release/win-unpacked/Aura Notes.exe`
- **Integrity Checksums**: `release/checksums.txt` (SHA-256 hashes)
- **Release Audit Log**: `release/release-history.json`

### Standalone Version Bumping
```bash
npm run version:patch    # e.g. 2.0.0 -> 2.0.1
npm run version:minor    # e.g. 2.0.0 -> 2.1.0
npm run version:major    # e.g. 2.0.0 -> 3.0.0
```

---

## 🏗️ Architecture Overview

```text
├── electron/
│   ├── auth/
│   │   └── googleAuth.ts            # Google OAuth 2.0 PKCE loopback flow & safeStorage vault
│   ├── database/
│   │   ├── schema.ts                # Multi-tenant SQLite DDL (users, tenants, notes, tags, audit_log)
│   │   ├── analyzer.ts              # Legacy database schema analysis & reporting
│   │   ├── migrator.ts              # Legacy-to-multi-tenant migration engine
│   │   └── backupManager.ts         # JSON backup creation, listing & import strategies
│   ├── database.ts                  # SQLite 3 (sql.js WASM) facade & tenant-scoped CRUD
│   ├── main.ts                      # Window lifecycle, IPC handlers, content protection, shortcuts
│   └── preload.ts                   # contextBridge exposing window.electronAPI and window.api
├── src-tauri/
│   ├── src/
│   │   ├── main.rs                  # Tauri v2 entry point
│   │   └── lib.rs                   # Rust commands (rusqlite storage, tenants, backups, dialogs, protection)
│   ├── capabilities/default.json    # Tauri v2 capability permissions
│   ├── Cargo.toml                   # Rust crate manifest
│   └── tauri.conf.json              # Tauri v2 window & NSIS bundle config
├── src/
│   ├── components/
│   │   ├── TitleBar.tsx             # Custom frameless title bar, version/workspace badges, pin, shield, theme
│   │   ├── Sidebar.tsx              # Categories, tag filters, quick views, DB sync status
│   │   ├── SearchBar.tsx            # Multi-facet search input with Ctrl+K / '/' shortcut & latency badge
│   │   ├── NoteList.tsx             # Filtered note cards with highlighted snippets, pin & lock states
│   │   ├── NoteEditor.tsx           # Markdown editor, slash commands, find/replace, undo/redo, lock gate, dictation
│   │   ├── MarkdownRenderer.tsx     # Markdown renderer with syntax highlighting & Mermaid integration
│   │   ├── MermaidPreviewer.tsx     # Interactive Mermaid diagram renderer & viewer controls
│   │   ├── CommandPalette.tsx       # Ctrl+P launcher for notes, workspaces, and actions
│   │   ├── SettingsModal.tsx        # General, Screen Protection Privacy, Schema Visualizer & Backup tabs
│   │   ├── SchemaVisualizer.tsx     # ER schema diagram, auth/workspace manager, migration & audit log UI
│   │   ├── BackupRestoreView.tsx    # Backup creation, history & append/merge/replace importer
│   │   ├── MeetingPipelineModal.tsx # Audio pipeline & meeting note summary modal
│   │   ├── VoiceRecorder.tsx        # Voice recorder with live timer & waveform visualizer
│   │   └── VoicePlayer.tsx          # Web Audio player with waveform scrub & speed controls
│   ├── hooks/
│   │   ├── useNoteHistory.ts        # Per-note undo/redo stack with edit coalescing
│   │   └── useVoiceRecorder.ts      # Microphone capture, AnalyserNode & SpeechRecognition hook
│   ├── types/
│   │   ├── electron.d.ts            # TypeScript contracts for window.electronAPI & window.api
│   │   ├── note.ts                  # Note, VoiceRecording & SearchFilter interfaces
│   │   └── screenProtection.ts      # Screen protection settings & default meeting app definitions
│   ├── utils/
│   │   ├── tauriBridge.ts           # Tauri v2 adapter implementing window.electronAPI & window.api
│   │   ├── searchEngine.ts          # Token lexer, weighted scoring & contextual snippet extraction
│   │   ├── noteLock.ts              # Salted SHA-256 passphrase hashing & verification for locked notes
│   │   ├── mermaidTemplates.ts      # Built-in Mermaid diagram templates
│   │   ├── syntaxHighlighter.ts     # Code block syntax highlighter
│   │   ├── meetingPipeline.ts       # Meeting transcription/summary helpers
│   │   └── audioUtils.ts            # Audio chunking, format conversion & duration helpers
│   ├── __tests__/                   # 17 Vitest unit & integration test suites
│   ├── App.tsx                      # Root state, shortcuts, screen protection polling & runtime sync
│   ├── index.css                    # Glassmorphic dark & light theme tokens
│   └── main.tsx                     # React entry point (initializes Tauri bridge when present)
├── scripts/
│   ├── release.js                   # Automated Windows Electron release pipeline
│   ├── bump-version.js              # SemVer version bumping utility
│   └── create-icon.ps1              # PowerShell .NET icon converter (.ico / .png)
├── electron-builder.json            # Electron Builder config for Windows NSIS & Portable
├── release.bat / release.ps1        # Native Windows release launchers
├── package.json                     # Manifest, dependencies & npm scripts
└── vite.config.ts                   # Vite bundler config with __APP_VERSION__ injection
```

---

## 💾 Local SQLite 3 Multi-Tenant Storage

Aura Notes persists all data locally in an ACID-compliant SQLite 3 database (`aura_notes.sqlite` in the OS app data directory):

- **Core Tables** (`electron/database/schema.ts`):
  - `users`: Authenticated identity profiles (`id`, `email`, `display_name`, `avatar_url`).
  - `tenants`: Isolated workspace partitions (`personal`, `organization`, `team`).
  - `tenant_members`: Role-based memberships (`owner`, `admin`, `member`, `read-only`).
  - `notes`: Tenant-scoped notes with content, category, tags, pin state, voice recordings, and version counter.
  - `tags` & `note_tags`: Normalized per-tenant tags and associative links.
  - `audit_log`: Per-tenant record of administrative and data modification actions.
- **Sync & Performance**: UI edits are debounced before IPC persistence and flushed on window unload, with Electron minimizing Chromium cache overhead and capping V8 heap size (`--max-old-space-size=256`).

---

## 🔍 Smart Search Engine Mechanics

Modeled after Apple Notes, Obsidian, and Bear ([`src/utils/searchEngine.ts`](src/utils/searchEngine.ts)):

### 1. Token Lexing & Operators
- **Free terms**: whitespace-split, case-folded.
- **Exact phrases**: double-quoted strings (e.g. `"quarterly goals"`).
- **Tag filters**: `tag:xyz` or `#xyz`.
- **Category filters**: `category:xyz` or `cat:xyz`.
- **Pin filter**: `is:pinned`.

### 2. Weighted Relevance Scoring
| Match Location | Weight Points | Rationale |
|---|---|---|
| **Exact Title Match** | `+100` | Exact intent match |
| **Title Starts With** | `+60` | High prefix relevance |
| **Title Contains** | `+40` | Partial title relevance |
| **Tag Match** | `+35` | Intentional categorization |
| **Exact Quoted Phrase** | `+80 (Title) / +40 (Body)` | Explicit phrase preservation |
| **Content Body Match** | `+15` (+ up to `+25` TF) | Term frequency in body |
| **Pinned Note** | `+10` | User priority boost |
| **Recency (<7 days)** | `+0` to `+5` | Freshness decay bonus |

### 3. Contextual Snippets & Highlighting
Finds the first occurrence of matching tokens in the note body to render a focused excerpt (`...match...`) with regex-escaped `<mark class="search-highlight">` tags in both title and snippet.

---

## 🔒 Security & Privacy

- **Electron Isolation**: Runs with `contextIsolation: true` and `nodeIntegration: false`, exposing only typed IPC methods via `electron/preload.ts`.
- **Secure Auth Vault**: Google OAuth tokens are stored locally using Electron `safeStorage` (`auth.vault`).
- **Locked Notes**: Individual notes can be locked behind a per-note salted SHA-256 passphrase/PIN.
- **Screen Share Protection**: Hardware/OS-level window exclusion via `setContentProtection` keeps sensitive notes invisible during screen sharing and recording.
- **Zero-Cloud Requirement**: All notes, tags, voice memos, backups, and audit logs remain local to your machine.
