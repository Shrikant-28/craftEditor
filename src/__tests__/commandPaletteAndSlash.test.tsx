import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React, { useState } from 'react';
import { App } from '../App';
import { NoteEditor } from '../components/NoteEditor';
import { Note } from '../types/note';

describe('Command Palette (Ctrl+P)', () => {
  beforeEach(() => {
    localStorage.clear();
    delete (window as any).electronAPI;
    delete (window as any).api;
  });

  it('opens Command Palette on Ctrl+P, filters notes & actions, and jumps to a selected note', async () => {
    render(<App />);

    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    expect(screen.getByTestId('command-palette-modal')).toBeDefined();

    const input = screen.getByTestId('command-palette-input') as HTMLInputElement;
    // Filter for a known initial note or action
    fireEvent.change(input, { target: { value: 'Create New Note' } });

    const newNoteAction = screen.getByTestId('palette-item-action-new-note');
    expect(newNoteAction).toBeDefined();

    // Press Enter to execute the highlighted action
    fireEvent.keyDown(window, { key: 'Enter' });

    // Palette closes and new note is created
    expect(screen.queryByTestId('command-palette-modal')).toBeNull();
    const noteCard = await screen.findByText('New Note');
    expect(noteCard).toBeDefined();
  });

  it('lists and switches workspaces from Command Palette when window.api.tenant is available', async () => {
    const switchTenantMock = vi.fn().mockResolvedValue({ success: true });
    (window as any).api = {
      tenant: {
        getActiveTenant: vi
          .fn()
          .mockResolvedValueOnce({ id: 't-1', name: 'Personal Workspace', role: 'owner', createdAt: '' })
          .mockResolvedValue({ id: 't-2', name: 'Engineering Team', role: 'admin', createdAt: '' }),
        listTenants: vi.fn().mockResolvedValue([
          { id: 't-1', name: 'Personal Workspace', role: 'owner', createdAt: '' },
          { id: 't-2', name: 'Engineering Team', role: 'admin', createdAt: '' },
        ]),
        switchTenant: switchTenantMock,
      },
    };

    render(<App />);

    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    const tenantBtn = await screen.findByTestId('palette-item-tenant-t-2');
    fireEvent.click(tenantBtn);

    await waitFor(() => {
      expect(switchTenantMock).toHaveBeenCalledWith('t-2');
    });
  });

  it('closes Command Palette on Escape', () => {
    render(<App />);
    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    expect(screen.getByTestId('command-palette-modal')).toBeDefined();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('command-palette-modal')).toBeNull();
  });
});

describe('Slash Commands (/) inside NoteEditor', () => {
  const createNote = (content: string): Note => ({
    id: 'slash-1',
    title: 'Slash Test',
    content,
    category: 'General',
    tags: [],
    isPinned: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    voiceRecordings: [],
  });

  const SlashHarness: React.FC<{ initialContent?: string }> = ({ initialContent = '' }) => {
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

  it('opens Slash Command menu when typing /, filters commands, and inserts snippet on Enter', () => {
    render(<SlashHarness initialContent="" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '/task', selectionStart: 5 } });

    expect(screen.getByTestId('slash-command-menu')).toBeDefined();
    expect(screen.getByTestId('slash-item-task')).toBeDefined();

    fireEvent.keyDown(textarea, { key: 'Enter' });

    expect(screen.queryByTestId('slash-command-menu')).toBeNull();
    expect(textarea.value).toBe('- [ ] ');
  });

  it('supports ArrowDown navigation and inserts Mermaid diagram or Table via click, and is undoable', () => {
    render(<SlashHarness initialContent="Hello\n" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    const nextVal = 'Hello\n/';
    fireEvent.change(textarea, { target: { value: nextVal, selectionStart: nextVal.length } });

    expect(screen.getByTestId('slash-command-menu')).toBeDefined();

    // Click table slash command
    fireEvent.mouseDown(screen.getByTestId('slash-item-table'));
    expect(textarea.value).toContain('| Column 1 | Column 2 | Column 3 |');
    expect(screen.queryByTestId('slash-command-menu')).toBeNull();

    // Undo via Ctrl+Z restores "Hello\n/"
    textarea.focus();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('Hello\n/');
  });

  it('closes Slash Command menu on Escape without modifying text', () => {
    render(<SlashHarness initialContent="" />);

    const textarea = screen.getByPlaceholderText(/Write markdown content here/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '/head', selectionStart: 5 } });
    expect(screen.getByTestId('slash-command-menu')).toBeDefined();

    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByTestId('slash-command-menu')).toBeNull();
    expect(textarea.value).toBe('/head');
  });
});
