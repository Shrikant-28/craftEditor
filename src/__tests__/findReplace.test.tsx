import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React, { useState } from 'react';
import { NoteEditor } from '../components/NoteEditor';
import { Note } from '../types/note';

const createNote = (content: string): Note => ({
  id: 'note-find-1',
  title: 'Find Replace Test',
  content,
  category: 'General',
  tags: ['test'],
  isPinned: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  voiceRecordings: [],
});

const FindReplaceHarness: React.FC<{ initialContent: string }> = ({ initialContent }) => {
  const [note, setNote] = useState<Note>(() => createNote(initialContent));
  return (
    <NoteEditor
      note={note}
      onUpdateNote={setNote}
      onDeleteNote={vi.fn()}
      categories={['General']}
    />
  );
};

describe('Find & Replace in Note (Ctrl+F / Ctrl+H)', () => {
  it('opens Find bar on Ctrl+F, counts matches, navigates Next/Prev, and closes on Escape', () => {
    render(<FindReplaceHarness initialContent="Alpha beta alpha ALPHA gamma" />);

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(screen.getByTestId('find-replace-bar')).toBeDefined();

    const findInput = screen.getByPlaceholderText('Find in note...') as HTMLInputElement;
    fireEvent.change(findInput, { target: { value: 'alpha' } });

    const countEl = screen.getByTestId('find-match-count');
    expect(countEl.textContent).toBe('1 of 3');

    fireEvent.click(screen.getByTestId('find-next-btn'));
    expect(countEl.textContent).toBe('2 of 3');

    fireEvent.click(screen.getByTestId('find-next-btn'));
    expect(countEl.textContent).toBe('3 of 3');

    fireEvent.click(screen.getByTestId('find-prev-btn'));
    expect(countEl.textContent).toBe('2 of 3');

    fireEvent.keyDown(findInput, { key: 'Escape' });
    expect(screen.queryByTestId('find-replace-bar')).toBeNull();
  });

  it('supports Match Case (Aa) and Whole Word (W) toggles', () => {
    render(<FindReplaceHarness initialContent="test testing Test TEST" />);

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    const findInput = screen.getByPlaceholderText('Find in note...');
    fireEvent.change(findInput, { target: { value: 'test' } });

    const countEl = screen.getByTestId('find-match-count');
    expect(countEl.textContent).toBe('4 of 4'.replace('4 of 4', '1 of 4'));

    // Enable Whole Word -> excludes "testing"
    fireEvent.click(screen.getByTestId('find-whole-word-btn'));
    expect(countEl.textContent).toBe('1 of 3');

    // Enable Match Case -> only exact lowercase "test"
    fireEvent.click(screen.getByTestId('find-match-case-btn'));
    expect(countEl.textContent).toBe('1 of 1');
  });

  it('opens Find & Replace on Ctrl+H, replaces single and all matches, and integrates with Ctrl+Z Undo', () => {
    render(<FindReplaceHarness initialContent="foo bar foo baz foo" />);

    fireEvent.keyDown(window, { key: 'h', ctrlKey: true });
    const findInput = screen.getByPlaceholderText('Find in note...');
    const replaceInput = screen.getByPlaceholderText('Replace with...');
    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;

    fireEvent.change(findInput, { target: { value: 'foo' } });
    fireEvent.change(replaceInput, { target: { value: 'qux' } });

    // Replace first match
    fireEvent.click(screen.getByTestId('replace-one-btn'));
    expect(textarea.value).toBe('qux bar foo baz foo');

    // Replace all remaining matches
    fireEvent.click(screen.getByTestId('replace-all-btn'));
    expect(textarea.value).toBe('qux bar qux baz qux');

    // Undo Replace All via Ctrl+Z (with focus moved to textarea or window)
    textarea.focus();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('qux bar foo baz foo');

    // Undo first Replace via Ctrl+Z
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('foo bar foo baz foo');
  });
});
