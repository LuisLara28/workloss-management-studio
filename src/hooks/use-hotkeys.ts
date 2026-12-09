import { useEffect, useRef } from 'react';

export interface Hotkey {
  /** Examples: 'mod+k', 'mod+shift+l', 'g o' (sequence), '?', '1'. `mod` is Ctrl (or Cmd on macOS). */
  keys: string;
  handler: (e: KeyboardEvent) => void;
  /** Also fire while focus is in a text field (only sensible for modifier combos). */
  allowInInputs?: boolean;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1];
  const mod = parts.includes('mod');
  const shift = parts.includes('shift');
  const alt = parts.includes('alt');
  const pressedMod = e.ctrlKey || e.metaKey;
  if (mod !== pressedMod || alt !== e.altKey) return false;
  if (key === '?') return e.key === '?';
  if (shift !== e.shiftKey) return false;
  return e.key.toLowerCase() === key;
}

/** Global keyboard shortcuts, including two-key sequences such as "g o". */
export function useHotkeys(hotkeys: Hotkey[]) {
  const ref = useRef(hotkeys);
  ref.current = hotkeys;
  const pending = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const typing = isTyping(e.target);
      const now = Date.now();
      for (const h of ref.current) {
        if (typing && !h.allowInInputs) continue;
        const seq = h.keys.split(' ');
        if (seq.length === 2) {
          const [first, second] = seq as [string, string];
          if (pending.current && pending.current.key === first && now - pending.current.at < 900 && matchesCombo(e, second)) {
            pending.current = null;
            e.preventDefault();
            h.handler(e);
            return;
          }
        } else if (matchesCombo(e, h.keys)) {
          e.preventDefault();
          h.handler(e);
          return;
        }
      }
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
        pending.current = { key: e.key.toLowerCase(), at: now };
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
