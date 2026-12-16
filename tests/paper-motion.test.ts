import { describe, expect, it } from 'vitest';
import { PAPER_BACKGROUNDS, isPaperBackground, paperPlayback } from '@/features/motion/paper-model';
import { BACKGROUNDS, BACKGROUND_INFO, SCENE_PARAMS, MotionPrefsSchema, DEFAULT_MOTION, BUILTIN_BACKGROUND_PRESETS } from '@/features/motion/prefs';
import { paintStrength } from '@/features/motion/contrast';

describe('Paper Shaders preferences',()=>{
  it.each(PAPER_BACKGROUNDS)('%s is selectable without changing old defaults',id=>{
    expect(isPaperBackground(id)).toBe(true);
    expect(BACKGROUNDS).toContain(id);
    expect(BACKGROUND_INFO[id].label).toContain('Paper');
    expect(SCENE_PARAMS[id]).toContain('sceneScale');
    expect(MotionPrefsSchema.parse({background:id}).background).toBe(id);
    expect(BUILTIN_BACKGROUND_PRESETS.some(p=>p.settings.background===id)).toBe(true);
    expect(paintStrength(id,true,.5)).toBeNull();
    expect(DEFAULT_MOTION.background).toBe('static');
  });
  it('respects pause, disabled animations and low power',()=>{
    expect(paperPlayback(1,true,false,false)).toBe(.25);
    expect(paperPlayback(1,false,false,false)).toBe(0);
    expect(paperPlayback(1,true,true,false)).toBe(0);
    expect(paperPlayback(1,true,false,true)).toBe(0);
    expect(isPaperBackground('aurora')).toBe(false);
  });
});
