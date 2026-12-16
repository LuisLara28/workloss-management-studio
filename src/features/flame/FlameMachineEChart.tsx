import { EChart, useChartTheme, type Option } from '@/components/charts/ExecutiveECharts';
import type { LineSeriesOption } from 'echarts/charts';
import { hours } from '@/utils/format';
import type { MachineTrendRow } from './flame-chart-model';
import type { Grain } from '@/services/productivity/flame';

export interface FlameMachineEChartProps {
  data:readonly MachineTrendRow[];
  series:readonly string[];
  metricLabel:string;
  grain:Grain;
  bucketLabel:(bucket:string)=>string;
  tooltips:boolean;
  onFailure:()=>void;
}
const hex=(rgb:readonly number[])=>'#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const percent=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?(value*100).toFixed(1)+'%':'—';
export default function FlameMachineEChart({data,series,metricLabel,grain,bucketLabel,tooltips,onFailure}:FlameMachineEChartProps){
  const {palette:p,animate}=useChartTheme();
  const color=(key:string)=>hex(key==='both'?p.ink:key==='SLF02'?p.series[1]!:p.series[0]!);
  const display=(key:string)=>key==='both'?'Both machines':key;
  const make=():Option=>{
    const lines:LineSeriesOption[]=series.map(key=>({
      type:'line',name:display(key),data:data.map(row=>typeof row[key]==='number'?row[key] as number:null),connectNulls:false,
      smooth:false,showSymbol:grain!=='day'||data.length<32,symbol:'circle',symbolSize:key==='both'?5:4,
      itemStyle:{color:color(key)},lineStyle:{color:color(key),width:key==='both'?2.6:2,type:key==='both'?'dashed':'solid'},
      ...(series.length===1?{areaStyle:{color:color(key),opacity:.09}}:{})
    }));
    return {
      animation:animate,animationDuration:350,animationDurationUpdate:200,
      textStyle:{fontFamily:'system-ui, sans-serif',color:hex(p.ink),fontSize:11},
      grid:{left:53,right:17,top:12,bottom:30},
      xAxis:{type:'category',data:data.map(row=>row.bucket),boundaryGap:data.length<=1,axisTick:{show:false},axisLine:{lineStyle:{color:hex(p.muted),opacity:.35}},axisLabel:{color:hex(p.muted),formatter:bucketLabel,hideOverlap:true}},
      yAxis:{type:'value',min:extent=>Math.min(0,extent.min),axisLabel:{color:hex(p.muted),formatter:(v:number)=>Math.round(v*100)+'%'},splitLine:{lineStyle:{color:hex(p.muted),opacity:.22,type:'dashed'}}},
      tooltip:{show:tooltips,trigger:'axis',renderMode:'richText',confine:true,backgroundColor:hex(p.surface),borderColor:hex(p.muted),textStyle:{color:hex(p.ink)},axisPointer:{type:'line'},formatter:params=>{
        const first=Array.isArray(params)?params[0]:params;
        const row=first?data[first.dataIndex]:undefined;
        if(!row)return 'No observation';
        return [bucketLabel(row.bucket),...series.map(key=>display(key)+': '+percent(row[key])),'Run time: '+hours(typeof row.runAll==='number'?row.runAll:null,1)+' h'].join('\n');
      }},
      series:lines
    };
  };
  if(!data.length)return <p className="px-4 py-8 text-xs text-ink-3">No observed periods</p>;
  return <EChart make={make} label={metricLabel+' by '+grain+'; '+series.map(display).join(', ')+'; absent observations are gaps'} className="flame-machine-echart" onFailure={onFailure}/>;
}
