import { describe, it, expect, beforeEach, afterEach, mock } from 'bun:test';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { StripWidget, formatElapsed, type StripWidgetProps } from './StripWidget';

let setWidgetExpanded: ReturnType<typeof mock>;
let showWidgetMenu: ReturnType<typeof mock>;
let originalElectronAPI: typeof window.electronAPI | undefined;

function renderStrip(overrides: Partial<StripWidgetProps> = {}) {
  const props: StripWidgetProps = {
    widgetRef: createRef<HTMLDivElement>(),
    state: 'idle',
    audioLevel: 0,
    message: null,
    hotkeyLabel: '⌘⇧R',
    appVersion: '0.10.0',
    isDragOver: false,
    recordingStartedAt: Date.now(),
    onToggle: mock(() => {}),
    ...overrides,
  };
  return { props, ...render(<StripWidget {...props} />) };
}

describe('formatElapsed', () => {
  it('formats minutes and zero-padded seconds', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(7_300)).toBe('0:07');
    expect(formatElapsed(65_000)).toBe('1:05');
    expect(formatElapsed(600_000)).toBe('10:00');
  });

  it('never goes negative', () => {
    expect(formatElapsed(-500)).toBe('0:00');
  });
});

describe('StripWidget', () => {
  beforeEach(() => {
    originalElectronAPI = window.electronAPI;
    setWidgetExpanded = mock(() => Promise.resolve({ anchorX: 'left', anchorY: 'top' }));
    showWidgetMenu = mock(() => Promise.resolve(true));
    window.electronAPI = { setWidgetExpanded, showWidgetMenu } as unknown as typeof window.electronAPI;
  });

  afterEach(() => {
    cleanup();
    if (originalElectronAPI !== undefined) window.electronAPI = originalElectronAPI;
  });

  it('shows the hotkey hint when idle', async () => {
    await act(async () => {
      renderStrip();
    });
    expect(screen.getByText('⌘⇧R')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeDefined();
  });

  it('shows a level meter and the elapsed time while recording', async () => {
    await act(async () => {
      renderStrip({ state: 'recording', audioLevel: 0.6, recordingStartedAt: Date.now() - 7_300 });
    });
    expect(screen.getByRole('button', { name: 'Stop recording' })).toBeDefined();
    expect(screen.getByText('0:07')).toBeDefined();
    // 0.6 crosses the first three thresholds (0.15, 0.35, 0.55)
    expect(document.querySelectorAll('.level-bar.on').length).toBe(3);
  });

  it('offers cancel while transcribing', async () => {
    const onToggle = mock(() => {});
    await act(async () => {
      renderStrip({ state: 'transcribing', onToggle });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel transcription' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Working…')).toBeDefined();
  });

  it('shows a clickable error inline and grows the window for it', async () => {
    const onMessageClick = mock(() => {});
    await act(async () => {
      renderStrip({
        message: { text: 'Server overloaded, try again', type: 'error', isRetryable: true, hasErrorDetail: true },
        onMessageClick,
      });
    });
    expect(setWidgetExpanded).toHaveBeenLastCalledWith(true);
    const flash = document.querySelector('.flash-message.error.clickable') as HTMLElement;
    expect(flash).not.toBeNull();
    expect(screen.getByText('(details)')).toBeDefined();
    // A clickable message must not be a window-drag region, or the click is swallowed
    expect(document.querySelector('.strip-body.interactive')).not.toBeNull();
    fireEvent.click(flash);
    expect(onMessageClick).toHaveBeenCalledTimes(1);
  });

  it('shrinks back when the message goes away', async () => {
    const message = { text: 'Copied to clipboard', type: 'success' as const, isRetryable: false, hasErrorDetail: false };
    let view: ReturnType<typeof renderStrip>;
    await act(async () => {
      view = renderStrip({ message });
    });
    expect(setWidgetExpanded).toHaveBeenLastCalledWith(true);
    await act(async () => {
      view.rerender(<StripWidget {...view.props} message={null} />);
    });
    expect(setWidgetExpanded).toHaveBeenLastCalledWith(false);
  });

  it('mirrors the layout when main grew the window leftwards', async () => {
    setWidgetExpanded = mock(() => Promise.resolve({ anchorX: 'right', anchorY: 'top' }));
    window.electronAPI = { setWidgetExpanded, showWidgetMenu } as unknown as typeof window.electronAPI;
    await act(async () => {
      renderStrip({ message: { text: 'Copied to clipboard', type: 'success', isRetryable: false, hasErrorDetail: false } });
    });
    await waitFor(() => {
      expect(document.querySelector('.widget.anchor-right')).not.toBeNull();
    });
  });

  it('opens the widget menu from the ⋮ button and from a right-click', async () => {
    await act(async () => {
      renderStrip();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(showWidgetMenu).toHaveBeenCalledTimes(1);
    fireEvent.contextMenu(document.querySelector('.widget') as HTMLElement);
    expect(showWidgetMenu).toHaveBeenCalledTimes(2);
  });
});
