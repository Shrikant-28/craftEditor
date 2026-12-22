import { useRef, useState, useCallback, useEffect } from 'react';

export interface NoteSnapshot {
  title: string;
  content: string;
}

interface NoteHistoryEntry {
  stack: NoteSnapshot[];
  index: number;
  lastPushTime: number;
  lastDiscrete: boolean;
  lastField: 'title' | 'content' | 'both';
}

const MAX_HISTORY_SIZE = 100;
const COALESCE_WINDOW_MS = 500;

/**
 * Per-note Undo/Redo history stack hook.
 * Maintains independent history stacks keyed by noteId so switching notes
 * preserves each note's undo/redo history during the session.
 */
export function useNoteHistory(noteId: string, title: string, content: string) {
  const historyMapRef = useRef<Map<string, NoteHistoryEntry>>(new Map());
  const [, setVersion] = useState(0);

  const bumpVersion = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);

  const ensureEntry = useCallback(
    (id: string, initialTitle: string, initialContent: string): NoteHistoryEntry => {
      let entry = historyMapRef.current.get(id);
      if (!entry) {
        entry = {
          stack: [{ title: initialTitle, content: initialContent }],
          index: 0,
          lastPushTime: 0,
          lastDiscrete: true,
          lastField: 'both',
        };
        historyMapRef.current.set(id, entry);
      }
      return entry;
    },
    []
  );

  // Sync external updates (e.g. initial note load, note switch, or meeting pipeline insertion)
  useEffect(() => {
    const existed = historyMapRef.current.has(noteId);
    const entry = ensureEntry(noteId, title, content);
    const current = entry.stack[entry.index];

    if (existed && (current.title !== title || current.content !== content)) {
      if (entry.index < entry.stack.length - 1) {
        entry.stack = entry.stack.slice(0, entry.index + 1);
      }
      entry.stack.push({ title, content });
      if (entry.stack.length > MAX_HISTORY_SIZE) {
        entry.stack.shift();
      } else {
        entry.index += 1;
      }
      entry.lastPushTime = Date.now();
      entry.lastDiscrete = true;
      entry.lastField = 'both';
      bumpVersion();
    } else if (!existed) {
      bumpVersion();
    }
  }, [noteId, title, content, ensureEntry, bumpVersion]);

  const recordChange = useCallback(
    (next: NoteSnapshot, options?: { discrete?: boolean; field?: 'title' | 'content' | 'both' }) => {
      const discrete = options?.discrete ?? false;
      const field = options?.field ?? 'both';
      const entry = ensureEntry(noteId, title, content);
      const current = entry.stack[entry.index];

      if (current.title === next.title && current.content === next.content) {
        return;
      }

      // Discard redo branch if we are in the middle of the stack
      if (entry.index < entry.stack.length - 1) {
        entry.stack = entry.stack.slice(0, entry.index + 1);
      }

      const now = Date.now();
      const charDelta =
        Math.abs(next.content.length - current.content.length) +
        Math.abs(next.title.length - current.title.length);

      const canCoalesce =
        !discrete &&
        !entry.lastDiscrete &&
        entry.index > 0 &&
        entry.lastField === field &&
        now - entry.lastPushTime < COALESCE_WINDOW_MS &&
        charDelta <= 2;

      if (canCoalesce) {
        entry.stack[entry.index] = { title: next.title, content: next.content };
      } else {
        entry.stack.push({ title: next.title, content: next.content });
        if (entry.stack.length > MAX_HISTORY_SIZE) {
          entry.stack.shift();
        } else {
          entry.index += 1;
        }
      }

      entry.lastPushTime = now;
      entry.lastDiscrete = discrete;
      entry.lastField = field;
      bumpVersion();
    },
    [noteId, title, content, ensureEntry, bumpVersion]
  );

  const undo = useCallback((): NoteSnapshot | null => {
    const entry = historyMapRef.current.get(noteId);
    if (!entry || entry.index <= 0) return null;

    entry.index -= 1;
    entry.lastDiscrete = true;
    bumpVersion();
    return entry.stack[entry.index];
  }, [noteId, bumpVersion]);

  const redo = useCallback((): NoteSnapshot | null => {
    const entry = historyMapRef.current.get(noteId);
    if (!entry || entry.index >= entry.stack.length - 1) return null;

    entry.index += 1;
    entry.lastDiscrete = true;
    bumpVersion();
    return entry.stack[entry.index];
  }, [noteId, bumpVersion]);

  const currentEntry = historyMapRef.current.get(noteId);
  const canUndo = currentEntry ? currentEntry.index > 0 : false;
  const canRedo = currentEntry ? currentEntry.index < currentEntry.stack.length - 1 : false;

  return {
    recordChange,
    undo,
    redo,
    canUndo,
    canRedo,
  };
}
