import { useEffect,useMemo,useState } from 'react';
import { Theme,Card,Button,Text,Heading,Badge,Flex,Box,SegmentedControl,Tabs,Select,TextField,DropdownMenu,Dialog,Tooltip,Switch,Progress,Table } from '@radix-ui/themes';
import { MeshGradient } from '@paper-design/shaders-react';
import '@radix-ui/themes/styles.css';
import './component-lab.css';
import { SurfaceControls,surfaceStyle,useSurfaceAppearance } from './surface-appearance';
import { useLabPreference,useLinkedBackground,sharedPaletteName,readableBase } from './appearance-link';

const PROFILES=[
 {name:'Frosted',appearance:'dark',accent:'cyan',gray:'slate',base:'#0d1923',colors:['#0d1923','#173f57','#267b8b','#39466d']},
 {name:'Obsidian',appearance:'dark',accent:'lime',gray:'gray',base:'#111416',colors:['#111416','#232e28','#4a5934','#2a3940']},
 {name:'Aurora',appearance:'dark',accent:'jade',gray:'sage',base:'#10241f',colors:['#10241f','#1a5143','#287375','#3e3a64']},
 {name:'Porcelain',appearance:'light',accent:'indigo',gray:'slate',base:'#edf1f5',colors:['#edf1f5','#c3d2e4','#c7dedc','#dbd6ed']},
 {name:'Ultraviolet',appearance:'dark',accent:'violet',gray:'slate',base:'#120e22',colors:['#120e22','#343068','#7869d4','#2a94b7']},
] as const;
type Profile=Omit<typeof PROFILES[number],'base'|'colors'> & {base:string;colors:readonly string[]};
type Status='Open'|'In progress'|'Verified';
type DemoAction={id:string;title:string;machine:'SLF01'|'SLF02';status:Status;cost:number;progress:number;due:string;owner:string};
const INITIAL:DemoAction[]=[
 {id:'CI-104',title:'Reduce startup wrinkles',machine:'SLF02',status:'In progress',cost:8200,progress:65,due:'Dec 22',owner:'Process'},
 {id:'CI-105',title:'Review setup consistency',machine:'SLF01',status:'Open',cost:4600,progress:0,due:'Dec 23',owner:'Production'},
 {id:'CI-106',title:'Confirm inspection tension',machine:'SLF02',status:'Verified',cost:2900,progress:100,due:'Dec 15',owner:'Quality'},
 {id:'CI-107',title:'Standardize roll change',machine:'SLF01',status:'In progress',cost:1800,progress:40,due:'Jan 05',owner:'Process'},
 {id:'CI-108',title:'Classify recurring stops',machine:'SLF02',status:'Open',cost:0,progress:0,due:'Dec 21',owner:'Maintenance'}
];
const money=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(v);
const statusColor=(s:Status)=>s==='Verified'?'green':s==='In progress'?'blue':'gray';
function StatusBadge({status}:{status:Status}){return <Badge color={statusColor(status)} variant="soft">{status}</Badge>;}
function useStill(){
 const [still,setStill]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.hidden||!document.hasFocus());
 useEffect(()=>{
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const update=()=>setStill(media.matches||document.hidden||!document.hasFocus());
  media.addEventListener('change',update);document.addEventListener('visibilitychange',update);window.addEventListener('focus',update);window.addEventListener('blur',update);update();
  return()=>{media.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);window.removeEventListener('focus',update);window.removeEventListener('blur',update);};
 },[]);
 return still;
}
function SampleDialog({action,onUpdate}:{action:DemoAction;onUpdate:(status:Status)=>void}){
 return <Dialog.Root>
  <Dialog.Trigger><Button size="1" variant="soft">Review</Button></Dialog.Trigger>
  <Dialog.Content maxWidth="440px">
    <Dialog.Title>{action.title}</Dialog.Title><Dialog.Description size="2">Illustrative action · {action.id} · {action.machine}. Changes stay in this browser session only.</Dialog.Description>
    <Flex direction="column" gap="3" mt="4">
      <Flex justify="between" align="center"><Text size="2">Owner</Text><Text size="2" weight="medium">{action.owner}</Text></Flex>
      <Flex justify="between"><Text size="2">Estimated opportunity</Text><Text size="2" weight="bold">{money(action.cost)}</Text></Flex>
      <Flex justify="between" align="center"><Text size="2">Status</Text><Select.Root value={action.status} onValueChange={s=>onUpdate(s as Status)}><Select.Trigger aria-label="Action status"/><Select.Content><Select.Item value="Open">Open</Select.Item><Select.Item value="In progress">In progress</Select.Item><Select.Item value="Verified">Verified</Select.Item></Select.Content></Select.Root></Flex>
      <Progress value={action.progress}/>
      <Text size="1" color="gray">Verification here is a demonstration, not evidence of realized savings.</Text>
    </Flex><Flex gap="2" justify="end" mt="4"><Dialog.Close><Button variant="soft">Close</Button></Dialog.Close></Flex>
  </Dialog.Content>
 </Dialog.Root>;
}
function ActionRows({rows,onUpdate}:{rows:DemoAction[];onUpdate:(id:string,status:Status)=>void}){
 return <div className="cs-table-scroll"><Table.Root variant="surface" size="2">
  <Table.Header><Table.Row><Table.ColumnHeaderCell>Action / ID</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Machine</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Progress</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Opportunity</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Due</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Review</Table.ColumnHeaderCell></Table.Row></Table.Header>
  <Table.Body>{rows.map(a=><Table.Row key={a.id}><Table.RowHeaderCell><Text weight="medium">{a.title}</Text><Text as="div" size="1" color="gray">{a.id} · {a.owner}</Text></Table.RowHeaderCell><Table.Cell>{a.machine}</Table.Cell><Table.Cell><StatusBadge status={a.status}/></Table.Cell><Table.Cell><Flex gap="2" align="center"><Progress value={a.progress} size="1" style={{width:72}}/><Text size="1">{a.progress}%</Text></Flex></Table.Cell><Table.Cell>{money(a.cost)}</Table.Cell><Table.Cell>{a.due}</Table.Cell><Table.Cell><SampleDialog action={a} onUpdate={status=>onUpdate(a.id,status)}/></Table.Cell></Table.Row>)}</Table.Body>
 </Table.Root>{!rows.length&&<Text as="p" size="2" color="gray" className="cs-empty">No matching actions. Adjust the filters.</Text>}</div>;
}
function Metric({label,value,note,children}:{label:string;value:string;note:string;children?:React.ReactNode}){
 return <Card className="cs-metric" size="3" variant="surface"><Text as="div" size="2" color="gray">{label}</Text><div className="cs-metric-number">{value}</div>{children}<Text as="div" size="1" color="gray">{note}</Text></Card>;
}
export default function ComponentLab(){
 const background=useLinkedBackground();
 const finish=useSurfaceAppearance();
 const [follow,setFollow]=useLabPreference('components.follow',true,[true,false]);
 const [profile,setProfile]=useLabPreference('components.palette',0,PROFILES.map((_,i)=>i));
 const [skin,setSkin]=useLabPreference<'library'|'omikora'>('components.skin','omikora',['library','omikora']);
 const [layout,setLayout]=useLabPreference<'bento'|'table'>('components.layout','bento',['bento','table']);
 const [surface,setSurface]=useLabPreference<'solid'|'translucent'>('components.surface','solid',['solid','translucent']);
 const [radius,setRadius]=useLabPreference<'small'|'medium'|'large'>('components.radius','large',['small','medium','large']);
 const [scaling,setScaling]=useLabPreference<'90%'|'100%'|'110%'>('components.scaling','100%',['90%','100%','110%']);
 const [motion,setMotion]=useLabPreference('components.motion',true,[true,false]);
 const [shader,setShader]=useLabPreference('components.shader',false,[true,false]);
 const [actions,setActions]=useState(INITIAL),[search,setSearch]=useState(''),[machine,setMachine]=useState('all'),[status,setStatus]=useState('all'),[sort,setSort]=useState<'impact'|'id'>('impact'),[tab,setTab]=useState('overview');
 const still=useStill();
 const selected=follow?(PROFILES.find(x=>x.name===sharedPaletteName(background))??PROFILES[0]):PROFILES[profile]!;
 const p:Profile=follow?{...selected,base:readableBase(background.colors[0],selected.appearance==='light'?'#20343f':'#edf4f8',selected.base),colors:background.colors}:selected;
 const animate=motion&&!still&&(!follow||(background.running&&!background.low));
 const rows=useMemo(()=>actions.filter(a=>(machine==='all'||a.machine===machine)&&(status==='all'||a.status===status)&&(a.title+' '+a.id+' '+a.owner).toLowerCase().includes(search.toLowerCase().trim())).sort((a,b)=>sort==='impact'?b.cost-a.cost:a.id.localeCompare(b.id)),[actions,machine,status,search,sort]);
 const verified=rows.filter(a=>a.status==='Verified').length,open=rows.length-verified,opportunity=rows.reduce((s,a)=>s+a.cost,0);
 const update=(id:string,next:Status)=>setActions(old=>old.map(a=>a.id===id?{...a,status:next,progress:next==='Verified'?100:next==='Open'?0:a.progress===100?50:Math.max(10,a.progress)}:a));
 const reset=()=>{setSearch('');setMachine('all');setStatus('all');setSort('impact');setActions(INITIAL);};
 return <main className="cs-lab"><header className="top"><div className="brand"><span className="enso"/><div><strong>OMIKORA</strong><small>Visual Lab · Components</small></div></div><nav className="lab-links"><a href="?">Background Lab</a><a href="?view=charts">Chart Lab</a></nav><span className="status">Radix Themes 3.2.1</span></header>
 <section className="intro"><div><small>DESIGN R&D / 03</small><h1>A coherent operational workspace.</h1><p>Real Radix components, Omikora-inspired styling and functional sample actions.</p></div></section>
 <Theme appearance={p.appearance} accentColor={p.accent} grayColor={p.gray} radius={radius} scaling={scaling} panelBackground={surface} className={'cs-theme cs-'+skin} data-motion={animate?'on':'off'}>
 <div className="cs-lab-grid">
 <Card className="cs-config" size="3">
  <Heading size="3" mb="3">Design controls</Heading>
  <div className="cs-control"><Text size="2" weight="medium">Component treatment</Text><SegmentedControl.Root value={skin} onValueChange={v=>setSkin(v as typeof skin)}><SegmentedControl.Item value="library">Library</SegmentedControl.Item><SegmentedControl.Item value="omikora">Omikora</SegmentedControl.Item></SegmentedControl.Root></div>
  <div className="cs-control"><Text size="2" weight="medium">Palette</Text><Select.Root value={follow?'shared':String(profile)} onValueChange={v=>{if(v==='shared')setFollow(true);else{setProfile(Number(v));setFollow(false);}}}><Select.Trigger aria-label="Palette"/><Select.Content><Select.Item value="shared">Follow background · {sharedPaletteName(background)}</Select.Item>{PROFILES.map((r,i)=><Select.Item key={r.name} value={String(i)}>{r.name} (independent)</Select.Item>)}</Select.Content></Select.Root></div>
  <div className="cs-control"><Text size="2" weight="medium">Panel material</Text><SegmentedControl.Root value={surface} onValueChange={v=>setSurface(v as typeof surface)}><SegmentedControl.Item value="solid">Solid</SegmentedControl.Item><SegmentedControl.Item value="translucent">Glass</SegmentedControl.Item></SegmentedControl.Root></div>
  <div className="cs-control"><Text size="2" weight="medium">Radius</Text><SegmentedControl.Root value={radius} onValueChange={v=>setRadius(v as typeof radius)}><SegmentedControl.Item value="small">S</SegmentedControl.Item><SegmentedControl.Item value="medium">M</SegmentedControl.Item><SegmentedControl.Item value="large">L</SegmentedControl.Item></SegmentedControl.Root></div>
  <div className="cs-control"><Text size="2" weight="medium">Density</Text><SegmentedControl.Root value={scaling} onValueChange={v=>setScaling(v as typeof scaling)}>{(['90%','100%','110%'] as const).map(v=><SegmentedControl.Item key={v} value={v}>{v}</SegmentedControl.Item>)}</SegmentedControl.Root></div>
  <div className="cs-control"><Text size="2" weight="medium">Composition</Text><SegmentedControl.Root value={layout} onValueChange={v=>setLayout(v as typeof layout)}><SegmentedControl.Item value="bento">Bento</SegmentedControl.Item><SegmentedControl.Item value="table">Table</SegmentedControl.Item></SegmentedControl.Root></div>
  <Flex justify="between" align="center" mb="3"><Text size="2" as="label" htmlFor="cs-motion">Motion</Text><Switch id="cs-motion" checked={motion} onCheckedChange={setMotion}/></Flex>
  <Flex justify="between" align="center" mb="3"><Text size="2" as="label" htmlFor="cs-shader">Paper backdrop</Text><Switch id="cs-shader" checked={shader} onCheckedChange={setShader}/></Flex>
  <SurfaceControls {...finish}/><Text as="p" size="1" color="gray">Library uses the default Radix component treatment. Shared finishes apply only to Omikora preview cards. Omikora adds scoped surfaces and hierarchy; both use the same real controls.</Text>
 </Card>
 <section className="cs-workspace" data-finish={finish.settings.finish} style={{background:p.base,...surfaceStyle(finish.settings)}}>
  {shader&&<div className="cs-backdrop" aria-hidden="true"><MeshGradient width="100%" height="100%" colors={[...p.colors]} speed={animate ? .15 : 0} distortion={.45} swirl={.2} grainOverlay={.08} maxPixelCount={360000}/></div>}
  <div className="cs-workspace-inner">
  <div className="cs-workspace-head"><div><Text as="div" size="1" color="gray" weight="bold" className="cs-eyebrow">CONTINUOUS IMPROVEMENT / WORKSPACE</Text><Heading size="6" mt="1">Execution & impact</Heading><Text size="2" color="gray">Example action register · session only</Text></div><Badge variant="outline" color="gray">SAMPLE DATA</Badge></div>
  <Tabs.Root value={tab} onValueChange={setTab}>
   <Tabs.List aria-label="Sample workspace views"><Tabs.Trigger value="overview">Overview</Tabs.Trigger><Tabs.Trigger value="actions">Actions</Tabs.Trigger><Tabs.Trigger value="controls">Controls</Tabs.Trigger></Tabs.List>
   <div className="cs-filter"><TextField.Root value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search actions…" aria-label="Search sample actions"/>
    <Select.Root value={machine} onValueChange={setMachine}><Select.Trigger aria-label="Machine"/><Select.Content><Select.Item value="all">All machines</Select.Item><Select.Item value="SLF01">SLF01</Select.Item><Select.Item value="SLF02">SLF02</Select.Item></Select.Content></Select.Root>
    <Select.Root value={status} onValueChange={setStatus}><Select.Trigger aria-label="Status"/><Select.Content><Select.Item value="all">All statuses</Select.Item><Select.Item value="Open">Open</Select.Item><Select.Item value="In progress">In progress</Select.Item><Select.Item value="Verified">Verified</Select.Item></Select.Content></Select.Root>
    <DropdownMenu.Root><DropdownMenu.Trigger><Button variant="soft">Sort <DropdownMenu.TriggerIcon/></Button></DropdownMenu.Trigger><DropdownMenu.Content><DropdownMenu.RadioGroup value={sort} onValueChange={v=>setSort(v as typeof sort)}><DropdownMenu.RadioItem value="impact">Highest opportunity</DropdownMenu.RadioItem><DropdownMenu.RadioItem value="id">Action ID</DropdownMenu.RadioItem></DropdownMenu.RadioGroup><DropdownMenu.Separator/><DropdownMenu.Item onSelect={reset}>Reset sample</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Root>
   </div>
   <Tabs.Content value="overview">
    <div className={'cs-bento cs-layout-'+layout}>
      <Card size="3" className="cs-hero" variant="surface"><Text size="1" color="gray" weight="bold" className="cs-eyebrow">IMPROVEMENT OPPORTUNITY</Text><Heading size="8" className="cs-big">{money(opportunity)}</Heading><Text size="2" color="gray">Estimated opportunity · not verified financial savings</Text><div className="cs-hero-foot"><div><Text size="1" color="gray">Selected actions</Text><Heading size="5">{rows.length}</Heading></div><div><Text size="1" color="gray">Pending verification</Text><Heading size="5">{open}</Heading></div><div className="cs-hero-action"><Tooltip content="Open the sample action register"><Button onClick={()=>setTab('actions')}>Review actions</Button></Tooltip></div></div></Card>
      <Metric label="Open actions" value={String(open)} note="Open or in progress"><Progress value={rows.length?open/rows.length*100:0}/></Metric>
      <Metric label="Verified actions" value={String(verified)} note={rows.length?verified+' of '+rows.length+' selected actions':'No selected actions'}><Progress color="green" value={rows.length?verified/rows.length*100:0}/></Metric>
      <Card size="3" className="cs-register" variant="surface"><Flex align="center" justify="between" gap="2" wrap="wrap" mb="3"><Heading size="4">Priority register</Heading><Button variant="ghost" onClick={()=>setTab('actions')}>Full register</Button></Flex><ActionRows rows={rows} onUpdate={update}/></Card>
      <Card size="3" className="cs-insights" variant="surface"><Heading size="3">Operational signals</Heading><Text as="p" size="2" color="gray">Calculated from the example register, not inferred causes.</Text><div className="cs-signal"><Badge color="amber">Attention</Badge><Text as="div" weight="medium">{open} actions need follow-up</Text><Text as="div" size="1" color="gray">Review the owner, due date and evidence.</Text></div><div className="cs-signal"><Badge color="green">Verified</Badge><Text as="div" weight="medium">{verified} actions marked verified</Text><Text as="div" size="1" color="gray">Status does not establish savings.</Text></div></Card>
    </div>
   </Tabs.Content>
   <Tabs.Content value="actions"><Card size="3" variant="surface"><Heading size="4" mb="3">All selected actions</Heading><ActionRows rows={rows} onUpdate={update}/></Card></Tabs.Content>
   <Tabs.Content value="controls"><Card size="3"><Heading size="4" mb="3">Component specimen</Heading><Flex wrap="wrap" gap="3" align="center" mb="4"><Tooltip content="Return to overview"><Button onClick={()=>setTab('overview')}>Primary</Button></Tooltip><Button variant="soft" onClick={()=>setTab('actions')}>Secondary</Button><Button variant="outline" onClick={reset}>Reset sample</Button><Button disabled>Disabled</Button></Flex><Flex gap="2" wrap="wrap" mb="4">{(['Open','In progress','Verified'] as const).map(s=><StatusBadge key={s} status={s}/>)}</Flex><Text size="2" color="gray">Use Tab, arrow keys and Escape to test keyboard navigation. Open an action to test modal focus and status changes.</Text></Card></Tabs.Content>
  </Tabs.Root></div></section></div>
 </Theme><footer>Radix Themes supplies the actual UI components and interactions (MIT). Omikora styling and layout are local experimental compositions. Visual preferences are saved locally; sample actions are session only. No production app settings, data or report calculations are accessed. No release or performance claim.</footer></main>;
}
