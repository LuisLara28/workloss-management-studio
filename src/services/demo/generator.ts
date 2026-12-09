/**
 * Synthetic, reproducible demo dataset: 90 days of production on Flame 1, Flame 2 and Bake,
 * with recurrent defects, isolated high-impact events, investigations, overdue actions and
 * improvement projects with estimated and verified savings. Every row is inserted with is_demo = 1.
 */
import { shiftISO } from '@/utils/dates';
import { createRng, type Rng } from './prng';

export const DEMO_DAYS = 90;
export const DEMO_SEED = 20261201;

type Process = 'flame' | 'bake';

interface ProgramProfile {
  code: string;
  name: string;
  customer: string;
  cls: string;
  machines: readonly (readonly [string, number])[];
  baseRate: number;
  unitCost: number;
  volume: number;
  setups: string[];
  defects: readonly (readonly [string, number])[];
  /** Fraction of flame orders that continue to the bake oven. */
  bakeShare?: number;
}

const MACHINES = [
  { code: 'SLF01', name: 'Flame 1', processType: 'flame' as Process, displayOrder: 1 },
  { code: 'SLF02', name: 'Flame 2', processType: 'flame' as Process, displayOrder: 2 },
  { code: 'SLO01', name: 'Bake Oven', processType: 'bake' as Process, displayOrder: 3 },
];

const CLASSES = [
  { code: 'P', name: 'Class P' },
  { code: 'D', name: 'Class D' },
  { code: 'L', name: 'Class L' },
  { code: 'T', name: 'Class T' },
  { code: 'N', name: 'Class N' },
];

const DEFECTS: { code: string; category: string; exclude?: boolean }[] = [
  { code: 'CREASES', category: 'Process' },
  { code: 'DIRT', category: 'Process' },
  { code: 'PLIES NOT ALIGNED', category: 'Process' },
  { code: 'START-UP/STOP', category: 'Operational losses' },
  { code: 'FABRIC SEAM/SPLICE', category: 'Non-process' },
  { code: 'WRINKLES', category: 'Process' },
  { code: 'DELAMINATION', category: 'Process' },
  { code: 'BURN THROUGH', category: 'Process' },
  { code: 'GLUE SPOTS', category: 'Process' },
  { code: 'EDGE CURL', category: 'Process' },
  { code: 'FOAM VOIDS', category: 'Material' },
  { code: 'SAMPLE AREAS', category: 'Operational losses' },
];

const PROGRAMS: ProgramProfile[] = [
  { code: 'AX210-DOOR-INSERT', name: 'AX210 Door Insert', customer: 'Northwind Auto', cls: 'P', machines: [['SLF01', 0.7], ['SLF02', 0.3]], baseRate: 0.016, unitCost: 9.4, volume: 1.3, setups: ['FS-4101', 'FS-4102'], defects: [['CREASES', 4], ['DIRT', 2], ['FABRIC SEAM/SPLICE', 1]] },
  { code: 'BR44-HEADLINER', name: 'BR44 Headliner', customer: 'Kestrel Motors', cls: 'D', machines: [['SLF02', 0.85], ['SLF01', 0.15]], baseRate: 0.042, unitCost: 6.8, volume: 1.4, setups: ['FS-4210', 'FS-4211', 'FS-4212'], defects: [['PLIES NOT ALIGNED', 7], ['WRINKLES', 2], ['START-UP/STOP', 1]] },
  { code: 'CN09-CONSOLE-LID', name: 'CN09 Console Lid', customer: 'Northwind Auto', cls: 'P', machines: [['SLF01', 0.6], ['SLF02', 0.4]], baseRate: 0.021, unitCost: 12.1, volume: 0.8, setups: ['FS-4301'], defects: [['GLUE SPOTS', 3], ['DIRT', 2]] },
  { code: 'DV31-SEAT-BACK', name: 'DV31 Seat Back', customer: 'Halden Group', cls: 'L', machines: [['SLF01', 0.5], ['SLF02', 0.5]], baseRate: 0.019, unitCost: 8.2, volume: 1.1, setups: ['FS-4401', 'FS-4402'], defects: [['FOAM VOIDS', 3], ['CREASES', 2]] },
  { code: 'EK77-PILLAR-TRIM', name: 'EK77 Pillar Trim', customer: 'Kestrel Motors', cls: 'T', machines: [['SLF02', 0.7], ['SLF01', 0.3]], baseRate: 0.024, unitCost: 7.5, volume: 0.9, setups: ['FS-4501'], defects: [['EDGE CURL', 2], ['START-UP/STOP', 3]] },
  { code: 'FL12-ARMREST', name: 'FL12 Armrest', customer: 'Halden Group', cls: 'P', machines: [['SLF01', 0.8], ['SLF02', 0.2]], baseRate: 0.012, unitCost: 13.6, volume: 0.6, setups: ['FS-4601'], defects: [['DIRT', 2], ['CREASES', 1]] },
  { code: 'GT58-SUNVISOR', name: 'GT58 Sun Visor', customer: 'Orbis Mobility', cls: 'N', machines: [['SLF01', 0.55], ['SLF02', 0.45]], baseRate: 0.009, unitCost: 10.9, volume: 0.7, setups: ['FS-4701', 'FS-4702'], defects: [['DELAMINATION', 1], ['DIRT', 1]] },
  { code: 'HM23-PACKAGE-TRAY', name: 'HM23 Package Tray', customer: 'Orbis Mobility', cls: 'D', machines: [['SLF02', 0.6], ['SLF01', 0.4]], baseRate: 0.028, unitCost: 5.9, volume: 1.0, setups: ['FS-4801'], defects: [['WRINKLES', 3], ['BURN THROUGH', 1]] },
  { code: 'JR05-LIFTGATE', name: 'JR05 Liftgate Trim', customer: 'Kestrel Motors', cls: 'L', machines: [['SLF01', 0.9], ['SLF02', 0.1]], baseRate: 0.026, unitCost: 8.8, volume: 0.9, setups: ['FS-4901', 'FS-4902'], defects: [['START-UP/STOP', 4], ['EDGE CURL', 2]], bakeShare: 0.8 },
  { code: 'KS66-DOOR-UPPER', name: 'KS66 Door Upper', customer: 'Northwind Auto', cls: 'N', machines: [['SLF02', 0.65], ['SLF01', 0.35]], baseRate: 0.022, unitCost: 11.3, volume: 0.8, setups: ['FS-5001'], defects: [['WRINKLES', 3], ['CREASES', 2]], bakeShare: 0.6 },
  { code: 'LP40-KNEE-BOLSTER', name: 'LP40 Knee Bolster', customer: 'Halden Group', cls: 'T', machines: [['SLF01', 0.5], ['SLF02', 0.5]], baseRate: 0.015, unitCost: 9.9, volume: 0.6, setups: ['FS-5101'], defects: [['BURN THROUGH', 2], ['DIRT', 2]] },
  { code: 'MX18-CARGO-TRIM', name: 'MX18 Cargo Trim', customer: 'Orbis Mobility', cls: 'P', machines: [['SLF02', 0.5], ['SLF01', 0.5]], baseRate: 0.018, unitCost: 4.9, volume: 1.0, setups: ['FS-5201'], defects: [['FABRIC SEAM/SPLICE', 2], ['CREASES', 2]] },
];

const COMPONENTS = [
  ['FAB', 0.56],
  ['FOAM', 0.3],
  ['SCRIM', 0.14],
] as const;

export interface DemoOrder {
  orderNumber: string;
  stockItem: string;
  program: string;
  subprogram: string;
  machine: string;
  cls: string;
  date: string;
  shift: 'Day' | 'Night';
  produced: number;
  rejected: number;
  processStep: 'primary' | 'consecutive';
  upstream: string | null;
}

export interface DemoWorkloss {
  order: string;
  component: string;
  fgc: number;
  net: number;
  preLam: number;
  unexplainedCost: number;
  unexplainedQty: number;
}

export interface DemoDefect {
  order: string;
  defect: string;
  date: string;
  quantity: number;
  cost: number;
  hash: string;
}

export interface DemoInvestigation {
  ref: string;
  title: string;
  program: string | null;
  machine: string | null;
  defect: string | null;
  problem: string;
  impact: number;
  recurrence: 'isolated' | 'recurrent' | 'chronic' | 'unknown';
  detection: string;
  owner: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  status: 'new' | 'under_investigation' | 'root_cause_identified' | 'action_required' | 'in_validation' | 'closed' | 'reopened';
  rootCause: string | null;
  containment: string | null;
  corrective: string | null;
  preventive: string | null;
  validationCriteria: string | null;
  validationResults: string | null;
  due: string;
  closure: string | null;
  orders: string[];
  analysis: Record<string, unknown>;
}

export interface DemoProject {
  ref: string;
  name: string;
  description: string;
  objective: string;
  sponsor: string;
  owner: string;
  team: string[];
  department: string;
  priority: DemoInvestigation['priority'];
  status: 'idea' | 'planned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled';
  methodology: 'pdca' | 'dmaic';
  phase: string;
  start: string;
  target: string;
  progress: number;
  baseline: number;
  targetValue: number;
  actual: number | null;
  unit: string;
  risks: string;
  lessons: string | null;
  investigations: string[];
  milestones: { title: string; due: string; status: 'pending' | 'in_progress' | 'done' | 'missed'; completed: string | null }[];
  savings: { period: string; kind: 'estimated' | 'verified'; amount: number; verifiedDate: string | null; basis: string }[];
}

export interface DemoAction {
  ref: string;
  title: string;
  description: string;
  investigation: string | null;
  project: string | null;
  program: string | null;
  machine: string | null;
  department: string;
  owner: string;
  priority: DemoInvestigation['priority'];
  status: 'backlog' | 'pending' | 'in_progress' | 'blocked' | 'in_validation' | 'completed' | 'cancelled';
  created: string;
  start: string | null;
  due: string | null;
  completion: string | null;
  progress: number;
  expected: string;
  verification: string;
  actual: string | null;
  effectiveness: 'pending' | 'effective' | 'not_effective';
  subtasks: { title: string; done: boolean }[];
  dependsOn: string[];
}

export interface DemoDataset {
  seed: number;
  anchorDate: string;
  firstDate: string;
  departments: string[];
  owners: { name: string; department: string }[];
  machines: typeof MACHINES;
  classes: typeof CLASSES;
  defects: { code: string; category: string; exclude: boolean }[];
  programs: { code: string; name: string; customer: string; subprograms: string[] }[];
  orders: DemoOrder[];
  workloss: DemoWorkloss[];
  defectRecords: DemoDefect[];
  target: { rate: number; amount: number };
  investigations: DemoInvestigation[];
  actions: DemoAction[];
  projects: DemoProject[];
  comments: { entity: 'investigation' | 'action'; ref: string; author: string; body: string; date: string }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function splitComponents(rng: Rng, total: number): number[] {
  const weights = COMPONENTS.map(([, w]) => w * rng.range(0.85, 1.15));
  const sum = weights.reduce((s, w) => s + w, 0);
  return weights.map((w) => (total * w) / sum);
}

/** Generates the dataset. `anchorDate` is the last production day; the window covers 90 days. */
export function generateDemoDataset(anchorDate: string, seed = DEMO_SEED): DemoDataset {
  const rng = createRng(seed);
  const firstDate = shiftISO(anchorDate, -(DEMO_DAYS - 1));
  const day = (offsetFromAnchor: number) => shiftISO(anchorDate, offsetFromAnchor);
  const month = (offsetMonths: number) => {
    const [y, m] = anchorDate.split('-').map(Number) as [number, number];
    const d = new Date(y, m - 1 + offsetMonths, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  const orders: DemoOrder[] = [];
  const workloss: DemoWorkloss[] = [];
  const defectRecords: DemoDefect[] = [];
  let seq = 0;
  const nextOrder = () => `DM-${String(26_000_001 + seq++)}`;

  const unitCostOf = new Map(PROGRAMS.map((p) => [p.code, p.unitCost]));
  // Isolated high-impact event: GT58 sun visor, one order on day −37.
  const isolatedDay = day(-37);
  // BR44 ply alignment improves after the corrective action (day −20).
  const improvementDay = day(-20);

  const addDefects = (order: DemoOrder, cost: number, profile: readonly (readonly [string, number])[], forced?: string) => {
    if (cost <= 0) return 0;
    const n = forced ? 1 : rng.int(1, Math.min(3, profile.length));
    const picks = forced ? [forced] : Array.from({ length: n }, () => rng.weighted(profile));
    const unique = [...new Set(picks)];
    const shares = unique.map(() => rng.range(0.4, 1));
    const total = shares.reduce((s, x) => s + x, 0);
    let qty = 0;
    unique.forEach((defect, i) => {
      const c = r2((cost * (shares[i] ?? 0)) / total);
      const q = r3(c / (unitCostOf.get(order.program) ?? 8));
      qty += q;
      defectRecords.push({ order: order.orderNumber, defect, date: order.date, quantity: q, cost: c, hash: `demo:${order.orderNumber}:${defect}` });
    });
    if (rng.chance(0.06)) {
      const c = r2(rng.range(2, 18));
      defectRecords.push({ order: order.orderNumber, defect: 'SAMPLE AREAS', date: order.date, quantity: r3(c / 8), cost: c, hash: `demo:${order.orderNumber}:SAMPLE AREAS` });
    }
    return qty;
  };

  for (let d = 0; d < DEMO_DAYS; d++) {
    const date = shiftISO(firstDate, d);
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const capacity = weekday === 0 ? 0.25 : weekday === 6 ? 0.6 : 1;
    for (const machine of ['SLF01', 'SLF02']) {
      const runs = Math.max(0, Math.round(rng.normal(4.6 * capacity, 1)));
      for (let i = 0; i < runs; i++) {
        const candidates = PROGRAMS.map((p) => {
          const w = p.machines.find(([m]) => m === machine)?.[1] ?? 0;
          return [p, w * p.volume] as const;
        }).filter(([, w]) => w > 0);
        const p = rng.weighted(candidates);
        const produced = r3(rng.range(320, 2600) * p.volume);
        const fgc = produced * p.unitCost;
        let rate = rng.normal(p.baseRate * (machine === 'SLF02' ? 1.12 : 1), p.baseRate * 0.55);
        let forcedDefect: string | undefined;
        if (p.code === 'BR44-HEADLINER' && machine === 'SLF02') {
          rate += date >= improvementDay ? 0.004 : 0.022;
          forcedDefect = rng.chance(0.7) ? 'PLIES NOT ALIGNED' : undefined;
        }
        if (p.code === 'GT58-SUNVISOR' && date === isolatedDay && i === 0) {
          rate = 0.27;
          forcedDefect = 'DELAMINATION';
        }
        if (p.code === 'JR05-LIFTGATE' && rng.chance(0.25)) rate += 0.03;
        rate = Math.max(rate, -0.012);
        const order: DemoOrder = {
          orderNumber: nextOrder(),
          stockItem: `${p.code.slice(0, 4)}-${rng.int(100, 999)}`,
          program: p.code,
          subprogram: rng.pick(p.setups),
          machine,
          cls: p.cls,
          date,
          shift: rng.chance(0.55) ? 'Day' : 'Night',
          produced,
          rejected: 0,
          processStep: 'primary',
          upstream: null,
        };
        const net = fgc * rate;
        const unexplainedShare = rng.range(-0.08, 0.32);
        const parts = splitComponents(rng, fgc);
        const netParts = splitComponents(rng, net);
        COMPONENTS.forEach(([component], k) => {
          const n = netParts[k] ?? 0;
          workloss.push({
            order: order.orderNumber,
            component,
            fgc: r2(parts[k] ?? 0),
            net: r2(n),
            preLam: 0,
            unexplainedCost: r2(n * unexplainedShare),
            unexplainedQty: r3((n * unexplainedShare) / p.unitCost),
          });
        });
        order.rejected = addDefects(order, net * (1 - unexplainedShare), p.defects, forcedDefect);
        orders.push(order);

        // Consecutive process: some orders continue to the bake oven the next day.
        if (p.bakeShare && rng.chance(p.bakeShare)) {
          const bakeDate = d + 1 < DEMO_DAYS ? shiftISO(date, 1) : date;
          const bakeProduced = r3(produced * rng.range(0.95, 0.995));
          const bakeFgc = fgc * rng.range(1.08, 1.16);
          const laminatedValue = fgc * 0.98;
          const bakeBase = bakeFgc - laminatedValue;
          let bakeRate = Math.max(-0.01, rng.normal(0.035, 0.02));
          if (p.code === 'JR05-LIFTGATE' && rng.chance(0.2)) bakeRate += 0.06;
          const bakeNet = bakeBase * bakeRate;
          const bake: DemoOrder = {
            orderNumber: nextOrder(),
            stockItem: `${order.stockItem}BK`,
            program: p.code,
            subprogram: order.subprogram,
            machine: 'SLO01',
            cls: p.cls,
            date: bakeDate,
            shift: rng.chance(0.5) ? 'Day' : 'Night',
            produced: bakeProduced,
            rejected: 0,
            processStep: 'consecutive',
            upstream: order.orderNumber,
          };
          const bakeUnexplained = rng.range(0, 0.3);
          workloss.push({
            order: bake.orderNumber,
            component: `${order.stockItem}-LAM`,
            fgc: r2(bakeFgc),
            net: r2(bakeNet),
            // The raw Pre-Lam allocation includes the Net Workloss (see CALCULATIONS.md).
            preLam: r2(laminatedValue + bakeNet),
            unexplainedCost: r2(bakeNet * bakeUnexplained),
            unexplainedQty: r3((bakeNet * bakeUnexplained) / p.unitCost),
          });
          bake.rejected = addDefects(bake, bakeNet * (1 - bakeUnexplained), [['EDGE CURL', 3], ['WRINKLES', 1]]);
          orders.push(bake);
        }
      }
    }
  }

  const totalFgc = workloss.reduce((s, w) => s + w.fgc, 0);
  const monthlyFgc = (totalFgc / DEMO_DAYS) * 30;
  const target = { rate: 0.022, amount: Math.round((monthlyFgc * 0.022) / 100) * 100 };

  const findOrders = (program: string, machine?: string, defect?: string, limit = 4) => {
    const withDefect = defect ? new Set(defectRecords.filter((x) => x.defect === defect).map((x) => x.order)) : null;
    return orders
      .filter((o) => o.program === program && (!machine || o.machine === machine) && (!withDefect || withDefect.has(o.orderNumber)))
      .slice(-limit)
      .map((o) => o.orderNumber);
  };

  const investigations: DemoInvestigation[] = [
    {
      ref: 'I1', title: 'Ply misalignment on BR44 headliner at Flame 2', program: 'BR44-HEADLINER', machine: 'SLF02', defect: 'PLIES NOT ALIGNED',
      problem: 'Light scrim narrows during lamination and the plies drift out of alignment on Flame 2. Loss repeats on most BR44 runs.',
      impact: 18400, recurrence: 'chronic', detection: day(-62), owner: 'Ana Ortiz', priority: 'high', status: 'in_validation',
      rootCause: 'Scrim tension on the B-side unwinder is too low for the narrow light scrim, so the web necks before the nip.',
      containment: '100 % edge inspection on BR44 rolls at Flame 2 until the fix is validated.',
      corrective: 'Raise B-side tension from 16 to 17 lb and re-center the B guider; update the flame setup sheet.',
      preventive: 'Add scrim width to the incoming inspection checklist.',
      validationCriteria: 'BR44 Workloss Rate on Flame 2 below 2.5 % for 10 consecutive runs.',
      validationResults: null, due: day(-6), closure: null, orders: findOrders('BR44-HEADLINER', 'SLF02', 'PLIES NOT ALIGNED'),
      analysis: {
        fiveWhys: [
          'Why is there ply misalignment? The scrim is narrower than the fabric at the nip.',
          'Why is the scrim narrower? It necks down under tension during unwinding.',
          'Why does it neck down? B-side tension is set for the heavier scrim.',
          'Why was the setting not changed? The flame setup sheet has one tension value for both scrims.',
          'Why is there one value? The setup sheet was not revised when the light scrim was introduced.',
        ],
      },
    },
    {
      ref: 'I2', title: 'Delamination event on GT58 sun visor', program: 'GT58-SUNVISOR', machine: null, defect: 'DELAMINATION',
      problem: 'A single GT58 order lost more than a quarter of its value to delamination. Other GT58 runs are normal.',
      impact: 6100, recurrence: 'isolated', detection: day(-36), owner: 'Daniel Reyes', priority: 'medium', status: 'root_cause_identified',
      rootCause: 'Burner gas pressure dropped during a supply changeover; flame temperature fell below the bonding window.',
      containment: 'Quarantined the affected rolls.', corrective: null, preventive: null,
      validationCriteria: null, validationResults: null, due: day(5), closure: null, orders: findOrders('GT58-SUNVISOR', undefined, 'DELAMINATION', 1),
      analysis: {},
    },
    {
      ref: 'I3', title: 'Winder creases on AX210 door insert', program: 'AX210-DOOR-INSERT', machine: 'SLF01', defect: 'CREASES',
      problem: 'Creases appear at the winder on AX210 rolls, mostly on the first 50 yards.', impact: 5200, recurrence: 'recurrent',
      detection: day(-48), owner: 'Carla Méndez', priority: 'medium', status: 'in_validation',
      rootCause: 'Winder B speed ratio lower than winder A.', containment: 'Rewind affected rolls.',
      corrective: 'Match winder B ratio to winder A (0.990 → 1.020).', preventive: 'Lock ratio in the recipe.',
      validationCriteria: 'No crease defects on 8 consecutive AX210 runs.', validationResults: null, due: day(10), closure: null,
      orders: findOrders('AX210-DOOR-INSERT', 'SLF01', 'CREASES'), analysis: {},
    },
    {
      ref: 'I4', title: 'Dirt contamination from Flame 1 burner area', program: null, machine: 'SLF01', defect: 'DIRT',
      problem: 'Dirt marks on several programs traced to the Flame 1 burner hood.', impact: 3900, recurrence: 'recurrent',
      detection: day(-80), owner: 'Ana Ortiz', priority: 'medium', status: 'closed',
      rootCause: 'Burner hood cleaning was not part of the weekly maintenance routine.', containment: 'Immediate hood cleaning.',
      corrective: 'Weekly hood cleaning added to the TPM checklist.', preventive: 'Visual standard at the machine.',
      validationCriteria: 'Dirt cost on Flame 1 down 50 % over 4 weeks.', validationResults: 'Dirt cost down 63 % over 4 weeks.',
      due: day(-40), closure: day(-41), orders: findOrders('FL12-ARMREST', 'SLF01', 'DIRT', 2), analysis: {},
    },
    {
      ref: 'I5', title: 'Start-up scrap on JR05 liftgate', program: 'JR05-LIFTGATE', machine: 'SLF01', defect: 'START-UP/STOP',
      problem: 'JR05 runs lose material at start-up and after stops, and some bake orders show the same pattern.', impact: 7300,
      recurrence: 'recurrent', detection: day(-25), owner: 'Daniel Reyes', priority: 'high', status: 'under_investigation',
      rootCause: null, containment: 'Operators log start-up length per run.', corrective: null, preventive: null,
      validationCriteria: null, validationResults: null, due: day(-2), closure: null, orders: findOrders('JR05-LIFTGATE', 'SLF01', 'START-UP/STOP', 3),
      analysis: {
        ishikawa: {
          Method: ['No standard start-up sequence'],
          Machine: ['Burner ignition delay'],
          Material: ['Foam thickness variation'],
          Man: ['Different practice per crew'],
          Measurement: ['Start-up length not recorded'],
          Environment: [],
        },
      },
    },
    {
      ref: 'I6', title: 'Edge curl at bake oven exit', program: 'KS66-DOOR-UPPER', machine: 'SLO01', defect: 'EDGE CURL',
      problem: 'Edge curl after baking on KS66 and JR05 material.', impact: 2400, recurrence: 'unknown', detection: day(-6),
      owner: 'Carla Méndez', priority: 'low', status: 'new', rootCause: null, containment: null, corrective: null, preventive: null,
      validationCriteria: null, validationResults: null, due: day(14), closure: null, orders: findOrders('KS66-DOOR-UPPER', 'SLO01', 'EDGE CURL', 2), analysis: {},
    },
    {
      ref: 'I7', title: 'Glue spots on CN09 console lid', program: 'CN09-CONSOLE-LID', machine: null, defect: 'GLUE SPOTS',
      problem: 'Adhesive spots on the A-surface of CN09 lids.', impact: 2100, recurrence: 'recurrent', detection: day(-70),
      owner: 'Ana Ortiz', priority: 'low', status: 'closed', rootCause: 'Worn doctor blade on the adhesive station.',
      containment: 'Blade replaced.', corrective: 'Blade replacement every 2 weeks.', preventive: 'Blade change logged in TPM.',
      validationCriteria: 'No glue spots for 3 weeks.', validationResults: 'No glue spots for 4 weeks.', due: day(-45), closure: day(-47),
      orders: findOrders('CN09-CONSOLE-LID', undefined, 'GLUE SPOTS', 2), analysis: {},
    },
    {
      ref: 'I8', title: 'Wrinkles returning on KS66 door upper', program: 'KS66-DOOR-UPPER', machine: 'SLF02', defect: 'WRINKLES',
      problem: 'Wrinkles came back three weeks after the spreader roll change.', impact: 3300, recurrence: 'recurrent',
      detection: day(-55), owner: 'Daniel Reyes', priority: 'medium', status: 'reopened', rootCause: 'Spreader roll bow setting drifts.',
      containment: 'Check bow at every changeover.', corrective: 'Spreader roll replaced.', preventive: null,
      validationCriteria: 'No wrinkle defects for 4 weeks.', validationResults: 'Wrinkles reappeared after 3 weeks.', due: day(-1), closure: null,
      orders: findOrders('KS66-DOOR-UPPER', 'SLF02', 'WRINKLES', 3), analysis: {},
    },
  ];

  const projects: DemoProject[] = [
    {
      ref: 'P1', name: 'Flame 2 ply alignment upgrade', description: 'Reduce ply misalignment loss on Flame 2 headliner programs.',
      objective: 'Bring BR44 Workloss Rate on Flame 2 from 6.4 % to 2.5 %.', sponsor: 'Plant Manager', owner: 'Ana Ortiz',
      team: ['Ana Ortiz', 'Daniel Reyes', 'Carla Méndez'], department: 'Process Engineering', priority: 'high', status: 'in_progress',
      methodology: 'dmaic', phase: 'Control', start: day(-70), target: day(30), progress: 70, baseline: 0.064, targetValue: 0.025, actual: 0.031, unit: 'rate',
      risks: 'Scrim supplier may change width tolerance.', lessons: null, investigations: ['I1'],
      milestones: [
        { title: 'Define and measure baseline', due: day(-60), status: 'done', completed: day(-61) },
        { title: 'Root cause confirmed', due: day(-40), status: 'done', completed: day(-38) },
        { title: 'Tension change implemented', due: day(-20), status: 'done', completed: day(-20) },
        { title: 'Ten validation runs', due: day(7), status: 'in_progress', completed: null },
        { title: 'Control plan signed off', due: day(30), status: 'pending', completed: null },
      ],
      savings: [
        { period: month(-2), kind: 'estimated', amount: 6200, verifiedDate: null, basis: 'Baseline loss × expected reduction' },
        { period: month(-1), kind: 'estimated', amount: 6200, verifiedDate: null, basis: 'Baseline loss × expected reduction' },
        { period: month(-1), kind: 'verified', amount: 4800, verifiedDate: day(-3), basis: 'Actual Net Workloss vs baseline' },
        { period: month(0), kind: 'estimated', amount: 6200, verifiedDate: null, basis: 'Baseline loss × expected reduction' },
      ],
    },
    {
      ref: 'P2', name: 'Start-up scrap reduction', description: 'Standardize start-up and restart sequences on both flame lines.',
      objective: 'Cut START-UP/STOP cost by 40 %.', sponsor: 'Plant Manager', owner: 'Daniel Reyes', team: ['Daniel Reyes', 'Ana Ortiz'],
      department: 'Production', priority: 'high', status: 'in_progress', methodology: 'pdca', phase: 'Do', start: day(-30), target: day(45),
      progress: 35, baseline: 9100, targetValue: 5460, actual: null, unit: 'USD / month', risks: 'Crew turnover on night shift.', lessons: null,
      investigations: ['I5'],
      milestones: [
        { title: 'Current start-up practice documented', due: day(-15), status: 'done', completed: day(-16) },
        { title: 'Standard sequence trial', due: day(-1), status: 'missed', completed: null },
        { title: 'Roll-out to all crews', due: day(30), status: 'pending', completed: null },
      ],
      savings: [
        { period: month(0), kind: 'estimated', amount: 3600, verifiedDate: null, basis: '40 % of baseline start-up cost' },
        { period: month(1), kind: 'estimated', amount: 3600, verifiedDate: null, basis: '40 % of baseline start-up cost' },
      ],
    },
    {
      ref: 'P3', name: 'Burner hood maintenance standard', description: 'TPM standard for burner hood cleaning on Flame 1 and Flame 2.',
      objective: 'Halve dirt-related loss.', sponsor: 'Plant Manager', owner: 'Ana Ortiz', team: ['Ana Ortiz', 'Carla Méndez'],
      department: 'Maintenance', priority: 'medium', status: 'completed', methodology: 'pdca', phase: 'Act', start: day(-85), target: day(-35),
      progress: 100, baseline: 3100, targetValue: 1550, actual: 1150, unit: 'USD / month', risks: 'None open.',
      lessons: 'Visual standards at the machine worked better than the written procedure alone.', investigations: ['I4'],
      milestones: [
        { title: 'Cleaning standard written', due: day(-70), status: 'done', completed: day(-72) },
        { title: 'Standard added to TPM', due: day(-50), status: 'done', completed: day(-52) },
        { title: 'Four-week check', due: day(-36), status: 'done', completed: day(-36) },
      ],
      savings: [
        { period: month(-2), kind: 'estimated', amount: 1500, verifiedDate: null, basis: 'Half of baseline dirt cost' },
        { period: month(-2), kind: 'verified', amount: 1900, verifiedDate: day(-30), basis: 'Actual dirt cost vs baseline' },
        { period: month(-1), kind: 'verified', amount: 1950, verifiedDate: day(-2), basis: 'Actual dirt cost vs baseline' },
      ],
    },
    {
      ref: 'P4', name: 'Bake oven edge control', description: 'Evaluate edge guides at the bake oven exit.', objective: 'Remove edge curl after baking.',
      sponsor: 'Plant Manager', owner: 'Carla Méndez', team: ['Carla Méndez'], department: 'Process Engineering', priority: 'low',
      status: 'planned', methodology: 'pdca', phase: 'Plan', start: day(10), target: day(80), progress: 0, baseline: 2400, targetValue: 600,
      actual: null, unit: 'USD / month', risks: 'Capital approval for edge guides.', lessons: null, investigations: ['I6'],
      milestones: [{ title: 'Edge guide quotation', due: day(20), status: 'pending', completed: null }],
      savings: [{ period: month(2), kind: 'estimated', amount: 1800, verifiedDate: null, basis: '75 % of edge curl cost' }],
    },
  ];

  const A = (a: Partial<DemoAction> & Pick<DemoAction, 'ref' | 'title' | 'status' | 'owner'>): DemoAction => ({
    description: '', investigation: null, project: null, program: null, machine: null, department: 'Process Engineering',
    priority: 'medium', created: day(-40), start: null, due: null, completion: null, progress: 0,
    expected: '', verification: '', actual: null, effectiveness: 'pending', subtasks: [], dependsOn: [], ...a,
  });

  const actions: DemoAction[] = [
    A({ ref: 'A1', title: 'Raise B-side tension to 17 lb on BR44 setups', investigation: 'I1', project: 'P1', program: 'BR44-HEADLINER', machine: 'SLF02', owner: 'Ana Ortiz', priority: 'high', status: 'completed', created: day(-38), start: day(-30), due: day(-20), completion: day(-20), progress: 100, expected: 'Ply misalignment cost below $500/week', verification: 'Weekly defect cost for PLIES NOT ALIGNED', actual: 'Weekly cost dropped from $1,900 to $420.', effectiveness: 'effective', description: 'B-Feed 101 → 100, upper B-nip 101 → 99.5, B-guider 102.5 → 104, B-side tension 16 → 17 lb.' }),
    A({ ref: 'A2', title: 'Update flame setup sheets FS-4210/4211/4212', investigation: 'I1', project: 'P1', program: 'BR44-HEADLINER', owner: 'Carla Méndez', status: 'in_validation', created: day(-20), start: day(-18), due: day(-4), progress: 90, expected: 'Setup sheets reflect new tension values', verification: 'Audit of three random runs', subtasks: [{ title: 'Edit FS-4210', done: true }, { title: 'Edit FS-4211', done: true }, { title: 'Edit FS-4212', done: false }] }),
    A({ ref: 'A3', title: 'Run ten validation orders on BR44', investigation: 'I1', project: 'P1', program: 'BR44-HEADLINER', machine: 'SLF02', owner: 'Ana Ortiz', priority: 'high', status: 'in_progress', created: day(-18), start: day(-14), due: day(7), progress: 60, expected: 'Rate below 2.5 % on 10 consecutive runs', verification: 'Workloss Rate per order', dependsOn: ['A1'] }),
    A({ ref: 'A4', title: 'Add scrim width to incoming inspection', investigation: 'I1', owner: 'Daniel Reyes', department: 'Quality', status: 'pending', created: day(-15), due: day(-3), expected: 'Width out-of-tolerance rolls blocked at receiving', verification: 'Receiving inspection records' }),
    A({ ref: 'A5', title: 'Check gas pressure regulator on Flame lines', investigation: 'I2', owner: 'Carla Méndez', department: 'Maintenance', priority: 'high', status: 'blocked', created: day(-34), start: day(-30), due: day(-10), progress: 30, expected: 'Stable pressure during supply changeover', verification: 'Pressure log over 2 weeks', description: 'Waiting for the regulator spare part.' }),
    A({ ref: 'A6', title: 'Add low-pressure interlock to burner control', investigation: 'I2', owner: 'Carla Méndez', department: 'Maintenance', status: 'backlog', created: day(-30), due: day(25), expected: 'Line stops before bonding window is lost', verification: 'Interlock test', dependsOn: ['A5'] }),
    A({ ref: 'A7', title: 'Match winder B ratio to winder A', investigation: 'I3', program: 'AX210-DOOR-INSERT', machine: 'SLF01', owner: 'Carla Méndez', status: 'completed', created: day(-45), start: day(-44), due: day(-40), completion: day(-41), progress: 100, expected: 'No creases at winder', verification: 'Crease cost per run', actual: 'Crease cost down 48 % in 3 weeks.', effectiveness: 'effective' }),
    A({ ref: 'A8', title: 'Lock winder ratio in the AX210 recipe', investigation: 'I3', program: 'AX210-DOOR-INSERT', owner: 'Ana Ortiz', status: 'in_validation', created: day(-40), start: day(-35), due: day(2), progress: 80, expected: 'Recipe cannot be changed without approval', verification: 'Recipe audit' }),
    A({ ref: 'A9', title: 'Weekly burner hood cleaning in TPM', investigation: 'I4', project: 'P3', machine: 'SLF01', owner: 'Carla Méndez', department: 'Maintenance', status: 'completed', created: day(-78), start: day(-75), due: day(-60), completion: day(-62), progress: 100, expected: 'Dirt cost down 50 %', verification: 'Dirt cost over 4 weeks', actual: 'Dirt cost down 63 %.', effectiveness: 'effective' }),
    A({ ref: 'A10', title: 'Visual cleaning standard at Flame 1', investigation: 'I4', project: 'P3', owner: 'Ana Ortiz', status: 'completed', created: day(-70), due: day(-55), completion: day(-58), progress: 100, expected: 'Standard visible at the machine', verification: 'Gemba check', actual: 'Standard posted and audited.', effectiveness: 'effective' }),
    A({ ref: 'A11', title: 'Document current start-up sequence per crew', investigation: 'I5', project: 'P2', program: 'JR05-LIFTGATE', owner: 'Daniel Reyes', department: 'Production', status: 'completed', created: day(-28), start: day(-26), due: day(-15), completion: day(-16), progress: 100, expected: 'Comparison of crew practices', verification: 'Document reviewed', actual: 'Four practices documented; crew B fastest.', effectiveness: 'effective' }),
    A({ ref: 'A12', title: 'Trial standard start-up sequence', investigation: 'I5', project: 'P2', program: 'JR05-LIFTGATE', machine: 'SLF01', owner: 'Daniel Reyes', department: 'Production', priority: 'high', status: 'in_progress', created: day(-15), start: day(-12), due: day(-1), progress: 50, expected: 'Start-up length under 40 yd', verification: 'Start-up log', dependsOn: ['A11'], subtasks: [{ title: 'Train day crew', done: true }, { title: 'Train night crew', done: false }] }),
    A({ ref: 'A13', title: 'Measure foam thickness variation on JR05', investigation: 'I5', program: 'JR05-LIFTGATE', owner: 'Ana Ortiz', department: 'Quality', status: 'pending', created: day(-12), due: day(-5), expected: 'Thickness capability study', verification: 'Cpk report' }),
    A({ ref: 'A14', title: 'Quote edge guides for bake oven exit', investigation: 'I6', project: 'P4', machine: 'SLO01', owner: 'Carla Méndez', status: 'backlog', created: day(-5), due: day(20), expected: 'Two quotations', verification: 'Quotes received' }),
    A({ ref: 'A15', title: 'Replace doctor blade every two weeks', investigation: 'I7', program: 'CN09-CONSOLE-LID', owner: 'Carla Méndez', department: 'Maintenance', status: 'completed', created: day(-68), due: day(-55), completion: day(-56), progress: 100, expected: 'No glue spots', verification: 'Defect cost', actual: 'No glue spots for 4 weeks.', effectiveness: 'effective' }),
    A({ ref: 'A16', title: 'Replace spreader roll on Flame 2', investigation: 'I8', program: 'KS66-DOOR-UPPER', machine: 'SLF02', owner: 'Carla Méndez', department: 'Maintenance', status: 'completed', created: day(-52), due: day(-40), completion: day(-42), progress: 100, expected: 'No wrinkles', verification: 'Wrinkle cost for 4 weeks', actual: 'Wrinkles returned after 3 weeks.', effectiveness: 'not_effective' }),
    A({ ref: 'A17', title: 'Bow check at every KS66 changeover', investigation: 'I8', program: 'KS66-DOOR-UPPER', machine: 'SLF02', owner: 'Daniel Reyes', department: 'Production', status: 'in_progress', created: day(-10), start: day(-8), due: day(-2), progress: 40, expected: 'Bow within tolerance at each changeover', verification: 'Changeover checklist' }),
    A({ ref: 'A18', title: 'Evaluate second spreader roll supplier', investigation: 'I8', owner: 'Ana Ortiz', department: 'Purchasing', status: 'cancelled', created: day(-35), due: day(-20), expected: 'Supplier comparison', verification: 'Report' }),
    A({ ref: 'A19', title: 'Review HM23 wrinkle trend with production', program: 'HM23-PACKAGE-TRAY', owner: 'Ana Ortiz', status: 'pending', created: day(-4), due: day(3), expected: 'Agreement on next steps', verification: 'Meeting notes' }),
    A({ ref: 'A20', title: 'Crew training on new BR44 setup', project: 'P1', program: 'BR44-HEADLINER', owner: 'Daniel Reyes', department: 'Production', status: 'completed', created: day(-19), due: day(-10), completion: day(-9), progress: 100, expected: 'All crews trained', verification: 'Training records', actual: 'All four crews trained.', effectiveness: 'effective' }),
  ];

  const comments: DemoDataset['comments'] = [
    { entity: 'investigation', ref: 'I1', author: 'Ana Ortiz', body: 'Tension change in place since last week. Early runs look clean.', date: day(-18) },
    { entity: 'investigation', ref: 'I1', author: 'Daniel Reyes', body: 'Night crew confirmed the new guider position on all three setups.', date: day(-12) },
    { entity: 'investigation', ref: 'I5', author: 'Daniel Reyes', body: 'Start-up lengths range from 35 to 110 yards depending on the crew.', date: day(-14) },
    { entity: 'action', ref: 'A5', author: 'Carla Méndez', body: 'Regulator ordered; supplier lead time is three weeks.', date: day(-20) },
  ];

  return {
    seed,
    anchorDate,
    firstDate,
    departments: ['Process Engineering', 'Production', 'Quality', 'Maintenance', 'Purchasing'],
    owners: [
      { name: 'Ana Ortiz', department: 'Process Engineering' },
      { name: 'Daniel Reyes', department: 'Production' },
      { name: 'Carla Méndez', department: 'Maintenance' },
    ],
    machines: MACHINES,
    classes: CLASSES,
    defects: DEFECTS.map((d) => ({ code: d.code, category: d.category, exclude: Boolean(d.exclude) })),
    programs: PROGRAMS.map((p) => ({ code: p.code, name: p.name, customer: p.customer, subprograms: p.setups })),
    orders,
    workloss,
    defectRecords,
    target,
    investigations,
    actions,
    projects,
    comments,
  };
}
