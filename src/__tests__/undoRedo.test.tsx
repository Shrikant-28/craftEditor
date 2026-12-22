import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React, { useState } from 'react';
import { NoteEditor } from '../components/NoteEditor';
import { Note } from '../types/note';

const createNote = (id: string, title: string, content: string): Note => ({
  id,
  title,
  content,
  category: 'General',
  tags: ['test'],
  isPinned: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  voiceRecordings: [],
});

const EditorHarness: React.FC<{ initialNotes: Note[]; initialId: string }> = ({
  initialNotes,
  initialId,
}) => {
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [activeId, setActiveId] = useState<string>(initialId);

  const activeNote = notes.find((n) => n.id === activeId)!;

  const handleUpdateNote = (updated: Note) => {
    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
  };

  return (
    <div>
      {notes.map((n) => (
        <button key={n.id} onClick={() => setActiveId(n.id)} data-testid={`switch-${n.id}`}>
          {n.title}
        </button>
      ))}
      <NoteEditor
        note={activeNote}
        onUpdateNote={handleUpdateNote}
        onDeleteNote={vi.fn()}
        categories={['General', 'Engineering']}
      />
    </div>
  );
};

describe('Undo & Redo functionality with keyboard shortcuts', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('supports Ctrl+Z to undo and Ctrl+Y / Ctrl+Shift+Z to redo content changes', () => {
    const note = createNote('n1', 'My Note', 'Initial content');
    render(<EditorHarness initialNotes={[note]} initialId="n1" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    const undoBtn = screen.getByTestId('toolbar-undo-btn') as HTMLButtonElement;
    const redoBtn = screen.getByTestId('toolbar-redo-btn') as HTMLButtonElement;

    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);

    fireEvent.change(textarea, { target: { value: 'Initial content + first edit' } });
    fireEvent.change(textarea, { target: { value: 'Initial content + first edit + second edit' } });

    expect(textarea.value).toBe('Initial content + first edit + second edit');
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);

    // Undo once via Ctrl+Z
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('Initial content + first edit');
    expect(redoBtn.disabled).toBe(false);

    // Undo again via Ctrl+Z
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('Initial content');
    expect(undoBtn.disabled).toBe(true);

    // Redo via Ctrl+Y
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(textarea.value).toBe('Initial content + first edit');

    // Redo via Ctrl+Shift+Z
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(textarea.value).toBe('Initial content + first edit + second edit');
    expect(redoBtn.disabled).toBe(true);
  });

  it('supports Cmd+Z and Cmd+Shift+Z on macOS and toolbar Undo/Redo buttons', () => {
    const note = createNote('n1', 'Original Title', 'Body text');
    render(<EditorHarness initialNotes={[note]} initialId="n1" />);

    const titleInput = screen.getByPlaceholderText('Untitled Note...') as HTMLInputElement;
    const undoBtn = screen.getByTestId('toolbar-undo-btn') as HTMLButtonElement;
    const redoBtn = screen.getByTestId('toolbar-redo-btn') as HTMLButtonElement;

    fireEvent.change(titleInput, { target: { value: 'Updated Title' } });
    expect(titleInput.value).toBe('Updated Title');

    // Undo via Cmd+Z
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(titleInput.value).toBe('Original Title');

    // Redo via Cmd+Shift+Z
    fireEvent.keyDown(window, { key: 'z', metaKey: true, shiftKey: true });
    expect(titleInput.value).toBe('Updated Title');

    // Undo via toolbar button
    fireEvent.click(undoBtn);
    expect(titleInput.value).toBe('Original Title');

    // Redo via toolbar button
    fireEvent.click(redoBtn);
    expect(titleInput.value).toBe('Updated Title');
  });

  it('undoes discrete toolbar formatting actions like Bold', () => {
    const note = createNote('n1', 'Format Note', 'Hello');
    render(<EditorHarness initialNotes={[note]} initialId="n1" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 5);

    const boldBtn = screen.getByTitle('Bold (**text**)');
    fireEvent.click(boldBtn);
    expect(textarea.value).toBe('**Hello**');

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('Hello');
  });

  it('maintains independent undo/redo history per note when switching notes', () => {
    const note1 = createNote('n1', 'Note One', 'Content 1');
    const note2 = createNote('n2', 'Note Two', 'Content 2');
    render(<EditorHarness initialNotes={[note1, note2]} initialId="n1" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Content 1 edited' } });

    // Switch to Note 2
    fireEvent.click(screen.getByTestId('switch-n2'));
    expect(textarea.value).toBe('Content 2');
    expect((screen.getByTestId('toolbar-undo-btn') as HTMLButtonElement).disabled).toBe(true);

    // Switch back to Note 1 -> history preserved
    fireEvent.click(screen.getByTestId('switch-n1'));
    expect(textarea.value).toBe('Content 1 edited');
    expect((screen.getByTestId('toolbar-undo-btn') as HTMLButtonElement).disabled).toBe(false);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('Content 1');
  });

  it('does not hijack Ctrl+Z when focus is in an unrelated input like tag input', () => {
    const note = createNote('n1', 'Note', 'Body');
    render(<EditorHarness initialNotes={[note]} initialId="n1" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Body modified' } });

    const tagInput = screen.getByPlaceholderText('+ add tag (Enter)') as HTMLInputElement;
    tagInput.focus();

    fireEvent.keyDown(tagInput, { key: 'z', ctrlKey: true });
    // Note content should remain untouched because focus was in tagInput
    expect(textarea.value).toBe('Body modified');
  });
});
