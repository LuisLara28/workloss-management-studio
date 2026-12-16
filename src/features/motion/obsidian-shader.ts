/**
 * Obsidian Flow (WebGL 1). Faceted volcanic-glass forms on a polished floor in a studio light setup: ray-marched convex
 * solids with conchoidal facets, softbox and rim reflections, soft floor shadows, contact occlusion, floor reflections
 * and distance haze. Purely decorative and procedural.
 */
export const OBSIDIAN_VERTEX = 'attribute vec2 aPosition; void main(){gl_Position=vec4(aPosition,0.,1.);}';
export const OBSIDIAN_FRAGMENT = `
precision highp float;
uniform vec2 uResolution;
uniform float uTime,uCamTime,uIntensity,uDark,uCamHeight,uScale,uAmbient,uReflect,uFog;
uniform vec2 uLight;
uniform vec3 uBase,uAccent;
mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,s,0.,1.,0.,-s,0.,c);}
mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,-s,0.,s,c);}
mat3 rotZ(float a){float c=cos(a),s=sin(a);return mat3(c,-s,0.,s,c,0.,0.,0.,1.);}
// Convex faceted solid: the farthest of ten irregular planes, so every face is a flat conchoidal cut.
float shard(vec3 p,vec3 size){
 p/=size;
 float d=dot(p,normalize(vec3(1.,.30,.10)))-1.;
 d=max(d,dot(p,normalize(vec3(-.90,.40,.25)))-.92);
 d=max(d,dot(p,normalize(vec3(.20,1.,-.15)))-.85);
 d=max(d,dot(p,normalize(vec3(.15,-1.,.20)))-1.05);
 d=max(d,dot(p,normalize(vec3(.30,.10,1.)))-.95);
 d=max(d,dot(p,normalize(vec3(-.25,-.20,-1.)))-.90);
 d=max(d,dot(p,normalize(vec3(.70,.70,-.60)))-.80);
 d=max(d,dot(p,normalize(vec3(-.60,.65,.70)))-.82);
 d=max(d,dot(p,normalize(vec3(.65,-.55,.65)))-.88);
 d=max(d,dot(p,normalize(vec3(-.70,-.60,-.40)))-.90);
 return d*min(size.x,min(size.y,size.z));
}
vec2 map(vec3 p){
 float t=uTime*.05;
 float a=shard(rotY(t*.9+.4)*rotX(.35)*(p-vec3(.55,.02,0.)),vec3(.62,1.05,.55));
 float b=shard(rotY(-t*.7+2.1)*rotZ(.5)*(p-vec3(1.70,-.46,-.70)),vec3(.48,.56,.46));
 float c=shard(rotY(t*1.2+4.)*rotX(-.6)*(p-vec3(-.30,-.73,.80)),vec3(.30,.27,.34));
 float d=min(a,min(b,c));
 return vec2(d,a<=d?1.:b<=d?2.:3.);
}
vec3 normalAt(vec3 p){
 vec2 e=vec2(.0015,-.0015);
 return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);
}
float march(vec3 ro,vec3 rd,float far){
 float t=0.;
 for(int i=0;i<72;i++){float h=map(ro+rd*t).x;if(h<.0012)return t;t+=h*.92;if(t>far)break;}
 return -1.;
}
float softShadow(vec3 ro,vec3 rd){
 float res=1.,t=.03;
 for(int i=0;i<24;i++){float h=map(ro+rd*t).x;res=min(res,9.*h/t);t+=clamp(h,.03,.35);if(res<.02||t>5.)break;}
 return clamp(res,0.,1.);
}
// Studio environment: a broad key softbox from the light direction, an overhead strip, an accent rim from behind.
vec3 env(vec3 r,vec3 L,vec3 rimCol){
 // Key softbox: a bright core with a broad falloff, so facets catch large, soft-edged reflections.
 float k=max(0.,dot(r,L));
 float key=smoothstep(.86,.97,k)*1.5+pow(k,5.)*.45;
 // Overhead strip light and a vertical rim strip behind the forms.
 float strip=smoothstep(.72,.95,r.y)*(1.-smoothstep(.15,.65,abs(r.x+.25)))*.9;
 vec3 rimDir=normalize(vec3(-L.x,.10,-L.z));
 float rim=smoothstep(.80,.96,max(0.,dot(r,rimDir)))*1.1;
 // Studio dome: dim above, darker floor below, a soft horizon line.
 float dome=mix(.05,.20,smoothstep(-.1,.9,r.y));
 float horizon=exp(-abs(r.y+.02)*14.)*.22;
 // A restrained second strip gives the mineral facets a clean polished edge.
 float edgeStrip=smoothstep(.82,.97,r.y)*(1.-smoothstep(.08,.23,abs(r.x-.35)))*.32;
 return vec3(.93,.95,1.)*(key+strip+dome+edgeStrip)+rimCol*rim+vec3(.62,.66,.74)*horizon;
}
vec3 obsidian(vec3 pos,vec3 rd,vec3 L,vec3 rimCol,float amb,float id){
 vec3 n=normalAt(pos);
 // Fine conchoidal ripples on each facet.
 n=normalize(n+.03*sin(pos.yzx*23.+pos.zxy*7.)*uReflect);
 vec3 r=reflect(rd,n);
 float fres=.04+.96*pow(1.-max(0.,dot(n,-rd)),5.);
 vec3 body=mix(vec3(.010,.012,.017),uAccent*.05,.35+.3*uIntensity);
 if(id>2.5)body*=1.4;
 float diff=max(0.,dot(n,L));
 vec3 c=body*(amb*2.+diff*.9);
 vec3 e=env(r,L,rimCol);
 c+=e*(fres*mix(.30,1.30,uReflect)+mix(.04,.16,uReflect));
 return c;
}
void main(){
 vec2 uv=gl_FragCoord.xy/uResolution;
 vec2 p=(2.*gl_FragCoord.xy-uResolution)/uResolution.y;
 float aspect=uResolution.x/uResolution.y;
 vec3 L=normalize(vec3(uLight.x*.95,.85,uLight.y*.95));
 vec3 accent=mix(vec3(.32,.43,.59),uAccent,.55);
 vec3 rimCol=mix(vec3(.55,.62,.78),accent,.6)*(.6+.6*uIntensity);
 float amb=mix(.015,.11,uAmbient);
 // Backdrop: a studio sweep, lighter toward the key light, with haze.
 vec3 darkBase=mix(vec3(.030,.036,.050),uBase,.40);
 vec3 lightBase=mix(vec3(.84,.86,.90),uBase,.55);
 vec3 base=mix(lightBase,darkBase,uDark);
 float glowL=exp(-dot(p-vec2(aspect*.55,.55),p-vec2(aspect*.55,.55))*.55);
 vec3 bg=base*(1.+.12*uv.y)+accent*glowL*mix(.05,.10,uDark)*(.5+uIntensity)+vec3(.5,.55,.65)*uFog*.05*(1.-uv.y)*(1.-uDark*.5);
 vec3 col=bg;
 if(uv.x>.04){
  float orbit=.28*sin(uCamTime*.045)+.22;
  float dist=4.7/uScale;
  vec3 target=vec3(.70,-.32,0.);
  vec3 ro=target+vec3(sin(orbit)*dist,.75+1.25*uCamHeight,cos(orbit)*dist);
  vec3 fw=normalize(target-ro),rt=normalize(cross(fw,vec3(0.,1.,0.))),up=cross(rt,fw);
  vec3 rd=normalize(fw*2.1+rt*(p.x-aspect*.30)+up*(p.y+.05));
  float far=dist*2.6;
  float t=march(ro,rd,far);
  float tf=rd.y<0.?(-1.-ro.y)/rd.y:-1.;
  if(t>0.&&(tf<0.||t<tf)){
   vec3 pos=ro+rd*t;
   col=obsidian(pos,rd,L,rimCol,amb,map(pos).y);
   float fog=uFog*.55*smoothstep(dist*.7,dist*1.6,t);
   col=mix(col,bg,fog);
  }else if(tf>0.){
   vec3 pos=ro+rd*tf;
   vec3 floorCol=mix(mix(vec3(.80,.82,.86),uBase,.5),mix(vec3(.022,.026,.034),uBase,.35),uDark);
   float sh=softShadow(pos+vec3(0.,.002,0.),L);
   float occ=clamp(map(pos+vec3(0.,.02,0.)).x*2.4,0.,1.);
   vec3 c=floorCol*(mix(.45,1.,sh)*mix(.70,1.,uAmbient))*mix(.30,1.,occ);
   // Polished floor: reflections of the forms and the studio, strongest at grazing angles.
   vec3 rr=reflect(rd,vec3(0.,1.,0.));
   float ff=.06+.94*pow(1.-max(0.,-rd.y),5.);
   float tr=march(pos+rr*.004,rr,4.);
   vec3 refl=tr>0.?obsidian(pos+rr*tr,rr,L,rimCol,amb,map(pos+rr*tr).y):env(rr,L,rimCol)*.35;
   c=mix(c,refl,clamp(ff*mix(.15,.85,uReflect),0.,.9));
   float fade=smoothstep(dist*.55,dist*2.2,tf);
   col=mix(c,bg,clamp(fade+uFog*.35*smoothstep(dist*.6,dist*1.4,tf),0.,1.));
  }
 }
 col=mix(bg,col,smoothstep(.04,.42,uv.x));
 float vignette=1.-smoothstep(.40,1.35,length((uv-.5)*vec2(1.2,1.)))*.18;
 col=mix(col,col*vignette,uDark);
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
 gl_FragColor=vec4(clamp(col+grain*.006,0.,1.),1.);
}
`;
