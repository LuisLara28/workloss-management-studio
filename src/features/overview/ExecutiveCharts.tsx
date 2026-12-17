import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { PillarChart } from '@/components/charts/PillarChart';
import { Sparkline } from '@/components/charts/sparkline';
import type { ExecutiveGaugeProps, ExecutiveTrendProps } from '@/components/charts/ExecutiveECharts';
import type { PillarDisplay } from '@/components/charts/advanced-model';
const Gauge=lazy(()=>import('@/components/charts/ExecutiveECharts').then(m=>({default:m.ExecutiveGauge})));
const Trend=lazy(()=>import('@/components/charts/ExecutiveECharts').then(m=>({default:m.ExecutiveTrend})));
export class ChartBoundary extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}>{
 override state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 override render(){return this.state.failed?this.props.fallback:this.props.children;}
}
export type ExecutiveChartEngine='echarts'|'classic';
export function ExecutivePillars({engine,display,classicClassName='exec-ring',...props}:Omit<ExecutiveGaugeProps,'onFailure'>&{engine:ExecutiveChartEngine;display:PillarDisplay;classicClassName?:string}){
 const [failed,setFailed]=useState(false);
 const fallback=<PillarChart {...props} display={display} className={classicClassName}/>;
 if(engine==='classic'||display==='bullet'||failed)return fallback;
 return <ChartBoundary fallback={fallback}><Suspense fallback={fallback}><Gauge {...props} onFailure={()=>setFailed(true)}/></Suspense></ChartBoundary>;
}
export function ExecutiveTrendChart({engine,...props}:Omit<ExecutiveTrendProps,'onFailure'>&{engine:ExecutiveChartEngine}){
 const [failed,setFailed]=useState(false);
 const fallback=<Sparkline values={[...props.values]} reference={props.targets?[...props.targets]:undefined} label={props.label} format={props.format} className="exec-spark" width={340} height={45}/>;
 if(engine==='classic'||failed)return fallback;
 return <ChartBoundary fallback={fallback}><Suspense fallback={fallback}><Trend {...props} onFailure={()=>setFailed(true)}/></Suspense></ChartBoundary>;
}
