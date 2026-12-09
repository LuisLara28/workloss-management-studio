import { describe, expect, it } from 'vitest';
import { concentrationGroup } from '@/features/analytics/concentration-model';
describe('concentration screening', () => {
  const p = { orders: 10, ordersWithLoss: 6, recurrenceRate: .6, net: 5000 };
  it('distinguishes four quadrants and insufficient evidence', () => {
    expect(concentrationGroup(p,.5,1000,3)).toBe('recurringHigh');
    expect(concentrationGroup({...p, recurrenceRate:.2, ordersWithLoss:2},.5,1000,3)).toBe('isolatedHigh');
    expect(concentrationGroup({...p,net:500},.5,1000,3)).toBe('recurringLow');
    expect(concentrationGroup({...p,net:-500,recurrenceRate:.1,ordersWithLoss:1},.5,1000,3)).toBe('lowPriority');
    expect(concentrationGroup({...p,orders:1,ordersWithLoss:1,recurrenceRate:1},.5,1000,3)).toBe('insufficient');
  });
  it('includes threshold equality and never treats a no-loss program as recurrent', () => {
    expect(concentrationGroup({...p,recurrenceRate:.5,net:1000},.5,1000,3)).toBe('recurringHigh');
    expect(concentrationGroup({...p,ordersWithLoss:0,recurrenceRate:0,net:0},0,0,3)).toBe('lowPriority');
  });
});
