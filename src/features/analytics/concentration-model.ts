export type ConcentrationGroup = 'recurringHigh' | 'isolatedHigh' | 'recurringLow' | 'lowPriority' | 'insufficient';
export const CONCENTRATION_GROUPS: { id: ConcentrationGroup; label: string }[] = [
  { id: 'recurringHigh', label: 'Recurring high loss' },
  { id: 'isolatedHigh', label: 'Low recurrence / high loss' },
  { id: 'recurringLow', label: 'Recurring low loss' },
  { id: 'lowPriority', label: 'Low priority' },
  { id: 'insufficient', label: 'Insufficient history' },
];
/** Screening only; low recurrence is not proof of an isolated spike. */
export function concentrationGroup(p: { orders: number; ordersWithLoss: number; recurrenceRate: number; net: number }, recurrence: number, cost: number, minOrders: number): ConcentrationGroup {
  if (p.orders < minOrders) return 'insufficient';
  const frequent = p.ordersWithLoss > 0 && p.recurrenceRate >= recurrence;
  const high = p.net > 0 && p.net >= cost;
  return high ? (frequent ? 'recurringHigh' : 'isolatedHigh') : (frequent ? 'recurringLow' : 'lowPriority');
}
