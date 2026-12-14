// One surface per local KV head. The shader draws the grid in screen space so
// zooming out does not create one mesh (or strong aliasing) per BF16 element.
export const vertex = `
  varying vec2 cell;
  void main(){
    cell=vec2(uv.x,1.0-uv.y);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`
export const fragment = `
  varying vec2 cell;
  uniform vec2 dims;
  uniform vec2 cursor;
  uniform vec2 stride;
  uniform float head;
  uniform float selected;
  uniform float light;
  uniform float total;
  float line(float distance,float unit) {
    return 1.-smoothstep(.25,1.17,abs(distance)/unit);
  }
  float grid(vec2 pos,vec2 unit,float group){
    vec2 f=abs(fract(pos/group+.5)-.5)*group;
    vec2 mask=1.-smoothstep(vec2(.1),vec2(.85),f/unit);
    return max(mask.x,mask.y);
  }
  void main(){
    vec2 pos=cell*dims;
    vec2 pixel=max(fwidth(pos),vec2(.00001));
    vec2 delta=pos-cursor-.5;
    float order=(floor(pos.y)*stride.x+head*stride.y+floor(pos.x))/total;
    vec3 dark=vec3(.012,.024,.03);
    vec3 slate=mix(vec3(.31,.49,.57),vec3(.34,.46,.52),light);
    vec3 base=mix(dark,slate,.11+.59*order);
    base+=slate*.049*mod(floor(pos.y/8.),2.);
    float fine=grid(pos,pixel,1.)*(1.-smoothstep(.13,.62,max(pixel.x,pixel.y)));
    float mid=grid(pos,pixel,8.);
    float coarse=grid(pos,pixel,32.);
    base*=1.-.51*fine;
    base+=vec3(.045,.12,.14)*(.45*mid+.62*coarse);
    float isCurrent=1.-step(.5,abs(head-selected));
    float falloff=1.-smoothstep(0.,.22,head<selected?1.-cell.x:cell.x);
    base*=.27+.73*isCurrent+(1.-isCurrent)*(.34-.38*falloff);
    base+=light*.015;
    float row=line(delta.y,pixel.y);
    float col=line(delta.x,pixel.x);
    vec3 orange=mix(vec3(1.,.29,.14), vec3(.88,.14,.03),light);
    vec2 border=min(cell,1.-cell)*dims;
    float edge=max(line(border.x,pixel.x),line(border.y,pixel.y));
    base=mix(base,vec3(.73,.81,.84),edge*(.48+.33*isCurrent));
    base=mix(base,orange,row*(.32+.68*isCurrent));
    base=mix(base,orange,col*isCurrent*.88);
    float dist=length(delta/pixel);
    base=mix(base,vec3(1.,.84,.59),isCurrent*line(dist-6.,1.25));
    gl_FragColor=vec4(base,1.);
    #include <colorspace_fragment>
  }
`
