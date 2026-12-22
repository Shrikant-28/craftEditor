import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  ArrowLeft,
  Pin,
  Trash2,
  Download,
  Eye,
  Edit3,
  Columns2,
  Check,
  Tag,
  Folder,
  Plus,
  X,
  Mic,
  Sparkles,
  Heading,
  Bold,
  Italic,
  Code,
  List,
  ListTodo,
  Quote,
  Table,
  Link as LinkIcon,
  AlertCircle,
  Workflow,
  ChevronDown,
  Undo2,
  Redo2,
  Search,
  ChevronUp,
  ChevronRight,
  Replace,
  Lock,
  Unlock,
  ShieldAlert,
} from 'lucide-react';
import { Note, VoiceRecording } from '../types/note';
import { VoiceRecorder } from './VoiceRecorder';
import { VoicePlayer } from './VoicePlayer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MERMAID_TEMPLATES } from '../utils/mermaidTemplates';
import { useNoteHistory } from '../hooks/useNoteHistory';
import { hashPassphrase, verifyPassphrase } from '../utils/noteLock';

interface NoteEditorProps {
  note: Note;
  onUpdateNote: (updated: Note) => void;
  onDeleteNote: (noteId: string) => void;
  categories: string[];
  onAddCategory?: (name: string) => string | void;
  openRecorderTrigger?: number;
  onOpenMeetingPipeline?: () => void;
  onBack?: () => void;
  isMobile?: boolean;
  isNoteUnlocked?: boolean;
  onUnlockNote?: (noteId: string) => void;
  onLockNote?: (noteId: string) => void;
}

// Zero-allocation word counter to avoid allocating huge string arrays with split()
function countWords(str: string): number {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 32) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count++;
    }
  }
  return count;
}

export const NoteEditor: React.FC<NoteEditorProps> = React.memo(({
  note,
  onUpdateNote,
  onDeleteNote,
  categories,
  onAddCategory,
  openRecorderTrigger,
  onOpenMeetingPipeline,
  onBack,
  isMobile,
  isNoteUnlocked,
  onUnlockNote,
  onLockNote,
}) => {
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>('edit');
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [showRecorder, setShowRecorder] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [showMermaidMenu, setShowMermaidMenu] = useState(false);

  // Find & Replace state
  const [showFindBar, setShowFindBar] = useState(false);
  const [showReplaceRow, setShowReplaceRow] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Slash Commands (/) menu state
  const [slashMenuState, setSlashMenuState] = useState<{ startIndex: number; query: string } | null>(null);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);

  // Private / Locked Note state
  const [localUnlockedIds, setLocalUnlockedIds] = useState<Set<string>>(() => new Set());
  const [showSetLockDialog, setShowSetLockDialog] = useState(false);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [lockSetupError, setLockSetupError] = useState<string | null>(null);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const effectiveIsUnlocked = !note.isLocked || (isNoteUnlocked !== undefined ? isNoteUnlocked : localUnlockedIds.has(note.id));
  const isLockedGateActive = Boolean(note.isLocked && !effectiveIsUnlocked);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const dictationRef = useRef<any>(null);
  const isDictatingRef = useRef(false);
  const exportTimerRef = useRef<number | null>(null);
  const mermaidMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showMermaidMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (mermaidMenuRef.current && !mermaidMenuRef.current.contains(e.target as Node)) {
        setShowMermaidMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showMermaidMenu]);

  const noteRef = useRef(note);
  const { recordChange, undo, redo, canUndo, canRedo } = useNoteHistory(
    note.id,
    note.title,
    note.content
  );

  useEffect(() => {
    if (note.title === 'New Note') {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [note.id]);
  useEffect(() => {
    noteRef.current = note;
  }, [note]);

  // Reset lock dialog and unlock prompt when switching notes
  useEffect(() => {
    setShowSetLockDialog(false);
    setNewPassphrase('');
    setConfirmPassphrase('');
    setLockSetupError(null);
    setUnlockInput('');
    setUnlockError(null);
  }, [note.id]);

  useEffect(() => {
    if (openRecorderTrigger && openRecorderTrigger > 0) {
      setShowRecorder(true);
    }
  }, [openRecorderTrigger]);

  // Clean up any ongoing SpeechRecognition dictation and timer on unmount
  useEffect(() => {
    return () => {
      if (dictationRef.current) {
        try {
          dictationRef.current.onresult = null;
          dictationRef.current.onerror = null;
          dictationRef.current.onend = null;
          dictationRef.current.abort();
        } catch {}
        dictationRef.current = null;
      }
      if (exportTimerRef.current) {
        clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const wordCount = useMemo(() => countWords(note.content), [note.content]);
  const charCount = note.content.length;
  const hasVoiceRecordings = Array.isArray(note.voiceRecordings) && note.voiceRecordings.length > 0;

  const handleSaveVoiceRecording = useCallback((recording: VoiceRecording) => {
    const existing = note.voiceRecordings || [];
    onUpdateNote({
      ...note,
      voiceRecordings: [recording, ...existing],
      updatedAt: new Date().toISOString(),
    });
    setShowRecorder(false);
  }, [note, onUpdateNote]);

  const handleDeleteVoiceRecording = useCallback((recordingId: string) => {
    const current = note.voiceRecordings || [];
    onUpdateNote({
      ...note,
      voiceRecordings: current.filter((r) => r.id !== recordingId),
      updatedAt: new Date().toISOString(),
    });
  }, [note, onUpdateNote]);

  const handleInsertTranscript = useCallback((transcriptText: string) => {
    const quote = `\n\n> 🎙️ **Voice Memo:**\n> "${transcriptText}"\n`;
    const newContent = (note.content ? note.content + quote : quote).trim();
    recordChange({ title: note.title, content: newContent }, { discrete: true, field: 'content' });
    onUpdateNote({
      ...note,
      content: newContent,
      updatedAt: new Date().toISOString(),
    });
  }, [note, onUpdateNote, recordChange]);

  const appendDictatedText = useCallback((textToAppend: string) => {
    if (!textToAppend.trim()) return;

    const currentContent = noteRef.current.content || '';
    const textarea = textareaRef.current;

    let newContent = '';
    let newCursorPos = 0;

    if (textarea && document.activeElement === textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const before = currentContent.slice(0, start);
      const after = currentContent.slice(end);

      const spaceBefore = before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n') ? ' ' : '';
      const spaceAfter = after.length > 0 && !after.startsWith(' ') && !after.startsWith('\n') ? ' ' : '';
      const inserted = `${spaceBefore}${textToAppend.trim()}${spaceAfter}`;

      newContent = before + inserted + after;
      newCursorPos = start + inserted.length;
    } else {
      const needsSpace = currentContent.length > 0 && !currentContent.endsWith(' ') && !currentContent.endsWith('\n');
      const inserted = (needsSpace ? ' ' : '') + textToAppend.trim();
      newContent = currentContent + inserted;
      newCursorPos = newContent.length;
    }

    recordChange({ title: noteRef.current.title, content: newContent }, { discrete: true, field: 'content' });
    onUpdateNote({
      ...noteRef.current,
      content: newContent,
      updatedAt: new Date().toISOString(),
    });

    if (textarea && document.activeElement === textarea) {
      setTimeout(() => {
        textarea.setSelectionRange(newCursorPos, newCursorPos);
      }, 0);
    }
  }, [onUpdateNote, recordChange]);

  const stopDictation = useCallback(() => {
    isDictatingRef.current = false;
    if (dictationRef.current) {
      try {
        dictationRef.current.onresult = null;
        dictationRef.current.onerror = null;
        dictationRef.current.onend = null;
        dictationRef.current.abort();
      } catch {}
      dictationRef.current = null;
    }
    setIsDictating(false);
    setInterimTranscript('');
  }, []);

  const startDictation = useCallback(() => {
    setDictationError(null);
    setInterimTranscript('');

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setDictationError('Voice typing (Web Speech API) is not supported in this browser. Opening Voice Memo recorder instead.');
      setShowRecorder(true);
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = navigator.language || 'en-US';
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: any) => {
        let finalChunk = '';
        let interimChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            finalChunk += item[0].transcript + ' ';
          } else {
            interimChunk += item[0].transcript;
          }
        }

        if (finalChunk.trim()) {
          appendDictatedText(finalChunk);
          setInterimTranscript('');
        } else {
          setInterimTranscript(interimChunk);
        }
      };

      recognition.onerror = (event: any) => {
        console.warn('Dictation speech recognition notice:', event?.error);
        if (event?.error === 'no-speech' || event?.error === 'aborted') {
          return;
        }

        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setDictationError('Microphone permission was denied. Please allow microphone access in your system/browser settings.');
          stopDictation();
        } else if (event?.error === 'network') {
          setDictationError('Speech recognition service is unreachable in this environment. Opening Voice Memo recorder.');
          stopDictation();
          setShowRecorder(true);
        } else {
          setDictationError(`Voice typing error: ${event?.error || 'Unknown error'}`);
          stopDictation();
        }
      };

      recognition.onend = () => {
        if (isDictatingRef.current) {
          try {
            recognition.start();
          } catch {
            stopDictation();
          }
        } else {
          setIsDictating(false);
          setInterimTranscript('');
        }
      };

      isDictatingRef.current = true;
      dictationRef.current = recognition;
      recognition.start();
      setIsDictating(true);
    } catch (err: any) {
      console.error('Dictation initialization error:', err);
      isDictatingRef.current = false;
      setIsDictating(false);
      setDictationError('Failed to start voice dictation. Opening Voice Memo recorder instead.');
      setShowRecorder(true);
    }
  }, [appendDictatedText, stopDictation]);

  const toggleDictation = useCallback(() => {
    if (isDictating) {
      stopDictation();
    } else {
      startDictation();
    }
  }, [isDictating, stopDictation, startDictation]);


  const handleUndo = useCallback(() => {
    const prev = undo();
    if (!prev) return;
    onUpdateNote({
      ...noteRef.current,
      title: prev.title,
      content: prev.content,
      updatedAt: new Date().toISOString(),
    });
  }, [undo, onUpdateNote]);

  const handleRedo = useCallback(() => {
    const next = redo();
    if (!next) return;
    onUpdateNote({
      ...noteRef.current,
      title: next.title,
      content: next.content,
      updatedAt: new Date().toISOString(),
    });
  }, [redo, onUpdateNote]);

  // Find & Replace match computation
  const findMatches = useMemo(() => {
    if (!showFindBar || !findQuery) return [] as Array<{ start: number; end: number }>;
    const content = note.content || '';
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
    const flags = matchCase ? 'g' : 'gi';
    const regex = new RegExp(pattern, flags);
    const results: Array<{ start: number; end: number }> = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      results.push({ start: match.index, end: match.index + match[0].length });
    }
    return results;
  }, [showFindBar, findQuery, note.content, matchCase, wholeWord]);

  useEffect(() => {
    if (findMatches.length === 0) {
      setActiveMatchIndex(0);
    } else if (activeMatchIndex >= findMatches.length) {
      setActiveMatchIndex(0);
    }
  }, [findMatches.length, activeMatchIndex]);

  const selectMatchInTextarea = useCallback((match: { start: number; end: number } | undefined) => {
    if (!match || !textareaRef.current) return;
    textareaRef.current.setSelectionRange(match.start, match.end);
  }, []);

  const openFindBar = useCallback((withReplace: boolean) => {
    const textarea = textareaRef.current;
    if (textarea && document.activeElement === textarea) {
      const selected = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
      if (selected && !selected.includes('\n')) {
        setFindQuery(selected);
      }
    }
    setShowFindBar(true);
    setShowReplaceRow(withReplace);
    setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 0);
  }, []);

  const closeFindBar = useCallback(() => {
    setShowFindBar(false);
    textareaRef.current?.focus();
  }, []);

  const handleNextMatch = useCallback(() => {
    if (findMatches.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % findMatches.length;
    setActiveMatchIndex(nextIdx);
    selectMatchInTextarea(findMatches[nextIdx]);
  }, [findMatches, activeMatchIndex, selectMatchInTextarea]);

  const handlePrevMatch = useCallback(() => {
    if (findMatches.length === 0) return;
    const prevIdx = (activeMatchIndex - 1 + findMatches.length) % findMatches.length;
    setActiveMatchIndex(prevIdx);
    selectMatchInTextarea(findMatches[prevIdx]);
  }, [findMatches, activeMatchIndex, selectMatchInTextarea]);

  const handleReplaceCurrent = useCallback(() => {
    if (findMatches.length === 0) return;
    const currentMatch = findMatches[activeMatchIndex] || findMatches[0];
    if (!currentMatch) return;

    const currentContent = noteRef.current.content || '';
    const newContent =
      currentContent.slice(0, currentMatch.start) +
      replaceQuery +
      currentContent.slice(currentMatch.end);

    recordChange({ title: noteRef.current.title, content: newContent }, { discrete: true, field: 'content' });
    onUpdateNote({
      ...noteRef.current,
      content: newContent,
      updatedAt: new Date().toISOString(),
    });
  }, [findMatches, activeMatchIndex, replaceQuery, recordChange, onUpdateNote]);

  const handleReplaceAll = useCallback(() => {
    if (!findQuery || findMatches.length === 0) return;
    const currentContent = noteRef.current.content || '';
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
    const flags = matchCase ? 'g' : 'gi';
    const regex = new RegExp(pattern, flags);
    const newContent = currentContent.replace(regex, () => replaceQuery);

    if (newContent === currentContent) return;

    recordChange({ title: noteRef.current.title, content: newContent }, { discrete: true, field: 'content' });
    onUpdateNote({
      ...noteRef.current,
      content: newContent,
      updatedAt: new Date().toISOString(),
    });
    setActiveMatchIndex(0);
  }, [findQuery, findMatches.length, wholeWord, matchCase, replaceQuery, recordChange, onUpdateNote]);

  // Keyboard shortcuts for Undo (Ctrl/Cmd+Z), Redo (Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z), Find (Ctrl/Cmd+F), Replace (Ctrl/Cmd+H)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (e.key === 'Escape' && showFindBar) {
        e.preventDefault();
        closeFindBar();
        return;
      }

      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();

      if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        openFindBar(false);
        return;
      }

      if (key === 'h' && !e.shiftKey) {
        e.preventDefault();
        openFindBar(true);
        return;
      }

      if (key !== 'z' && key !== 'y') return;

      // Do not intercept undo/redo inside unrelated inputs (e.g. search bar, tag input, category input, modals)
      const activeEl = document.activeElement;
      if (
        (activeEl instanceof HTMLInputElement ||
          activeEl instanceof HTMLTextAreaElement ||
          (activeEl instanceof HTMLElement && activeEl.isContentEditable)) &&
        activeEl !== textareaRef.current &&
        activeEl !== titleInputRef.current
      ) {
        return;
      }

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, showFindBar, openFindBar, closeFindBar]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTitle = e.target.value;
    recordChange({ title: nextTitle, content: note.content }, { field: 'title' });
    onUpdateNote({
      ...note,
      title: nextTitle,
      updatedAt: new Date().toISOString(),
    });
  };

  const slashCommands = useMemo(
    () => [
      {
        id: 'h1',
        label: 'Heading 1',
        description: 'Large section heading (# )',
        keywords: 'heading h1 title',
        icon: <Heading size={14} style={{ color: 'var(--accent-cyan)' }} />,
        snippet: '# ',
      },
      {
        id: 'h2',
        label: 'Heading 2',
        description: 'Medium section heading (## )',
        keywords: 'heading h2 subtitle',
        icon: <Heading size={14} style={{ color: 'var(--accent-cyan)' }} />,
        snippet: '## ',
      },
      {
        id: 'h3',
        label: 'Heading 3',
        description: 'Small section heading (### )',
        keywords: 'heading h3',
        icon: <Heading size={14} style={{ color: 'var(--accent-cyan)' }} />,
        snippet: '### ',
      },
      {
        id: 'code',
        label: 'Code Block',
        description: 'Syntax-highlighted TypeScript block',
        keywords: 'code snippet ts typescript',
        icon: <Code size={14} style={{ color: 'var(--accent-emerald)' }} />,
        snippet: '```typescript\n// Code here\n```\n',
      },
      {
        id: 'task',
        label: 'Task List',
        description: 'Interactive checklist item (- [ ])',
        keywords: 'task todo checklist checkbox',
        icon: <ListTodo size={14} style={{ color: 'var(--accent-violet)' }} />,
        snippet: '- [ ] ',
      },
      {
        id: 'list',
        label: 'Bullet List',
        description: 'Unordered list item (- )',
        keywords: 'bullet list ul',
        icon: <List size={14} style={{ color: 'var(--text-secondary)' }} />,
        snippet: '- ',
      },
      {
        id: 'table',
        label: 'Markdown Table',
        description: '3-column aligned table',
        keywords: 'table grid columns',
        icon: <Table size={14} style={{ color: 'var(--accent-amber)' }} />,
        snippet: '| Column 1 | Column 2 | Column 3 |\n| :--- | :---: | ---: |\n| Value 1 | Value 2 | Value 3 |\n',
      },
      {
        id: 'quote',
        label: 'Blockquote',
        description: 'Highlighted callout quote (> )',
        keywords: 'quote blockquote callout',
        icon: <Quote size={14} style={{ color: 'var(--text-secondary)' }} />,
        snippet: '> ',
      },
      {
        id: 'mermaid-flowchart',
        label: 'Mermaid Flowchart',
        description: 'Visual flowchart diagram',
        keywords: 'mermaid diagram flowchart',
        icon: <Workflow size={14} style={{ color: 'var(--accent-violet)' }} />,
        snippet:
          MERMAID_TEMPLATES[0]?.code ||
          '```mermaid\nflowchart TD\n    A[Start] --> B[End]\n```\n',
      },
      {
        id: 'mermaid-sequence',
        label: 'Mermaid Sequence Diagram',
        description: 'API or service interaction diagram',
        keywords: 'mermaid diagram sequence',
        icon: <Workflow size={14} style={{ color: 'var(--accent-violet)' }} />,
        snippet:
          MERMAID_TEMPLATES[1]?.code ||
          '```mermaid\nsequenceDiagram\n    Alice->>Bob: Hello!\n```\n',
      },
    ],
    []
  );

  const filteredSlashCommands = useMemo(() => {
    if (!slashMenuState) return [];
    const q = slashMenuState.query.trim().toLowerCase();
    if (!q) return slashCommands;
    return slashCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.id.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q)
    );
  }, [slashMenuState, slashCommands]);

  const executeSlashCommand = useCallback(
    (cmd: (typeof slashCommands)[number]) => {
      if (!slashMenuState) return;
      const currentContent = noteRef.current.content || '';
      const triggerEnd = slashMenuState.startIndex + 1 + slashMenuState.query.length;
      const newContent =
        currentContent.slice(0, slashMenuState.startIndex) +
        cmd.snippet +
        currentContent.slice(triggerEnd);

      recordChange({ title: noteRef.current.title, content: newContent }, { discrete: true, field: 'content' });
      onUpdateNote({
        ...noteRef.current,
        content: newContent,
        updatedAt: new Date().toISOString(),
      });

      const nextCursor = slashMenuState.startIndex + cmd.snippet.length;
      setSlashMenuState(null);
      setSlashActiveIndex(0);

      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCursor, nextCursor);
        }
      }, 0);
    },
    [slashMenuState, recordChange, onUpdateNote]
  );

  const handleTextareaKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (!slashMenuState) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashMenuState(null);
        return;
      }

      if (filteredSlashCommands.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashActiveIndex((prev) => (prev + 1) % filteredSlashCommands.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashActiveIndex(
          (prev) => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
        );
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const selected = filteredSlashCommands[slashActiveIndex] || filteredSlashCommands[0];
        if (selected) {
          executeSlashCommand(selected);
        }
      }
    },
    [slashMenuState, filteredSlashCommands, slashActiveIndex, executeSlashCommand]
  );

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextContent = e.target.value;
    const cursorPos = e.target.selectionStart ?? nextContent.length;
    const textBeforeCursor = nextContent.slice(0, cursorPos);
    const slashMatch = /(?:^|[\s\n])\/([^\s/]*)$/.exec(textBeforeCursor);

    if (slashMatch) {
      const query = slashMatch[1];
      const startIndex = cursorPos - query.length - 1;
      setSlashMenuState({ startIndex, query });
      setSlashActiveIndex(0);
    } else if (slashMenuState) {
      setSlashMenuState(null);
    }

    recordChange({ title: note.title, content: nextContent }, { field: 'content' });
    onUpdateNote({
      ...note,
      content: nextContent,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onUpdateNote({
      ...note,
      category: e.target.value,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveNewCategory = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) {
      setIsAddingCategory(false);
      return;
    }
    const addedName = onAddCategory ? onAddCategory(trimmed) : trimmed;
    const finalCategory = (typeof addedName === 'string' && addedName) ? addedName : trimmed;
    onUpdateNote({
      ...note,
      category: finalCategory,
      updatedAt: new Date().toISOString(),
    });
    setNewCategoryInput('');
    setIsAddingCategory(false);
  };

  const handleNewCategoryKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveNewCategory();
    } else if (e.key === 'Escape') {
      setIsAddingCategory(false);
      setNewCategoryInput('');
    }
  };

  const handleAddTag = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && tagInput.trim()) {
      e.preventDefault();
      const cleanTag = tagInput.trim().replace(/^#/, '').toLowerCase();
      if (!note.tags.includes(cleanTag)) {
        onUpdateNote({
          ...note,
          tags: [...note.tags, cleanTag],
          updatedAt: new Date().toISOString(),
        });
      }
      setTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateNote({
      ...note,
      tags: note.tags.filter((t) => t !== tagToRemove),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleTogglePin = () => {
    onUpdateNote({
      ...note,
      isPinned: !note.isPinned,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSetLock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newPassphrase.trim()) {
      setLockSetupError('Please enter a PIN or passphrase.');
      return;
    }
    if (newPassphrase !== confirmPassphrase) {
      setLockSetupError('PIN / passphrase entries do not match.');
      return;
    }
    const lockHash = await hashPassphrase(newPassphrase, note.id);
    if (onLockNote) {
      onLockNote(note.id);
    } else {
      setLocalUnlockedIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
    }
    onUpdateNote({
      ...note,
      isLocked: true,
      lockHash,
      updatedAt: new Date().toISOString(),
    });
    setShowSetLockDialog(false);
    setNewPassphrase('');
    setConfirmPassphrase('');
    setLockSetupError(null);
  };

  const handleUnlockAttempt = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!unlockInput) {
      setUnlockError('Enter your PIN or passphrase.');
      return;
    }
    const ok = await verifyPassphrase(unlockInput, note.id, note.lockHash || '');
    if (!ok) {
      setUnlockError('Incorrect PIN or passphrase.');
      return;
    }
    setUnlockInput('');
    setUnlockError(null);
    if (onUnlockNote) {
      onUnlockNote(note.id);
    } else {
      setLocalUnlockedIds((prev) => {
        const next = new Set(prev);
        next.add(note.id);
        return next;
      });
    }
  };

  const handleRelock = () => {
    if (onLockNote) {
      onLockNote(note.id);
    } else {
      setLocalUnlockedIds((prev) => {
        const next = new Set(prev);
        next.delete(note.id);
        return next;
      });
    }
  };

  const handleRemoveLock = () => {
    if (onLockNote) {
      onLockNote(note.id);
    }
    onUpdateNote({
      ...note,
      isLocked: false,
      lockHash: undefined,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleExport = async () => {
    if (window.electronAPI) {
      setExportStatus('Exporting...');
      const result = await window.electronAPI.exportNote({
        title: note.title,
        content: note.content,
      });

      if (!result.canceled && result.filePath) {
        setExportStatus('Saved to disk!');
        if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
        exportTimerRef.current = window.setTimeout(() => setExportStatus(null), 3000);
      } else {
        setExportStatus(null);
      }
    } else {
      // Fallback web download
      const blob = new Blob([note.content], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${note.title || 'untitled'}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  // Interactive Task List Toggle (allows checking/unchecking boxes directly in Preview & Split modes)
  const handleToggleTask = useCallback((taskIndex: number, newChecked: boolean) => {
    const lines = note.content.split('\n');
    let currentIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (
        trimmed.startsWith('- [ ] ') ||
        trimmed.startsWith('- [x] ') ||
        trimmed.startsWith('* [ ] ') ||
        trimmed.startsWith('* [x] ')
      ) {
        if (currentIdx === taskIndex) {
          const bracketIdx = lines[i].indexOf('[');
          const prefix = lines[i].slice(0, bracketIdx + 1);
          const rest = lines[i].slice(lines[i].indexOf(']') + 1);
          lines[i] = `${prefix}${newChecked ? 'x' : ' '}${rest}`;
          const newContent = lines.join('\n');
          recordChange({ title: note.title, content: newContent }, { discrete: true, field: 'content' });
          onUpdateNote({
            ...note,
            content: newContent,
            updatedAt: new Date().toISOString(),
          });
          break;
        }
        currentIdx++;
      }
    }
  }, [note, onUpdateNote, recordChange]);

  // Quick Markdown formatting helpers
  const insertFormatting = useCallback((before: string, after = '', defaultText = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = note.content.slice(start, end) || defaultText;
    const replacement = `${before}${selected}${after}`;
    const newContent = note.content.slice(0, start) + replacement + note.content.slice(end);

    recordChange({ title: note.title, content: newContent }, { discrete: true, field: 'content' });
    onUpdateNote({
      ...note,
      content: newContent,
      updatedAt: new Date().toISOString(),
    });

    setTimeout(() => {
      textarea.focus();
      const newPos = start + before.length + selected.length;
      textarea.setSelectionRange(newPos, newPos);
    }, 0);
  }, [note, onUpdateNote, recordChange]);

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minWidth: 0,
        backgroundColor: 'var(--bg-main)',
      }}
    >
      {/* Top Toolbar */}
      <div
        style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px 12px',
          minWidth: 0,
        }}
      >
        {/* Left: Category & Tags Metadata */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
          {onBack && (
            <button
              onClick={onBack}
              className="btn btn-ghost"
              style={{
                fontSize: '12px',
                padding: '4px 8px',
                gap: '4px',
                color: 'var(--accent-cyan)',
                fontWeight: 600,
                border: '1px solid rgba(6, 182, 212, 0.3)',
                backgroundColor: 'rgba(6, 182, 212, 0.08)',
              }}
              title="Back to notes list"
            >
              <ArrowLeft size={14} />
              <span>Notes</span>
            </button>
          )}

          {/* Category Dropdown & Quick Add */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Folder size={14} style={{ color: 'var(--accent-violet)' }} />
            {isAddingCategory ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <input
                  type="text"
                  value={newCategoryInput}
                  onChange={(e) => setNewCategoryInput(e.target.value)}
                  onKeyDown={handleNewCategoryKeyDown}
                  placeholder="New category..."
                  style={{
                    backgroundColor: 'rgba(0, 0, 0, 0.4)',
                    border: '1px solid var(--accent-violet)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '3px 8px',
                    fontSize: '12px',
                    color: '#fff',
                    outline: 'none',
                    width: '120px',
                  }}
                  autoFocus
                />
                <button
                  onClick={handleSaveNewCategory}
                  className="btn-icon"
                  style={{ width: '22px', height: '22px', color: 'var(--accent-emerald)' }}
                  title="Save Category (Enter)"
                >
                  <Check size={12} />
                </button>
                <button
                  onClick={() => {
                    setIsAddingCategory(false);
                    setNewCategoryInput('');
                  }}
                  className="btn-icon"
                  style={{ width: '22px', height: '22px', color: 'var(--text-tertiary)' }}
                  title="Cancel (Esc)"
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <select
                  value={note.category}
                  onChange={handleCategoryChange}
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '4px 8px',
                    fontSize: '12px',
                    outline: 'none',
                  }}
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat} style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}>
                      {cat}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setIsAddingCategory(true)}
                  className="btn-icon"
                  style={{ width: '22px', height: '22px', borderRadius: '4px' }}
                  title="Quick add new category"
                >
                  <Plus size={12} />
                </button>
              </div>
            )}
          </div>

          {/* Tags */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Tag size={13} style={{ color: 'var(--accent-cyan)' }} />
            {note.tags.map((tag) => (
              <span
                key={tag}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: 'rgba(6, 182, 212, 0.1)',
                  color: 'var(--accent-cyan)',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  fontSize: '11px',
                }}
              >
                #{tag}
                <button
                  onClick={() => handleRemoveTag(tag)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                    fontSize: '10px',
                  }}
                >
                  ×
                </button>
              </span>
            ))}

            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={handleAddTag}
              placeholder="+ add tag (Enter)"
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text-secondary)',
                fontSize: '11px',
                width: '100px',
              }}
            />
          </div>
        </div>

        {/* Right: Actions & View Mode Segmented Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0, marginLeft: 'auto' }}>
          {/* Record Voice Note */}
          <button
            onClick={() => setShowRecorder(!showRecorder)}
            className="btn btn-ghost"
            style={{
              fontSize: '12px',
              padding: '5px 8px',
              gap: '5px',
              color: showRecorder
                ? 'var(--accent-rose)'
                : hasVoiceRecordings
                ? 'var(--accent-cyan)'
                : 'var(--text-secondary)',
              backgroundColor: showRecorder
                ? 'rgba(244, 63, 94, 0.12)'
                : hasVoiceRecordings
                ? 'rgba(6, 182, 212, 0.1)'
                : undefined,
            }}
            title={showRecorder ? 'Close Voice Recorder' : 'Record Voice Note'}
          >
            <Mic size={14} />
            <span>
              {showRecorder
                ? 'Close Mic'
                : hasVoiceRecordings
                ? `Voice (${note.voiceRecordings!.length})`
                : isMobile ? 'Voice' : 'Voice Note'}
            </span>
          </button>

          {/* Dictate Button */}
          <button
            onClick={toggleDictation}
            className="btn btn-ghost"
            style={{
              fontSize: '12px',
              padding: '5px 8px',
              color: isDictating ? 'var(--accent-rose)' : 'var(--text-secondary)',
              backgroundColor: isDictating ? 'rgba(244, 63, 94, 0.15)' : undefined,
            }}
            title={isDictating ? 'Stop speech dictation' : 'Voice typing / Dictate into note content'}
          >
            {isDictating ? (
              <div
                className="voice-recording-dot"
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--accent-rose)',
                }}
              />
            ) : (
              <Sparkles size={14} style={{ color: 'var(--accent-violet)' }} />
            )}
            <span>{isDictating ? 'Listening...' : 'Dictate'}</span>
          </button>

          {/* Meeting Notes Pipeline Button */}
          {onOpenMeetingPipeline && (
            <button
              onClick={onOpenMeetingPipeline}
              className="btn btn-ghost"
              style={{
                fontSize: '12px',
                padding: '5px 8px',
                color: 'var(--accent-cyan)',
                border: '1px solid rgba(6, 182, 212, 0.3)',
                backgroundColor: 'rgba(6, 182, 212, 0.08)',
                gap: '6px',
              }}
              title="Local Meeting Pipeline: Transcribe → Summarize → Extract Actions → Suggest Follow-up"
            >
              <ListTodo size={14} style={{ color: 'var(--accent-cyan)' }} />
              <span>{isMobile ? 'Meeting' : 'Meeting Pipeline'}</span>
            </button>
          )}

          {/* View Mode Segmented Buttons: Edit | Split | Preview */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              borderRadius: 'var(--radius-sm)',
              padding: '2px',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              onClick={() => setViewMode('edit')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 500,
                borderRadius: '4px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewMode === 'edit' ? 'rgba(6, 182, 212, 0.2)' : 'transparent',
                color: viewMode === 'edit' ? 'var(--accent-cyan)' : 'var(--text-tertiary)',
                transition: 'all 0.15s ease',
              }}
              title="Markdown Editor Mode"
            >
              <Edit3 size={13} />
              <span>Edit</span>
            </button>

            {!isMobile && (
            <button
              onClick={() => setViewMode('split')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 500,
                borderRadius: '4px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewMode === 'split' ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
                color: viewMode === 'split' ? 'var(--accent-violet)' : 'var(--text-tertiary)',
                transition: 'all 0.15s ease',
              }}
              title="Side-by-side Live Editor & Markdown Preview"
            >
              <Columns2 size={13} />
              <span>Split</span>
            </button>
          )}

            <button
              onClick={() => setViewMode('preview')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 500,
                borderRadius: '4px',
                border: 'none',
                cursor: 'pointer',
                backgroundColor: viewMode === 'preview' ? 'rgba(16, 185, 129, 0.2)' : 'transparent',
                color: viewMode === 'preview' ? 'var(--accent-emerald)' : 'var(--text-tertiary)',
                transition: 'all 0.15s ease',
              }}
              title="Native Rendered Markdown with Syntax Highlighting"
            >
              <Eye size={13} />
              <span>Preview</span>
            </button>
          </div>

          {/* Pin/Unpin */}
          <button
            onClick={handleTogglePin}
            className="btn btn-ghost"
            style={{
              fontSize: '12px',
              padding: '5px 8px',
              gap: '4px',
              color: note.isPinned ? 'var(--accent-amber)' : 'var(--text-secondary)',
            }}
            title={note.isPinned ? 'Unpin Note' : 'Pin Note'}
          >
            <Pin size={14} fill={note.isPinned ? 'currentColor' : 'none'} />
            <span>{note.isPinned ? 'Pinned' : 'Pin'}</span>
          </button>

          {/* Private / Lock Controls */}
          {!note.isLocked ? (
            <button
              onClick={() => {
                setShowSetLockDialog((prev) => !prev);
                setLockSetupError(null);
              }}
              className="btn btn-ghost"
              style={{
                fontSize: '12px',
                padding: '5px 8px',
                gap: '4px',
                color: showSetLockDialog ? 'var(--accent-amber)' : 'var(--text-secondary)',
              }}
              title="Lock note with a PIN or passphrase"
              data-testid="lock-note-btn"
            >
              <Lock size={14} />
              <span>Lock</span>
            </button>
          ) : effectiveIsUnlocked ? (
            <>
              <button
                onClick={handleRelock}
                className="btn btn-ghost"
                style={{
                  fontSize: '12px',
                  padding: '5px 8px',
                  gap: '4px',
                  color: 'var(--accent-amber)',
                  backgroundColor: 'rgba(245, 158, 11, 0.1)',
                }}
                title="Re-lock note immediately"
                data-testid="relock-note-btn"
              >
                <Lock size={14} />
                <span>Relock</span>
              </button>
              <button
                onClick={handleRemoveLock}
                className="btn btn-ghost"
                style={{
                  fontSize: '12px',
                  padding: '5px 8px',
                  gap: '4px',
                  color: 'var(--accent-emerald)',
                }}
                title="Remove PIN/passphrase protection from this note"
                data-testid="remove-lock-btn"
              >
                <Unlock size={14} />
                <span>Unlock Forever</span>
              </button>
            </>
          ) : null}

          {/* Export to File */}
          <button
            onClick={handleExport}
            className="btn btn-ghost"
            style={{ fontSize: '12px', padding: '5px 8px', gap: '4px' }}
            title="Export note to Markdown (.md) file on disk"
          >
            <Download size={14} />
            <span>{exportStatus || (isMobile ? 'Export' : 'Export .md')}</span>
          </button>

          {/* Delete Note */}
          <button
            onClick={() => onDeleteNote(note.id)}
            className="btn btn-ghost"
            style={{ fontSize: '12px', padding: '5px 8px', color: 'var(--accent-rose)' }}
            title="Delete this note"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Dictation Active Floating Live Bar */}
      {isDictating && (
        <div
          style={{
            margin: '0 24px 10px 24px',
            padding: '10px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(244, 63, 94, 0.1)',
            border: '1px solid rgba(244, 63, 94, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            boxShadow: '0 4px 16px rgba(244, 63, 94, 0.12)',
          }}
          className="animate-fade-in"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
            <div
              className="voice-recording-dot"
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: 'var(--accent-rose)',
                flexShrink: 0,
              }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-rose)' }}>
                  Voice Typing Active:
                </span>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                  (Speak clearly into microphone — inserting at cursor)
                </span>
              </div>
              <div
                style={{
                  fontSize: '13px',
                  color: interimTranscript ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  fontStyle: interimTranscript ? 'normal' : 'italic',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {interimTranscript ? `"${interimTranscript}..."` : 'Listening for speech...'}
              </div>
            </div>
          </div>

          <button
            onClick={stopDictation}
            className="btn"
            style={{
              padding: '5px 12px',
              fontSize: '12px',
              backgroundColor: 'var(--accent-rose)',
              color: '#ffffff',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              flexShrink: 0,
              cursor: 'pointer',
            }}
          >
            Done Typing
          </button>
        </div>
      )}

      {/* Dictation Notice / Error Banner */}
      {dictationError && (
        <div
          style={{
            margin: '0 24px 10px 24px',
            padding: '10px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            fontSize: '12px',
            color: 'var(--accent-amber)',
          }}
          className="animate-fade-in"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span>{dictationError}</span>
          </div>
          <button
            onClick={() => setDictationError(null)}
            className="btn-icon"
            style={{ width: '20px', height: '20px', color: 'var(--accent-amber)' }}
            title="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Set PIN / Passphrase Dialog */}
      {showSetLockDialog && !note.isLocked && (
        <form
          onSubmit={handleSetLock}
          data-testid="set-lock-dialog"
          style={{
            margin: '10px 24px 0 24px',
            padding: '14px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-amber)', fontSize: '12px', fontWeight: 600 }}>
            <Lock size={14} />
            <span>Set Note PIN or Passphrase:</span>
          </div>
          <input
            type="password"
            value={newPassphrase}
            onChange={(e) => {
              setNewPassphrase(e.target.value);
              setLockSetupError(null);
            }}
            placeholder="PIN or passphrase..."
            aria-label="New PIN or passphrase"
            data-testid="set-lock-passphrase-input"
            autoFocus
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '5px 10px',
              fontSize: '12px',
              color: 'var(--text-primary)',
              outline: 'none',
              minWidth: '150px',
            }}
          />
          <input
            type="password"
            value={confirmPassphrase}
            onChange={(e) => {
              setConfirmPassphrase(e.target.value);
              setLockSetupError(null);
            }}
            placeholder="Confirm PIN or passphrase..."
            aria-label="Confirm PIN or passphrase"
            data-testid="set-lock-confirm-input"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '5px 10px',
              fontSize: '12px',
              color: 'var(--text-primary)',
              outline: 'none',
              minWidth: '150px',
            }}
          />
          <button
            type="submit"
            className="btn btn-primary"
            style={{ fontSize: '12px', padding: '5px 12px' }}
            data-testid="confirm-set-lock-btn"
          >
            Lock Note
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSetLockDialog(false);
              setNewPassphrase('');
              setConfirmPassphrase('');
              setLockSetupError(null);
            }}
            className="btn btn-ghost"
            style={{ fontSize: '12px', padding: '5px 10px' }}
          >
            Cancel
          </button>
          {lockSetupError && (
            <span data-testid="set-lock-error" style={{ fontSize: '12px', color: 'var(--accent-rose)', width: '100%' }}>
              {lockSetupError}
            </span>
          )}
        </form>
      )}

      {/* Locked Note Privacy Gate */}
      {isLockedGateActive ? (
        <div
          data-testid="locked-note-gate"
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
        >
          <form
            onSubmit={handleUnlockAttempt}
            style={{
              width: '100%',
              maxWidth: '380px',
              padding: '28px 24px',
              borderRadius: 'var(--radius-lg, 12px)',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.28)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '12px',
            }}
          >
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                color: 'var(--accent-amber)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ShieldAlert size={24} />
            </div>
            <div>
              <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {note.title || 'Private Note'}
              </h3>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                This note is locked. Enter your PIN or passphrase to view and edit its contents.
              </p>
            </div>
            <input
              type="password"
              value={unlockInput}
              onChange={(e) => {
                setUnlockInput(e.target.value);
                setUnlockError(null);
              }}
              placeholder="Enter PIN or passphrase..."
              aria-label="Enter PIN or passphrase"
              data-testid="unlock-passphrase-input"
              autoFocus
              style={{
                width: '100%',
                backgroundColor: 'var(--bg-input)',
                border: unlockError ? '1px solid var(--accent-rose)' : '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '8px 12px',
                fontSize: '13px',
                color: 'var(--text-primary)',
                outline: 'none',
                textAlign: 'center',
              }}
            />
            {unlockError && (
              <span data-testid="unlock-error" style={{ fontSize: '12px', color: 'var(--accent-rose)' }}>
                {unlockError}
              </span>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center', padding: '8px 14px', fontSize: '13px', gap: '6px' }}
              data-testid="unlock-note-btn"
            >
              <Unlock size={14} />
              <span>Unlock Note</span>
            </button>
          </form>
        </div>
      ) : (
      <>
      {/* Title Input */}
      <div style={{ padding: '16px 24px 8px 24px' }}>
        <input
          ref={titleInputRef}
          type="text"
          value={note.title}
          onChange={handleTitleChange}
          placeholder="Untitled Note..."
          style={{
            width: '100%',
            backgroundColor: 'transparent',
            border: 'none',
            outline: 'none',
            fontSize: '22px',
            fontWeight: 700,
            color: 'var(--text-primary)',
            fontFamily: 'var(--font-sans)',
          }}
        />
      </div>

      {/* Voice Notes Section */}
      {(showRecorder || hasVoiceRecordings) && (
        <div style={{ padding: '0 24px 10px 24px' }}>
          {showRecorder && (
            <VoiceRecorder
              onSaveRecording={handleSaveVoiceRecording}
              onClose={() => setShowRecorder(false)}
              onInsertTranscriptDirectly={handleInsertTranscript}
            />
          )}

          {hasVoiceRecordings && (
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
                  <Mic size={14} />
                  <span>Voice Memos ({note.voiceRecordings!.length})</span>
                </div>
                {!showRecorder && (
                  <button
                    onClick={() => setShowRecorder(true)}
                    className="btn btn-ghost"
                    style={{ fontSize: '11px', padding: '3px 8px', gap: '4px', color: 'var(--accent-cyan)' }}
                  >
                    <Plus size={12} />
                    <span>Record Audio Clip</span>
                  </button>
                )}
              </div>

              {note.voiceRecordings!.map((rec) => (
                <VoicePlayer
                  key={rec.id}
                  recording={rec}
                  onDelete={handleDeleteVoiceRecording}
                  onInsertTranscript={handleInsertTranscript}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Markdown Formatting Helper Toolbar (in edit or split modes) */}
      {(viewMode === 'edit' || viewMode === 'split') && (
        <div
          style={{
            padding: '4px 24px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            borderBottom: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card-hover)',
            userSelect: 'none',
          }}
        >
          <button
            onClick={handleUndo}
            disabled={!canUndo}
            className="btn-icon"
            style={{
              width: '26px',
              height: '26px',
              opacity: canUndo ? 1 : 0.35,
              cursor: canUndo ? 'pointer' : 'not-allowed',
            }}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            data-testid="toolbar-undo-btn"
          >
            <Undo2 size={13} />
          </button>
          <button
            onClick={handleRedo}
            disabled={!canRedo}
            className="btn-icon"
            style={{
              width: '26px',
              height: '26px',
              opacity: canRedo ? 1 : 0.35,
              cursor: canRedo ? 'pointer' : 'not-allowed',
            }}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Redo"
            data-testid="toolbar-redo-btn"
          >
            <Redo2 size={13} />
          </button>
          <button
            onClick={() => (showFindBar ? closeFindBar() : openFindBar(false))}
            className="btn-icon"
            style={{
              width: '26px',
              height: '26px',
              color: showFindBar ? 'var(--accent-cyan)' : undefined,
              backgroundColor: showFindBar ? 'rgba(6, 182, 212, 0.15)' : undefined,
            }}
            title="Find & Replace (Ctrl+F / Ctrl+H)"
            aria-label="Find and Replace"
            data-testid="toolbar-find-btn"
          >
            <Search size={13} />
          </button>
          <div
            style={{
              width: '1px',
              height: '16px',
              backgroundColor: 'var(--border-subtle)',
              margin: '0 4px',
            }}
          />
          <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', marginRight: '4px', fontWeight: 600 }}>
            Insert:
          </span>
          <button
            onClick={() => insertFormatting('## ', '', 'Section Heading')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Heading 2 (## )"
          >
            <Heading size={13} />
          </button>
          <button
            onClick={() => insertFormatting('**', '**', 'bold text')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Bold (**text**)"
          >
            <Bold size={13} />
          </button>
          <button
            onClick={() => insertFormatting('*', '*', 'italic text')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Italic (*text*)"
          >
            <Italic size={13} />
          </button>
          <button
            onClick={() => insertFormatting('`', '`', 'code')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Inline Code (`code`)"
          >
            <Code size={13} />
          </button>
          <button
            onClick={() =>
              insertFormatting(
                '```typescript\n// Syntax highlighted code block\nconst calculateScore = (items: number[]): number => {\n  return items.reduce((sum, item) => sum + item, 0);\n};\n```\n',
                '',
                ''
              )
            }
            className="btn-icon"
            style={{ width: '26px', height: '26px', color: 'var(--accent-cyan)' }}
            title="Syntax Highlighted Code Block (```lang)"
          >
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 700 }}>{'</>'}</span>
          </button>
          {/* Mermaid Diagram Insert Menu */}
          <div ref={mermaidMenuRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setShowMermaidMenu((prev) => !prev)}
              className="btn-icon"
              style={{
                width: 'auto',
                height: '26px',
                padding: '0 6px',
                gap: '3px',
                color: showMermaidMenu ? 'var(--accent-violet)' : 'var(--accent-violet)',
                backgroundColor: showMermaidMenu ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.08)',
                border: '1px solid rgba(139, 92, 246, 0.3)',
              }}
              title="Insert Mermaid Diagram (Flowchart, Sequence, Mindmap...)"
              data-testid="toolbar-mermaid-btn"
            >
              <Workflow size={13} />
              <ChevronDown size={10} style={{ opacity: 0.7 }} />
            </button>

            {showMermaidMenu && (
              <div
                data-testid="mermaid-template-menu"
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: '6px',
                  width: '270px',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid rgba(139, 92, 246, 0.35)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: '0 8px 30px rgba(0, 0, 0, 0.6)',
                  padding: '6px',
                  zIndex: 200,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <div
                  style={{
                    padding: '4px 8px 6px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    color: 'var(--text-tertiary)',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-subtle)',
                    marginBottom: '4px',
                  }}
                >
                  <span>Insert Diagram</span>
                </div>
                {MERMAID_TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.id}
                    onClick={() => {
                      insertFormatting(tmpl.code, '', '');
                      setShowMermaidMenu(false);
                    }}
                    data-testid={`insert-mermaid-${tmpl.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '6px 8px',
                      borderRadius: 'var(--radius-sm)',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: 'var(--text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: '12px',
                      transition: 'background-color 0.1s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'rgba(139, 92, 246, 0.15)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <span style={{ fontSize: '14px' }}>{tmpl.icon}</span>
                    <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                      <span style={{ fontWeight: 500, fontSize: '12px' }}>{tmpl.name}</span>
                      <span
                        style={{
                          fontSize: '10px',
                          color: 'var(--text-tertiary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tmpl.description}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            onClick={() => insertFormatting('- [ ] ', '', 'Task item')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Task List Item (- [ ])"
          >
            <ListTodo size={13} />
          </button>
          <button
            onClick={() => insertFormatting('- ', '', 'List item')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Bullet List Item (- )"
          >
            <List size={13} />
          </button>
          <button
            onClick={() => insertFormatting('> ', '', 'Important quote note')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Blockquote (> )"
          >
            <Quote size={13} />
          </button>
          <button
            onClick={() =>
              insertFormatting(
                '| Feature | Status | Priority |\n| :--- | :---: | ---: |\n| Native Markdown | Done | High |\n| Syntax Highlighting | Done | High |\n',
                '',
                ''
              )
            }
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Markdown Table"
          >
            <Table size={13} />
          </button>
          <button
            onClick={() => insertFormatting('[', '](https://example.com)', 'Link description')}
            className="btn-icon"
            style={{ width: '26px', height: '26px' }}
            title="Hyperlink ([text](url))"
          >
            <LinkIcon size={13} />
          </button>
        </div>
      )}

      {/* Note Body: Single Editor, Split View, or Native Rendered Markdown */}
      {showFindBar && (
        <div
          data-testid="find-replace-bar"
          style={{
            padding: '8px 24px',
            borderBottom: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {/* Find Row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <button
              onClick={() => setShowReplaceRow((prev) => !prev)}
              className="btn-icon"
              style={{ width: '24px', height: '24px', color: 'var(--text-secondary)' }}
              title={showReplaceRow ? 'Hide Replace' : 'Show Replace (Ctrl+H)'}
              aria-label="Toggle Replace"
              data-testid="toggle-replace-btn"
            >
              {showReplaceRow ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '3px 8px',
                flex: '1 1 200px',
                maxWidth: '300px',
              }}
            >
              <Search size={13} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
              <input
                ref={findInputRef}
                type="text"
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setActiveMatchIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (e.shiftKey) {
                      handlePrevMatch();
                    } else {
                      handleNextMatch();
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeFindBar();
                  }
                }}
                placeholder="Find in note..."
                aria-label="Find in note"
                style={{
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  width: '100%',
                }}
              />
            </div>

            {/* Match Case & Whole Word Toggles */}
            <button
              onClick={() => setMatchCase((prev) => !prev)}
              className="btn-icon"
              style={{
                width: '26px',
                height: '26px',
                fontSize: '11px',
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                color: matchCase ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                backgroundColor: matchCase ? 'rgba(6, 182, 212, 0.16)' : undefined,
                border: matchCase ? '1px solid rgba(6, 182, 212, 0.4)' : '1px solid transparent',
              }}
              title="Match Case"
              aria-label="Match Case"
              aria-pressed={matchCase}
              data-testid="find-match-case-btn"
            >
              Aa
            </button>
            <button
              onClick={() => setWholeWord((prev) => !prev)}
              className="btn-icon"
              style={{
                width: '26px',
                height: '26px',
                fontSize: '11px',
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                color: wholeWord ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                backgroundColor: wholeWord ? 'rgba(6, 182, 212, 0.16)' : undefined,
                border: wholeWord ? '1px solid rgba(6, 182, 212, 0.4)' : '1px solid transparent',
              }}
              title="Match Whole Word"
              aria-label="Match Whole Word"
              aria-pressed={wholeWord}
              data-testid="find-whole-word-btn"
            >
              W
            </button>

            {/* Match Counter */}
            <span
              data-testid="find-match-count"
              style={{
                fontSize: '11px',
                color: findQuery && findMatches.length === 0 ? 'var(--accent-rose)' : 'var(--text-tertiary)',
                minWidth: '64px',
                textAlign: 'center',
              }}
            >
              {!findQuery
                ? '0 results'
                : findMatches.length === 0
                ? 'No matches'
                : `${activeMatchIndex + 1} of ${findMatches.length}`}
            </span>

            {/* Previous / Next Match */}
            <button
              onClick={handlePrevMatch}
              disabled={findMatches.length === 0}
              className="btn-icon"
              style={{
                width: '24px',
                height: '24px',
                opacity: findMatches.length > 0 ? 1 : 0.35,
              }}
              title="Previous Match (Shift+Enter)"
              aria-label="Previous Match"
              data-testid="find-prev-btn"
            >
              <ChevronUp size={14} />
            </button>
            <button
              onClick={handleNextMatch}
              disabled={findMatches.length === 0}
              className="btn-icon"
              style={{
                width: '24px',
                height: '24px',
                opacity: findMatches.length > 0 ? 1 : 0.35,
              }}
              title="Next Match (Enter)"
              aria-label="Next Match"
              data-testid="find-next-btn"
            >
              <ChevronDown size={14} />
            </button>

            <button
              onClick={closeFindBar}
              className="btn-icon"
              style={{ width: '24px', height: '24px', marginLeft: 'auto', color: 'var(--text-tertiary)' }}
              title="Close (Esc)"
              aria-label="Close Find Bar"
              data-testid="find-close-btn"
            >
              <X size={14} />
            </button>
          </div>

          {/* Replace Row */}
          {showReplaceRow && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingLeft: '30px', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  backgroundColor: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '3px 8px',
                  flex: '1 1 200px',
                  maxWidth: '300px',
                }}
              >
                <Replace size={13} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleReplaceCurrent();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closeFindBar();
                    }
                  }}
                  placeholder="Replace with..."
                  aria-label="Replace with"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    outline: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '12px',
                    width: '100%',
                  }}
                />
              </div>

              <button
                onClick={handleReplaceCurrent}
                disabled={findMatches.length === 0}
                className="btn btn-ghost"
                style={{
                  fontSize: '11px',
                  padding: '4px 10px',
                  border: '1px solid var(--border-subtle)',
                  opacity: findMatches.length > 0 ? 1 : 0.4,
                  cursor: findMatches.length > 0 ? 'pointer' : 'not-allowed',
                }}
                data-testid="replace-one-btn"
              >
                Replace
              </button>
              <button
                onClick={handleReplaceAll}
                disabled={findMatches.length === 0}
                className="btn btn-ghost"
                style={{
                  fontSize: '11px',
                  padding: '4px 10px',
                  border: '1px solid rgba(6, 182, 212, 0.35)',
                  color: 'var(--accent-cyan)',
                  backgroundColor: 'rgba(6, 182, 212, 0.08)',
                  opacity: findMatches.length > 0 ? 1 : 0.4,
                  cursor: findMatches.length > 0 ? 'pointer' : 'not-allowed',
                }}
                data-testid="replace-all-btn"
              >
                Replace All
              </button>
            </div>
          )}
        </div>
      )}

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Editor Pane (shown in 'edit' or 'split' mode) */}
        {(viewMode === 'edit' || viewMode === 'split') && (
          <div
            style={{
              position: 'relative',
              flex: viewMode === 'split' ? '0 0 50%' : '1',
              padding: '12px 24px 20px 24px',
              overflowY: 'auto',
              borderRight: viewMode === 'split' ? '1px solid var(--border-subtle)' : 'none',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <textarea
              ref={textareaRef}
              value={note.content}
              onChange={handleContentChange}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Write markdown content here... (Type / for slash commands, or use ```lang, - [ ], tables, and links)"
              style={{
                width: '100%',
                flex: 1,
                backgroundColor: 'transparent',
                border: 'none',
                outline: 'none',
                resize: 'none',
                color: 'var(--text-primary)',
                fontSize: '14px',
                lineHeight: '1.7',
                fontFamily: 'var(--font-mono)',
              }}
            />

            {/* Slash Commands (/) Popover Menu */}
            {slashMenuState && (
              <div
                data-testid="slash-command-menu"
                style={{
                  position: 'absolute',
                  bottom: '20px',
                  left: '24px',
                  width: '300px',
                  maxHeight: '260px',
                  overflowY: 'auto',
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid rgba(6, 182, 212, 0.35)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
                  padding: '6px',
                  zIndex: 150,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <div
                  style={{
                    padding: '4px 8px 6px 8px',
                    fontSize: '10px',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-tertiary)',
                    borderBottom: '1px solid var(--border-subtle)',
                    marginBottom: '4px',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Slash Commands</span>
                  <span>/{slashMenuState.query}</span>
                </div>

                {filteredSlashCommands.length === 0 ? (
                  <div style={{ padding: '10px 8px', fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    No matching block for &ldquo;/{slashMenuState.query}&rdquo;
                  </div>
                ) : (
                  filteredSlashCommands.map((cmd, idx) => {
                    const isActive = idx === slashActiveIndex;
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          executeSlashCommand(cmd);
                        }}
                        onMouseEnter={() => setSlashActiveIndex(idx)}
                        data-testid={`slash-item-${cmd.id}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '6px 8px',
                          borderRadius: 'var(--radius-sm)',
                          border: 'none',
                          textAlign: 'left',
                          cursor: 'pointer',
                          backgroundColor: isActive ? 'rgba(6, 182, 212, 0.16)' : 'transparent',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                          {cmd.icon}
                        </span>
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span style={{ fontSize: '12px', fontWeight: 500 }}>{cmd.label}</span>
                          <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                            {cmd.description}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* Native Markdown Preview Pane (shown in 'split' or 'preview' mode) */}
        {(viewMode === 'preview' || viewMode === 'split') && (
          <div
            style={{
              flex: viewMode === 'split' ? '0 0 50%' : '1',
              padding: '14px 24px 24px 24px',
              overflowY: 'auto',
              backgroundColor: viewMode === 'split' ? 'var(--bg-card-hover)' : 'transparent',
            }}
          >
            <MarkdownRenderer content={note.content} onToggleTask={handleToggleTask} />
          </div>
        )}
      </div>

      </>
      )}

      {/* Footer Status Bar */}
      <div
        style={{
          padding: '8px 20px',
          borderTop: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-titlebar)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: 'var(--text-tertiary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span>{wordCount} words</span>
          <span>{charCount} characters</span>
          <span>
            Mode:{' '}
            <strong style={{ color: viewMode === 'edit' ? 'var(--accent-cyan)' : viewMode === 'split' ? 'var(--accent-violet)' : 'var(--accent-emerald)' }}>
              {viewMode.toUpperCase()}
            </strong>
          </span>
          <span>Last modified: {new Date(note.updatedAt).toLocaleTimeString()}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--accent-emerald)' }}>
          <Check size={12} />
          <span>Auto-saved</span>
        </div>
      </div>
    </div>
  );
});
