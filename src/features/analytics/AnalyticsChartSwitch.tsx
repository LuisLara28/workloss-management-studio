import { lazy,Suspense,useState,type ReactNode } from 'react';
import { ChartBoundary } from '@/features/overview/ExecutiveCharts';
import { CompositionChart } from '@/components/charts/CompositionChart';
import { HeroTrend } from '@/features/overview/hero-visual';
import { useAppearance } from '@/features/appearance/appearance';
import type { AnalyticsChartEngine } from './analytics-chart-model';
import type { AnalyticsHeroProps,AnalyticsMixProps,AnalyticsParetoProps } from './AnalyticsECharts';
const Hero=lazy(()=>import('./AnalyticsECharts').then(m=>({default:m.AnalyticsHero})));
const Mix=lazy(()=>import('./AnalyticsECharts').then(m=>({default:m.AnalyticsMix})));
const Pareto=lazy(()=>import('./AnalyticsECharts').then(m=>({default:m.AnalyticsPareto})));
function Safe({children,fallback}:{children:ReactNode;fallback:ReactNode}){
 return <ChartBoundary fallback={fallback}><Suspense fallback={fallback}>{children}</Suspense></ChartBoundary>;
}
export function AnalyticsHeroSwitch({engine,days}:Omit<AnalyticsHeroProps,'onFailure'|'days'>&{engine:AnalyticsChartEngine;days:Parameters<typeof HeroTrend>[0]['days']}){
 const [failed,setFailed]=useState(false),{appearance}=useAppearance();
 const fallback=<HeroTrend days={days}/>;
 if(engine==='classic'||appearance.heroStyle==='matrix'||failed)return fallback;
 return <Safe fallback={fallback}><Hero days={days} onFailure={()=>setFailed(true)}/></Safe>;
}
export function AnalyticsMixSwitch({engine,...props}:Omit<AnalyticsMixProps,'onFailure'>&{engine:AnalyticsChartEngine}){
 const [failed,setFailed]=useState(false);
 const fallback=<CompositionChart {...props} className="analytics-mix"/>;
 if(engine==='classic'||props.display==='bars'||failed)return fallback;
 return <Safe fallback={fallback}><Mix {...props} onFailure={()=>setFailed(true)}/></Safe>;
}
export function AnalyticsParetoSwitch({engine,...props}:Omit<AnalyticsParetoProps,'onFailure'>&{engine:AnalyticsChartEngine}){
 const [failed,setFailed]=useState(false);
 if(engine==='classic'||failed)return null;
 return <Safe fallback={null}><Pareto {...props} onFailure={()=>setFailed(true)}/></Safe>;
}
