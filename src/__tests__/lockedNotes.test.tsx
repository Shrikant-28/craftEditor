import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React, { useState } from 'react';
import { NoteEditor } from '../components/NoteEditor';
import { NoteList } from '../components/NoteList';
import { Note } from '../types/note';
import { hashPassphrase } from '../utils/noteLock';

const createNote = (id: string, title: string, content: string, extra?: Partial<Note>): Note => ({
  id,
  title,
  content,
  category: 'Private',
  tags: ['secret'],
  isPinned: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  voiceRecordings: [],
  ...extra,
});

const LockedEditorHarness: React.FC<{ initialNote: Note }> = ({ initialNote }) => {
  const [note, setNote] = useState<Note>(initialNote);
  const [unlocked, setUnlocked] = useState<Set<string>>(() => new Set());

  return (
    <NoteEditor
      note={note}
      onUpdateNote={setNote}
      onDeleteNote={vi.fn()}
      categories={['Private', 'General']}
      isNoteUnlocked={!note.isLocked || unlocked.has(note.id)}
      onUnlockNote={(id) => setUnlocked((prev) => new Set(prev).add(id))}
      onLockNote={(id) =>
        setUnlocked((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        })
      }
    />
  );
};

describe('Private / Locked Notes (PIN or Passphrase)', () => {
  it('locks a note with matching PIN/passphrase and validates mismatches', async () => {
    const note = createNote('lock-1', 'Bank Credentials', 'Account: 12345-SECRET');
    render(<LockedEditorHarness initialNote={note} />);

    fireEvent.click(screen.getByTestId('lock-note-btn'));
    expect(screen.getByTestId('set-lock-dialog')).toBeDefined();

    const passInput = screen.getByTestId('set-lock-passphrase-input');
    const confirmInput = screen.getByTestId('set-lock-confirm-input');

    // Mismatch check
    fireEvent.change(passInput, { target: { value: '1234' } });
    fireEvent.change(confirmInput, { target: { value: '9999' } });
    fireEvent.click(screen.getByTestId('confirm-set-lock-btn'));
    expect(screen.getByTestId('set-lock-error').textContent).toContain('do not match');

    // Matching PIN
    fireEvent.change(confirmInput, { target: { value: '1234' } });
    fireEvent.click(screen.getByTestId('confirm-set-lock-btn'));

    // Gate appears and sensitive content is no longer in the DOM
    await waitFor(() => {
      expect(screen.getByTestId('locked-note-gate')).toBeDefined();
    });
    expect(screen.queryByDisplayValue('Account: 12345-SECRET')).toBeNull();
  });

  it('rejects wrong passphrase, unlocks with correct one, and supports Relock and Unlock Forever', async () => {
    const lockHash = await hashPassphrase('my-secret-pin', 'lock-2');
    const note = createNote('lock-2', 'API Keys', 'KEY=super-secret-token', {
      isLocked: true,
      lockHash,
    });

    render(<LockedEditorHarness initialNote={note} />);

    expect(screen.getByTestId('locked-note-gate')).toBeDefined();
    expect(screen.queryByDisplayValue('KEY=super-secret-token')).toBeNull();

    const unlockInput = screen.getByTestId('unlock-passphrase-input');
    fireEvent.change(unlockInput, { target: { value: 'wrong-pin' } });
    fireEvent.click(screen.getByTestId('unlock-note-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('unlock-error').textContent).toContain('Incorrect');
    });

    fireEvent.change(unlockInput, { target: { value: 'my-secret-pin' } });
    fireEvent.click(screen.getByTestId('unlock-note-btn'));

    await waitFor(() => {
      expect(screen.getByDisplayValue('KEY=super-secret-token')).toBeDefined();
    });

    // Relock immediately
    fireEvent.click(screen.getByTestId('relock-note-btn'));
    expect(screen.getByTestId('locked-note-gate')).toBeDefined();

    // Unlock again and remove lock permanently
    fireEvent.change(screen.getByTestId('unlock-passphrase-input'), { target: { value: 'my-secret-pin' } });
    fireEvent.click(screen.getByTestId('unlock-note-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('remove-lock-btn')).toBeDefined();
    });

    fireEvent.click(screen.getByTestId('remove-lock-btn'));
    expect(screen.getByTestId('lock-note-btn')).toBeDefined();
  });

  it('blurs and hides locked note snippet in NoteList sidebar until unlocked', async () => {
    const lockHash = await hashPassphrase('1234', 'lock-3');
    const lockedNote = createNote('lock-3', 'Private Diary', 'Top secret diary entry', {
      isLocked: true,
      lockHash,
    });

    const match = {
      note: lockedNote,
      score: 1,
      highlightedTitle: 'Private Diary',
      highlightedSnippet: 'Top secret diary entry',
      matchedTags: [],
    };

    const { rerender } = render(
      <NoteList
        matches={[match]}
        selectedNoteId="lock-3"
        onSelectNote={vi.fn()}
        onTogglePin={vi.fn()}
        onClearFilters={vi.fn()}
        totalNotes={1}
        unlockedNoteIds={new Set()}
      />
    );

    expect(screen.getByTestId('locked-snippet-lock-3')).toBeDefined();
    expect(screen.queryByText('Top secret diary entry')).toBeNull();

    // When unlocked in session, snippet is visible
    rerender(
      <NoteList
        matches={[match]}
        selectedNoteId="lock-3"
        onSelectNote={vi.fn()}
        onTogglePin={vi.fn()}
        onClearFilters={vi.fn()}
        totalNotes={1}
        unlockedNoteIds={new Set(['lock-3'])}
      />
    );

    expect(screen.queryByTestId('locked-snippet-lock-3')).toBeNull();
    expect(screen.getByText('Top secret diary entry')).toBeDefined();
  });
});
