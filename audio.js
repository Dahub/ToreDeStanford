// Ambiance sonore entièrement synthétisée (Web Audio, aucun fichier) :
// nappe spatiale, air et eau de l'anneau, oiseaux le jour, grillons la nuit, pas, monorail,
// ronronnement du moyeu, cabine d'ascenseur, accostage, réacteurs du chasseur piloté.
export function createAudio(){
  let ctx=null,master=null,enabled=false,built=false,lastSteps=0,lastLands=0,nextBird=0,nextBeep=0;
  const L={},P={};
  const MIX={
    space:{space:0.55},
    dock:{space:0.35,dock:0.55},
    hub:{hub:0.32,space:0.06},
    ride:{ride:0.32,space:0.22},
    ring:{ring:0.3,steps:1},
    fly:{space:0.3,engine:0.4},
  };
  function start(){
    if(!enabled)return;
    if(!ctx){try{ctx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){return;}build();}
    if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  }
  function build(){
    built=true;
    master=ctx.createGain();master.gain.value=0.9;
    const comp=ctx.createDynamicsCompressor();comp.threshold.value=-18;comp.ratio.value=3;
    master.connect(comp);comp.connect(ctx.destination);
    const nb=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),d=nb.getChannelData(0);
    for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    P.nb=nb;
    const noise=()=>{const s=ctx.createBufferSource();s.buffer=nb;s.loop=true;s.start(0,Math.random()*1.9);return s;};
    const filt=(type,f,q=0.7)=>{const b=ctx.createBiquadFilter();b.type=type;b.frequency.value=f;b.Q.value=q;return b;};
    const gain=v=>{const g=ctx.createGain();g.gain.value=v;return g;};
    const osc=(type,f)=>{const o=ctx.createOscillator();o.type=type;o.frequency.value=f;o.start();return o;};
    const layer=n=>{const g=gain(0);g.connect(master);L[n]=g;return g;};
    const chain=(...n)=>{for(let i=0;i<n.length-1;i++)n[i].connect(n[i+1]);return n[n.length-1];};
    const lfo=(f,depth,param)=>{const o=osc('sine',f),g=gain(depth);o.connect(g);g.connect(param);};
    // space pad
    {const g=layer('space'),lp=filt('lowpass',380);lp.connect(g);
      for(const [f,ty,v] of [[55,'sine',0.5],[82.4,'sine',0.34],[110.2,'sawtooth',0.07],[164.6,'triangle',0.05],[246.9,'sine',0.03]]){const o=osc(ty,f);o.detune.value=(Math.random()-0.5)*10;chain(o,gain(v),lp);}
      lfo(0.045,170,lp.frequency);
      chain(noise(),filt('bandpass',5200,4),gain(0.012),g);}
    // ring air
    {const g=layer('ring');const a=gain(0.25);chain(noise(),filt('bandpass',520,0.4),a,g);lfo(0.07,0.12,a.gain);chain(noise(),filt('lowpass',140),gain(0.45),g);}
    // canal water
    {const g=layer('water');const a=gain(0.5);chain(noise(),filt('bandpass',1500,0.9),a,g);lfo(2.7,0.18,a.gain);chain(noise(),filt('highpass',3500),gain(0.12),g);}
    // monorail
    {const g=layer('train');chain(noise(),filt('lowpass',240),gain(0.9),g);chain(osc('sine',92),gain(0.2),g);chain(noise(),filt('bandpass',2600,9),gain(0.06),g);}
    // hub ventilation
    {const g=layer('hub');chain(osc('sine',60),gain(0.32),g);chain(osc('sine',120.4),gain(0.12),g);chain(osc('sine',181),gain(0.04),g);
      const a=gain(0.45);chain(noise(),filt('lowpass',320),a,g);lfo(0.11,0.1,a.gain);}
    // elevator cabin (pitch follows the speed)
    {const g=layer('ride');P.rideO=osc('sawtooth',55);chain(P.rideO,filt('lowpass',420),gain(0.22),g);P.rideW=gain(0);chain(noise(),filt('bandpass',900,0.5),P.rideW,g);}
    // docking thrusters
    {const g=layer('dock');chain(noise(),filt('lowpass',110),gain(1.1),g);chain(osc('sawtooth',37),filt('lowpass',180),gain(0.25),g);}
    // night crickets
    {const g=layer('night');const o=osc('sine',4650),am=gain(0.5),gate=gain(0.5);
      const s1=osc('square',31),s1g=gain(0.5);chain(s1,s1g,am.gain);const s2=osc('square',0.8),s2g=gain(0.5);chain(s2,s2g,gate.gain);
      chain(o,am,gate,gain(0.05),g);const o2=osc('sine',5120),am2=gain(0.5);const s3=osc('square',27),s3g=gain(0.5);chain(s3,s3g,am2.gain);
      const gate2=gain(0.5);const s4=osc('square',0.55),s4g=gain(0.5);chain(s4,s4g,gate2.gain);chain(o2,am2,gate2,gain(0.035),g);}
    // fighter engines (flight mode): a filtered roar and a turbine whine, both following the thrust
    {const g=layer('engine');P.engF=filt('lowpass',260,0.9);P.engG=gain(0.4);chain(noise(),P.engF,P.engG,g);
      P.engO=osc('sawtooth',58);chain(P.engO,filt('lowpass',380),gain(0.12),g);P.engW=osc('sine',720);P.engWG=gain(0.004);chain(P.engW,P.engWG,g);}
    layer('birds');layer('steps');layer('fx');L.fx.gain.value=1;
  }
  const now=()=>ctx.currentTime;
  function chirp(){
    const t0=now(),o=ctx.createOscillator(),g=ctx.createGain(),p=ctx.createStereoPanner();
    p.pan.value=Math.random()*1.6-0.8;o.type='sine';g.gain.value=0;
    const f0=2300+Math.random()*2800,n=2+Math.floor(Math.random()*4),dt=0.09+Math.random()*0.08,v=0.05+Math.random()*0.06;
    for(let k=0;k<n;k++){const t=t0+k*dt;o.frequency.setValueAtTime(f0*(0.9+Math.random()*0.2),t);o.frequency.exponentialRampToValueAtTime(f0*(1.25+Math.random()*0.5),t+dt*0.6);
      g.gain.setValueAtTime(0.0001,t);g.gain.linearRampToValueAtTime(v,t+0.012);g.gain.exponentialRampToValueAtTime(0.0001,t+dt*0.85);}
    o.connect(g);g.connect(p);p.connect(L.birds);o.start(t0);o.stop(t0+n*dt+0.1);
  }
  function burst(f,q,v,dur,dest,type='bandpass'){
    const t=now(),s=ctx.createBufferSource(),b=ctx.createBiquadFilter(),g=ctx.createGain();
    s.buffer=P.nb;b.type=type;b.frequency.value=f;b.Q.value=q;g.gain.setValueAtTime(0.0001,t);g.gain.linearRampToValueAtTime(v,t+0.006);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(b);b.connect(g);g.connect(dest);s.start(t,Math.random()*1.5,dur+0.05);
  }
  function tone(f0,f1,v,dur,type='sine'){
    const t=now(),o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+dur);
    g.gain.setValueAtTime(0.0001,t);g.gain.linearRampToValueAtTime(v,t+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);o.connect(g);g.connect(L.fx);o.start(t);o.stop(t+dur+0.05);
  }
  // p: {scene, water, train, rideSpeed, steps, lands, night, walking}
  function update(p){
    if(!built||!ctx||ctx.state!=='running')return;
    const t=now(),mix=MIX[p.scene]||{},tg={...mix};
    if(p.scene==='ring'){tg.water=0.5*p.water;tg.train=0.55*p.train;tg.birds=p.night?0:0.9;tg.night=p.night?0.8*p.nightK:0;tg.ring=0.3*(1-0.4*(p.nightK||0));}
    if(p.scene==='fly'){const e=Math.max(0,Math.min(1,p.engine||0));tg.engine=0.3+0.55*e;
      P.engF.frequency.setTargetAtTime(220+1500*e,t,0.15);P.engG.gain.setTargetAtTime(0.3+0.8*e,t,0.15);
      P.engO.frequency.setTargetAtTime(52+60*e,t,0.2);P.engW.frequency.setTargetAtTime(640+900*e+300*(p.boost||0),t,0.2);P.engWG.gain.setTargetAtTime(0.004+0.022*e,t,0.2);}
    if(p.scene==='ride'){P.rideO.frequency.setTargetAtTime(45+p.rideSpeed*1.6,t,0.3);P.rideW.gain.setTargetAtTime(Math.min(0.5,p.rideSpeed/60),t,0.3);}
    for(const n in L){if(n==='fx')continue;L[n].gain.setTargetAtTime(tg[n]||0,t,0.7);}
    if(p.scene==='ring'&&!p.night&&t>nextBird){chirp();nextBird=t+0.6+Math.random()*3.5;}
    if(p.scene==='hub'&&t>nextBeep){tone(1320+Math.random()*600,1500+Math.random()*600,0.025,0.12);nextBeep=t+3+Math.random()*7;}
    if(p.steps!==lastSteps){if(p.scene==='ring')burst(320+Math.random()*260,1.3,0.32,0.12,L.steps);lastSteps=p.steps;}
    if(p.lands!==lastLands){if(p.scene==='ring'){burst(160,0.8,0.6,0.25,L.steps,'lowpass');}lastLands=p.lands;}
  }
  function door(){if(!built)return;burst(3200,0.5,0.22,1.8,L.fx,'highpass');tone(110,55,0.25,0.9,'triangle');}
  function clunk(){if(!built)return;tone(90,40,0.5,0.7);burst(400,1,0.3,0.3,L.fx);}
  function thud(k=1){if(!built)return;tone(85,32,0.55*k,0.7);burst(260,0.8,0.5*k,0.45,L.fx,'lowpass');burst(2400,0.6,0.12*k,0.25,L.fx);}
  function beep(crit){if(!built)return;tone(crit?1180:880,crit?1180:880,0.05,0.14);}
  function chime(){if(!built)return;tone(880,880,0.06,0.5);setTimeout(()=>built&&tone(1318,1318,0.05,0.7),160);}
  function setEnabled(v){enabled=v;if(v)start();if(master)master.gain.setTargetAtTime(v?0.9:0,ctx.currentTime,0.15);}
  return {start,update,door,clunk,chime,thud,beep,setEnabled,get enabled(){return enabled}};
}
