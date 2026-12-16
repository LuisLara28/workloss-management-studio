import { useEffect,useMemo,useRef,useState } from 'react';
import * as echarts from 'echarts/core';
import { GaugeChart,LineChart,BarChart,HeatmapChart } from 'echarts/charts';
import { GridComponent,TooltipComponent,LegendComponent,VisualMapComponent,GraphicComponent,MarkLineComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { ComposeOption } from 'echarts/core';
import type { GaugeSeriesOption,LineSeriesOption,BarSeriesOption,HeatmapSeriesOption } from 'echarts/charts';
import type { GridComponentOption,TooltipComponentOption,LegendComponentOption,VisualMapComponentOption,GraphicComponentOption } from 'echarts/components';
import { PillarChart } from '../../src/components/charts/PillarChart';
import { radialScale,type RadialPillar } from '../../src/components/charts/radial-pillar-model';
import './charts-lab.css';
import { SurfaceControls,surfaceStyle,useSurfaceAppearance } from './surface-appearance';
import { useLabPreference,useLinkedBackground,sharedPaletteName,hasCustomColors,readableBase,readableSeries } from './appearance-link';

echarts.use([GaugeChart,LineChart,BarChart,HeatmapChart,GridComponent,TooltipComponent,LegendComponent,VisualMapComponent,GraphicComponent,MarkLineComponent,SVGRenderer]);
type Option=ComposeOption<GaugeSeriesOption|LineSeriesOption|BarSeriesOption|HeatmapSeriesOption|GridComponentOption|TooltipComponentOption|LegendComponentOption|VisualMapComponentOption|GraphicComponentOption>;
const palettes=[
 {name:'Frosted',base:'#101b26',surface:'#172735',track:'#304454',ink:'#edf4f8',muted:'#a9bdca',series:['#32a8e0','#24b6a6','#987df4','#df9e4a','#b1c3d3'],light:false},
 {name:'Obsidian',base:'#15181b',surface:'#20262b',track:'#343c43',ink:'#edf2f4',muted:'#aebbc2',series:['#c9f85b','#38a7e8','#9675f4','#e59b4e','#29b7a3'],light:false},
 {name:'Aurora',base:'#142e29',surface:'#203f37',track:'#38554c',ink:'#e6f6ef',muted:'#b1cdc4',series:['#27c4a0','#4b9df0','#a18af4','#e3ad53','#d875cf'],light:false},
 {name:'Porcelain',base:'#eef2f4',surface:'#ffffff',track:'#dce5e9',ink:'#20343f',muted:'#526773',series:['#176fa5','#007e78','#6351be','#9b611c','#526c90'],light:true},
 {name:'Ultraviolet',base:'#120e22',surface:'#211b35',track:'#453b61',ink:'#f0edf8',muted:'#beb4d6',series:['#a89af5','#55c8d6','#d68bf5','#e7b265','#8aa8ed'],light:false},
] as const;
type Palette={name:string;base:string;surface:string;track:string;ink:string;muted:string;series:readonly [string,string,string,string,string];light:boolean};
const pct=(n:number|null)=>n===null?'—':(n*100).toFixed(1)+'%';
const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
const dates=Array.from({length:28},(_,i)=>String(i+1).padStart(2,'0'));
const daily=[2.4,2.8,1.9,3.1,2.7,2.2,3.6,2.9,2.5,1.7,2.2,2.8,3.4,2.1,2.6,2.4,1.8,3.0,2.5,2.9,2.1,2.3,3.3,2.7,2.0,2.4,2.8,2.6];
const losses=[['Wrinkles',18420],['Delamination',12650],['Contamination',9100],['Thickness',4800],['Other',3500]] as const;
const total=losses.reduce((s,x)=>s+x[1],0);
const cumulative=losses.map((_,i)=>losses.slice(0,i+1).reduce((s,x)=>s+x[1],0)/total*100);
function Chart({option,label,className=''}:{option:Option;label:string;className?:string}){
 const host=useRef<HTMLDivElement>(null),instance=useRef<echarts.EChartsType|null>(null);
 useEffect(()=>{
   if(!host.current)return;
   const chart=echarts.init(host.current,undefined,{renderer:'svg'});
   instance.current=chart;
   const resize=new ResizeObserver(()=>chart.resize());
   resize.observe(host.current);
   return()=>{resize.disconnect();chart.dispose();instance.current=null;};
 },[]);
 useEffect(()=>{instance.current?.setOption(option,{notMerge:true});},[option]);
 return <div ref={host} className={'cl-chart '+className} role="img" aria-label={label}/>;
}
const base=(p:Palette,animate:boolean):Option=>({animation:animate,animationDuration:550,textStyle:{fontFamily:'system-ui, Segoe UI, sans-serif',color:p.ink,fontSize:11},backgroundColor:'transparent',color:[...p.series],tooltip:{trigger:'item',backgroundColor:p.surface,borderColor:p.track,textStyle:{color:p.ink},confine:true}});
function gauge(p:Palette,items:RadialPillar[],value:number|null,animate:boolean):Option{
 const max=radialScale(items)*100;
 const series:GaugeSeriesOption[]=items.map((item,i)=>({
   type:'gauge',name:item.label,min:0,max,startAngle:225,endAngle:-45,center:['50%','50%'],radius:(91-i*22)+'%',splitNumber:5,
   axisLine:{roundCap:true,lineStyle:{width:13,color:[[1,p.track]]}},
   axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false},pointer:{show:false},anchor:{show:false},title:{show:false},detail:{show:false},
   progress:{show:item.value!==null,roundCap:true,width:13,clip:false},
   itemStyle:{color:item.color},data:item.value===null?[]:[{value:item.value*100,name:item.label}],
   tooltip:{valueFormatter:v=>Number(v).toFixed(1)+'%'}
 }));
 return {...base(p,animate),series,graphic:[
  {type:'text',left:'center',top:'42%',style:{text:pct(value),fill:p.ink,fontSize:32,fontWeight:650,align:'center'}},
  {type:'text',left:'center',top:'57%',style:{text:'Flame OEE',fill:p.muted,fontSize:12}},
  {type:'text',left:'center',bottom:5,style:{text:'Independent ratios · 0–'+max.toFixed(0)+'%',fill:p.muted,fontSize:10}}
 ]};
}
function trend(p:Palette,missing:boolean,animate:boolean):Option{
 const vals=daily.map((v,i)=>missing&&[4,10,11].includes(i)?null:v);
 return {...base(p,animate),tooltip:{trigger:'axis',confine:true,backgroundColor:p.surface,borderColor:p.track,textStyle:{color:p.ink},valueFormatter:v=>v===null?'No data':Number(v).toFixed(2)+'%'},grid:{left:44,right:12,top:15,bottom:24},
  xAxis:{type:'category',data:dates,boundaryGap:false,axisLine:{lineStyle:{color:p.track}},axisTick:{show:false},axisLabel:{color:p.muted,interval:6}},
  yAxis:{type:'value',min:0,max:4,interval:1,axisLabel:{color:p.muted,formatter:'{value}%'},splitLine:{lineStyle:{color:p.track,type:'dashed'}}},
  series:[{name:'Daily Workloss',type:'line',data:vals,connectNulls:false,showSymbol:false,symbolSize:6,lineStyle:{width:2.5,color:p.series[0]},areaStyle:{color:new echarts.graphic.LinearGradient(0,0,0,1,[{offset:0,color:p.series[0]+'55'},{offset:1,color:p.series[0]+'00'}])}},
  {name:'Target',type:'line',data:dates.map(()=>2.7),showSymbol:false,lineStyle:{type:'dashed',color:p.series[3],width:1.5}}]};
}
function pareto(p:Palette,animate:boolean):Option{
 return {...base(p,animate),tooltip:{trigger:'axis',confine:true,backgroundColor:p.surface,borderColor:p.track,textStyle:{color:p.ink}},grid:{left:52,right:43,top:18,bottom:45},
  xAxis:{type:'category',data:losses.map(x=>x[0]),axisLabel:{color:p.muted,interval:0,rotate:18,fontSize:10},axisTick:{show:false},axisLine:{lineStyle:{color:p.track}}},
  yAxis:[{type:'value',min:0,max:20000,axisLabel:{color:p.muted,formatter:(v:number)=>'$'+v/1000+'k'},splitLine:{lineStyle:{color:p.track,type:'dashed'}}},{type:'value',min:0,max:100,interval:25,axisLabel:{color:p.muted,formatter:'{value}%'},splitLine:{show:false}}],
  series:[{name:'Net loss',type:'bar',data:losses.map((x,i)=>({value:x[1],itemStyle:{color:p.series[i],borderRadius:[5,5,0,0]}})),barMaxWidth:42,tooltip:{valueFormatter:v=>money(Number(v))}},
  {name:'Cumulative share',type:'line',yAxisIndex:1,data:cumulative,symbol:'circle',symbolSize:6,lineStyle:{color:p.ink,width:2},itemStyle:{color:p.ink},tooltip:{valueFormatter:v=>Number(v).toFixed(1)+'%'},markLine:{silent:true,symbol:'none',label:{show:false},lineStyle:{color:p.series[3],type:'dashed'},data:[{yAxis:80}]}}]};
}
function heatmap(p:Palette,missing:boolean,animate:boolean):Option{
 const data=Array.from({length:56},(_,i)=>[i%28,Math.floor(i/28),Math.round((.3+((i*37)%21)/10)*10)/10]).filter((_,i)=>!missing||![3,4,23,31,39].includes(i));
 return {...base(p,animate),grid:{left:56,right:12,top:10,bottom:46},
  tooltip:{confine:true,formatter:params=>{const v=(Array.isArray(params)?params[0]:params)?.value as number[]|undefined;return v?'SLF0'+(v[1]!+1)+' · Day '+(v[0]!+1)+'<br/>'+v[2]!.toFixed(1)+' h unplanned':'No data';}},
  xAxis:{type:'category',data:dates,axisLabel:{color:p.muted,interval:6},axisTick:{show:false},axisLine:{show:false}},yAxis:{type:'category',data:['SLF01','SLF02'],axisLabel:{color:p.muted},axisTick:{show:false},axisLine:{show:false}},
  visualMap:{min:0,max:2.3,calculable:false,orient:'horizontal',left:'center',bottom:0,itemWidth:8,itemHeight:95,text:['2.3 h','0 h'],textStyle:{color:p.muted,fontSize:10},inRange:{color:[p.track,p.series[0],p.series[3]]}},
  series:[{type:'heatmap',data,itemStyle:{borderColor:p.surface,borderWidth:2},emphasis:{itemStyle:{borderColor:p.ink,borderWidth:1}}}]};
}
export default function ChartsLab(){
 const background=useLinkedBackground();
 const finish=useSurfaceAppearance();
 const [follow,setFollow]=useLabPreference('charts.follow',true,[true,false]);
 const [theme,setTheme]=useLabPreference('charts.palette',0,palettes.map((_,i)=>i));
 const [layout,setLayout]=useLabPreference<'bento'|'compare'>('charts.layout','bento',['bento','compare']);
 const [motion,setMotion]=useLabPreference('charts.motion',true,[true,false]);
 const [scenario,setScenario]=useState<'normal'|'over'|'missing'>('normal');
 const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{const q=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>setReduced(q.matches);q.addEventListener('change',change);return()=>q.removeEventListener('change',change);},[]);
 const p=useMemo<Palette>(()=>{
  const selected=follow?(palettes.find(x=>x.name===sharedPaletteName(background))??palettes[0]):palettes[theme]!;
  if(!follow)return selected;
  const base=readableBase(background.colors[0],selected.ink,selected.base);
  const s=selected.series,c=background.colors;
  return {...selected,base,series:hasCustomColors(background)?[
    readableSeries(c[2],selected.surface,s[0]),readableSeries(c[1],selected.surface,s[1]),
    readableSeries(c[3],selected.surface,s[2]),s[3],s[4]]:s};
 },[background,follow,theme]);
 const animate=motion&&!reduced&&(!follow||(background.running&&!background.low)),missing=scenario==='missing';
 const items=useMemo<RadialPillar[]>(()=>[{label:'Availability',value:.882,target:.85,color:p.series[1]},{label:'Performance',value:scenario==='over'?1.06:missing?null:.963,target:.95,color:p.series[2]},{label:'Quality',value:.97,target:.98,color:p.series[4]}],[p,scenario,missing]);
 const oee=items.some(i=>i.value===null)?null:items.reduce((n,i)=>n*i.value!,1);
 const g=useMemo(()=>gauge(p,items,oee,animate),[p,items,oee,animate]),t=useMemo(()=>trend(p,missing,animate),[p,missing,animate]),pa=useMemo(()=>pareto(p,animate),[p,animate]),h=useMemo(()=>heatmap(p,missing,animate),[p,missing,animate]);
 return <main><header className="top"><div className="brand"><span className="enso"/><div><strong>OMIKORA</strong><small>Visual Lab · Charts</small></div></div><nav className="lab-links"><a href="?">Background Lab</a><a href="?view=components">Component Studio</a></nav><span className="status">Apache ECharts 6.1.0 · SVG</span></header>
 <section className="intro"><div><small>DESIGN R&D / 02</small><h1>Operational data, clearly presented.</h1><p>Same synthetic inputs. Real chart engines. No production data.</p></div></section>
 <div className="as-chart-layout"><aside className="as-chart-controls"><h2>Chart settings</h2><div className="cl-controls"><label>Palette <select value={follow?'shared':String(theme)} onChange={e=>{const v=e.target.value;if(v==='shared')setFollow(true);else{setTheme(Number(v));setFollow(false);}}}><option value="shared">Follow background · {sharedPaletteName(background)}</option>{palettes.map((x,i)=><option key={x.name} value={i}>{x.name} (independent)</option>)}</select></label><label>Scenario <select value={scenario} onChange={e=>setScenario(e.target.value as typeof scenario)}><option value="normal">Normal</option><option value="over">Performance above 100%</option><option value="missing">Missing observations</option></select></label><label>Layout <select value={layout} onChange={e=>setLayout(e.target.value as typeof layout)}><option value="bento">Compact bento</option><option value="compare">Compare radials</option></select></label><label className="check"><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/> Chart animation</label></div>
 <SurfaceControls {...finish}/></aside><section className={'cl-dashboard '+(p.light?'cl-light':'')} data-finish={finish.settings.finish} style={{...surfaceStyle(finish.settings),'--cl-base':p.base,'--cl-surface':p.surface,'--cl-track':p.track,'--cl-ink':p.ink,'--cl-muted':p.muted,'--cl-accent':p.series[0],'--ink':p.ink,'--ink-2':p.muted,'--ink-3':p.muted,'--surface-3':p.track} as React.CSSProperties}>
 <header className="cl-heading"><div><small>OPERATIONS / EXECUTIVE</small><h2>Performance overview</h2><p>28 illustrative days · independent sources</p></div><span>SAMPLE DATA</span></header>
 <div className={'cl-bento '+(layout==='compare'?'cl-compare':'')}>
 <article className="cl-card cl-performance"><div className="cl-card-heading"><div><small>MANUFACTURING</small><h3>Flame OEE</h3></div><span>Target 85.0%</span></div>
 <div className="cl-radial-pair">{layout==='compare'&&<div className="cl-ring-panel"><small>Existing Omikora radial</small><PillarChart items={items} centerValue={pct(oee)} centerLabel="Flame OEE" format={pct} className="cl-existing"/></div>}<div className="cl-ring-panel"><small>Apache ECharts gauge</small><Chart option={g} label={'Flame OEE '+pct(oee)+'; '+items.map(i=>i.label+' '+pct(i.value)).join('; ')} className="cl-gauge"/></div></div>
 <div className="cl-pillars">{items.map(i=><div key={i.label}><small><i style={{background:i.color}}/>{i.label}</small><strong>{pct(i.value)}</strong><span>Target {pct(i.target)}{i.value===null?' · missing':''}</span></div>)}</div></article>
 <article className="cl-card cl-quality"><div className="cl-card-heading"><div><small>QUALITY</small><h3>Daily Workloss rate</h3></div><span>Target 2.70%</span></div><Chart option={t} label="Daily workloss rate with 2.7 percent target; missing dates are gaps"/><p className="cl-note">No pooled rate inferred from daily percentages. Dashed line: target.</p></article>
 <article className="cl-card cl-pareto"><div className="cl-card-heading"><div><small>LOSS CONCENTRATION</small><h3>Defect Pareto</h3></div><strong>{money(total)}</strong></div><Chart option={pa} label="Defect costs and cumulative percentage; all five categories included"/><p className="cl-note">All categories · cumulative share uses the complete total.</p></article>
 <article className="cl-card cl-heatmap"><div className="cl-card-heading"><div><small>EQUIPMENT</small><h3>Unplanned downtime</h3></div><span>Hours by machine / day</span></div><Chart option={h} label="Unplanned downtime heatmap by machine and day; blank cells are missing" className="cl-heat"/><p className="cl-note">Blank cell = missing observation, not zero hours.</p></article>
 </div></section></div><footer>Experimental comparison. The gauge uses a shared dynamic scale, targets are listed below rather than drawn on the rings. The current Omikora radial preserves target markers. Visual preferences are saved locally; scenarios remain session only. No changes to the operational app, formulas, report renderer or production settings.</footer></main>;
}
