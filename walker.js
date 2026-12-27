// Déplacement à la première personne dans un habitat en rotation.
// Tout est calculé dans le repère de la station : la « pesanteur » est la force centrifuge
// (ω²·ρ, vers l'extérieur) et les mouvements libres subissent la force de Coriolis (−2ω×v).
// Quatre modes : 'walk' (anneau, avec vol optionnel), 'float' (moyeu, apesanteur), 'rail' (ascenseur),
// 'bord' (à pied dans un véhicule en marche : le monorail, voir bord.js).
import * as THREE from 'three';
import {TUBE} from './zones.js';

export function createWalker({cam, canvas, FLOOR, R, OMEGA, world, hubProfile, onChange}){
  const TAU=Math.PI*2, EYE=1.7, RAD=0.35;
  const p=new THREE.Vector3(), v=new THREE.Vector3(), q=new THREE.Vector3(), tmp=new THREE.Vector3(), V=new THREE.Vector3();
  const U=new THREE.Vector3(), T=new THREE.Vector3(), A=new THREE.Vector3(0,1,0), F=new THREE.Vector3(), Rt=new THREE.Vector3(), CU=new THREE.Vector3(), Z=new THREE.Vector3(), M=new THREE.Matrix4();
  const fq=new THREE.Quaternion(), dq=new THREE.Quaternion(), ax=new THREE.Vector3();
  let mode='off',yaw=0,pitch=0,onGround=true,fly=false,locked=false,drag=null,jumpReq=false,bobT=0,bob=0,gCur=0;
  const keys=new Set();
  const st={g:1,alt:0,fly:false,locked:false,s:0,y:0,speed:0,rho:FLOOR,mode,steps:0,lands:0};let lastPh=0;
  const k=c=>keys.has(c);
  const emit=()=>{st.mode=mode;st.fly=fly;st.locked=locked;onChange&&onChange(st);};

  function coords(x){const rho=Math.hypot(x.x,x.z);let phi=Math.atan2(x.z,x.x);if(phi<0)phi+=TAU;return {s:phi*FLOOR,y:x.y,h:FLOOR-rho,rho};}
  function frame(x){const rho=Math.max(1e-6,Math.hypot(x.x,x.z)),phi=Math.atan2(x.z,x.x);U.set(-x.x/rho,0,-x.z/rho);T.set(-Math.sin(phi),0,Math.cos(phi));}
  function setH(x,h){const rho=Math.hypot(x.x,x.z),nr=FLOOR-h;x.x*=nr/rho;x.z*=nr/rho;}
  function valid(x){const c=coords(x);if(world.blocked(c.s,c.y,c.h,RAD,!fly))return false;if(fly&&!world.inTube(c.rho,c.y))return false;
    if(!fly&&onGround){const g1=world.groundAt(c.s,c.y,c.h),dx=Math.hypot(x.x-p.x,x.y-p.y,x.z-p.z);if(g1-gCur>Math.max(0.12,dx*1.25))return false;}return true;}
  const fw=()=>(k('KeyW')||k('ArrowUp')?1:0)-(k('KeyS')||k('ArrowDown')?1:0);
  const sr=()=>(k('KeyD')||k('ArrowRight')?1:0)-(k('KeyA')||k('ArrowLeft')?1:0);
  const run=()=>k('ShiftLeft')||k('ShiftRight');

  // ---------- walk (ring) ----------
  function stepWalk(dt){
    frame(p);
    F.copy(T).multiplyScalar(Math.cos(yaw)).addScaledVector(A,Math.sin(yaw));
    Rt.crossVectors(F,U);
    const f=fw(),s=sr(),r=run();
    if(fly){
      V.copy(F).multiplyScalar(Math.cos(pitch)).addScaledVector(U,Math.sin(pitch));
      const up=(k('Space')?1:0)-(k('KeyC')||k('ControlLeft')?1:0);
      tmp.set(0,0,0).addScaledVector(V,f).addScaledVector(Rt,s).addScaledVector(U,up);
      if(tmp.lengthSq()>0)tmp.normalize().multiplyScalar(r?75:18);
      v.lerp(tmp,1-Math.exp(-dt*3.5));
    }else{
      const vu=v.dot(U);
      tmp.set(0,0,0).addScaledVector(F,f).addScaledVector(Rt,s);
      if(tmp.lengthSq()>0)tmp.normalize().multiplyScalar(r?11:4.6);
      V.copy(v).addScaledVector(U,-vu);
      V.lerp(tmp,1-Math.exp(-dt*(onGround?11:0.8)));
      if(onGround){v.copy(V);if(jumpReq){v.addScaledVector(U,5.2);onGround=false;}}
      else{v.copy(V).addScaledVector(U,vu);rotForces(dt);}
    }
    jumpReq=false;
    const c0=coords(p);gCur=world.groundAt(c0.s,c0.y,c0.h);
    q.copy(p).addScaledVector(v,dt);
    if(!valid(q)){
      const vt=v.dot(T),va=v.dot(A),vu=v.dot(U);let ok=false;
      for(const [dir,mag,other] of [[T,vt,A],[A,va,T]]){
        q.copy(p).addScaledVector(dir,mag*dt).addScaledVector(U,vu*dt);
        if(valid(q)){const o=v.dot(other);v.addScaledVector(other,-o);ok=true;break;}
      }
      if(!ok){q.copy(p).addScaledVector(U,vu*dt);if(!valid(q)){q.copy(p);v.set(0,0,0);}else{v.addScaledVector(T,-vt).addScaledVector(A,-va);}}
    }
    p.copy(q);
    const c=coords(p), g=world.groundAt(c.s,c.y,c.h);
    if(c.h<g){setH(p,g);frame(p);const vu=v.dot(U);if(vu<0)v.addScaledVector(U,-vu);if(!fly){if(!onGround&&vu<-2)st.lands++;onGround=true;}}
    else if(!fly&&onGround){if(c.h-g<0.45)setH(p,g);else onGround=false;}
    if(fly){const rho=Math.hypot(p.x,p.z),dx=rho-R,d=Math.hypot(dx,p.y),dm=TUBE-6.5;if(d>dm){const sc=dm/d,nr=R+dx*sc;p.x*=nr/rho;p.z*=nr/rho;p.y*=sc;}}
    const moving=onGround&&!fly&&(f||s);
    bobT+=moving?dt*(r?13:8.5):0;{const ph=Math.floor(bobT/Math.PI);if(ph!==lastPh){lastPh=ph;st.steps++;}}bob+=((moving?Math.sin(bobT)*(r?0.07:0.04):0)-bob)*Math.min(1,dt*10);
  }
  function rotForces(dt){const vx=v.x,vz=v.z,w=OMEGA;v.x+=(w*w*p.x-2*w*vz)*dt;v.z+=(w*w*p.z+2*w*vx)*dt;}

  // ---------- float (hub, zero-g) ----------
  function rMax(y){const P=hubProfile;if(y<P[0][0]||y>P[P.length-1][0])return -1;for(let i=0;i<P.length-1;i++){const a=P[i],b=P[i+1];if(y>=a[0]&&y<=b[0]){const t=(y-a[0])/Math.max(1e-6,b[0]-a[0]);return a[1]+(b[1]-a[1])*t;}}return -1;}
  function stepFloat(dt){
    const up=(k('Space')?1:0)-(k('KeyC')||k('ControlLeft')?1:0);
    tmp.set(sr(),up,-fw());
    if(tmp.lengthSq()>0){tmp.normalize().multiplyScalar(run()?7:2.8).applyQuaternion(fq);v.addScaledVector(tmp,dt);}
    rotForces(dt);
    v.multiplyScalar(Math.exp(-dt*(tmp.lengthSq()>0?0.25:0.6)));
    const sp=v.length(),mx=run()?16:9;if(sp>mx)v.multiplyScalar(mx/sp);
    p.addScaledVector(v,dt);
    const P=hubProfile,m=2.2;
    if(p.y<P[0][0]+m){p.y=P[0][0]+m;if(v.y<0)v.y*=-0.3;}
    if(p.y>P[P.length-1][0]-m-1){p.y=P[P.length-1][0]-m-1;if(v.y>0)v.y*=-0.3;}
    const rm=Math.max(0.5,rMax(p.y)-m),rho=Math.hypot(p.x,p.z);
    if(rho>rm){p.x*=rm/rho;p.z*=rm/rho;ax.set(p.x,0,p.z).normalize();const vr=v.dot(ax);if(vr>0)v.addScaledVector(ax,-vr*1.3);}
  }

  // ---------- on board a moving vehicle: steps along (T, A) are counted in the vehicle, which then places the feet ----------
  // veh: {x, y, oeil, assis, libre(x,y), placer(feet,dt), lever()}
  let veh=null,oeil=EYE;
  function stepBord(dt){
    frame(p);F.copy(T).multiplyScalar(Math.cos(yaw)).addScaledVector(A,Math.sin(yaw));Rt.crossVectors(F,U);
    let f=fw(),s=sr();const r=run();if((f||s)&&veh.assis)veh.lever();
    tmp.set(0,0,0).addScaledVector(F,f).addScaledVector(Rt,s);if(tmp.lengthSq()>0)tmp.normalize().multiplyScalar(r?4.6:2.4);
    v.lerp(tmp,1-Math.exp(-dt*11));
    if(!veh.assis){const x=veh.x+v.dot(T)*dt,y=veh.y+v.dot(A)*dt;
      if(veh.libre(x,y)){veh.x=x;veh.y=y;}else if(veh.libre(x,veh.y))veh.x=x;else if(veh.libre(veh.x,y))veh.y=y;}
    const m=!veh.assis&&(f||s);bobT+=m?dt*(r?11:7.5):0;{const ph=Math.floor(bobT/Math.PI);if(ph!==lastPh){lastPh=ph;st.steps++;}}
    bob+=((m?Math.sin(bobT)*0.03:0)-bob)*Math.min(1,dt*10);
    oeil+=(veh.oeil-oeil)*Math.min(1,dt*5);veh.placer(p,dt);
  }

  function poseYP(){
    frame(p);
    F.copy(T).multiplyScalar(Math.cos(yaw)).addScaledVector(A,Math.sin(yaw));
    Rt.crossVectors(F,U);
    V.copy(F).multiplyScalar(Math.cos(pitch)).addScaledVector(U,Math.sin(pitch));
    CU.copy(F).multiplyScalar(-Math.sin(pitch)).addScaledVector(U,Math.cos(pitch));
    Z.copy(V).negate();
    M.makeBasis(Rt,CU,Z);cam.quaternion.setFromRotationMatrix(M);
    cam.position.copy(p).addScaledVector(U,(mode==='bord'?oeil:EYE)+bob);
  }
  function pose(){
    if(mode==='float'){cam.quaternion.copy(fq);cam.position.copy(p);}else poseYP();
    const c=coords(cam.position);
    st.alt=mode==='walk'||mode==='bord'?Math.max(0,FLOOR-Math.hypot(p.x,p.z)):Math.max(0,c.h);
    st.rho=c.rho;st.g=OMEGA*OMEGA*c.rho/9.81;st.s=c.s;st.y=c.y;st.speed=v.length();st.mode=mode;st.fly=fly;st.locked=locked;
  }

  function update(dt){
    if(mode==='off')return;
    if(mode==='bord')stepBord(dt);
    else if(mode!=='rail'){const n=Math.max(1,Math.ceil(dt/0.02));for(let i=0;i<n;i++)(mode==='float'?stepFloat:stepWalk)(dt/n);}
    pose();
  }
  function enter(s,y,yw,h=0){const phi=s/FLOOR;p.set(Math.cos(phi)*(FLOOR-h),y,Math.sin(phi)*(FLOOR-h));v.set(0,0,0);yaw=yw;pitch=0.05;onGround=true;fly=false;mode='walk';keys.clear();pose();emit();}
  function enterFloat(pos,quat){p.copy(pos);fq.copy(quat).normalize();v.set(0,0,0);fly=false;mode='float';pose();emit();}
  function enterRail(yw,pt){yaw=yw;pitch=pt;v.set(0,0,0);fly=false;bob=0;mode='rail';emit();}
  function enterBord(vehicule,yw,pt){veh=vehicule;yaw=yw;pitch=pt;v.set(0,0,0);fly=false;bob=0;oeil=veh.oeil;mode='bord';keys.clear();veh.placer(p,0);pose();emit();}
  function setRail(feet){p.copy(feet);}
  function exit(){mode='off';keys.clear();if(document.pointerLockElement===canvas)document.exitPointerLock();emit();}
  function toggleFly(){if(mode!=='walk')return;fly=!fly;if(!fly)onGround=false;else{frame(p);v.addScaledVector(U,2);}emit();}
  function look(dx,dy){
    if(mode==='float'){dq.setFromAxisAngle(ax.set(0,1,0),-dx*0.0022);fq.multiply(dq);dq.setFromAxisAngle(ax.set(1,0,0),-dy*0.0022);fq.multiply(dq);fq.normalize();return;}
    yaw-=dx*0.0022;pitch=Math.max(-1.5,Math.min(1.5,pitch-dy*0.0022));
  }
  // float orientation that looks along 'dir' with 'up' as head direction (local frame)
  function quatLook(dir,up){Z.copy(dir).normalize().negate();Rt.crossVectors(up,Z).normalize();CU.crossVectors(Z,Rt);M.makeBasis(Rt,CU,Z);return new THREE.Quaternion().setFromRotationMatrix(M);}

  addEventListener('keydown',e=>{if(mode==='off'||e.metaKey||(e.ctrlKey&&e.code!=='ControlLeft'))return;
    if(e.code==='KeyF'&&mode==='walk'){toggleFly();e.preventDefault();return;}
    if(e.code==='Space'){if(mode==='walk'&&!fly&&onGround)jumpReq=true;e.preventDefault();}
    if(e.code.startsWith('Arrow'))e.preventDefault();
    keys.add(e.code);});
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>keys.clear());
  canvas.addEventListener('click',()=>{if(mode==='off'||locked)return;try{const r=canvas.requestPointerLock();if(r&&r.catch)r.catch(()=>{});}catch(e){}});
  document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===canvas;emit();});
  addEventListener('mousemove',e=>{if(mode!=='off'&&locked)look(e.movementX,e.movementY);});
  canvas.addEventListener('pointerdown',e=>{if(mode==='off'||locked)return;drag={x:e.clientX,y:e.clientY,id:e.pointerId};});
  addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id||locked)return;look((e.clientX-drag.x)*1.4,(e.clientY-drag.y)*1.4);drag.x=e.clientX;drag.y=e.clientY;});
  addEventListener('pointerup',e=>{if(drag&&e.pointerId===drag.id)drag=null;});

  return {enter,enterFloat,enterRail,enterBord,setRail,exit,update,toggleFly,look,quatLook,st,
    setView(y,pt){yaw=y;pitch=pt;},get mode(){return mode},get fly(){return fly},get running(){return run()},get yaw(){return yaw},
    pos:p,upLocal:U,press(code,on){if(on)keys.add(code);else keys.delete(code);}};
}
