import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { GaugeChart, LineChart, BarChart, PieChart, HeatmapChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, GraphicComponent, MarkLineComponent, VisualMapComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { ComposeOption } from 'echarts/core';
import type { GaugeSeriesOption, LineSeriesOption, BarSeriesOption, PieSeriesOption, HeatmapSeriesOption } from 'echarts/charts';
import type { GridComponentOption, TooltipComponentOption, GraphicComponentOption, VisualMapComponentOption } from 'echarts/components';
import { useAppearance } from '@/features/appearance/appearance';
import { onThemeChange, readPalette, mix, type RGB } from '@/features/motion/palette';
import type { RadialPillar } from './radial-pillar-model';
import { executiveGaugeModel, executiveTrendData } from './echarts-executive-model';

echarts.use([GaugeChart,LineChart,BarChart,PieChart,HeatmapChart,GridComponent,TooltipComponent,GraphicComponent,MarkLineComponent,VisualMapComponent,SVGRenderer]);
export type Option=ComposeOption<GaugeSeriesOption|LineSeriesOption|BarSeriesOption|PieSeriesOption|HeatmapSeriesOption|GridComponentOption|TooltipComponentOption|GraphicComponentOption|VisualMapComponentOption>;
export type Size={width:number;height:number};
const hex=(rgb:RGB)=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
export function useChartTheme(){
  const {appearance}=useAppearance();
  const [palette,setPalette]=useState(()=>readPalette());
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{setPalette(readPalette());},[appearance]);
  useEffect(()=>onThemeChange(()=>setPalette(readPalette())),[]);
  useEffect(()=>{const mq=matchMedia('(prefers-reduced-motion: reduce)');const change=()=>setReduced(mq.matches);mq.addEventListener('change',change);return()=>mq.removeEventListener('change',change);},[]);
  return {palette,animate:appearance.animations&&!reduced};
}
export function EChart({make,label,className,onFailure}:{make:(size:Size)=>Option;label:string;className:string;onFailure:()=>void}){
  const host=useRef<HTMLDivElement>(null),instance=useRef<echarts.EChartsType|null>(null);
  const live=useRef({make,onFailure});live.current={make,onFailure};
  const repaint=useRef<()=>void>(()=>{});
  useEffect(()=>{
    const el=host.current;if(!el)return;
    let chart:echarts.EChartsType|null=null,observer:ResizeObserver|null=null;
    const draw=()=>{
      try{
        const width=el.clientWidth,height=el.clientHeight;
        if(width<2||height<2)return;
        if(!chart){chart=echarts.init(el,undefined,{renderer:'svg',width,height});instance.current=chart;}
        else if(chart.getWidth()!==width||chart.getHeight()!==height)chart.resize({width,height});
        chart.setOption(live.current.make({width,height}),{notMerge:true});
      }catch{live.current.onFailure();}
    };
    repaint.current=draw;
    draw();observer=new ResizeObserver(draw);observer.observe(el);
    return()=>{observer?.disconnect();chart?.dispose();instance.current=null;repaint.current=()=>{};};
  },[]);
  useEffect(()=>{repaint.current();},[make]);
  return <div ref={host} className={className} role="img" aria-label={label}/>;
}

export interface ExecutiveGaugeProps {
  items:readonly RadialPillar[];centerValue:string;centerLabel:string;format:(v:number|null)=>string;tooltips:boolean;onFailure:()=>void;
}
export function ExecutiveGauge({items,centerValue,centerLabel,format,tooltips,onFailure}:ExecutiveGaugeProps){
 const {palette:p,animate}=useChartTheme();
 const summary=items.map(i=>i.label+' '+format(i.value)+'; target '+format(i.target)).join('; ');
 const colors=[p.series[1]!,p.series[2]!,p.series[4]!];
 const make=({width,height}:Size):Option=>{
   const size=Math.min(width,height),dx=(width-size)/2,dy=(height-size)/2;
   const model=executiveGaugeModel(items,size);
   const series:GaugeSeriesOption[]=model.rings.map((ring,i)=>({
     type:'gauge',name:ring.label,min:0,max:model.max,startAngle:225,endAngle:-45,center:['50%','50%'],radius:ring.radius,
     axisLine:{roundCap:true,lineStyle:{width:model.width,color:[[1,hex(mix(p.surface,p.ink,.15))]]}},
     axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false},pointer:{show:false},anchor:{show:false},title:{show:false},detail:{show:false},
     progress:{show:ring.value!==null,width:model.width,roundCap:true,clip:false},
     itemStyle:{color:hex(colors[i]??p.accent)},data:ring.value===null?[]:[{value:ring.value,name:ring.label}],
     tooltip:{valueFormatter:v=>typeof v==='number'?format(v):'—'}
   }));
   const marks=model.rings.flatMap(r=>r.targetMark?[{type:'line' as const,silent:true,z:100,shape:{x1:r.targetMark.x1+dx,y1:r.targetMark.y1+dy,x2:r.targetMark.x2+dx,y2:r.targetMark.y2+dy},style:{stroke:hex(p.ink),lineWidth:1.6}}]:[]);
   return {animation:animate,animationDuration:400,animationDurationUpdate:300,series,
     tooltip:{show:tooltips,trigger:'item',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)}},
     graphic:[...marks,{type:'text',left:'center',top:height*.5-15,silent:true,style:{text:centerValue,fill:hex(p.ink),fontSize:Math.min(26,size*.117),fontWeight:650}},
       {type:'text',left:'center',top:height*.5+11,silent:true,style:{text:centerLabel,fill:hex(p.muted),fontSize:10}}]};
 };
 return <div className="exec-echart-gauge"><EChart make={make} label={centerLabel+' '+centerValue+'; '+summary} className="exec-echart-ring" onFailure={onFailure}/><small>0–{format(executiveGaugeModel(items,200).max)} · independent scale</small></div>;
}

export interface ExecutiveTrendProps {
 dates:readonly string[];values:readonly (number|null)[];targets?:readonly (number|null)[];label:string;format:(v:number)=>string;tooltips:boolean;onFailure:()=>void;
}
export function ExecutiveTrend({dates,values,targets,label,format,tooltips,onFailure}:ExecutiveTrendProps){
 const {palette:p,animate}=useChartTheme();
 const data=executiveTrendData(dates,values,targets??[]);
 const known=data.values.filter((v):v is number=>v!==null);
 if(!known.length)return <p className="exec-note">No observed values in this window</p>;
 const make=():Option=>({
   animation:animate,animationDuration:350,animationDurationUpdate:250,
   textStyle:{color:hex(p.muted),fontSize:10,fontFamily:'system-ui, sans-serif'},
   grid:{left:4,right:5,top:7,bottom:18},
   xAxis:{type:'category',data:data.dates,boundaryGap:false,axisTick:{show:false},axisLine:{lineStyle:{color:hex(mix(p.surface,p.ink,.16))}},axisLabel:{color:hex(p.muted),formatter:(v:string)=>v.slice(5),interval:Math.max(0,Math.ceil(data.dates.length/4)-1)}},
   yAxis:{type:'value',scale:true,show:false},
   tooltip:{show:tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},valueFormatter:v=>typeof v==='number'?format(v):'—'},
   series:[{type:'line',name:label,data:data.values,connectNulls:false,smooth:false,showSymbol:true,symbolSize:data.dates.length>40?2:3.5,lineStyle:{width:1.9,color:hex(p.line)},itemStyle:{color:hex(p.line)},areaStyle:{color:hex(p.line),opacity:.12}},
    ...(targets?[{type:'line' as const,name:'Effective target',data:data.targets,connectNulls:false,step:'end' as const,showSymbol:false,lineStyle:{color:hex(p.muted),type:'dashed' as const,width:1.3}}]:[])]
 });
 return <EChart make={make} className="exec-echart-trend" label={label+'; '+known.length+' observed dates; first '+format(known[0]!)+'; last '+format(known[known.length-1]!)+'; missing dates remain gaps'} onFailure={onFailure}/>;
}
