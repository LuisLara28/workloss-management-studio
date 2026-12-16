import { lazy,Suspense,useState,type ReactNode } from 'react';
import { ChartBoundary } from '@/features/overview/ExecutiveCharts';
import type { FlameMachineEChartProps } from './FlameMachineEChart';
import type { FlameChartEngine } from './flame-chart-model';
const MachineChart=lazy(()=>import('./FlameMachineEChart'));
export function FlameChartSwitch({engine,fallback,...props}:Omit<FlameMachineEChartProps,'onFailure'>&{engine:FlameChartEngine;fallback:ReactNode}){
  const [failed,setFailed]=useState(false);
  if(engine==='classic'||failed)return fallback;
  return <ChartBoundary fallback={fallback}><Suspense fallback={fallback}><MachineChart {...props} onFailure={()=>setFailed(true)}/></Suspense></ChartBoundary>;
}
