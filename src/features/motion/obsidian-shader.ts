/** Local WebGL 1 shader. Two sculptural solids with surface normals and environment-style reflections. */
export const OBSIDIAN_VERTEX = 'attribute vec2 aPosition; void main(){gl_Position=vec4(aPosition,0.,1.);}';
export const OBSIDIAN_FRAGMENT = `
precision highp float;
uniform vec2 uResolution;
uniform float uTime,uIntensity,uDark;
uniform vec3 uBase,uAccent;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float ring(vec3 p,vec3 center,float angle,float tilt,float radius,float tube){
 p-=center;p.xy=rot(angle)*p.xy;p.xz=rot(tilt)*p.xz;
 p.y*=1.12;
 vec2 q=vec2(length(p.xy)-radius,p.z);
 return (length(q)-tube)*.88;
}
vec2 scene(vec3 p){
 // One full motion cycle is about 35 seconds at 1x, rather than 7.5 minutes.
 float t=uTime*.18;
 float a=ring(p,vec3(.65+.095*sin(t),-.08+.13*cos(t),0.),-.30+.42*sin(t),.66+.34*cos(t),.65,.225);
 float b=ring(p,vec3(1.24+.075*cos(t+.9),-.66+.10*sin(t+.9),-.50),.28+.29*cos(t+.8),.95+.30*sin(t+.8),.72,.18);
 return a<b?vec2(a,1.):vec2(b,2.);
}
vec3 normalAt(vec3 p){vec2 e=vec2(.002,0.);return normalize(vec3(scene(p+e.xyy).x-scene(p-e.xyy).x,scene(p+e.yxy).x-scene(p-e.yxy).x,scene(p+e.yyx).x-scene(p-e.yyx).x));}
float softbox(vec3 r,vec3 dir,float width){return exp(-(1.-max(0.,dot(r,normalize(dir))))/width);}
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;
 vec2 p=(2.*gl_FragCoord.xy-uResolution)/uResolution.y;
 vec3 darkBase=mix(vec3(.035,.045,.062),uBase,.38);
 vec3 lightBase=mix(vec3(.83,.86,.90),uBase,.6);
 vec3 base=mix(lightBase,darkBase,uDark);
 float ambient=exp(-dot(p-vec2(.95,.2),p-vec2(.95,.2))*.65);
 vec3 accent=mix(vec3(.32,.43,.59),uAccent,.45);
 vec3 bg=base+accent*ambient*mix(.055,.105,uDark)*uIntensity;
 vec3 ro=vec3(p,3.5),rd=vec3(0.,0.,-1.);
 float travel=0.;vec2 hit=vec2(0.);bool found=false;
 if(p.x>-.45 && p.x<2.4){
 for(int i=0;i<52;i++){
  hit=scene(ro+rd*travel);
  if(hit.x<.0015){found=true;break;}
  travel+=max(hit.x,.0015);if(travel>7.)break;
 }}
 vec3 col=bg;
 if(found){
  vec3 pos=ro+rd*travel,n=normalAt(pos),r=reflect(rd,n);
  float fres=pow(1.-max(0.,n.z),3.);
  float key=softbox(r,vec3(-.65,.88,1.),.055);
  float strip=softbox(r,vec3(.8,.45+.23*sin(uTime*.18),.3+.15*cos(uTime*.18)),.04);
  float fill=softbox(r,vec3(-.7,-.55,.25),.16);
  float diff=max(0.,dot(n,normalize(vec3(-.45,.7,1.))));
  vec3 metal=mix(vec3(.58,.63,.69),vec3(.043,.052,.073),uDark);
  metal=mix(metal,accent,.055*uIntensity);
  vec3 reflected=vec3(.77,.86,1.)*key*.56+mix(vec3(.88,.76,.65),uAccent,.35)*strip*.62+accent*fill*.23;
  col=metal*(.46+.54*diff)+reflected*(.30+.70*uIntensity)+accent*fres*.15;
  if(hit.y>1.5)col*=mix(.85,.67,uDark);
  col=mix(bg,col,smoothstep(0.,.16,max(0.,n.z))*.92+.08);
 }
 float fade=smoothstep(.04,.48,uv.x);col=mix(bg,col,fade);
 float vignette=1.-smoothstep(.40,1.35,length((uv-.5)*vec2(1.2,1.)))*.20;
 col=mix(col,col*vignette,uDark);
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
 gl_FragColor=vec4(clamp(col+grain*.006,0.,1.),1.);
}
`;
