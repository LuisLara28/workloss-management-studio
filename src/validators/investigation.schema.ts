import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date');

export const NewInvestigationSchema = z.object({
  title: z.string().trim().min(3, 'Write a short title (3 characters or more)').max(200),
  problemDescription: z.string().trim().max(5000).nullable(),
  programId: z.number().int().positive().nullable(),
  machineId: z.number().int().positive().nullable(),
  defectId: z.number().int().positive().nullable(),
  subprogramId: z.number().int().positive().nullable(),
  orderIds: z.array(z.number().int().positive()).max(5000),
  financialImpact: z.number().finite(),
  recurrence: z.enum(['unknown', 'isolated', 'recurrent', 'chronic']),
  detectionDate: isoDate,
  dueDate: isoDate.nullable(),
  ownerName: z.string().trim().max(120).nullable(),
  priority: z.string().min(1),
  sourceType: z.enum(['manual', 'program', 'defect', 'order']),
});

export type NewInvestigation = z.infer<typeof NewInvestigationSchema>;
