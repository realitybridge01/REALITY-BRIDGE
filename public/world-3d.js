const canvas = document.getElementById("world3dCanvas");
const fallback = document.getElementById("worldCanvas");
if (canvas && fallback) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: false, powerPreference: "low-power" });
  if (gl) {
    const vertex = "attribute vec3 aPosition;\nuniform mat4 uMvp;\nvoid main(){ gl_Position=uMvp*vec4(aPosition,1.0); }";
    const fragment = "precision mediump float;\nuniform vec4 uColor;\nvoid main(){ gl_FragColor=uColor; }";
    function shader(type, source) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    try {
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const vertices = new Float32Array([
        -.5,-.5,-.5, .5,-.5,-.5, .5,.5,-.5, -.5,-.5,-.5, .5,.5,-.5, -.5,.5,-.5,
        -.5,-.5,.5, .5,.5,.5, .5,-.5,.5, -.5,-.5,.5, -.5,.5,.5, .5,.5,.5,
        -.5,-.5,-.5, -.5,.5,-.5, -.5,.5,.5, -.5,-.5,-.5, -.5,.5,.5, -.5,-.5,.5,
        .5,-.5,-.5, .5,-.5,.5, .5,.5,.5, .5,-.5,-.5, .5,.5,.5, .5,.5,-.5,
        -.5,-.5,-.5, -.5,-.5,.5, .5,-.5,.5, -.5,-.5,-.5, .5,-.5,.5, .5,-.5,-.5,
        -.5,.5,-.5, .5,.5,.5, -.5,.5,.5, -.5,.5,-.5, .5,.5,-.5, .5,.5,.5
      ]);
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
      const position=gl.getAttribLocation(program,"aPosition");gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
      const mvpLocation=gl.getUniformLocation(program,"uMvp"),colorLocation=gl.getUniformLocation(program,"uColor");
      const identity=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
      function multiply(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o}
      function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far),o=new Float32Array(16);o[0]=f/aspect;o[5]=f;o[10]=(far+near)*nf;o[11]=-1;o[14]=2*far*near*nf;return o}
      const norm=v=>{const n=Math.hypot(...v)||1;return v.map(x=>x/n)};
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
      function lookAt(eye,center,up){const z=norm([eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]]),x=norm(cross(up,z)),y=cross(z,x),o=identity();o[0]=x[0];o[1]=y[0];o[2]=z[0];o[4]=x[1];o[5]=y[1];o[6]=z[1];o[8]=x[2];o[9]=y[2];o[10]=z[2];o[12]=-dot(x,eye);o[13]=-dot(y,eye);o[14]=-dot(z,eye);return o}
      function model(x,y,z,sx,sy,sz){const m=identity();m[0]=sx;m[5]=sy;m[10]=sz;m[12]=x;m[13]=y;m[14]=z;return m}
      function cube(vp,x,y,z,sx,sy,sz,color){gl.uniformMatrix4fv(mvpLocation,false,multiply(vp,model(x,y,z,sx,sy,sz)));gl.uniform4fv(colorLocation,color);gl.drawArrays(gl.TRIANGLES,0,36)}
      const C={ground:[.035,.09,.13,1],building:[.10,.27,.36,1],glass:[.13,.43,.52,1],player:[.36,.93,.82,1],head:[.88,.98,.96,1],other:[.57,.48,.94,1],live:[.96,.68,.22,1],line:[.13,.24,.30,1]};
      function humanoid(vp,x,z,color,headColor,time,motion,yaw=0){
        const moving=motion==="walking"||motion==="running";
        const speed=motion==="running"?13:7;
        const phase=moving?time*speed:0;
        const swing=moving?Math.sin(phase)*.24:0;
        const bob=moving?Math.abs(Math.cos(phase))*.055:0;
        const sway=moving?Math.sin(phase)*.045:0;
        cube(vp,x,.86+bob,z,.52,1.02,.30,color);
        cube(vp,x,1.66+bob,z,.42,.42,.42,headColor);
        cube(vp,x-.34,.94+bob,z+sway,.18,.78,.20,color);
        cube(vp,x+.34,.94+bob,z-sway,.18,.78,.20,color);
        cube(vp,x-.16,.30+bob,z+swing,.19,.58,.22,color);
        cube(vp,x+.16,.30+bob,z-swing,.19,.58,.22,color);
      }
      function render(){
        const state=window.rbWorldState,w=canvas.clientWidth||640,h=canvas.clientHeight||360,dpr=Math.min(window.devicePixelRatio||1,1.75);
        if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
        gl.viewport(0,0,canvas.width,canvas.height);gl.enable(gl.DEPTH_TEST);gl.clearColor(.025,.055,.09,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        if(state?.active){
          const p=state.position||{x:0,y:0,z:0},px=Number(p.x)||0,pz=Number(p.y)||0;
          const projection=perspective(Math.PI/3,canvas.width/canvas.height,.1,1200),view=lookAt([px+.5,17,pz+24],[px,1.2,pz],[0,1,0]),vp=multiply(projection,view);
          cube(vp,px,-.22,pz,90,.35,90,C.ground);
          for(let k=-8;k<=8;k++){cube(vp,px+k*5,-.025,pz,.035,.025,90,C.line);cube(vp,px,-.024,pz+k*5,90,.025,.035,C.line)}
          for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){if((i+j)%2!==0)continue;const bx=px+i*13+6.5,bz=pz+j*13+6.5,hb=3+(Math.abs(i*7+j*11)%5)*1.5;cube(vp,bx,hb/2,bz,5,hb,5,C.building);cube(vp,bx,hb*.66,bz+2.53,2.8,.45,.08,C.glass)}
          const now=performance.now()/1000;
          (state.nearby||[]).forEach(a=>{if(!a.position)return;const ax=Number(a.position.x)||0,az=Number(a.position.y)||0,col=a.presence==="live"?C.live:C.other;humanoid(vp,ax,az,col,C.head,now,a.motionState||"stationary")});
          const q=state.rotation||{x:0,y:0,z:0,w:1},yaw=2*Math.atan2(Number(q.y)||0,Number(q.w)||1);
          humanoid(vp,px,pz,C.player,C.head,now,state.motionState||"stationary",yaw);
          cube(vp,px+Math.sin(yaw)*.58,1.05,pz-Math.cos(yaw)*.58,.22,.22,.22,C.head);
        }else{
          const vp=multiply(perspective(Math.PI/3,canvas.width/canvas.height,.1,100),lookAt([18,16,24],[0,0,0],[0,1,0]));
          cube(vp,0,-.3,0,28,.4,28,C.ground);for(let x=-5;x<=5;x++)for(let z=-5;z<=5;z++)if((x+z)%2===0)cube(vp,x*2,1,z*2,1.5,2,1.5,C.building);
        }
        requestAnimationFrame(render);
      }
      fallback.style.opacity="0";fallback.setAttribute("aria-hidden","true");canvas.style.pointerEvents="none";requestAnimationFrame(render);
    }catch(error){console.error("REALITY BRIDGE 3D renderer:",error);canvas.style.display="none";fallback.style.opacity="1"}
  }else{canvas.style.display="none";fallback.style.opacity="1"}
}
