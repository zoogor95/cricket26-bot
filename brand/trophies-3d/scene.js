// Shapes are SVG paths on a 200 x 274 canvas. "rev" paths are the right half of an outline, spun round x = 100.
const FOOT = 'M60 232L142 232L142 227Q142 223 137 222C124 219 112 210 107 197';
const arc = (side, t) => [100 + side * (30 + 38 * Math.sin((t * 0.85 + 0.12) * Math.PI)), 212 - t * 108];
const twig = side => `open M${100 + side * 34} 226L` + [...Array(31)].map((_, i) => arc(side, i / 30 * .98).map(v => v.toFixed(2)).join(' ')).join('L');
const laurel = side => [0, 1, 2, 3, 4, 5, 6].flatMap(i => {
  const t = i / 6, [x, y] = arc(side, .1 + t * .88), [x2, y2] = arc(side, .12 + t * .88), dir = Math.atan2(y2 - y, x2 - x);
  const leaf = (ang, L) => { const c = Math.cos(ang), s = Math.sin(ang), q = (u, v) => `${(x + u * c - v * s).toFixed(1)} ${(y + u * s + v * c).toFixed(1)}`; return `M${q(0, 0)}Q${q(L * .5, L * .3)} ${q(L, 0)}Q${q(L * .5, -L * .3)} ${q(0, 0)}Z`; };
  const L = 25 - t * 6; return i === 6 ? [leaf(dir, L)] : [leaf(dir + side * 0.62, L), leaf(dir - side * 0.62, L)];
});
const star = (x, y, r) => 'M' + [...Array(10)].map((_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .44 : r; return (x + q * Math.cos(a)).toFixed(2) + ' ' + (y + q * Math.sin(a)).toFixed(2); }).join('L') + 'Z';
const SHAPES = {
  T20: {
    s: { cup: [FOOT + 'C104 189 104 186 107 183Q117 180 117 175Q117 170 107 167C104 164 104 161 108 157C138 146 153 108 155 62Q155 51 161 46Q162 42 157 43Q150 50 149.500 62C147 106 130 138 100 146L60 146Z'],
      handles: ['open M151 72C170 48 196 62 189 92C184 116 160 124 137 128', 'open M49 72C30 48 4 62 11 92C16 116 40 124 63 128'],
      stumps: ['M82 76h6v42h-6z', 'M97 76h6v42h-6z', 'M112 76h6v42h-6z', 'M81 69.500h17.500v4h-17.500z', 'M101.500 69.500h17.500v4h-17.500z'] },
    map: `float c=rev(cup,p); add(c,GOLD); add(tube(handles,p,.042),GOLD); if(p.z>0.) add(max(ext2(stumps,p),c-.016),DARK);`,
  },
  T10: {
    s: { flame: ['M70 226C64 184 32 160 32 112C42 124 50 129 58 131C48 100 54 72 70 48C71 70 77 84 86 92C82 62 92 34 114 9C112 40 125 56 132 84C138 76 141 66 141 54C157 82 157 106 147 132C155 129 161 123 168 112C170 156 138 184 130 226Z'],
      bolt: ['M113 74L74 142L97 142L87 200L128 126L105 126Z'], foot: ['M60 232L146 232L146 226Q146 221 138 220L122 217L60 217Z'] },
    map: `float fd=T(flame,p.xy), fe=1.-clamp(-fd/.20,0.,1.), fh=.03+.17*sqrt(max(0.,1.-fe*fe))+.13*smoothstep(0.,.34,-fd)*(1.-p.x*p.x)*(1.-.5*smoothstep(.6,2.4,p.y)); vec2 fw=vec2(fd,abs(p.z)-fh); float f=(min(max(fw.x,fw.y),0.)+length(max(fw,0.)))*.62; add(f,SILVER); if(p.z>0.){ float b=T(bolt,p.xy); add(max(b-.022,f-.02),SILVER2); add(max(b,f-.05)*.9,BLUE);} add(rev(foot,p),SILVER);`,
  },
  FORTY: {
    s: { cup: [FOOT + 'C104 189 104 186 107 183Q118 180 118 175Q118 170 107 167C104 165 104 163 110 160C146 154 170 122 172 84L60 84Z'],
      band: ['M60 85L175 85Q179 81 175 77L60 77Z'], lid: ['M60 78L167 78C164 56 140 44 112 41Q105 40 105 35L60 35Z'], ring: ['M60 40L112 40Q115 37 112 34L60 34Z'],
      handles: ['open M168 92C190 78 204 104 188 122C176 136 158 138 142 144', 'open M32 92C10 78 -4 104 12 122C24 136 42 138 58 144'] },
    map: `vec3 q=p; float a=atan(p.z,p.x), k=smoothstep(1.13,1.22,p.y)*(1.-smoothstep(1.45,1.62,p.y)); q.xz*=1.+.022*k*abs(sin(a*14.)); add(rev(cup,q)*.9,SILVER);
      add(rev(band,p),GOLD); add(rev(lid,p),SILVER); add(rev(ring,p),GOLD); add(tube(handles,p,.036),GOLD);
      vec3 b=p-vec3(0,2.53,0); add(length(b)-.135,LEATHER);`,
    ball: 'vec3(0,2.53,0)', br: '.135',
  },
  TEST: {
    s: { col: ['M60 226L108 226L107 108L60 108Z'], rings: ['M60 232L146 232L146 227Q146 223 138 222C126 219 118 212 115 203L112 200L60 200Z', 'M60 171L112 171Q116 167.500 112 164L60 164Z', 'M60 135L112 135Q116 131.500 112 128L60 128Z', 'M60 112L111 112Q116 106 112 101Q124 98 128 88Q129 84 126 84Q116 92 100 93L60 93Z'], leaves: [...laurel(1), ...laurel(-1)], twigs: [twig(1), twig(-1)] },
    map: `float a=atan(p.z,p.x); vec3 q=p; q.xz*=1.+.05*abs(sin(a*6.)); add(rev(col,q)*.9,WOOD); add(rev(rings,p),GOLD); vec3 b=p-vec3(0,2.26,0); add(length(b)-.385,LEATHER);
      float n=6.28318/5., s=mod(a-1.5708+n*.5,n)-n*.5, r=length(p.xz); vec3 w=vec3(r*sin(s),b.y,r*cos(s)); float la=atan(w.y,w.z); float cl=max(length(vec2(abs(length(w)-.40)-.0,w.x*1.)) - mix(.075,.022,smoothstep(-1.4,.35,la)), la-.42); if(w.z>0.) add(cl*.8,GOLD);
      add(pillow(leaves,p-vec3(0,0,.04*sin(p.y*9.)),.006,.12),GOLD); add(tube(twigs,p,.013),GOLD);`,
    ball: 'vec3(0,2.26,0)', br: '.385',
  },
  IPL: {
    s: { foot: [FOOT + 'C104 191 104 188 107 185Q117 182 117 177Q117 172 108 169L108 164Q122 160 127 154L60 154Z'], bowl: ['M60 160L108 160C142 148 156 112 157 74L60 74Z'], rim: ['M60 80L159 80Q164 78 161 74L161 58Q164 54 158 53L60 53L60 53Z'],
      handles: ['open M153 88C176 84 192 66 186 40C184 32 176 32 177 40', 'open M47 88C24 84 8 66 14 40C16 32 24 32 23 40'], star: [star(100, 114, 27)] },
    map: `add(rev(foot,p),GOLD); float c=rev(bowl,p); add(c,PURPLE); float r=length(p.xz), a=atan(p.z,p.x)-1.5708;
      float rim=max(rev(rim,p),.55-r); add(rim,GOLD);
      float n=6.28318/8., s=(mod(a+n*.5,n)-n*.5)/n*2., tp=2.24+.38*pow(1.-abs(s),1.35); float R=.60+(p.y-2.2)*.16; add(max(max(abs(r-R)-.02,(p.y-tp)*.55),2.1-p.y)*.75,GOLD);
      float sa=s*n*.5; vec3 t=vec3((r)*sin(sa),p.y-2.63,r*cos(sa)-.67); add(length(t)-.048,GOLD);
      float m=6.28318/16., g=mod(a+m*.5,m)-m*.5; vec3 j=vec3(r*sin(g),p.y-2.085,r*cos(g)-.625); add((length(j*vec3(1,1,1.6))-.056)*.62,GEM); add(length(vec2(length(j.xy)-.06,j.z-.0))-.013,GOLD);
      add(tube(handles,p,.036),GOLD); if(p.z>0.) add(max(T(star,p.xy),c-.03)*.9,GOLD);`,
  },
  WORLD: {
    s: { foot: ['M60 232L146 232L146 226Q146 221 138 220C128 218 122 212 120 206L60 206Z'], arms: ['M104 214C108 176 128 160 146 146C172 126 180 96 166 56C196 92 198 132 172 158C150 178 134 188 132 214Z', 'M96 214C92 176 72 160 54 146C28 126 20 96 34 56C4 92 2 132 28 158C50 178 66 188 68 214Z'], core: ['M60 214L118 214C111 190 108 160 106 130L60 130Z'] },
    map: `add(rev(foot,p),GOLD); add(pillow(arms,p,.012,.24),GOLD); add(rev(core,p),SILVER); vec3 c=p-vec3(0,1.94,0); c.xy=rot(.41)*c.xy; c.xz=rot(.35)*c.xz; float l=length(c); add(l-.53,GLOBE);
      if(l<.66){ float a=atan(c.z,c.x), n=3.14159/5., s=mod(a+n*.5,n)-n*.5; float r=length(c.xz); add(length(vec2(l-.53,r*sin(s)))-.0085,GOLD); float e=1e9; for(int i=-2;i<=2;i++){float y=float(i)*.19; e=min(e,length(vec2(r-sqrt(.2809-y*y),c.y-y)));} add(e-.0085,GOLD);}
      vec3 o=p-vec3(0,1.94,0); o.xy=rot(-.36)*o.xy; o.yz=rot(-.22)*o.yz; add(length(vec2(length(o.xz)-.70,o.y))-.026,GOLD); vec3 b=o-vec3(.70*cos(-.75),0,-.70*sin(-.75)); add(length(b)-.095,LEATHER2);`,
  },
};
const W = 440, H = 600, X0 = -1.1, Y0 = -.1, S = 200;
function bake(paths) {
  const NS = 'http://www.w3.org/2000/svg', d = new Float32Array(W * H).fill(1e9), el = document.createElementNS(NS, 'path');
  for (const raw of paths) {
    const open = raw.startsWith('open '); el.setAttribute('d', raw.replace('open ', ''));
    const L = el.getTotalLength(), n = Math.max(40, Math.min(700, Math.round(L / 1.1))), pts = [...Array(n + 1)].map((_, i) => { const q = el.getPointAtLength(L * i / n); return [(q.x - 100) / 100, (274 - q.y) / 100]; });
    // keep real corners exact
    for (const m of raw.matchAll(/[MLhvHV ]?(-?[\d.]+) (-?[\d.]+)/g)) { const c = [(+m[1] - 100) / 100, (274 - m[2]) / 100]; let bi = -1, bd = 1e-4; pts.forEach((q, i) => { const e = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2; if (e < bd) { bd = e; bi = i; } }); if (bi >= 0) pts[bi] = c; }
    const seg = []; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1], ex = b[0] - a[0], ey = b[1] - a[1]; seg.push(a[0], a[1], ex, ey, 1 / (ex * ex + ey * ey + 1e-12)); }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = X0 + (i + .5) / S, y = Y0 + (j + .5) / S; let m = 1e9, inside = false;
      for (let k = 0; k < seg.length; k += 5) { const ax = x - seg[k], ay = y - seg[k + 1], ex = seg[k + 2], ey = seg[k + 3]; let t = (ax * ex + ay * ey) * seg[k + 4]; t = t < 0 ? 0 : t > 1 ? 1 : t; const u = ax - ex * t, v = ay - ey * t, q = u * u + v * v; if (q < m) m = q; if (!open && (ay < 0) !== (ay - ey < 0) && ax < ex * ay / ey) inside = !inside; }
      const r = Math.sqrt(m) * (inside ? -1 : 1), o = j * W + i; if (r < d[o]) d[o] = r;
    }
  }
  return d;
}
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
uniform sampler2DArray sdf; uniform sampler2D prev; uniform int frame; uniform vec2 res; uniform bool second; out vec4 o;
#define GOLD 0.
#define SILVER 1.
#define BLACK 2.
#define LEATHER 3.
#define PURPLE 4.
#define BLUE 5.
#define GLOBE 6.
#define WOOD 7.
#define DARK 8.
#define PLATE 9.
#define GEM 10.
#define SILVER2 11.
#define LEATHER2 12.
vec2 M; uint seed;
float rnd(){ seed=seed*747796405u+2891336453u; uint w=((seed>>((seed>>28u)+4u))^seed)*277803737u; w=(w>>22u)^w; return float(w)/4294967296.; }
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float T(int i, vec2 p){ vec2 size=vec2(${W}.,${H}.), q=(p-vec2(${X0},${Y0}))*${S}.; vec2 c=clamp(q,vec2(1.),size-1.); float out_=length(q-c)/${S}.; q=c-.5; vec2 f=fract(q); q=floor(q);
  vec2 w0=(1.-f)*(1.-f)*(1.-f)/6., w1=(4.-6.*f*f+3.*f*f*f)/6., w3=f*f*f/6., w2=1.-w0-w1-w3; vec2 s0=w0+w1, s1=w2+w3, a=q-.5+w1/s0, b=q+1.5+w3/s1; a=(a)/size; b=(b)/size; float z=float(i);
  return out_ + s0.y*(s0.x*textureLod(sdf,vec3(a.x,a.y,z),0.).r+s1.x*textureLod(sdf,vec3(b.x,a.y,z),0.).r)+s1.y*(s0.x*textureLod(sdf,vec3(a.x,b.y,z),0.).r+s1.x*textureLod(sdf,vec3(b.x,b.y,z),0.).r); }
void add(float d,float m){ if(d<M.x) M=vec2(d,m); }
float rev(int i, vec3 p){ return T(i,vec2(length(p.xz),p.y)); }
float tube(int i, vec3 p, float r){ return length(vec2(T(i,p.xy),p.z))-r; }
float ext2(int i, vec3 p){ return T(i,p.xy); }
float pillow(int i, vec3 p, float e, float k){ float d=T(i,p.xy); float h=e+k*sqrt(max(-d,0.)); vec2 w=vec2(d,abs(p.z)-h); return (min(max(w.x,w.y),0.)+length(max(w,0.)))*.62; }
float box(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
`;
const MAIN = `
vec2 map(vec3 p){ M=vec2(1e9,0.);
  add(box(p-vec3(0,.215,0),vec3(.60,.212,.44),.03),BLACK); add(box(p-vec3(0,.022,0),vec3(.65,.022,.49),.012),TRIM); add(box(p-vec3(0,.385,0),vec3(.615,.012,.455),.008),TRIM); add(box(p-vec3(0,.215,.44),vec3(.53,.135,.014),.012),PLATE);
  SCENE
  return M; }
vec3 nor(vec3 p){ vec2 e=vec2(1,-1)*.0016; return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x); }
float soft(vec3 d, vec3 c, vec2 s, float e){ c=normalize(c); vec3 u=normalize(cross(vec3(0,1,0),c)), v=cross(c,u); float z=dot(d,c); if(z<.05) return 0.; vec2 q=abs(vec2(dot(d,u),dot(d,v))/z)-s; return (1.-smoothstep(-e,e,q.x))*(1.-smoothstep(-e,e,q.y)); }
vec3 env(vec3 d){ vec3 c=mix(vec3(.05,.055,.07),vec3(.20,.23,.30),smoothstep(-.3,1.,d.y));
  c+=vec3(1.,.97,.92)*7.5*soft(d,vec3(-1.,.35,.75),vec2(.30,1.1),.06);
  c+=vec3(.86,.93,1.)*5.*soft(d,vec3(1.,.25,.45),vec2(.17,1.2),.05);
  c+=vec3(1.)*3.8*soft(d,vec3(.1,1.,.35),vec2(.75,.40),.12);
  c+=vec3(1.,.96,.9)*1.35*soft(d,vec3(.12,.10,1.),vec2(.50,.55),.55);
  c+=vec3(.7,.82,1.)*6.*soft(d,vec3(-.9,.3,-.8),vec2(.22,1.),.06)+vec3(1.,.9,.75)*6.*soft(d,vec3(.9,.4,-.8),vec2(.22,1.),.06);
  return c; }
vec3 pal(float i){ i=mod(i,4.); return i<1.?vec3(.42,.004,.01):i<2.?vec3(.004,.09,.45):i<3.?vec3(.004,.22,.05):vec3(.55,.16,.004); }
void mat(float m, vec3 p, vec3 n, out vec3 col, out float metal, out float rough, out float coat){ metal=1.; coat=0.;
  vec3 gold=second?vec3(.90,.915,.94):vec3(1.,.70,.27), sil=second?vec3(.80,.82,.85):vec3(.93,.945,.965);
  if(m==GOLD){col=gold;rough=.085;} else if(m==SILVER){col=sil;rough=.075;} else if(m==SILVER2){col=sil*.9;rough=.2;}
  else if(m==PLATE){col=PLATECOL;rough=.36;}
  else if(m==DARK){col=second?vec3(.12,.13,.15):vec3(.20,.085,.02);rough=.32;}
  else if(m==BLACK){metal=0.;col=vec3(.008,.009,.012);rough=.07;coat=1.;}
  else if(m==PURPLE){metal=0.;col=second?vec3(.10,.11,.13):vec3(.045,.004,.17);rough=.05;coat=1.;}
  else if(m==BLUE){metal=.0;col=second?vec3(.10,.11,.13):vec3(.0,.07,.42);rough=.05;coat=1.;}
  else if(m==GLOBE){metal=0.;col=second?vec3(.09,.10,.12):vec3(.0,.055,.045);rough=.05;coat=1.;}
  else if(m==GEM){metal=0.;float a=atan(p.z,p.x)-1.5708; col=second?vec3(.16,.17,.2):pal(floor(a/6.28318*16.+.5)+16.);rough=.03;coat=1.;}
  else if(m==WOOD){metal=0.;float g=sin(p.y*55.+sin(p.x*30.)*2.)*.5+.5;col=second?vec3(.05,.055,.065):mix(vec3(.075,.022,.010),vec3(.17,.055,.022),g);rough=.12;coat=1.;}
  else { metal=0.; coat=.8; rough=.22; col=second?vec3(.11,.115,.13):vec3(.20,.003,.006); vec3 b; float R; 
    if(m==LEATHER){b=(p-BALL)/BR;} else {b=n;} b.xy=rot(.45)*b.xy; b.yz=rot(.2)*b.yz; float s=b.x-.10, an=atan(b.y,b.z), t=abs(abs(s)-.085);
    if(abs(s)<.016) col*=.45; if(t<.024&&fract(an*9.)<.62){ col=second?vec3(.62,.64,.68):vec3(.55,.45,.34); coat=0.; rough=.6;} else if(abs(abs(s)-.17)<.010&&fract(an*11.)<.6){ col=second?vec3(.5):vec3(.42,.32,.23); coat=0.; } } }
vec3 hemi(vec3 n){ float a=6.28318*rnd(), z=2.*rnd()-1., r=sqrt(max(0.,1.-z*z)); return normalize(n+vec3(r*cos(a),r*sin(a),z)*.999); }
vec3 lobe(vec3 d, vec3 n, float r){ float a=r*r, u=rnd(), v=rnd()*6.28318, c=sqrt((1.-u)/(1.+(a*a-1.)*u)), s=sqrt(max(0.,1.-c*c)); vec3 t=normalize(cross(abs(n.y)<.9?vec3(0,1,0):vec3(1,0,0),n)), b=cross(n,t); vec3 h=normalize(t*s*cos(v)+b*s*sin(v)+n*c); return reflect(d,h); }
bool hit(vec3 ro, vec3 rd, out vec3 p, out float m){ vec3 a=(vec3(-1.12,-.02,-.82)-ro)/rd, b=(vec3(1.12,2.85,.82)-ro)/rd, lo=min(a,b), hi=max(a,b); float t=max(max(lo.x,lo.y),max(lo.z,0.)), e=min(hi.x,min(hi.y,hi.z)); if(t>e) return false;
  for(int i=0;i<150;i++){ p=ro+rd*t; vec2 h=map(p); if(h.x<.0006){ m=h.y; return true; } t+=h.x*.88; if(t>e) return false; } m=map(p).y; return map(p).x<.01; }
void main(){ ivec2 px=ivec2(gl_FragCoord.xy); seed=uint(px.x)*1973u+uint(px.y)*9277u+uint(frame)*26699u+1u; rnd(); rnd();
  vec2 uv=(gl_FragCoord.xy+vec2(rnd(),rnd())-1.)/res; vec3 ro=vec3(0,2.95,10.), ta=vec3(0,1.38,0), f=normalize(ta-ro), r=normalize(cross(f,vec3(0,1,0))), u=cross(r,f);
  vec3 rd=normalize(f*length(ta-ro)+r*(uv.x-.5)*2.22+u*(uv.y-.5)*3.0414); vec3 L=vec3(0), th=vec3(1); float al=0.;
  for(int b=0;b<6;b++){ vec3 p; float m; if(!hit(ro,rd,p,m)){ if(b>0) L+=th*min(env(rd),vec3(9.)); break; } if(b==0) al=1.; vec3 n=nor(p); if(dot(n,rd)>0.) n=-n; vec3 c; float me,ro_,co; mat(m,p,n,c,me,ro_,co); float ct=max(0.,-dot(n,rd)), F=pow(1.-ct,5.);
    if(me>.5){ rd=lobe(rd,n,ro_); if(dot(rd,n)<=0.) break; th*=mix(c,vec3(1.),F); } else { float k=co*(.05+.95*F); if(rnd()<max(k,.15*step(.01,co))){ float pr=max(k,.15*step(.01,co)); rd=lobe(rd,n,ro_); if(dot(rd,n)<=0.) break; th*=k/pr; } else { float pr=1.-max(k,.15*step(.01,co)); rd=hemi(n); th*=c*(1.-k)/pr; } }
    ro=p+n*.003; }
  o=vec4(min(L,vec3(12.))*al,al)+(frame>0?texelFetch(prev,px,0):vec4(0)); }`;
const SHOW = `#version 300 es
precision highp float; uniform sampler2D prev; uniform float n; out vec4 o; vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);} void main(){ vec4 c=texelFetch(prev,ivec2(gl_FragCoord.xy),0)/n; vec3 k=c.a>0.?c.rgb/c.a:vec3(0); k=pow(aces(k*.92),vec3(1./2.2)); o=vec4(k*c.a,c.a); }`;
window.renderTrophy = async (kind, scale, samples, place) => {
  const w = 200 * scale, h = 274 * scale, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: true }); gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear');
  const sh = SHAPES[kind], names = Object.keys(sh.s), metal = kind === 'T10' || kind === 'FORTY' ? 'SILVER' : 'GOLD';
  const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R32F, W, H, names.length); names.forEach((n, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, W, H, 1, gl.RED, gl.FLOAT, bake(sh.s[n])));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
  const prog = fs => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}'], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(kind + ' ' + gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const consts = names.map((n, i) => `const int ${n}=${i};`).join('') ;
  const body = MAIN.replace('SCENE', sh.map).replaceAll('TRIM', metal).replace('PLATECOL', metal === 'GOLD' ? 'second?vec3(.84,.86,.89):vec3(.98,.73,.33)' : 'vec3(.84,.86,.89)').replace('BALL', sh.ball || 'vec3(0)').replace('BR', sh.br || '1.');
  const P = prog(COMMON + consts + body), Q = prog(SHOW);
  const ts = [0, 1].map(() => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f }; });
  gl.viewport(0, 0, w, h); gl.useProgram(P); const u = n => gl.getUniformLocation(P, n); gl.uniform1i(u('sdf'), 1); gl.uniform1i(u('prev'), 0); gl.uniform2f(u('res'), w, h); gl.uniform1i(u('second'), place === 2 ? 1 : 0);
  gl.enable(gl.SCISSOR_TEST);
  for (let i = 0; i < samples; i++) { gl.bindTexture(gl.TEXTURE_2D, ts[(i + 1) % 2].t); gl.bindFramebuffer(gl.FRAMEBUFFER, ts[i % 2].f); gl.uniform1i(u('frame'), i); for (let y = 0; y < 4; y++) { gl.scissor(0, Math.floor(y * h / 4), w, Math.ceil(h / 4) + 1); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.finish(); if (i % 8 === 7) await new Promise(r => setTimeout(r)); }
  gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(Q); gl.bindTexture(gl.TEXTURE_2D, ts[(samples + 1) % 2].t); gl.uniform1i(gl.getUniformLocation(Q, 'prev'), 0); gl.uniform1f(gl.getUniformLocation(Q, 'n'), samples); gl.drawArrays(gl.TRIANGLES, 0, 3);
  const url = cv.toDataURL('image/png'); gl.getExtension('WEBGL_lose_context').loseContext(); return url;
};
