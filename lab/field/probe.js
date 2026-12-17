// Visibility and UV density inside the native renderer. Sample its resolved
// depth after opaque geometry and marbles; never clear or draw into game FBOs.
export function makeProbe(gl){
  const program=gl.createProgram();
  function compile(type,body){
    const s=gl.createShader(type);gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+body);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);gl.deleteShader(s);
  }
  compile(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 pos;
    layout(location=4) in vec2 base;
    layout(location=5) in vec4 extra;
    uniform mat4 vp; uniform vec3 chart;
    out vec2 uv; out vec4 feature;
    void main(){gl_Position=vp*vec4(pos,1.);uv=(base-chart.xy)*chart.z;feature=extra;}`);
  compile(gl.FRAGMENT_SHADER,`
    in vec2 uv; in vec4 feature;
    uniform highp sampler2D depth;
    uniform vec2 size; uniform float scale,tag;
    out vec4 value;
    float density(vec2 p){return sqrt(abs(determinant(mat2(dFdx(p),dFdy(p)))));}
    void main(){
      vec3 score=vec3(density(uv),density(feature.xy),density(feature.zw));
      float tolerance=0.55*fwidth(gl_FragCoord.z)+0.0000004;
      float visible=textureLod(depth,gl_FragCoord.xy/size,0.).r;
      if(gl_FragCoord.z>visible+tolerance)discard;
      value=vec4(min(vec3(1.),score*scale),tag/255.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  const loc=name=>gl.getUniformLocation(program,name);
  const u=Object.fromEntries(['vp','depth','chart','size','scale','tag'].map(k=>[k,loc(k)]));
  const fbo=gl.createFramebuffer(),color=gl.createRenderbuffer(),z=gl.createRenderbuffer();
  let pixels,width,height;
  return function sample(frame,w,h,items,full=false){
    const ratio=full?1:128/Math.max(w,h);
    const x=Math.max(1,Math.round(w*ratio)),y=Math.max(1,Math.round(h*ratio));
    const g=name=>gl.getParameter(gl[name]);
    const draw=g('DRAW_FRAMEBUFFER_BINDING'),read=g('READ_FRAMEBUFFER_BINDING'),viewport=g('VIEWPORT');
    const vao=g('VERTEX_ARRAY_BINDING'),shader=g('CURRENT_PROGRAM'),active=g('ACTIVE_TEXTURE');
    const caps=[gl.CULL_FACE,gl.BLEND,gl.DEPTH_TEST,gl.DITHER,gl.SCISSOR_TEST];
    const enabled=caps.map(c=>gl.isEnabled(c)),write=g('DEPTH_WRITEMASK'),func=g('DEPTH_FUNC');
    gl.activeTexture(gl.TEXTURE0+22);
    const prior=g('TEXTURE_BINDING_2D');
    try{
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      if(x!==width||y!==height){
        const old=g('RENDERBUFFER_BINDING');
        for(const [rb,format,point] of [[color,gl.RGBA8,gl.COLOR_ATTACHMENT0],[z,gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT]]){
          gl.bindRenderbuffer(gl.RENDERBUFFER,rb);gl.renderbufferStorage(gl.RENDERBUFFER,format,x,y);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,rb);
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER,old);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete game probe');
        width=x;height=y;pixels=new Uint8Array(4*x*y);
      }
      gl.viewport(0,0,x,y);
      for(const c of caps)if(c===gl.DEPTH_TEST)gl.enable(c);else gl.disable(c);
      gl.depthMask(true);gl.depthFunc(gl.LESS);
      gl.clearBufferfv(gl.COLOR,0,[0,0,0,0]);gl.clearBufferfv(gl.DEPTH,0,[1]);
      gl.useProgram(program);gl.bindTexture(gl.TEXTURE_2D,frame.scene.depth.t);gl.uniform1i(u.depth,22);
      gl.uniformMatrix4fv(u.vp,false,frame.vp);gl.uniform2f(u.size,x,y);
      gl.uniform1f(u.scale,2048*Math.sqrt(x*y/(w*h))/1.18);
      items.forEach(({obj},i)=>{
        const {ox,oy,k}=obj.hd;
        gl.uniform3f(u.chart,ox,oy,k);gl.uniform1f(u.tag,i+1);obj.mesh.draw();
      });
      gl.readPixels(0,0,x,y,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return pixels;
    }finally{
      gl.bindTexture(gl.TEXTURE_2D,prior);gl.activeTexture(active);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,draw);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);
      gl.viewport(...viewport);gl.bindVertexArray(vao);gl.useProgram(shader);
      gl.depthMask(write);gl.depthFunc(func);
      caps.forEach((c,i)=>enabled[i]?gl.enable(c):gl.disable(c));
    }
  };
}
