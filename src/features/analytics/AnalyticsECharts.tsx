import { EChart,useChartTheme,type Option,type Size } from '@/components/charts/ExecutiveECharts';
import { compositionSegments,type MixDatum,type MixDisplay } from '@/components/charts/advanced-model';
import { useAppearance,useChartTuning } from '@/features/appearance/appearance';
import { mix,type RGB } from '@/features/motion/palette';
import { money,pct,shortDate } from '@/utils/format';
import type { ParetoItem } from '@/services/analytics.service';
import { analyticsDailyChartRows,paretoChartRows } from './analytics-chart-model';
import type { GaugeSeriesOption,LineSeriesOption,BarSeriesOption } from 'echarts/charts';

const hex=(rgb:RGB)=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
// Resolve CSS variables through computed color, including customized palette tokens.
function cssColor(value:string,fallback:string){
  const el=document.createElement('span');el.style.color=value;el.style.display='none';document.body.append(el);
  try{return getComputedStyle(el).color||fallback;}finally{el.remove();}
}
export interface AnalyticsParetoProps{items:readonly ParetoItem[];amountLabel:string;onFailure:()=>void;}
export function AnalyticsPareto({items,amountLabel,onFailure}:AnalyticsParetoProps){
  const {palette:p,animate}=useChartTheme(),tuning=useChartTuning();
  const rows=paretoChartRows(items);
  if(!rows.length)return null;
  const make=():Option=>({
    animation:animate,animationDuration:350,animationDurationUpdate:200,
    textStyle:{color:hex(p.ink),fontSize:11,fontFamily:'system-ui,sans-serif'},
    grid:{left:65,right:48,top:24,bottom:50},
    tooltip:{show:tuning.tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{
      const x=Array.isArray(params)?params[0]:params;const row=x?rows[x.dataIndex]:undefined;
      return row?[row.label,amountLabel+': '+money(row.value),'Share: '+pct(row.share,1),'Cumulative: '+pct(row.cumulative,1)].join('\n'):'No observation';
    }},
    xAxis:{type:'category',data:rows.map((_,i)=>String(i+1)),axisTick:{show:false},axisLine:{lineStyle:{color:hex(p.muted),opacity:.35}},axisLabel:{color:hex(p.muted),formatter:(v:string)=>'#'+v}},
    yAxis:[{type:'value',min:0,axisLabel:{color:hex(p.muted),formatter:(v:number)=>money(v,{compact:true})},splitLine:{lineStyle:{type:'dashed',color:hex(mix(p.surface,p.ink,.15))}}},{type:'value',min:0,max:1,interval:.25,axisLabel:{color:hex(p.muted),formatter:(v:number)=>pct(v,0)},splitLine:{show:false}}],
    series:[
      {type:'bar',name:amountLabel,data:rows.map(r=>({value:r.value,itemStyle:{color:hex(p.series[0]!),borderRadius:[4,4,0,0]}})),barMaxWidth:44},
      {type:'line',name:'Cumulative positive share',yAxisIndex:1,data:rows.map(r=>r.cumulative),connectNulls:false,smooth:false,symbol:'circle',symbolSize:6,lineStyle:{color:hex(p.ink),width:2},itemStyle:{color:hex(p.ink)},markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:hex(p.series[3]!),type:'dashed'},data:[{yAxis:.8}]}}
    ]
  });
  return <div className="analytics-pareto-visual"><EChart make={make} className="analytics-pareto-echart" label={amountLabel+'; top '+rows.length+' positive groups; cumulative share of all positive groups; '+rows.map((r,i)=>'#'+(i+1)+' '+r.label+' '+money(r.value)+' cumulative '+pct(r.cumulative,1)).join('; ')} onFailure={onFailure}/><p className="text-2xs text-ink-3 px-3">Bars: {amountLabel} · line: cumulative share of all positive groups · dashed: 80% · rank numbers correspond to the table below.</p></div>;
}
export interface AnalyticsMixProps{items:readonly MixDatum[];display:MixDisplay;centerValue:string;centerLabel:string;format:(share:number)=>string;tooltips:boolean;onFailure:()=>void;}
export function AnalyticsMix({items,display,centerValue,centerLabel,format,tooltips,onFailure}:AnalyticsMixProps){
 const {palette:p,animate}=useChartTheme();
 const {segments}=compositionSegments(items);
 if(!segments.length)return null;
 const make=({width,height}:Size):Option=>{
   const size=Math.min(width,height),ringWidth=Math.max(6,size*.043);
   const colors=segments.map((s,i)=>cssColor(s.color,hex(p.series[i%p.series.length]!)));
   const track=hex(mix(p.surface,p.ink,.14));
   const graphic:Option['graphic']=[
     {type:'text',left:'center',top:height*.5-16,silent:true,style:{text:centerValue,fill:hex(p.ink),fontSize:Math.min(22,size*.09),fontWeight:650}},
     {type:'text',left:'center',top:height*.5+10,silent:true,style:{text:centerLabel,fill:hex(p.muted),fontSize:10}}
   ];
   const gauge:GaugeSeriesOption[]=segments.map((s,i)=>({type:'gauge',name:s.label,min:0,max:1,startAngle:225,endAngle:-45,radius:size*.5*(.9-i*.17),axisLine:{roundCap:true,lineStyle:{width:ringWidth,color:[[1,track]]}},axisTick:{show:false},axisLabel:{show:false},splitLine:{show:false},pointer:{show:false},anchor:{show:false},detail:{show:false},title:{show:false},progress:{show:true,roundCap:true,width:ringWidth},itemStyle:{color:colors[i]},data:[{value:s.share,name:s.label}]}));
   return {animation:animate,animationDuration:400,graphic,
     tooltip:{show:tooltips,trigger:'item',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{
       const item=Array.isArray(params)?params[0]:params;
       const s=display==='donut'?segments[item?.dataIndex??-1]:segments[item?.seriesIndex??-1];
       return s?s.label+'\n'+format(s.share)+' · '+money(s.value):'';
     }},
     series:display==='donut'?[{type:'pie',radius:['57%','87%'],startAngle:90,avoidLabelOverlap:true,label:{show:false},labelLine:{show:false},data:segments.map((s,i)=>({name:s.label,value:s.value,itemStyle:{color:colors[i]}})),itemStyle:{borderWidth:2,borderColor:hex(p.surface)}}]:gauge};
 };
 return <EChart make={make} className="analytics-mix-echart" label={centerLabel+' '+centerValue+'; '+segments.map(s=>s.label+' '+format(s.share)+' '+money(s.value)).join('; ')} onFailure={onFailure}/>;
}
export interface AnalyticsHeroProps{days:readonly {date:string;net:number|null;rate:number|null;fgc:number;target:number|null}[];onFailure:()=>void;}
export function AnalyticsHero({days,onFailure}:AnalyticsHeroProps){
 const {palette:p,animate}=useChartTheme(),{appearance}=useAppearance(),tuning=useChartTuning();
 const rows=analyticsDailyChartRows(days);
 const over=cssColor('var(--chart-over)',hex(p.series[3]!)),neutral=cssColor('var(--series-neutral)',hex(p.muted));
 const color=(d:typeof rows[number])=>d.net!==null&&d.net<0?neutral:d.above?over:hex(p.series[0]!);
 const make=():Option=>{
   const ticks=rows.map(d=>d.date);
   const common={name:'Net Workloss',data:rows.map(d=>({value:d.net,itemStyle:{color:color(d)}})),xAxisIndex:0,yAxisIndex:0};
   const net:LineSeriesOption|BarSeriesOption=appearance.heroStyle==='bar'?{...common,type:'bar',barMaxWidth:18,itemStyle:{borderRadius:[3,3,0,0]}}:{...common,type:'line',connectNulls:false,smooth:appearance.lineStyle==='smooth',...(appearance.lineStyle==='step'?{step:'end' as const}:{}),symbol:'circle',showSymbol:true,symbolSize:rows.length>40?3:5,lineStyle:{color:hex(p.series[0]!),width:2,opacity:appearance.heroStyle==='dots'?0:1},...(appearance.heroStyle==='area'?{areaStyle:{color:hex(p.series[0]!),opacity:.15,origin:'auto' as const}}:{})};
   const axisLabel={color:hex(p.muted),fontSize:10,formatter:(v:number)=>money(v,{compact:true})};
   return {animation:animate,animationDuration:350,textStyle:{fontFamily:'system-ui,sans-serif',color:hex(p.ink),fontSize:10},
     grid:[{left:60,right:12,top:12,height:'53%'},{left:60,right:12,top:'68%',bottom:22}],
     xAxis:[{type:'category',data:ticks,gridIndex:0,boundaryGap:true,show:false},{type:'category',data:ticks,gridIndex:1,boundaryGap:true,axisTick:{show:false},axisLine:{show:false},axisLabel:{color:hex(p.muted),formatter:(v:string)=>shortDate(v),hideOverlap:true}}],
     yAxis:[{type:'value',gridIndex:0,min:e=>Math.min(0,e.min),max:e=>Math.max(0,e.max),axisLabel,splitLine:{lineStyle:{type:'dashed',color:hex(mix(p.surface,p.ink,.15))}}},{type:'value',gridIndex:1,min:e=>Math.min(0,e.min),axisLabel,splitNumber:2,splitLine:{show:false}}],
     tooltip:{show:tuning.tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{
       const x=Array.isArray(params)?params[0]:params;const d=x?rows[x.dataIndex]:undefined;
       return d?[shortDate(d.date),'Net Workloss: '+money(d.net),'Rate: '+pct(d.rate),'Effective target: '+pct(d.target),'Finished goods cost: '+money(d.fgc)].join('\n'):'No observation';
     }},
     graphic:[{type:'text',left:60,top:'60%',silent:true,style:{text:'Finished goods cost by day',fontSize:10,fill:hex(p.muted)}}],
     series:[net,{type:'bar',name:'Finished goods cost',xAxisIndex:1,yAxisIndex:1,data:rows.map(d=>d.fgc),barMaxWidth:18,itemStyle:{color:cssColor('var(--viz-cat-3)',hex(p.series[2]!)),borderRadius:[2,2,0,0]}}]
   };
 };
 return <EChart make={make} label="Daily signed Net Workloss and finished goods cost, separate axes, missing dates remain gaps" className="analytics-hero-echart" onFailure={onFailure}/>;
}
