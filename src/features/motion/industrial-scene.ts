/** Orthographic scene: exact ray-box intersections, no live plant data. */
export const INDUSTRIAL_FRAGMENT=`
precision highp float;
uniform vec2 uResolution;
uniform float uTime,uIntensity,uDark;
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
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;
 vec2 sc=(2.*gl_FragCoord.xy-uResolution)/uResolution.y;
 float angle=.76+.075*sin(uTime*.11);
 vec3 rd=normalize(vec3(-cos(angle),-.94,-sin(angle)));
 vec3 right=normalize(cross(rd,vec3(0.,1.,0.)));
 vec3 up=normalize(cross(right,rd));
 float aspect=uResolution.x/uResolution.y;
 vec3 ro=vec3(0.,.25,0.)-rd*18.+right*(sc.x-aspect*.25)*4.5+up*(sc.y+.12)*4.5;
 nearest=100.;materialId=0.;hitNormal=vec3(0.,1.,0.);hitCenter=vec3(0.);hitSize=vec3(1.);
 block(ro,rd,vec3(0.,-.35,0.),vec3(3.45,.32,2.70),1.);
 block(ro,rd,vec3(0.,-.008,0.),vec3(3.32,.025,2.57),2.);
 block(ro,rd,vec3(-1.34,.68,-.70),vec3(1.18,.68,.95),3.);
 block(ro,rd,vec3(-1.34,1.40,-.70),vec3(1.25,.075,1.02),4.);
 block(ro,rd,vec3(-1.34,.81,.28),vec3(.92,.27,.045),5.);
 block(ro,rd,vec3(1.02,.50,-1.02),vec3(.92,.50,.76),3.);
 block(ro,rd,vec3(1.02,1.05,-1.02),vec3(.99,.065,.82),4.);
 block(ro,rd,vec3(1.02,.62,-.24),vec3(.70,.19,.035),5.);
 block(ro,rd,vec3(-1.24,.34,1.43),vec3(.93,.34,.62),6.);
 block(ro,rd,vec3(-1.24,.73,1.43),vec3(.99,.065,.69),4.);
 block(ro,rd,vec3(1.84,.75,1.13),vec3(.48,.75,.48),7.);
 block(ro,rd,vec3(1.84,1.54,1.13),vec3(.52,.06,.52),4.);
 for(int i=0;i<3;i++){float x=-2.12+float(i)*.78;block(ro,rd,vec3(x,1.51,-.70),vec3(.25,.035,.66),8.);}
 block(ro,rd,vec3(.70,1.19,-1.20),vec3(.25,.09,.31),7.);
 block(ro,rd,vec3(1.36,1.19,-1.20),vec3(.25,.09,.31),7.);
 block(ro,rd,vec3(-.10,1.30,-1.72),vec3(.12,1.30,.12),7.);
 block(ro,rd,vec3(-.10,2.62,-1.72),vec3(.16,.06,.16),4.);
 float tx=2.85*sin(uTime*.14);
 block(ro,rd,vec3(tx,.13,2.14),vec3(.32,.12,.15),9.);
 block(ro,rd,vec3(tx+.22*cos(uTime*.14),.22,2.14),vec3(.12,.10,.15),6.);
 block(ro,rd,vec3(0.,.03,2.52),vec3(3.26,.023,.027),10.);
 block(ro,rd,vec3(3.28,.03,0.),vec3(.027,.023,2.52),10.);
 vec3 night=mix(vec3(.025,.042,.065),uBase,.55);
 vec3 day=mix(vec3(.78,.85,.89),uBase,.65);
 vec3 bg=mix(day,night,uDark);
 float halo=exp(-dot(sc-vec2(aspect*.38,-.14),sc-vec2(aspect*.38,-.14))*.48);
 bg+=vec3(.12,.22,.32)*halo*.15*uIntensity;
 vec3 col=bg;
 if(materialId>0.){
  vec3 pos=ro+rd*nearest,n=hitNormal;
  vec3 steel=mix(vec3(.61,.69,.74),vec3(.17,.24,.31),uDark);
  vec3 amber=mix(vec3(.96,.62,.28),uAccent,.22);
  vec3 m=steel;
  if(materialId<1.5)m=mix(vec3(.51,.59,.65),vec3(.075,.12,.18),uDark);
  else if(materialId<2.5)m=mix(vec3(.69,.74,.76),vec3(.12,.17,.22),uDark);
  else if(materialId<3.5)m=steel;
  else if(materialId<4.5)m=mix(vec3(.82,.86,.87),vec3(.31,.39,.46),uDark);
  else if(materialId<5.5)m=vec3(.17,.26,.34);
  else if(materialId<6.5)m=mix(vec3(.78,.80,.77),vec3(.29,.31,.32),uDark);
  else if(materialId<7.5)m=mix(vec3(.61,.67,.69),vec3(.33,.40,.44),uDark);
  else if(materialId<8.5)m=vec3(.21,.36,.45);
  else m=amber;
  float diff=.45+.55*max(0.,dot(n,normalize(vec3(-.65,1.,.85))));
  col=m*diff;
  vec3 local=(pos-hitCenter)/hitSize;
  if(materialId>2.5&&materialId<3.5&&n.y<.5){
   float seam=abs(fract((n.z!=0.?pos.x:pos.z)*4.)-.5);
   col*=mix(.75,1.,smoothstep(.015,.055,seam));
   float row=abs(local.y-.32),pane=abs(fract((n.z!=0.?pos.x:pos.z)*2.1)-.5);
   if(row<.17&&pane<.36)col=mix(col,amber*(.45+.35*uIntensity),.76);
  }
  if(materialId>4.5&&materialId<5.5){
   float divider=abs(fract(pos.x*4.)-.5);
   col=mix(col,amber*(.56+.25*uIntensity),smoothstep(.06,.15,divider)*.86);
  }
  if(materialId>1.5&&materialId<2.5&&n.y>.5){
   float marking=1.-smoothstep(.014,.028,abs(pos.z-2.14));
   col=mix(col,amber,marking*step(.48,fract(pos.x*1.6))*.72);
   float grid=min(abs(fract(pos.x*2.)-.5),abs(fract(pos.z*2.)-.5));
   col*=mix(.87,1.,smoothstep(.012,.040,grid));
  }
  if(materialId>9.5)col=amber*(.64+.22*uIntensity);
  col+=vec3(.08,.14,.20)*pow(1.-max(0.,dot(n,-rd)),3.)*.45;
 }
 col=mix(bg,col,smoothstep(.06,.39,uv.x));
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
 gl_FragColor=vec4(clamp(col+grain*.004,0.,1.),1.);
}
`;
