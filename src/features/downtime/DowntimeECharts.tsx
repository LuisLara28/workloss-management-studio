import {useState} from 'react';
import { EChart,useChartTheme,type Option } from '@/components/charts/ExecutiveECharts';
import { useChartTuning } from '@/features/appearance/appearance';
import { mix,type RGB } from '@/features/motion/palette';
import { Button } from '@/components/ui/button';
import { hours,num,pct,shortDate } from '@/utils/format';
import type { Heatmap,DowntimeMetric } from '@/services/productivity/downtime-analytics';
import type { Grain } from '@/services/productivity/flame';
import {downtimeHeatPage} from './downtime-chart-model';

const hex=(rgb:RGB)=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const fmt=(m:DowntimeMetric,v:number|null)=>v===null?'—':m==='hours'?hours(v,1)+' h':m==='events'?num(v):m==='average'?num(v*60,0)+' min':pct(v,1);
export interface DowntimeBarDatum {bucket:string;value:number|null;observedDays:number;details?:string[];}
export interface DowntimeBarProps {data:readonly DowntimeBarDatum[];grain:Grain;label:string;bucketLabel:(v:string)=>string;onFailure:()=>void;}
export function DowntimeBars({data,grain,label,bucketLabel,onFailure}:DowntimeBarProps){
 const {palette:p,animate}=useChartTheme(),tuning=useChartTuning();
 const incomplete=(d:DowntimeBarDatum)=>grain==='week'&&d.observedDays<7;
 const make=():Option=>({
  animation:animate,animationDuration:300,animationDurationUpdate:180,
  textStyle:{color:hex(p.ink),fontSize:10,fontFamily:'system-ui,sans-serif'},
  grid:{left:50,right:12,top:10,bottom:27},
  xAxis:{type:'category',data:data.map(d=>d.bucket),axisTick:{show:false},axisLine:{show:false},axisLabel:{color:hex(p.muted),hideOverlap:true,formatter:(v:string)=>bucketLabel(v)+(data.some(d=>d.bucket===v&&incomplete(d))?'*':'')}},
  yAxis:{type:'value',min:e=>Math.min(0,e.min),axisLabel:{color:hex(p.muted),formatter:(v:number)=>hours(v,0)+' h'},splitLine:{lineStyle:{color:hex(mix(p.surface,p.ink,.15)),type:'dashed'}}},
  tooltip:{show:tuning.tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{
    const first=Array.isArray(params)?params[0]:params;const d=first?data[first.dataIndex]:undefined;
    return d?[bucketLabel(d.bucket),label+': '+fmt('hours',d.value),'Observed dates: '+d.observedDays,...(d.details??[])].join('\n'):'No observation';
  }},
  series:[{type:'bar',name:label,data:data.map(d=>({value:d.value,itemStyle:{color:hex(incomplete(d)?p.muted:p.series[0]!),borderRadius:[3,3,0,0]}})),barMaxWidth:28}]
 });
 return <EChart make={make} className="dt-echart-bars" label={label+'; '+data.map(d=>bucketLabel(d.bucket)+' '+fmt('hours',d.value)+'; '+d.observedDays+' observed dates').join('; ')} onFailure={onFailure}/>;
}
export interface DowntimeHeatProps {heat:Heatmap;metric:DowntimeMetric;onFailure:()=>void;}
export function DowntimeHeat({heat,metric,onFailure}:DowntimeHeatProps){
 const {palette:p}=useChartTheme(),tuning=useChartTuning();
 const [requested,setRequested]=useState<number|null>(null);
 const page=downtimeHeatPage(heat,requested??Number.MAX_SAFE_INTEGER);
 if(!page.dates.length||!page.machines.length)return <p className="text-xs text-ink-3">No observed event dates.</p>;
 const track=hex(mix(p.surface,p.ink,.12)),low=hex(mix(p.surface,p.series[0]!,.22)),high=hex(p.series[0]!);
 const height=Math.max(165,page.machines.length*24+82);
 const make=():Option=>({
  animation:false,textStyle:{fontFamily:'system-ui,sans-serif',fontSize:10,color:hex(p.ink)},
  grid:{left:78,right:12,top:18,bottom:60},
  xAxis:{type:'category',data:page.dates,axisTick:{show:false},axisLine:{show:false},axisLabel:{color:hex(p.muted),formatter:(v:string)=>shortDate(v),hideOverlap:true,interval:Math.max(0,Math.ceil(page.dates.length/7)-1)},splitArea:{show:true,areaStyle:{color:[track,track]}}},
  yAxis:{type:'category',data:page.machines,inverse:true,axisTick:{show:false},axisLine:{show:false},axisLabel:{color:hex(p.muted),interval:0,width:68,overflow:'truncate'}},
  visualMap:{type:'continuous',min:0,max:page.max>0?page.max:1,show:page.max>0,calculable:false,orient:'horizontal',left:'center',bottom:4,itemWidth:8,itemHeight:100,text:[fmt(metric,page.max),fmt(metric,0)],textStyle:{color:hex(p.muted),fontSize:10},inRange:{color:[low,high]}},
  tooltip:{show:tuning.tooltips,trigger:'item',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{
   const first=Array.isArray(params)?params[0]:params;const v=first?.value as [number,number,number]|undefined;
   return v?[page.machines[v[1]],shortDate(page.dates[v[0]]!),fmt(metric,v[2])].join('\n'):'No value';
  }},
  series:[{type:'heatmap',data:page.cells,itemStyle:{borderColor:hex(p.surface),borderWidth:2},emphasis:{itemStyle:{borderColor:hex(p.ink),borderWidth:1}}}]
 });
 return <div className="dt-heat-panel"><div className="dt-heat-nav"><span className="text-xs text-ink-2">{shortDate(page.dates[0]!)} – {shortDate(page.dates.at(-1)!)} · {page.page+1}/{page.pages}</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={page.page===0} onClick={()=>setRequested(page.page-1)}>Previous</Button><Button size="sm" variant="ghost" disabled={page.page>=page.pages-1} onClick={()=>setRequested(page.page+1)}>Next</Button></div></div>
 <div className="dt-heat-scroll"><div style={{height,minWidth:Math.max(360,page.dates.length*17+92)}}><EChart make={make} className="dt-echart-heatmap" label={"Machine-day metric heatmap, "+page.dates[0]+" through "+page.dates.at(-1)+"; blank cells are not assigned zero; scale uses full selection"} onFailure={onFailure}/></div></div>
 <p className="text-2xs text-ink-3">Neutral cell: no calculated value. Colored cell: recorded metric (including zero). Full-selection maximum {fmt(metric,page.max)}. Missing event durations may reduce recorded hours.</p></div>;
}
export interface DowntimeMachineProps{machines:readonly {machine:string;unplanned:number;unplannedEvents:number}[];onFailure:()=>void;}
export function DowntimeMachine({machines,onFailure}:DowntimeMachineProps){
 const {palette:p,animate}=useChartTheme(),tuning=useChartTuning();
 const rows=machines.slice(0,6);
 if(!rows.length)return null;
 const make=():Option=>({animation:animate,animationDuration:300,grid:{left:62,right:62,top:5,bottom:20},
  xAxis:{type:'value',min:e=>Math.min(0,e.min),axisLabel:{color:hex(p.muted),fontSize:10,formatter:(v:number)=>hours(v,0)+' h'},splitLine:{lineStyle:{color:hex(mix(p.surface,p.ink,.12)),type:'dashed'}}},
  yAxis:{type:'category',data:rows.map(m=>m.machine),inverse:true,axisLabel:{color:hex(p.ink),fontSize:11},axisTick:{show:false},axisLine:{show:false}},
  tooltip:{show:tuning.tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},formatter:params=>{const x=Array.isArray(params)?params[0]:params;const m=x?rows[x.dataIndex]:undefined;return m?[m.machine,fmt('hours',m.unplanned),num(m.unplannedEvents)+' events'].join('\n'):'';}},
  series:[{type:'bar',data:rows.map(m=>m.unplanned),barMaxWidth:16,itemStyle:{color:hex(p.series[0]!),borderRadius:4},label:{show:true,position:'right',color:hex(p.ink),fontSize:10,formatter:x=>typeof x.value==='number'?fmt('hours',x.value):'—'}}]});
 return <div style={{height:Math.max(85,rows.length*29+24)}}><EChart make={make} className="dt-echart-bars" label={'Unplanned hours by machine: '+rows.map(m=>m.machine+' '+fmt('hours',m.unplanned)).join('; ')} onFailure={onFailure}/></div>;
}
