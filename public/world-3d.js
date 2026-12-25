const canvas = document.getElementById("world3dCanvas");
const fallback = document.getElementById("worldCanvas");
if (canvas && fallback) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: false, powerPreference: "low-power" });
  if (gl) {
    const vertex = "attribute vec3 aPosition;\nattribute vec2 aUv;\nattribute vec3 aNormal;\nattribute vec4 aTangent;\nvarying vec2 vUv;\nvarying vec3 vNormal;\nvarying vec3 vTangent;\nvarying vec3 vBitangent;\nuniform mat4 uMvp;\nvoid main(){ vUv=aUv; vNormal=aNormal; vTangent=aTangent.xyz; vBitangent=cross(aNormal,aTangent.xyz)*aTangent.w; gl_Position=uMvp*vec4(aPosition,1.0); }";
    const fragment = "precision mediump float;\nuniform vec4 uColor;\nuniform sampler2D uTexture;\nuniform sampler2D uNormalMap;\nuniform sampler2D uRoughnessMap;\nuniform bool uUseTexture;\nuniform bool uUseNormalMap;\nuniform bool uUseRoughnessMap;\nvarying vec2 vUv;\nvarying vec3 vNormal;\nvarying vec3 vTangent;\nvarying vec3 vBitangent;\nvoid main(){ vec3 n=normalize(vNormal); if(uUseNormalMap){vec3 mapped=texture2D(uNormalMap,vUv).xyz*2.0-1.0; n=normalize(mat3(normalize(vTangent),normalize(vBitangent),n)*mapped);} vec3 l=normalize(vec3(-0.35,0.8,0.45)); float diffuse=max(dot(n,l),0.0); float roughness=uUseRoughnessMap?clamp(texture2D(uRoughnessMap,vUv).g,0.08,1.0):0.72; float specular=pow(max(dot(reflect(-l,n),vec3(0.0,0.0,1.0)),0.0),mix(64.0,4.0,roughness))*(1.0-roughness)*0.22; float light=0.38+0.62*diffuse; vec4 base=uUseTexture?texture2D(uTexture,vUv)*uColor:uColor; gl_FragColor=vec4(base.rgb*light+specular,base.a); }";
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
      const position=gl.getAttribLocation(program,"aPosition"),uvLocation=gl.getAttribLocation(program,"aUv"),normalLocation=gl.getAttribLocation(program,"aNormal"),tangentLocation=gl.getAttribLocation(program,"aTangent");gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);
      const mvpLocation=gl.getUniformLocation(program,"uMvp"),colorLocation=gl.getUniformLocation(program,"uColor"),textureLocation=gl.getUniformLocation(program,"uTexture"),useTextureLocation=gl.getUniformLocation(program,"uUseTexture"),normalMapLocation=gl.getUniformLocation(program,"uNormalMap"),useNormalMapLocation=gl.getUniformLocation(program,"uUseNormalMap"),roughnessMapLocation=gl.getUniformLocation(program,"uRoughnessMap"),useRoughnessMapLocation=gl.getUniformLocation(program,"uUseRoughnessMap");gl.uniform1i(textureLocation,0);gl.uniform1i(normalMapLocation,1);gl.uniform1i(roughnessMapLocation,2);gl.uniform1i(useNormalMapLocation,0);gl.uniform1i(useRoughnessMapLocation,0);
      const identity=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
      function multiply(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)o[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];return o}
      function perspective(fov,aspect,near,far){const f=1/Math.tan(fov/2),nf=1/(near-far),o=new Float32Array(16);o[0]=f/aspect;o[5]=f;o[10]=(far+near)*nf;o[11]=-1;o[14]=2*far*near*nf;return o}
      const norm=v=>{const n=Math.hypot(...v)||1;return v.map(x=>x/n)};
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
      function lookAt(eye,center,up){const z=norm([eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]]),x=norm(cross(up,z)),y=cross(z,x),o=identity();o[0]=x[0];o[1]=y[0];o[2]=z[0];o[4]=x[1];o[5]=y[1];o[6]=z[1];o[8]=x[2];o[9]=y[2];o[10]=z[2];o[12]=-dot(x,eye);o[13]=-dot(y,eye);o[14]=-dot(z,eye);return o}
      function model(x,y,z,sx,sy,sz){const m=identity();m[0]=sx;m[5]=sy;m[10]=sz;m[12]=x;m[13]=y;m[14]=z;return m}
      function cube(vp,x,y,z,sx,sy,sz,color){gl.uniform1i(useTextureLocation,0);gl.uniform1i(useNormalMapLocation,0);gl.uniform1i(useRoughnessMapLocation,0);gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);gl.uniformMatrix4fv(mvpLocation,false,multiply(vp,model(x,y,z,sx,sy,sz)));gl.uniform4fv(colorLocation,color);gl.drawArrays(gl.TRIANGLES,0,36)}
      function cubeTilt(vp,x,y,z,sx,sy,sz,color,angle){
        gl.uniform1i(useTextureLocation,0);gl.uniform1i(useNormalMapLocation,0);gl.uniform1i(useRoughnessMapLocation,0);
        gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);
        gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);
        gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);
        const m=identity(),co=Math.cos(angle),si=Math.sin(angle);
        m[0]=co*sx;m[1]=si*sx;m[4]=-si*sy;m[5]=co*sy;m[10]=sz;m[12]=x;m[13]=y;m[14]=z;
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
        gl.uniformMatrix4fv(mvpLocation,false,multiply(vp,m));gl.uniform4fv(colorLocation,color);gl.drawArrays(gl.TRIANGLES,0,36);
      }
      const C={ground:[.035,.09,.13,1],building:[.10,.27,.36,1],glass:[.13,.43,.52,1],player:[.36,.93,.82,1],head:[.88,.98,.96,1],other:[.57,.48,.94,1],live:[.96,.68,.22,1],line:[.13,.24,.30,1]};
      function solveTwoBone(root,target,upperLength,lowerLength,bendHint){
        const sub=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z],add=(a,v)=>({x:a.x+v[0],y:a.y+v[1],z:a.z+v[2]}),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],unit=v=>{const n=Math.hypot(...v)||1;return v.map(q=>q/n);};
        const delta=sub(target,root),rawDistance=Math.hypot(...delta);
        if(rawDistance<1e-5)return {x:root.x,y:root.y-upperLength,z:root.z};
        const minDistance=Math.abs(upperLength-lowerLength)+.001,maxDistance=upperLength+lowerLength-.001,distance=Math.max(minDistance,Math.min(maxDistance,rawDistance));
        const axis=unit(delta),along=(upperLength*upperLength-lowerLength*lowerLength+distance*distance)/(2*distance),height=Math.sqrt(Math.max(0,upperLength*upperLength-along*along));
        const projection=dot(bendHint,axis),projected=bendHint.map((v,i)=>v-projection*axis[i]);
        let bend=unit(projected);if(Math.hypot(...projected)<1e-5){const fallback=Math.abs(axis[1])<.9?[0,1,0]:[0,0,1];bend=unit([fallback[1]*axis[2]-fallback[2]*axis[1],fallback[2]*axis[0]-fallback[0]*axis[2],fallback[0]*axis[1]-fallback[1]*axis[0]]);}
        return add(root,axis.map((v,i)=>v*along+bend[i]*height));
      }
      function constrainReachableTarget(root,target,upperLength,lowerLength,floorY=.105){
        const point={x:target.x,y:Math.max(floorY,target.y),z:target.z};
        let dx=point.x-root.x,dy=point.y-root.y,dz=point.z-root.z,distance=Math.hypot(dx,dy,dz);
        if(distance<1e-6){dx=0;dy=-1;dz=0;distance=1;}
        const minimum=Math.abs(upperLength-lowerLength)+.001,maximum=upperLength+lowerLength-.001;
        const scale=Math.max(minimum,Math.min(maximum,distance))/distance;
        return {x:root.x+dx*scale,y:Math.max(floorY,root.y+dy*scale),z:root.z+dz*scale};
      }
      function bone(vp,a,b,width,depth,color){
        const direction=[b.x-a.x,b.y-a.y,b.z-a.z],length=Math.hypot(...direction);
        if(length<.001)return;
        const y=direction.map(v=>v/length),reference=Math.abs(y[2])>.92?[0,1,0]:[0,0,1];
        const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
        const unit=v=>{const n=Math.hypot(...v)||1;return v.map(q=>q/n)};
        const x=unit(cross(reference,y)),z=unit(cross(x,y)),m=identity();
        m[0]=x[0]*width;m[1]=x[1]*width;m[2]=x[2]*width;
        m[4]=y[0]*length;m[5]=y[1]*length;m[6]=y[2]*length;
        m[8]=z[0]*depth;m[9]=z[1]*depth;m[10]=z[2]*depth;
        m[12]=(a.x+b.x)/2;m[13]=(a.y+b.y)/2;m[14]=(a.z+b.z)/2;
        gl.uniform1i(useTextureLocation,0);gl.uniform1i(useNormalMapLocation,0);gl.uniform1i(useRoughnessMapLocation,0);
        gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);
        gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);
        gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
        gl.uniformMatrix4fv(mvpLocation,false,multiply(vp,m));gl.uniform4fv(colorLocation,color);gl.drawArrays(gl.TRIANGLES,0,36);
      }
      const gaitFootLocks=new Map(),gaitControllers=new Map();
      function humanoid(vp,x,z,color,headColor,time,motion,yaw=0,isOwn=false,state=null,avatarKey="anonymous") {
        const requestedMotion=motion==="walking"||motion==="running"?motion:"stationary";
        const targetSpeed=requestedMotion==="running"?13:7;
        let gait=gaitControllers.get(String(avatarKey));
        if(!gait){gait={phase:0,lastTime:time,weight:0,speed:7,lastSeen:time,mode:"idle",previousMode:"idle",transitionAt:time,recoveredUntil:0};gaitControllers.set(String(avatarKey),gait);}
        const dt=Math.max(0,Math.min(.05,time-gait.lastTime));gait.lastTime=time;gait.lastSeen=time;
        const reaction=state?.contactReaction||null,age=reaction?Math.max(0,time-reaction.receivedAt):9999;
        const stateDuration=Math.max(0,Number(reaction?.stateDurationMs)||0)/1000;
        const reactionActive=!!reaction&&age<stateDuration;
        const bodyMode=reactionActive?(reaction.bodyState==="fallen"?"on_ground":reaction.bodyState==="recovering"?"getting_up":reaction.bodyState==="staggering"?"staggering":null):null;
        let nextMode=bodyMode|| (requestedMotion==="running"?"running":requestedMotion==="walking"?"walking":"idle");
        if(!bodyMode&&requestedMotion==="stationary"&&(gait.mode==="walking"||gait.mode==="running"||gait.mode==="braking"))nextMode="braking";
        if(!bodyMode&&gait.mode==="on_ground"&&!reactionActive){nextMode="getting_up";gait.recoveredUntil=time+.45;}
        if(!bodyMode&&gait.mode==="getting_up"&&time<gait.recoveredUntil)nextMode="getting_up";
        if(!bodyMode&&gait.mode==="getting_up"&&time>=gait.recoveredUntil)nextMode=requestedMotion==="running"?"running":requestedMotion==="walking"?"walking":"recovered";
        if(!bodyMode&&gait.mode==="recovered"&&time-gait.transitionAt<.35)nextMode="recovered";
        if(nextMode!==gait.mode){gait.previousMode=gait.mode;gait.mode=nextMode;gait.transitionAt=time;}
        const locomotionAllowed=!["on_ground","getting_up","staggering"].includes(gait.mode);
        const moving=locomotionAllowed&&(requestedMotion==="walking"||requestedMotion==="running");
        gait.weight+=((moving?1:0)-gait.weight)*Math.min(1,dt*(gait.mode==="braking"?11:7));
        gait.speed+=(targetSpeed-gait.speed)*Math.min(1,dt*4);
        if(gait.mode==="braking"&&gait.weight<.035){gait.mode="idle";gait.transitionAt=time;}
        if(gait.weight>.001)gait.phase+=dt*gait.speed*gait.weight;
        const phase=gait.phase,walkWeight=Math.max(0,Math.min(1,gait.weight));
        const swing=Math.sin(phase)*.24*walkWeight;
        const bob=Math.abs(Math.cos(phase))*.055*walkWeight;
        const sway=Math.sin(phase)*.045*walkWeight;
        const leftPhase=phase+Math.PI,rightPhase=phase;
        const supportPhase=Math.cos(leftPhase)<0?leftPhase:rightPhase;
        const supportActive=walkWeight>.02;
        const supportOffsetX=supportActive?Math.sign(Math.sin(supportPhase)||1)*.24:0;
        const supportOffsetZ=supportActive?Math.sin(supportPhase)*.10:0;
        const comShiftX=supportActive?Math.max(-.055,Math.min(.055,supportOffsetX*.22)):0;
        const comShiftZ=supportActive?Math.max(-.035,Math.min(.035,supportOffsetZ*.22)):0;
        const recoil=age<720?Math.exp(-age/205)*Math.max(0,Math.min(1,Number(reaction.impact)||0)):0;
        const balanceAge=stateDuration>0?Math.min(1,age/stateDuration):1;
        const balanceEnvelope=(reaction?.bodyState==="fallen"||reaction?.bodyState==="staggering")&&age<stateDuration?Math.exp(-age/.22)*(1-balanceAge):0;
        const fallAmount=reaction?.bodyState==="fallen"&&age<stateDuration?1-balanceAge:0;
        const serverPose=reaction?.pose&&typeof reaction.pose==="object"?reaction.pose:null;
        const serverPoseWeight=serverPose?(reaction?.bodyState==="fallen"||reaction?.bodyState==="recovering"?1-balanceAge:reaction?.bodyState==="staggering"?balanceEnvelope:0):0;
        const poseNumber=(name,fallback=0)=>{const value=Number(serverPose?.[name]);return Number.isFinite(value)?value*serverPoseWeight:fallback;};
        const bodyShiftX=comShiftX+poseNumber("supportShiftX");
        const nx=Number(reaction?.normal?.x)||0,nz=Number(reaction?.normal?.y)||0;
        const ix=Number(reaction?.impulse?.x)||nx,iz=Number(reaction?.impulse?.y)||nz;
        const rx=recoil*nx*.19+balanceEnvelope*ix*.12,rz=recoil*nz*.19+balanceEnvelope*iz*.12;
        const shoulderBias=recoil*(nx-nz)*.10+balanceEnvelope*(ix-iz)*.12,headLag=recoil*.045+balanceEnvelope*.08;
        const fallDirection=Math.abs(ix)>.04?Math.sign(ix):Math.sign(nx||1);
        const torsoTilt=serverPose?Math.max(-1.18,Math.min(1.18,poseNumber("torsoPitch")+poseNumber("torsoRoll")*.35)):Math.max(-1.18,Math.min(1.18,-ix*.30*balanceEnvelope-fallDirection*fallAmount*1.12));
        const headTilt=serverPose?poseNumber("headPitch"):-torsoTilt*.48,armTilt=torsoTilt*.72;
        const rootDrop=serverPose?poseNumber("rootDrop"):fallAmount*.42;
        const torsoY=.86+bob-rootDrop*.68,headY=1.66+bob-rootDrop,armY=.94+bob-rootDrop*.45,legY=.30+bob-rootDrop*.16;
        const torsoCenter=worldPoint(bodyShiftX,torsoY,comShiftZ);cubeTilt(vp,torsoCenter.x,torsoCenter.y,torsoCenter.z,.52,1.02-fallAmount*.30,.30,color,torsoTilt);
        const headCenter=worldPoint(bodyShiftX-headLag*nx,headY,comShiftZ-headLag*nz);if(!(isOwn&&drawFaceHead(vp,headCenter.x,headCenter.z,state,time)))cubeTilt(vp,headCenter.x,headCenter.y,headCenter.z,.42,.42,.42,headColor,headTilt);
        const recoveryStep=balanceEnvelope*.16,stepX=ix*recoveryStep,stepZ=iz*recoveryStep;
        const shoulderY=1.17+bob-fallAmount*.22,hipY=.55+bob-fallAmount*.08;
        const cy=Math.cos(yaw),sy=Math.sin(yaw);
        const worldPoint=(localX,y,localZ)=>({x:x+localX*cy+localZ*sy+rx,y,z:z-localX*sy+localZ*cy+rz});
        for(const side of [-1,1]){
          const shoulder=worldPoint(bodyShiftX+side*(.29+shoulderBias),shoulderY,comShiftZ);
          const armRaise=serverPose?poseNumber(side===-1?"leftArmRaise":"rightArmRaise"):0;
          const elbowFlex=serverPose?poseNumber(side===-1?"leftElbowFlex":"rightElbowFlex"):0;
          const handLoad=serverPose?Math.max(0,Math.min(1,Number(serverPose[side===-1?"leftHandLoad":"rightHandLoad"])||0)):0;
          const handSupport=serverPose?poseNumber("handSupport")*handLoad:0;
          const handReach=serverPose?Number(serverPose.handReach||0)*serverPoseWeight:0;
          const elbowFree=worldPoint(comShiftX+side*(.29+shoulderBias+.08+swing*.28)+ix*fallAmount*.05,shoulderY-.30+fallAmount*.10+armRaise*.20,comShiftZ+side*.025);
          const wristFree=worldPoint(comShiftX+side*(.29+shoulderBias+.12+swing*.48)+ix*fallAmount*.05,shoulderY-.59+fallAmount*.22+armRaise*.34+elbowFlex*.08,comShiftZ+side*.045);
          let elbowSupport=worldPoint(comShiftX+side*(.29+shoulderBias+.10),Math.max(.22,shoulderY*.48),comShiftZ+handReach*.48+side*.035);
          let wristSupport=worldPoint(comShiftX+side*(.29+shoulderBias+.14),.105,comShiftZ+handReach+side*.055);
          const handAnchors=serverPose?.handAnchors,handAnchor=side===-1?handAnchors?.left:handAnchors?.right;
          if(handAnchor&&Number.isFinite(handAnchor.elbow?.x)&&Number.isFinite(handAnchor.elbow?.z)&&Number.isFinite(handAnchor.wrist?.x)&&Number.isFinite(handAnchor.wrist?.z)){
            elbowSupport={x:handAnchor.elbow.x,y:.34,z:handAnchor.elbow.z};
            wristSupport={x:handAnchor.wrist.x,y:.105,z:handAnchor.wrist.z};
          }
          let elbow={x:elbowFree.x+(elbowSupport.x-elbowFree.x)*handSupport,y:elbowFree.y+(elbowSupport.y-elbowFree.y)*handSupport,z:elbowFree.z+(elbowSupport.z-elbowFree.z)*handSupport};
          let wrist={x:wristFree.x+(wristSupport.x-wristFree.x)*handSupport,y:wristFree.y+(wristSupport.y-wristFree.y)*handSupport,z:wristFree.z+(wristSupport.z-wristFree.z)*handSupport};
          if(handSupport>.001){
            wrist=constrainReachableTarget(shoulder,wrist,.31,.30,.105);
            elbow=solveTwoBone(shoulder,wrist,.31,.30,[0,1,side*.4]);
            elbow.y=Math.max(.13,elbow.y);
          }
          bone(vp,shoulder,elbow,.145,.17,color);bone(vp,elbow,wrist,.125,.145,color);
          cube(vp,elbow.x,elbow.y,elbow.z,.15,.15,.16,color);
          cube(vp,wrist.x,wrist.y,wrist.z,.17,.075,.20,color);
          const hip=worldPoint(bodyShiftX+side*.14,hipY,comShiftZ);
          const gaitPhase=phase+(side===1?Math.PI:0),stride=moving?Math.sin(gaitPhase):0,lift=moving?Math.max(0,Math.cos(gaitPhase))*.13:0;
          const planted=walkWeight>.85&&Math.cos(gaitPhase)<0;
          const lockKey=String(avatarKey)+":"+(side===1?"left":"right");
          let lock=gaitFootLocks.get(lockKey);
          if(!lock){lock={planted:false,x:0,z:0,lastSeen:time};gaitFootLocks.set(lockKey,lock);}
          const localFootX=side*.14+comShiftX+stride*.24,localFootZ=.12+stride*.10;
          const worldFootX=x+rx+localFootX*Math.cos(yaw)+localFootZ*Math.sin(yaw);
          const worldFootZ=z+rz-localFootX*Math.sin(yaw)+localFootZ*Math.cos(yaw);
          const foot={x:worldFootX,y:.055+lift,z:worldFootZ};
          const legLoad=serverPose?Math.max(0,Math.min(1,Number(serverPose[side===-1?"leftLegLoad":"rightLegLoad"])||0))*serverPoseWeight:0;
          const footAnchors=serverPose?.handAnchors?.feet,footAnchor=side===-1?footAnchors?.left:footAnchors?.right;
          let authoritativeFootSupport=false;
          if(footAnchor&&Number.isFinite(footAnchor.x)&&Number.isFinite(footAnchor.z)){
            const anchorWeight=serverPose?Math.max(0,Math.min(1,poseNumber("footContactWeight"))):0;
            authoritativeFootSupport=anchorWeight>0;
            foot.x=foot.x+(footAnchor.x-foot.x)*anchorWeight;
            foot.z=foot.z+(footAnchor.z-foot.z)*anchorWeight;
            foot.y=.055;
          }
          // Server-owned support anchors take precedence over client-local gait locks.
          if(!authoritativeFootSupport&&planted&&!lock.planted){const anchorX=side*.14+comShiftX+Math.sign(stride||1)*.24,anchorZ=.12+Math.sign(stride||1)*.10;lock.x=x+rx+anchorX*Math.cos(yaw)+anchorZ*Math.sin(yaw);lock.z=z+rz-anchorX*Math.sin(yaw)+anchorZ*Math.cos(yaw);}
          if(!authoritativeFootSupport&&planted){foot.x=lock.x;foot.y=.055;foot.z=lock.z;}
          lock.planted=!authoritativeFootSupport&&planted;lock.lastSeen=time;
          if(walkWeight<.02){lock.planted=false;}
          const kneeFlex=serverPose?poseNumber(side===-1?"leftKneeFlex":"rightKneeFlex")+legLoad*.18:0;
          const ankle={x:foot.x-.10*sy+kneeFlex*.075*cy,y:Math.max(.075,foot.y+.04),z:foot.z-.10*cy-kneeFlex*.075*sy};
          const knee=solveTwoBone(hip,ankle,.31,.30,[0,0,side*.9]);
          bone(vp,hip,knee,.16,.19,color);bone(vp,knee,ankle,.135,.16,color);bone(vp,ankle,foot,.105,.12,color);
          cube(vp,knee.x,knee.y,knee.z,.17,.17,.18,color);
          cube(vp,ankle.x,ankle.y,ankle.z,.13,.13,.14,color);
          cube(vp,foot.x,foot.y,foot.z,.23,.09,.34,color);
        }
      }

      const remoteMotionTracks=new Map();
      const REMOTE_INTERPOLATION_MIN=.08,REMOTE_INTERPOLATION_MAX=.28;
      function quaternionSlerp(a,b,t){
        const av=[Number(a?.x)||0,Number(a?.y)||0,Number(a?.z)||0,Number(a?.w??1)];
        const bv=[Number(b?.x)||0,Number(b?.y)||0,Number(b?.z)||0,Number(b?.w??1)];
        let cosine=av.reduce((sum,v,i)=>sum+v*bv[i],0),target=bv;
        if(cosine<0){cosine=-cosine;target=bv.map(v=>-v);}
        if(cosine>.9995){const q=av.map((v,i)=>v+(target[i]-v)*t),length=Math.hypot(...q)||1;return {x:q[0]/length,y:q[1]/length,z:q[2]/length,w:q[3]/length};}
        const angle=Math.acos(Math.max(-1,Math.min(1,cosine))),sin=Math.sin(angle)||1,left=Math.sin((1-t)*angle)/sin,right=Math.sin(t*angle)/sin;
        const q=av.map((v,i)=>v*left+target[i]*right);return {x:q[0],y:q[1],z:q[2],w:q[3]};
      }
      function sampleRemoteAvatar(avatar,now){
        const key=String(avatar.avatarId||avatar.id||"");
        if(!key||!avatar.position)return avatar;
        const rawSequence=avatar.movementSequence,sequence=Number.isSafeInteger(Number(rawSequence))&&rawSequence!==null?Number(rawSequence):null;
        const position={x:Number(avatar.position.x)||0,y:Number(avatar.position.y)||0,z:Number(avatar.position.z)||0};
        const rotation=avatar.rotation||{x:0,y:0,z:0,w:1};
        const signature=[position.x,position.y,position.z,rotation.x||0,rotation.y||0,rotation.z||0,rotation.w??1,avatar.motionState||"stationary"].join("|");
        let track=remoteMotionTracks.get(key);
        if(!track){track={samples:[],sequence:null,signature:null,lastSeen:now,lastSampleAt:null,interval:0.1,jitter:0};remoteMotionTracks.set(key,track);}
        const newer=sequence!==null?(track.sequence===null||sequence>track.sequence):signature!==track.signature;
        if(newer){
          if(track.lastSampleAt!==null){
            const interval=Math.max(.001,Math.min(2,now-track.lastSampleAt));
            track.jitter+=(Math.abs(interval-track.interval)-track.jitter)/8;
            track.interval+=(interval-track.interval)/8;
          }
          track.lastSampleAt=now;
          track.samples.push({time:now,position,rotation:{x:Number(rotation.x)||0,y:Number(rotation.y)||0,z:Number(rotation.z)||0,w:Number(rotation.w??1)},motionState:avatar.motionState||"stationary"});
          while(track.samples.length>6||track.samples.length>2&&now-track.samples[0].time>1.25)track.samples.shift();
          if(sequence!==null)track.sequence=sequence;
          track.signature=signature;
        }
        track.lastSeen=now;
        const samples=track.samples;
        if(samples.length<2)return {...avatar,position,rotation,motionState:avatar.motionState||"stationary"};
        const adaptiveDelay=Math.max(REMOTE_INTERPOLATION_MIN,Math.min(REMOTE_INTERPOLATION_MAX,track.interval*1.25+track.jitter*3));
        const renderTime=now-adaptiveDelay;
        let left=samples[0],right=samples[samples.length-1];
        for(let i=1;i<samples.length;i++){if(samples[i].time>=renderTime){left=samples[i-1];right=samples[i];break;}}
        if(renderTime<=left.time||right.time<=left.time)return {...avatar,position:left.position,rotation:left.rotation,motionState:left.motionState};
        const alpha=Math.max(0,Math.min(1,(renderTime-left.time)/(right.time-left.time)));
        return {...avatar,position:{x:left.position.x+(right.position.x-left.position.x)*alpha,y:left.position.y+(right.position.y-left.position.y)*alpha,z:left.position.z+(right.position.z-left.position.z)*alpha},rotation:quaternionSlerp(left.rotation,right.rotation,alpha),motionState:alpha<.5?left.motionState:right.motionState};
      }
      let loadedFaceMesh=null,requestedFaceUrl=null,loadedFaceTexture=null,requestedTextureUrl=null,loadedFaceNormalTexture=null,requestedNormalUrl=null,loadedFaceRoughnessTexture=null,requestedRoughnessUrl=null;
      async function loadApprovedFace(url){
        if(!url||url===requestedFaceUrl)return;
        requestedFaceUrl=url;loadedFaceMesh=null;
        try{
          const response=await fetch(url,{credentials:"omit",cache:"no-store"});
          if(!response.ok)throw new Error("face_mesh_download_failed");
          const bytes=await response.arrayBuffer(),view=new DataView(bytes);
          if(bytes.byteLength<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.byteLength)throw new Error("face_mesh_glb_invalid");
          let offset=12,json=null,bin=null;
          while(offset+8<=bytes.byteLength){const size=view.getUint32(offset,true),type=view.getUint32(offset+4,true);offset+=8;if(size>bytes.byteLength-offset)throw new Error("face_mesh_chunk_invalid");if(type===0x4e4f534a)json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,offset,size)).replace(/\\s+$/,""));if(type===0x004e4942)bin=new Uint8Array(bytes,offset,size);offset+=size;}
          if(!json||!bin||json.asset?.version!=="2.0"||!Array.isArray(json.meshes))throw new Error("face_mesh_content_invalid");
          let primitive=null;
          for(const mesh of json.meshes){primitive=mesh.primitives?.find(p=>p.mode===undefined||p.mode===4);if(primitive)break;}
          if(!primitive||primitive.attributes?.POSITION===undefined)throw new Error("face_mesh_position_missing");
          const accessor=json.accessors?.[primitive.attributes.POSITION],bv=json.bufferViews?.[accessor?.bufferView];
          if(!accessor||!bv||accessor.componentType!==5126||accessor.type!=="VEC3"||!Number.isInteger(accessor.count)||accessor.count<3||accessor.count>500000)throw new Error("face_mesh_position_unsupported");
          const stride=bv.byteStride||12,start=(bv.byteOffset||0)+(accessor.byteOffset||0),positions=new Float32Array(accessor.count*3),dv=new DataView(bin.buffer,bin.byteOffset,bin.byteLength);
          if(start+(accessor.count-1)*stride+12>bin.byteLength)throw new Error("face_mesh_position_bounds");
          let min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
          for(let i=0;i<accessor.count;i++)for(let axis=0;axis<3;axis++){const value=dv.getFloat32(start+i*stride+axis*4,true);if(!Number.isFinite(value))throw new Error("face_mesh_nonfinite_position");positions[i*3+axis]=value;min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);}
          const center=min.map((v,i)=>(v+max[i])/2),height=max[1]-min[1];if(height<0.001||height>10000)throw new Error("face_mesh_bounds_invalid");
          const scale=.42/height;for(let i=0;i<positions.length;i+=3){positions[i]=(positions[i]-center[0])*scale;positions[i+1]=(positions[i+1]-center[1])*scale;positions[i+2]=(positions[i+2]-center[2])*scale;}

          let uvBuffer=null;
          const uvIndex=primitive.attributes?.TEXCOORD_0;
          if(uvIndex!==undefined){
            const ua=json.accessors?.[uvIndex],ub=json.bufferViews?.[ua?.bufferView],componentBytes=ua?.componentType===5126?4:ua?.componentType===5123?2:ua?.componentType===5121?1:0;
            if(ua&&ub&&ua.type==="VEC2"&&componentBytes&&ua.count===accessor.count){
              const uvStride=ub.byteStride||componentBytes*2,uvStart=(ub.byteOffset||0)+(ua.byteOffset||0);
              if(uvStart+(ua.count-1)*uvStride+componentBytes*2>bin.byteLength)throw new Error("face_mesh_uv_bounds");
              const uvData=new Float32Array(ua.count*2);
              for(let i=0;i<ua.count;i++)for(let axis=0;axis<2;axis++){const at=uvStart+i*uvStride+axis*componentBytes;uvData[i*2+axis]=componentBytes===4?dv.getFloat32(at,true):componentBytes===2?dv.getUint16(at,true)/65535:dv.getUint8(at)/255;}
              uvBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,uvBuffer);gl.bufferData(gl.ARRAY_BUFFER,uvData,gl.STATIC_DRAW);
            }
          }
          let indices=null;
          if(primitive.indices!==undefined){
            const ia=json.accessors?.[primitive.indices],ib=json.bufferViews?.[ia?.bufferView],types={5121:1,5123:2,5125:4},width=types[ia?.componentType];
            if(!ia||!ib||!width||ia.type!=="SCALAR"||ia.count<3||ia.count>1500000)throw new Error("face_mesh_indices_unsupported");
            const begin=(ib.byteOffset||0)+(ia.byteOffset||0),strideI=ib.byteStride||width;if(begin+(ia.count-1)*strideI+width>bin.byteLength)throw new Error("face_mesh_indices_bounds");
            const maxIndex=width===1?255:width===2?65535:4294967295;
            indices=width===1?new Uint8Array(ia.count):width===2?new Uint16Array(ia.count):new Uint32Array(ia.count);
            for(let i=0;i<ia.count;i++){const at=begin+i*strideI,value=width===1?dv.getUint8(at):width===2?dv.getUint16(at,true):dv.getUint32(at,true);if(value>=accessor.count||value>maxIndex)throw new Error("face_mesh_index_out_of_range");indices[i]=value;}
          }
          let normalBuffer=null,tangentBuffer=null;
          const tangentIndex=primitive.attributes?.TANGENT;
          if(tangentIndex!==undefined){const ta=json.accessors?.[tangentIndex],tb=json.bufferViews?.[ta?.bufferView];if(!ta||!tb||ta.componentType!==5126||ta.type!=="VEC4"||ta.count!==accessor.count)throw new Error("face_mesh_tangents_unsupported");const ts=tb.byteStride||16,st=(tb.byteOffset||0)+(ta.byteOffset||0);if(st+(ta.count-1)*ts+16>bin.byteLength)throw new Error("face_mesh_tangents_bounds");const td=new Float32Array(ta.count*4);for(let i=0;i<ta.count;i++){const at=st+i*ts;for(let k=0;k<4;k++){const v=dv.getFloat32(at+k*4,true);if(!Number.isFinite(v))throw new Error("face_mesh_tangent_invalid");td[i*4+k]=v;}}tangentBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,tangentBuffer);gl.bufferData(gl.ARRAY_BUFFER,td,gl.STATIC_DRAW);}
          const normalIndex=primitive.attributes?.NORMAL;
          if(normalIndex!==undefined){
            const na=json.accessors?.[normalIndex],nb=json.bufferViews?.[na?.bufferView];
            if(!na||!nb||na.componentType!==5126||na.type!=="VEC3"||na.count!==accessor.count)throw new Error("face_mesh_normals_unsupported");
            const normalStride=nb.byteStride||12,normalStart=(nb.byteOffset||0)+(na.byteOffset||0);
            if(normalStart+(na.count-1)*normalStride+12>bin.byteLength)throw new Error("face_mesh_normals_bounds");
            const normalData=new Float32Array(na.count*3);
            for(let i=0;i<na.count;i++){const at=normalStart+i*normalStride,nx=dv.getFloat32(at,true),ny=dv.getFloat32(at+4,true),nz=dv.getFloat32(at+8,true),length=Math.hypot(nx,ny,nz);if(!Number.isFinite(length)||length<1e-8)throw new Error("face_mesh_normal_invalid");normalData[i*3]=nx/length;normalData[i*3+1]=ny/length;normalData[i*3+2]=nz/length;}
            normalBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,normalBuffer);gl.bufferData(gl.ARRAY_BUFFER,normalData,gl.STATIC_DRAW);
          }
          const positionBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,positionBuffer);gl.bufferData(gl.ARRAY_BUFFER,positions,gl.DYNAMIC_DRAW);
          const morphTargets=[];
          const targetDefs=primitive.targets||[],targetNames=json.meshes.find(m=>m.primitives?.includes(primitive))?.extras?.targetNames||[];
          if(targetDefs.length>16)throw new Error("face_mesh_morph_target_limit");
          for(let targetIndex=0;targetIndex<targetDefs.length;targetIndex++){
            const target=targetDefs[targetIndex],targetAccessor=target.POSITION===undefined?null:json.accessors?.[target.POSITION],targetView=json.bufferViews?.[targetAccessor?.bufferView];
            if(!targetAccessor||!targetView||targetAccessor.componentType!==5126||targetAccessor.type!=="VEC3"||targetAccessor.count!==accessor.count)throw new Error("face_mesh_morph_target_unsupported");
            const targetStride=targetView.byteStride||12,targetStart=(targetView.byteOffset||0)+(targetAccessor.byteOffset||0);
            if(targetStart+(targetAccessor.count-1)*targetStride+12>bin.byteLength)throw new Error("face_mesh_morph_target_bounds");
            const delta=new Float32Array(targetAccessor.count*3);
            for(let i=0;i<targetAccessor.count;i++)for(let axis=0;axis<3;axis++){const value=dv.getFloat32(targetStart+i*targetStride+axis*4,true);if(!Number.isFinite(value))throw new Error("face_mesh_morph_target_nonfinite");delta[i*3+axis]=value*scale;}
            morphTargets.push({name:String(targetNames[targetIndex]||target.name||("target_"+targetIndex)).toLowerCase(),delta,defaultWeight:Number(json.meshes.find(m=>m.primitives?.includes(primitive))?.weights?.[targetIndex]||0)});
          }
          let indexBuffer=null,indexType=gl.UNSIGNED_SHORT;
          if(indices){
            indexType=indices instanceof Uint8Array?gl.UNSIGNED_BYTE:indices instanceof Uint16Array?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT;
            if(indexType===gl.UNSIGNED_INT&&!gl.getExtension("OES_element_index_uint"))throw new Error("face_mesh_uint_indices_unsupported");
            indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
          }
          loadedFaceMesh={positionBuffer,basePositions:positions,morphTargets,lastMorphSignature:"",uvBuffer,normalBuffer,tangentBuffer,indexBuffer,count:indices?indices.length:accessor.count,indexType,indexed:!!indices};
        }catch(error){console.warn("REALITY BRIDGE: no se pudo cargar la malla facial aprobada; se conserva la cabeza provisional.",error);requestedFaceUrl=null;}
      }

      async function loadApprovedFaceTexture(url){
        if(!url||url===requestedTextureUrl)return;
        requestedTextureUrl=url;loadedFaceTexture=null;
        try{
          const response=await fetch(url,{credentials:"omit",cache:"no-store"});
          if(!response.ok)throw new Error("face_texture_download_failed");
          const blob=await response.blob();if(!["image/png","image/jpeg","image/webp"].includes(blob.type))throw new Error("face_texture_mime_unsupported");
          const bitmap=await createImageBitmap(blob),texture=gl.createTexture();
          gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
          const pot=n=>(n&(n-1))===0;if(pot(bitmap.width)&&pot(bitmap.height)){gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);}else gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);bitmap.close();loadedFaceTexture=texture;
        }catch(error){console.warn("REALITY BRIDGE: textura facial no disponible; se conserva el material base.",error);requestedTextureUrl=null;}
      }
      async function loadFaceMaterialMap(url,kind){const isNormal=kind==="normal";if(!url)return;const requested=isNormal?requestedNormalUrl:requestedRoughnessUrl;if(url===requested)return;if(isNormal){requestedNormalUrl=url;loadedFaceNormalTexture=null;}else{requestedRoughnessUrl=url;loadedFaceRoughnessTexture=null;}try{const response=await fetch(url,{credentials:"omit",cache:"no-store"});if(!response.ok)throw new Error("face_material_download_failed");const blob=await response.blob();if(!["image/png","image/jpeg","image/webp"].includes(blob.type))throw new Error("face_material_mime_unsupported");const bitmap=await createImageBitmap(blob),texture=gl.createTexture();gl.activeTexture(isNormal?gl.TEXTURE1:gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);const pot=n=>(n&(n-1))===0;if(pot(bitmap.width)&&pot(bitmap.height)){gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);}else gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);bitmap.close();if(isNormal)loadedFaceNormalTexture=texture;else loadedFaceRoughnessTexture=texture;}catch(error){console.warn("REALITY BRIDGE: mapa facial no disponible.",error);if(isNormal)requestedNormalUrl=null;else requestedRoughnessUrl=null;}}
      function drawFaceHead(vp,x,z,state,time){
        if(!loadedFaceMesh)return false;
        const weights=state?.faceExpressionWeights||{},blinkTargets=loadedFaceMesh.morphTargets.filter(target=>/blink|eye.?close|eyes.?close|close.?eyes/.test(target.name));
        const blinkPhase=(time%5.1),blink=blinkPhase<.16?Math.sin(Math.PI*blinkPhase/.16):0;
        if(loadedFaceMesh.morphTargets.length){
          const values=loadedFaceMesh.morphTargets.map(target=>{let weight=Number(weights[target.name]??target.defaultWeight)||0;if(blinkTargets.includes(target))weight=Math.max(weight,blink);return Math.max(-1,Math.min(1,weight));});
          const signature=values.map(value=>value.toFixed(4)).join(",");
          if(signature!==loadedFaceMesh.lastMorphSignature){
            const deformed=new Float32Array(loadedFaceMesh.basePositions);
            for(let targetIndex=0;targetIndex<loadedFaceMesh.morphTargets.length;targetIndex++){const weight=values[targetIndex],delta=loadedFaceMesh.morphTargets[targetIndex].delta;if(weight!==0)for(let i=0;i<deformed.length;i++)deformed[i]+=delta[i]*weight;}
            gl.bindBuffer(gl.ARRAY_BUFFER,loadedFaceMesh.positionBuffer);gl.bufferData(gl.ARRAY_BUFFER,deformed,gl.DYNAMIC_DRAW);loadedFaceMesh.lastMorphSignature=signature;
          }
        }
        gl.uniform1i(useTextureLocation,!!loadedFaceTexture?1:0);if(loadedFaceTexture){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,loadedFaceTexture);gl.uniform1i(textureLocation,0);}
        gl.uniform1i(useNormalMapLocation,!!loadedFaceNormalTexture&&!!loadedFaceMesh.tangentBuffer?1:0);if(loadedFaceNormalTexture&&loadedFaceMesh.tangentBuffer){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,loadedFaceNormalTexture);gl.uniform1i(normalMapLocation,1);}
        gl.uniform1i(useRoughnessMapLocation,!!loadedFaceRoughnessTexture?1:0);if(loadedFaceRoughnessTexture){gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,loadedFaceRoughnessTexture);gl.uniform1i(roughnessMapLocation,2);}
        gl.bindBuffer(gl.ARRAY_BUFFER,loadedFaceMesh.positionBuffer);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);
        if(loadedFaceMesh.normalBuffer){gl.enableVertexAttribArray(normalLocation);gl.bindBuffer(gl.ARRAY_BUFFER,loadedFaceMesh.normalBuffer);gl.vertexAttribPointer(normalLocation,3,gl.FLOAT,false,0,0);}else{gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);}
        if(loadedFaceMesh.tangentBuffer){gl.enableVertexAttribArray(tangentLocation);gl.bindBuffer(gl.ARRAY_BUFFER,loadedFaceMesh.tangentBuffer);gl.vertexAttribPointer(tangentLocation,4,gl.FLOAT,false,0,0);}else{gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);}
        if(loadedFaceMesh.uvBuffer){gl.enableVertexAttribArray(uvLocation);gl.bindBuffer(gl.ARRAY_BUFFER,loadedFaceMesh.uvBuffer);gl.vertexAttribPointer(uvLocation,2,gl.FLOAT,false,0,0);}else{gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);}
        if(loadedFaceMesh.indexed)gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,loadedFaceMesh.indexBuffer);
        gl.uniformMatrix4fv(mvpLocation,false,multiply(vp,model(x,1.66,z,1,1,1)));gl.uniform4fv(colorLocation,[.86,.72,.65,1]);
        if(loadedFaceMesh.indexed){gl.drawElements(gl.TRIANGLES,loadedFaceMesh.count,loadedFaceMesh.indexType,0);}else gl.drawArrays(gl.TRIANGLES,0,loadedFaceMesh.count);
        gl.uniform1i(useTextureLocation,0);gl.uniform1i(useNormalMapLocation,0);gl.uniform1i(useRoughnessMapLocation,0);gl.disableVertexAttribArray(uvLocation);gl.vertexAttrib2f(uvLocation,0,0);gl.disableVertexAttribArray(normalLocation);gl.vertexAttrib3f(normalLocation,0,1,0);gl.disableVertexAttribArray(tangentLocation);gl.vertexAttrib4f(tangentLocation,1,0,0,1);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.vertexAttribPointer(position,3,gl.FLOAT,false,0,0);return true;
      }
      function render(){
        const state=window.rbWorldState,w=canvas.clientWidth||640,h=canvas.clientHeight||360,dpr=Math.min(window.devicePixelRatio||1,1.75);if(state?.faceAssets?.headMesh?.url)void loadApprovedFace(state.faceAssets.headMesh.url);if(state?.faceAssets?.baseColor?.url)void loadApprovedFaceTexture(state.faceAssets.baseColor.url);if(state?.faceAssets?.normal?.url)void loadFaceMaterialMap(state.faceAssets.normal.url,"normal");if(state?.faceAssets?.roughness?.url)void loadFaceMaterialMap(state.faceAssets.roughness.url,"roughness");
        if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
        gl.viewport(0,0,canvas.width,canvas.height);gl.enable(gl.DEPTH_TEST);gl.clearColor(.025,.055,.09,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        if(state?.active){
          const p=state.position||{x:0,y:0,z:0},px=Number(p.x)||0,pz=Number(p.y)||0;
          const projection=perspective(Math.PI/3,canvas.width/canvas.height,.1,1200),view=lookAt([px+.5,17,pz+24],[px,1.2,pz],[0,1,0]),vp=multiply(projection,view);
          cube(vp,px,-.22,pz,90,.35,90,C.ground);
          for(let k=-8;k<=8;k++){cube(vp,px+k*5,-.025,pz,.035,.025,90,C.line);cube(vp,px,-.024,pz+k*5,90,.025,.035,C.line)}
          for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){if((i+j)%2!==0)continue;const bx=px+i*13+6.5,bz=pz+j*13+6.5,hb=3+(Math.abs(i*7+j*11)%5)*1.5;cube(vp,bx,hb/2,bz,5,hb,5,C.building);cube(vp,bx,hb*.66,bz+2.53,2.8,.45,.08,C.glass)}
          const now=performance.now()/1000;
          if(gaitFootLocks.size>256){for(const [key,lock] of gaitFootLocks){if(now-lock.lastSeen>8)gaitFootLocks.delete(key);if(gaitFootLocks.size<=192)break;}}if(gaitControllers.size>256){for(const [key,gait] of gaitControllers){if(now-gait.lastSeen>8)gaitControllers.delete(key);if(gaitControllers.size<=192)break;}}
          (state.nearby||[]).forEach((source,index)=>{const a=sampleRemoteAvatar(source,now);if(!a.position)return;const ax=Number(a.position.x)||0,az=Number(a.position.y)||0,col=a.presence==="live"?C.live:C.other,rotation=a.rotation||{y:0,w:1},nearYaw=2*Math.atan2(Number(rotation.y)||0,Number(rotation.w)||1);humanoid(vp,ax,az,col,C.head,now,a.motionState||"stationary",nearYaw,false,{contactReaction:a.contactReaction||null},a.avatarId||a.id||("near-index:"+index))});
           if(remoteMotionTracks.size>256){for(const [key,track] of remoteMotionTracks){if(now-track.lastSeen>12)remoteMotionTracks.delete(key);if(remoteMotionTracks.size<=192)break;}}
          const q=state.rotation||{x:0,y:0,z:0,w:1},yaw=2*Math.atan2(Number(q.y)||0,Number(q.w)||1);
          humanoid(vp,px,pz,C.player,C.head,now,state.motionState||"stationary",yaw,true,state,state.avatar?.id||state.avatarId||"self");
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
