import { useEffect, useState, type ReactNode, type RefObject, type MouseEvent as ReactMouseEvent } from 'react';

export type WidgetState = 'idle' | 'recording' | 'transcribing' | 'success';

export interface WidgetFlash {
  text: string;
  type: 'success' | 'error';
  isRetryable: boolean;
  hasErrorDetail: boolean;
}

export interface StripWidgetProps {
  widgetRef: RefObject<HTMLDivElement | null>;
  state: WidgetState;
  /** Smoothed microphone level, 0..1 */
  audioLevel: number;
  message: WidgetFlash | null;
  /** Hotkey already formatted for display, e.g. ⌘⇧R */
  hotkeyLabel: string;
  appVersion: string;
  isDragOver: boolean;
  /** Epoch ms when the current recording started */
  recordingStartedAt: number;
  onToggle: () => void;
  /** Present only when the current message is clickable (retry or details) */
  onMessageClick?: () => void;
}

/** Level thresholds at which each meter bar lights up, quietest first. */
export const METER_THRESHOLDS = [0.15, 0.35, 0.55, 0.75, 0.9];

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function ariaLabelFor(state: WidgetState): string {
  if (state === 'idle' || state === 'success') return 'Start recording';
  if (state === 'recording') return 'Stop recording';
  return 'Cancel transcription';
}

function micTooltip(state: WidgetState, hotkeyLabel: string): string {
  if (state === 'transcribing') return 'Click to cancel';
  return `${state === 'recording' ? 'Stop' : 'Record'} (${hotkeyLabel})`;
}

function useElapsed(active: boolean, startedAt: number): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);
  return formatElapsed(now - startedAt);
}

/**
 * The strip grows sideways while a message is visible. Main keeps the
 * original box in place and reports which edge it grew from, so the mic
 * button stays under the cursor even when the widget is parked at the
 * right edge of the screen.
 */
function useWidgetExpansion(expanded: boolean): 'left' | 'right' {
  const [anchorX, setAnchorX] = useState<'left' | 'right'>('left');
  useEffect(() => {
    let cancelled = false;
    window.electronAPI.setWidgetExpanded?.(expanded).then((result) => {
      if (!cancelled && result) setAnchorX(result.anchorX);
    });
    return () => {
      cancelled = true;
    };
  }, [expanded]);
  return anchorX;
}

function openMenu(e: ReactMouseEvent) {
  e.preventDefault();
  window.electronAPI.showWidgetMenu?.();
}

function MicFace({ state }: { state: WidgetState }) {
  if (state === 'transcribing') {
    return (
      <>
        <span className="spinner" />
        <span className="cancel-icon" aria-hidden="true">✕</span>
      </>
    );
  }
  if (state === 'success') {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14" className="checkmark-icon" aria-hidden="true">
        <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14" aria-hidden="true">
      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
    </svg>
  );
}

function FlashMessage({ message, onClick }: { message: WidgetFlash; onClick?: () => void }) {
  return (
    <div
      className={`flash-message ${message.type}${onClick ? ' clickable' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick() : undefined}
      title={message.text}
    >
      <span className="flash-text">{message.text}</span>
      {message.hasErrorDetail && <span className="detail-hint">(details)</span>}
      {!message.hasErrorDetail && message.isRetryable && <span className="retry-hint">(tap to retry)</span>}
    </div>
  );
}

/**
 * The floating widget: a 112×28 pill — mic button, a status line, and a ⋮
 * menu holding everything that used to be a corner button.
 */
export function StripWidget(props: StripWidgetProps) {
  const { widgetRef, state, audioLevel, message, hotkeyLabel, appVersion, isDragOver, recordingStartedAt, onToggle, onMessageClick } =
    props;
  const elapsed = useElapsed(state === 'recording', recordingStartedAt);
  const anchorX = useWidgetExpansion(Boolean(message));
  const version = appVersion === 'dev' ? 'dev' : appVersion ? `v${appVersion}` : '';

  let status: ReactNode;
  if (message) {
    status = <FlashMessage message={message} onClick={onMessageClick} />;
  } else if (state === 'recording') {
    status = (
      <span className="strip-recording">
        <span className="level-meter" aria-hidden="true">
          {METER_THRESHOLDS.map((threshold) => (
            <span key={threshold} className={`level-bar${audioLevel >= threshold ? ' on' : ''}`} />
          ))}
        </span>
        <span className="strip-elapsed">{elapsed}</span>
      </span>
    );
  } else if (state === 'transcribing') {
    status = <span className="strip-text">Working…</span>;
  } else if (state === 'success') {
    status = <span className="strip-text success">Copied</span>;
  } else {
    status = (
      <span className="strip-text shortcut-hint" title={`Press ${hotkeyLabel} anywhere to record${version ? ` · ${version}` : ''}`}>
        {hotkeyLabel}
      </span>
    );
  }

  return (
    <div
      ref={widgetRef}
      className={`widget ${state}${isDragOver ? ' drag-over' : ''} anchor-${anchorX}`}
      onContextMenu={openMenu}
    >
      <button
        className={`mic-button ${state}`}
        onClick={onToggle}
        aria-label={ariaLabelFor(state)}
        title={micTooltip(state, hotkeyLabel)}
      >
        <MicFace state={state} />
      </button>
      <div className={`strip-body${message && onMessageClick ? ' interactive' : ''}`}>{status}</div>
      <button className="menu-button" onClick={openMenu} aria-label="Open menu" title="Settings, statistics, hide, help">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
    </div>
  );
}
