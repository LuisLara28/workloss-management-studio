import {lazy,Suspense,useState,type ReactNode} from 'react';
import {ChartBoundary} from '@/features/overview/ExecutiveCharts';
import type {DowntimeBarProps,DowntimeHeatProps,DowntimeMachineProps} from './DowntimeECharts';
import type {DowntimeChartEngine} from './downtime-chart-model';
const Bars=lazy(()=>import('./DowntimeECharts').then(m=>({default:m.DowntimeBars})));
const Heat=lazy(()=>import('./DowntimeECharts').then(m=>({default:m.DowntimeHeat})));
const Machine=lazy(()=>import('./DowntimeECharts').then(m=>({default:m.DowntimeMachine})));
function Safe({children,fallback}:{children:ReactNode;fallback:ReactNode}){return <ChartBoundary fallback={fallback}><Suspense fallback={fallback}>{children}</Suspense></ChartBoundary>;}
export function DowntimeBarsSwitch({engine,fallback,...props}:Omit<DowntimeBarProps,'onFailure'>&{engine:DowntimeChartEngine;fallback:ReactNode}){
 const [failed,setFailed]=useState(false);
 if(engine==='classic'||failed)return fallback;
 return <Safe fallback={fallback}><Bars {...props} onFailure={()=>setFailed(true)}/></Safe>;
}
export function DowntimeHeatSwitch({engine,fallback,...props}:Omit<DowntimeHeatProps,'onFailure'>&{engine:DowntimeChartEngine;fallback:ReactNode}){
 const [failed,setFailed]=useState(false);
 if(engine==='classic'||failed)return fallback;
 return <Safe fallback={fallback}><Heat {...props} onFailure={()=>setFailed(true)}/></Safe>;
}
export function DowntimeMachineSwitch({engine,...props}:Omit<DowntimeMachineProps,'onFailure'>&{engine:DowntimeChartEngine}){
 const [failed,setFailed]=useState(false);
 if(engine==='classic'||failed)return null;
 return <Safe fallback={null}><Machine {...props} onFailure={()=>setFailed(true)}/></Safe>;
}
