import { describe,expect,it } from 'vitest';
import { findingWindow,isCurrentFinding } from '@/services/assistant/presentation';

describe('MORI global finding presentation',()=>{
  it('uses the finding own period, never a page period',()=>{
    expect(findingWindow({range:{from:'2026-11-18',to:'2026-12-15'}},s=>s)).toBe('2026-11-18 – 2026-12-15');
    expect(findingWindow({range:null},s=>s)).toBe('No fixed date range');
  });
  it('removes stale announcements when findings are resolved or numbers change',()=>{
    const note={id:'a',fingerprint:'one'};
    expect(isCurrentFinding(note,[note])).toBe(true);
    expect(isCurrentFinding(note,[{id:'a',fingerprint:'two'}])).toBe(false);
    expect(isCurrentFinding(note,[])).toBe(false);
  });
});
