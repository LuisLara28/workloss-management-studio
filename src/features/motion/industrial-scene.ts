/**
 * Industrial Landscape (WebGL 1). A conceptual factory campus seen through an orthographic isometric camera: exact
 * ray-box and ray-cylinder intersections, cast shadows from one directional light (a second trace toward the light),
 * an ambient-occlusion approximation at wall bases, glass reflections and distance haze. Illustrative only: it does not
 * represent a real facility and is not linked to plant data.
 */
export const INDUSTRIAL_FRAGMENT = `
precision highp float;
uniform vec2 uResolution;
uniform float uTime,uCamTime,uIntensity,uDark,uCamHeight,uScale,uAmbient,uReflect,uFog;
uniform vec2 uLight;
uniform vec3 uBase,uAccent;
float nearest; vec3 hitNormal; float materialId; vec3 hitCenter; vec3 hitSize;
void block(vec3 ro,vec3 rd,vec3 c,vec3 h,float mat){
 vec3 inv=1./rd;
 vec3 t0=(c-h-ro)*inv,t1=(c+h-ro)*inv;
 vec3 lo=min(t0,t1),hi=max(t0,t1);
 float en=max(lo.x,max(lo.y,lo.z)),ex=min(hi.x,min(hi.y,hi.z));
 if(ex>=max(en,0.)&&en>0.&&en<nearest){
  nearest=en;materialId=mat;hitCenter=c;hitSize=h;
  if(lo.x>=lo.y&&lo.x>=lo.z)hitNormal=vec3(-sign(rd.x),0.,0.);
  else if(lo.y>=lo.z)hitNormal=vec3(0.,-sign(rd.y),0.);
  else hitNormal=vec3(0.,0.,-sign(rd.z));
 }
}
// Vertical cylinder standing on y=base: side wall (mat) and flat top (mat+1).
void tank(vec3 ro,vec3 rd,vec3 c,float r,float h,float mat){
 vec2 oc=ro.xz-c.xz,d=rd.xz;
 float a=dot(d,d),b=dot(oc,d),k=dot(oc,oc)-r*r,disc=b*b-a*k;
 if(disc>=0.&&a>0.){
  float t=(-b-sqrt(disc))/a,y=ro.y+rd.y*t;
  if(t>0.&&t<nearest&&y>c.y&&y<c.y+h){vec2 q=oc+d*t;nearest=t;materialId=mat;hitCenter=vec3(c.x,c.y+h*.5,c.z);hitSize=vec3(r,h*.5,r);hitNormal=normalize(vec3(q.x,0.,q.y));}
 }
 float tt=(c.y+h-ro.y)/rd.y;
 if(tt>0.&&tt<nearest){vec2 q=oc+d*tt;if(dot(q,q)<r*r){nearest=tt;materialId=mat+1.;hitCenter=vec3(c.x,c.y+h,c.z);hitSize=vec3(r,.01,r);hitNormal=vec3(0.,1.,0.);}}
}
void sceneTrace(vec3 ro,vec3 rd){
 nearest=100.;materialId=0.;hitNormal=vec3(0.,1.,0.);hitCenter=vec3(0.);hitSize=vec3(1.);
 block(ro,rd,vec3(0.,-.35,0.),vec3(3.45,.32,2.70),1.);
 block(ro,rd,vec3(0.,-.008,0.),vec3(3.32,.025,2.57),2.);
 // Main hall with clerestory band and saw-tooth skylights.
 block(ro,rd,vec3(-1.34,.68,-.70),vec3(1.18,.68,.95),3.);
 block(ro,rd,vec3(-1.34,1.40,-.70),vec3(1.25,.075,1.02),4.);
 block(ro,rd,vec3(-1.34,.81,.28),vec3(.92,.27,.045),5.);
 for(int i=0;i<3;i++){float x=-2.12+float(i)*.78;block(ro,rd,vec3(x,1.51,-.70),vec3(.25,.035,.66),8.);}
 // Press hall.
 block(ro,rd,vec3(1.02,.50,-1.02),vec3(.92,.50,.76),3.);
 block(ro,rd,vec3(1.02,1.05,-1.02),vec3(.99,.065,.82),4.);
 block(ro,rd,vec3(1.02,.62,-.24),vec3(.70,.19,.035),5.);
 block(ro,rd,vec3(.70,1.19,-1.20),vec3(.25,.09,.31),7.);
 block(ro,rd,vec3(1.36,1.19,-1.20),vec3(.25,.09,.31),7.);
 // Warehouse with dock doors.
 block(ro,rd,vec3(-1.24,.34,1.43),vec3(.93,.34,.62),6.);
 block(ro,rd,vec3(-1.24,.73,1.43),vec3(.99,.065,.69),4.);
 // Office tower and stack.
 block(ro,rd,vec3(1.84,.75,1.13),vec3(.48,.75,.48),7.);
 block(ro,rd,vec3(1.84,1.54,1.13),vec3(.52,.06,.52),4.);
 block(ro,rd,vec3(-.10,1.30,-1.72),vec3(.12,1.30,.12),7.);
 block(ro,rd,vec3(-.10,2.62,-1.72),vec3(.16,.06,.16),4.);
 // Rooftop units.
 block(ro,rd,vec3(-.62,1.55,-1.25),vec3(.15,.07,.11),13.);
 block(ro,rd,vec3(-.62,1.55,-.95),vec3(.15,.07,.11),13.);
 block(ro,rd,vec3(-1.55,.86,1.25),vec3(.17,.065,.12),13.);
 // Storage tanks.
 tank(ro,rd,vec3(2.72,0.,-.42),.34,1.12,11.);
 tank(ro,rd,vec3(2.72,0.,.42),.29,.88,11.);
 // Logistics: guided vehicle on the front lane, truck on the side road.
 float tx=2.85*sin(uTime*.14);
 block(ro,rd,vec3(tx,.13,2.14),vec3(.32,.12,.15),9.);
 block(ro,rd,vec3(tx+.22*cos(uTime*.14),.22,2.14),vec3(.12,.10,.15),6.);
 float tz=1.9*sin(uTime*.09+1.3);
 block(ro,rd,vec3(3.02,.19,tz),vec3(.15,.17,.40),14.);
 block(ro,rd,vec3(3.02,.15,tz+.50*sign(cos(uTime*.09+1.3))),vec3(.14,.13,.11),13.);
 block(ro,rd,vec3(0.,.03,2.52),vec3(3.26,.023,.027),10.);
 block(ro,rd,vec3(3.28,.03,0.),vec3(.027,.023,2.52),10.);
 // Lamp posts along the lane.
 for(int i=0;i<5;i++){float x=-2.4+float(i)*1.2;block(ro,rd,vec3(x,.32,2.36),vec3(.016,.32,.016),7.);block(ro,rd,vec3(x,.655,2.36),vec3(.05,.016,.05),10.);}
}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;
 vec2 sc=(2.*gl_FragCoord.xy-uResolution)/uResolution.y;
 float angle=.76+.075*sin(uCamTime*.11);
 float elev=.94+.42*uCamHeight;
 vec3 rd=normalize(vec3(-cos(angle),-elev,-sin(angle)));
 vec3 right=normalize(cross(rd,vec3(0.,1.,0.)));
 vec3 up=normalize(cross(right,rd));
 float aspect=uResolution.x/uResolution.y;
 float span=4.5/uScale;
 vec3 ro=vec3(0.,.25,0.)-rd*18.+right*(sc.x-aspect*.25)*span+up*(sc.y+.12)*span;
 sceneTrace(ro,rd);
 float id=materialId,dist=nearest;
 vec3 n=hitNormal,hc=hitCenter,hs=hitSize,pos=ro+rd*dist;

 vec3 night=mix(vec3(.045,.075,.125),uBase,.4);
 // Dusk: warm light low on the horizon, deep blue above (dark mode only).
 night+=vec3(.30,.15,.05)*pow(1.-uv.y,3.)*.22*(.6+.4*uIntensity);
 vec3 day=mix(vec3(.78,.85,.89),uBase,.65);
 vec3 bg=mix(day,night,uDark);
 float halo=exp(-dot(sc-vec2(aspect*.38,-.14),sc-vec2(aspect*.38,-.14))*.48);
 bg+=vec3(.12,.22,.32)*halo*.15*uIntensity;
 bg=mix(bg,bg*mix(1.06,1.18,uDark),uv.y*.5);
 vec3 haze=mix(mix(bg,vec3(.86,.90,.94),.35),mix(bg,vec3(.18,.24,.32),.45),uDark);
 vec3 amber=mix(vec3(.96,.62,.28),uAccent,.22);
 vec3 col=bg;
 if(id>0.){
  vec3 steel=mix(vec3(.61,.69,.74),vec3(.12,.17,.24),uDark);
  vec3 emissive=vec3(0.);
  vec3 m=steel;
  if(id<1.5)m=mix(vec3(.51,.59,.65),vec3(.075,.12,.18),uDark);
  else if(id<2.5)m=mix(vec3(.69,.74,.76),vec3(.12,.17,.22),uDark);
  else if(id<3.5)m=steel;
  else if(id<4.5)m=mix(vec3(.82,.86,.87),vec3(.31,.39,.46),uDark);
  else if(id<5.5)m=vec3(.17,.26,.34);
  else if(id<6.5)m=mix(vec3(.78,.80,.77),vec3(.29,.31,.32),uDark);
  else if(id<7.5)m=mix(vec3(.61,.67,.69),vec3(.33,.40,.44),uDark);
  else if(id<8.5)m=vec3(.21,.36,.45);
  else if(id<10.5)m=amber;
  else if(id<11.5)m=mix(vec3(.80,.83,.85),vec3(.30,.36,.42),uDark);
  else if(id<12.5)m=mix(vec3(.86,.88,.90),vec3(.36,.42,.48),uDark);
  else if(id<13.5)m=mix(vec3(.42,.47,.51),vec3(.12,.15,.19),uDark);
  else m=mix(vec3(.30,.45,.60),vec3(.20,.32,.45),uDark);

  vec3 L=normalize(vec3(uLight.x*.9,1.,uLight.y*1.2));
  float amb=mix(.22,.62,uAmbient);
  float lambert=max(0.,dot(n,L));
  // Cast shadow: one more trace toward the light from just above the surface.
  sceneTrace(pos+n*.004,L);
  float lit=nearest<99.?0.:1.;
  float diff=amb+(1.-amb)*lambert*mix(.22,1.,lit);
  // Ambient occlusion approximation: wall bases darken toward the ground.
  if(n.y<.5)diff*=mix(.64,1.,smoothstep(0.,.42,pos.y));
  col=m*diff;
  vec3 local=(pos-hc)/hs;
  float along=n.z!=0.?pos.x:pos.z;
  if(id>2.5&&id<3.5&&n.y<.5){
   float seam=abs(fract(along*4.)-.5);
   col*=mix(.75,1.,smoothstep(.015,.055,seam));
  }
  // Window grid, floor by floor: at dusk most windows glow warm, a few stay dark; by day they read as glass.
  bool facade=n.y<.5&&((id>2.5&&id<3.5)||(id>6.5&&id<7.5&&hs.x>.3)||(id>5.5&&id<6.5&&local.y>.15));
  if(facade&&pos.y>.07){
   float fh=id>6.5?.15:.2;
   float fy=pos.y/fh, row=fract(fy), fl=floor(fy);
   float cw=id>6.5?.13:.2;
   float cx=along/cw, cell=fract(cx), ci=floor(cx);
   float frame=step(.2,row)*step(row,.8)*step(.16,cell)*step(cell,.84);
   float on=step(.3,hash(vec2(ci,fl)+hc.xz*7.13));
   float warm=.75+.5*hash(vec2(fl*1.7,ci)+3.1);
   vec3 glassCol=mix(vec3(.34,.42,.50),vec3(.05,.08,.13),uDark);
   vec3 lamp=mix(vec3(1.,.58,.26),amber,.35)*warm*(1.05+.55*uIntensity);
   vec3 w=mix(glassCol,lamp,on*uDark);
   col=mix(col,w,frame*.92);
   // A soft halo on the wall around each lit window, so windows glow rather than read as flat squares.
   float dWin=max(max(abs(cell-.5)-.34,0.),max(abs(row-.5)-.3,0.));
   col+=lamp*exp(-dWin*22.)*(1.-frame)*on*uDark*.28;
   emissive+=lamp*frame*on*uDark;
  }
  if(id>4.5&&id<5.5){
   float divider=abs(fract(pos.x*4.)-.5);
   col=mix(col,amber*(.56+.25*uIntensity),smoothstep(.06,.15,divider)*.86);
  }
  if(id>5.5&&id<6.5&&n.y<.5&&hs.y>.3){
   // Dock doors with a lit header strip at night.
   float door=step(abs(fract(along*2.6)-.5),.27)*step(local.y,-.05);
   col=mix(col,col*.52,door);
   col=mix(col,amber*.8,door*step(-.12,local.y)*uDark*.7);
  }
  if(id>10.5&&id<11.5){col*=mix(.86,1.,smoothstep(.02,.06,abs(fract(pos.y*3.2)-.5)));}
  if(id>1.5&&id<2.5&&n.y>.5){
   float marking=1.-smoothstep(.014,.028,abs(pos.z-2.14));
   col=mix(col,amber,marking*step(.48,fract(pos.x*1.6))*.72);
   float grid=min(abs(fract(pos.x*2.)-.5),abs(fract(pos.z*2.)-.5));
   col*=mix(.87,1.,smoothstep(.012,.040,grid));
  }
  if(id>9.5&&id<10.5)col=amber*(.64+.22*uIntensity);
  if(n.y>.5&&id<2.5){
   // Pools of light under the lamps (night) and near the docks.
   float pool=0.;
   for(int i=0;i<5;i++){vec2 d=pos.xz-vec2(-2.4+float(i)*1.2,2.36);pool+=exp(-dot(d,d)*5.);}
   col+=amber*pool*.32*uDark*(.6+.4*uIntensity);
  }
  // Reflections: glass and roofs pick up the sky by Fresnel and a sharp highlight of the light.
  vec3 r=reflect(rd,n);
  float fres=pow(1.-max(0.,dot(n,-rd)),4.);
  vec3 sky=mix(vec3(.74,.84,.93),vec3(.12,.18,.27),uDark);
  float glassy=(id>4.5&&id<5.5)||(id>7.5&&id<8.5)?1.:(id>3.5&&id<4.5)||(id>10.5&&id<12.5)?.45:.15;
  col+=sky*fres*uReflect*glassy*.9;
  col+=vec3(1.,.95,.86)*pow(max(0.,dot(r,L)),36.)*uReflect*glassy*lit*.9;
  col+=vec3(.08,.14,.20)*pow(1.-max(0.,dot(n,-rd)),3.)*.45;
  // Atmospheric perspective: farther and lower surfaces fade into the haze.
  float depth=clamp((dist-15.)/6.,0.,1.);
  float fog=uFog*(.18+.62*depth)+uFog*.22*(1.-smoothstep(0.,1.1,pos.y));
  col=mix(col,haze,clamp(fog,0.,.8));
  // Lit windows keep their glow through the haze (a light source, not a lit surface).
  col+=emissive*clamp(fog,0.,.8)*.7;
 }
 col=mix(bg,col,smoothstep(.06,.39,uv.x));
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
 gl_FragColor=vec4(clamp(col+grain*.004,0.,1.),1.);
}
`;
