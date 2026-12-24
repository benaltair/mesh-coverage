// Cowichan Mesh. Freestanding WebAssembly used only by the browser worker.
// One skyline sweep per transmitter. Values are dBm encoded in thirds of a
// dB above -135. Zero is reserved for paths below the plotting floor.
typedef unsigned char u8;
typedef unsigned int u32;
typedef short i16;
static inline int low(int a, int b) { return a < b ? a : b; }
static inline int high(int a, int b) { return a > b ? a : b; }
static inline float root(float a) { return __builtin_sqrtf(a); }

// 20 log10(x) on positive floats. Range reduction to [1,2) and an atanh
// expansion keep the error below 0.002 dB without importing JS math calls.
static inline float db(float x) {
  union {float f; u32 u;} v = {.f=x};
  int n = (int)(v.u>>23) - 127;
  v.u = (v.u & 0x7fffff) | 0x3f800000;
  float r = (v.f-1)/(v.f+1), q = r*r;
  return n*6.02059991f + 17.3717793f*r*(1+q*(1.f/3+q*(1.f/5+q/7)));
}

// ITU-R P.526 single knife-edge approximation, dimensionless Fresnel v.
float knife(float v) {
  if (v <= -.78f) return 0;
  v -= .1f;
  return __builtin_fmaxf(0,6.9f+db(v+root(1+v*v)));
}

// P.525, in metres, at 909 MHz. 32.45 + 20log10(909) - 60.
float loss(float metres) { return 31.62129f + db(__builtin_fmaxf(metres,1)); }

// Saturating woodland loss, ITU-R P.833-10 eq. 1. Mixed forest values
// from the nearby 949 MHz example (gamma .17 dB/m, Am 26.5 dB) are a
// proxy, not a local calibration. Repeated squaring approximates exp(-x).
float foliage(float metres) {
  if (metres<=0) return 0;
  float a=1/(1+metres*(.17f/26.5f/1024));
  for(int i=0;i<10;i++)a*=a;
  return 26.5f*(1-a);
}

// P.2108-1 §3.1, eq. (2a) for a built-up terminal at 0.909 GHz.
// Elevation is in degrees, default street width 27 m. The short atan
// series uses a range reduction about pi/4 and is accurate over 0..31 m.
float terminal(float roof, float antenna) {
  float d=roof-antenna;
  if(d<=0) return 0;
  float r=d/27, angle=0;
  if(r>.41421356f){ r=(r-1)/(r+1); angle=.78539816339f; }
  float q=r*r;
  angle+=r*(1-q*(1.f/3-q*(1.f/5-q*(1.f/7-q/9))));
  float v=.342f*root(.909f*d*angle*57.29577951f);
  return __builtin_fmaxf(0,knife(v)-6.03f);
}
static float street[32];

#define MAX_STEPS 3072
#define BLOCK 32
static float tops[MAX_STEPS], bases[MAX_STEPS], lengths[MAX_STEPS];
static float ceiling[MAX_STEPS/BLOCK];

// Inspect only blocks whose crowns actually rise above the straight ray.
// When a ridge diffracts the path, examine both legs over the dominant
// edge. Avoid treating an opaque mountain as kilometres of forest.
static float forest_loss(float end, int u, float step, float rx, u8 surface,
                         float edge, float bulge, float maxAngle) {
  float density=(surface>>5)*(1.f/7);
  float metres=(surface&31)>rx ? density*__builtin_fminf(step*.5f,25) : 0;
  float a=end/u;
  if (a<maxAngle) {
    float up=bulge>0 ? bulge/edge : 0;
    float down=bulge>0 ? bulge/(u-edge) : 0;
    for (int block=(u-1)/BLOCK;block>=0;block--) {
      if(ceiling[block]<=a)continue;
      int first=high(1,block*BLOCK),last=low(u-1,block*BLOCK+BLOCK-1);
      for(int j=last;j>=first;j--){
        if (!lengths[j])continue;
        float beam=a*j+(j<edge?up*j:down*(u-j));
        if (tops[j]<=beam || beam<bases[j]-1.f)continue;
        // Grade the first few metres down into a crown. No foliage penalty
        // when the path clears the canopy, however long the link.
        float f=__builtin_fminf(1.f,(tops[j]-beam)*.25f);
        metres+=lengths[j]*f;
        if (metres>=850)return 26.5f;
      }
    }
  }
  return foliage(metres);
}
static inline u8 signal(float d, float diffraction, float target, int u, float step, float rx,
                        u8 surface, float edge, float bulge, float ceilingAngle) {
  // 22 dBm EIRP, 10 dB allowance for the handheld, 2 dB for a fixed test
  // receiver. A clear 120 km handheld path is below the display floor.
  float strength=(rx>3?20.f:12.f)-loss(d)-diffraction;
  if(strength<=-121.f)return 0;
  strength-=forest_loss(target,u,step,rx,surface,edge,bulge,ceilingAngle);
  if(strength<=-121.f)return 0;
  return (u8)high(43,low(255,(int)((135+strength)*3+.5f)));
}

// Sign convention: u increases along the dominant axis. t is the other
// axis. Each pixel belongs to one of four wedges. Rays are at most a cell
// apart at the far edge. Follow terrain even outside the destination box.
static void wedge(const i16 *dem, int du, int dt, float txh, float pitch,
                  int near, int far, int left, int right, int outer,
                  u8 *dest, int outU, int outT, int yaxis, float rx,
                  const u8 *cover, float range) {
  int m = outer;
  int first = high(1,near);
  if (far<first || m<first || left>m || right< -m) return;
  int k0 = left>0 ? left : high(-m,(left*m)/first-1);
  int k1 = right<0 ? right : low(m,(right*m)/first+1);
  if (yaxis) { k0=high(k0,1-m); k1=low(k1,m-1); }
  for (int k=k0;k<=k1;k++) {
    float a = (float)k/m;
    float step = pitch*root(1+a*a);
    int end = low(far,low(m,(int)(range/step+.5f)));
    if (k>0) end=low(end, (right*m+m/2)/k);
    if (k<0) end=low(end, (-left*m+m/2)/(-k));
    if (end<first) continue;
    // Curvature relative to the tangent at the antenna, effective Earth
    // radius 4/3 of mean radius. Keep running horizons and a high obstacle.
    float curv=step*step/16989356.f;
    float scale=2.f/(.32980468f*step);
    float slope=-1e8f, peak=-1e8f, peakAt=0, at=0;
    float maxAngle=-1e8f;
    ceiling[0]=-1e8f;
    int acc=0;
    for (int u=1;u<=end;u++) {
      acc+=k;
      int t=(acc+(acc>=0?m/2:-m/2))/m;
      int rem=acc-t*m;
      const i16 *s=dem+u*du+t*dt;
      float z=s[0];
      if (rem!=0) z+=(s[rem>0?dt:-dt]-z)*(__builtin_fabsf((float)rem)/m);
      float ground=z-txh-curv*u*u;
      u8 surface=cover[u*du+t*dt];
      int height=surface&31, fraction=surface>>5;
      // A cell can contain several streets. Only part of the local
      // roof relief acts as a solid intervening edge in the horizon.
      float h=ground+(fraction?0:height*.5f);
      // Only the nearest ray writes a cell. The criterion is a half-open
      // interval of width u on the integer ray index, so there are no holes.
      if (u>=first && t>=left && t<=right && 2*rem>=-u && 2*rem<u &&
          (!yaxis || (t>-u && t<u))) {
        float v=-1,edge=0,bulge=0;
        float target=s[0]+rx-txh-curv*u*u;
        if (at>0) {
          float f=scale/u;
          v=(slope*u-target)*root(f*at/(u-at));
          if(v>0){ edge=at; bulge=(slope-target/u)*at; }
          if (peakAt!=at) {
            float v2=(peak*u-target*peakAt)*root(f/(peakAt*(u-peakAt)));
            if(v2>v){
              v=v2;
              if(v>0){edge=peakAt;bulge=peak-target*peakAt/u;}
            }
          }
        }
        float diffraction=knife(v);
        if(!fraction && height>rx && u>1) {
          // Evaluate a second path to the representative roof, then
          // down to street level. Keep the larger of the two losses
          // instead of adding terminal loss to the low ray's obstruction.
          float roof=target+height-rx;
          float f=scale/u;
          float vr=(slope*u-roof)*root(f*at/(u-at));
          if(peakAt!=at)vr=__builtin_fmaxf(vr,(peak*u-roof*peakAt)*root(f/(peakAt*(u-peakAt))));
          diffraction=__builtin_fmaxf(diffraction,knife(vr)+street[height]);
        }
        dest[u*outU+t*outT]=signal(step*u,diffraction,target,u,step,rx,surface,edge,bulge,maxAngle);
      }
      if(u%BLOCK==0)ceiling[u/BLOCK]=-1e8f;
      if(fraction){
        float top=ground+height;
        tops[u]=top; bases[u]=ground;
        lengths[u]=__builtin_fminf(step,100)*(fraction*(1.f/7));
        float angle=top/u;
        if(angle>ceiling[u/BLOCK])ceiling[u/BLOCK]=angle;
        if(angle>maxAngle)maxAngle=angle;
      }else lengths[u]=0;
      if (h>slope*u) {slope=h/u;at=u;}
      if (h>peak) {peak=h;peakAt=u;}
    }
  }
}

// DEM includes a 2-sample apron beyond every possible terrain query. Origin
// is the closest DEM cell to the reported coordinates, before adding tx AGL.
void scan(const i16 *dem, int stride, int tx, int ty, int x0, int y0, int w, int h,
          float pitch, float mast, float handset, u8 *dst, const u8 *clutter, float range) {
  int a=x0-tx,b=a+w-1,c=y0-ty,d=c+h-1;
  for(int i=0;i<32;i++) street[i]=terminal(i,handset);
  const i16 *origin=dem+ty*stride+tx;
  float z=origin[0]+mast;
  int r=low(MAX_STEPS-1,(int)(range/pitch+.5f));
  const u8 *cover=clutter+ty*stride+tx;
  // The address is indexed only for points in the rectangle.
  u8 *base=(u8 *)((u32)dst-(u32)(c*w+a));
  if (a<=0 && b>=0 && c<=0 && d>=0) base[0]=255;
  wedge(origin, 1,stride,z,pitch,a,b,c,d,r,base,1,w,0,handset,cover,range);
  wedge(origin,-1,stride,z,pitch,-b,-a,c,d,r,base,-1,w,0,handset,cover,range);
  wedge(origin,stride,1,z,pitch,c,d,a,b,r,base,w,1,1,handset,cover,range);
  wedge(origin,-stride,1,z,pitch,-d,-c,a,b,r,base,-w,1,1,handset,cover,range);
}

// Box-filter the full-resolution result in linear display-code space.
// Weak paths contribute zero strength, rather than a false black halo.
void shrink(u8 *data,int w,int h) {
  for(int y=0;y<h;y+=2)for(int x=0;x<w;x+=2){
    u8 *r=data+y*w+x;
    int v=(high(42,r[0])+high(42,r[1])+high(42,r[w])+high(42,r[w+1])+2)>>2;
    data[(y/2)*(w/2)+x/2]=v<=42?0:v;
  }
}

void merge(u8 *dst,int stride,const u8 *src,int w,int h) {
  for (int y=0;y<h;y++,dst+=stride,src+=w)
    for (int x=0;x<w;x++) dst[x]=src[x]>dst[x]?src[x]:dst[x];
}
void combine(u8 *dst,const u8 *src,int n) {
  for (int i=0;i<n;i++) if(src[i]>dst[i]) dst[i]=src[i];
}

// Scatter checked, row-bounded runs from one 256-cell tile to a site's
// clipped field. Source bytes always remain within the scratch page.
int unpack(u8 *dst, int w, int h, int dx, int dy, const u8 *p, int length) {
  const u8 *end=p+length;
  while (p<end) {
    if (end-p<3) return 0;
    int x=p[0]+dx, y=p[1]+dy, count=p[2]+1;
    if (p[0]+count>256) return 0;
    p+=3;
    if (count>end-p) return 0;
    if (y>=0&&y<h) {
      int start=high(0,-x), stop=low(count,w-x);
      for(int i=start;i<stop;i++)dst[y*w+x+i]=p[i];
    }
    p+=count;
  }
  return 1;
}
