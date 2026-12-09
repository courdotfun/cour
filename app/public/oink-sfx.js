// GENERATED — COUR procedural SFX engine (Web Audio). Ported verbatim from design/cour-v8.html.
// Defaults OFF; user enables via #sndBtn. window.eonSfx(name) plays a sound; taps auto-play via delegation.
(function(){
  var ctx=null, bus=null, verb=null, on=false, greeted=false, inGesture=false, pending=null;
  try{ localStorage.removeItem('eon-sound'); }catch(e){}
  function ensure(){
    if(!on) return null;
    try{
      if(!ctx){ if(!inGesture) return null; var AC=window.AudioContext||window.webkitAudioContext; if(!AC) return null; ctx=new AC();
        ctx.onstatechange=function(){ if(ctx.state==='running') flush(); };
        var comp=ctx.createDynamicsCompressor(); comp.threshold.value=-20; comp.knee.value=6; comp.ratio.value=12; comp.attack.value=0.002; comp.release.value=0.12; var makeup=ctx.createGain(); makeup.gain.value=3.2; var clip=ctx.createWaveShaper(), cc=new Float32Array(2048); for(var ci=0;ci<2048;ci++){ var cx=ci/1023.5-1; cc[ci]=Math.tanh(cx*1.4)/Math.tanh(1.4); } clip.curve=cc; comp.connect(makeup); makeup.connect(clip); clip.connect(ctx.destination); // loud master: compress, make up gain, soft-clip so it never crackles
        bus=ctx.createGain(); bus.gain.value=1.0; bus.connect(comp);
        var len=Math.floor(ctx.sampleRate*1.4), ir=ctx.createBuffer(2,len,ctx.sampleRate);
        for(var ch=0;ch<2;ch++){ var d=ir.getChannelData(ch); for(var i=0;i<len;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/len,3.2); }
        verb=ctx.createConvolver(); verb.buffer=ir; var wet=ctx.createGain(); wet.gain.value=0.22; verb.connect(wet); wet.connect(bus); }
      if(ctx.state!=='running'&&inGesture&&ctx.resume) ctx.resume().then(flush).catch(function(){});
      return ctx;
    }catch(e){ return null; }
  }
  function out(){ var g=ctx.createGain(); g.connect(bus); g.connect(verb); return g; }
  function tone(f,t,dur,o){
    o=o||{}; var g=ctx.createGain(), osc=ctx.createOscillator(), dst=out(), node=osc;
    osc.type=o.type||'sine'; osc.frequency.setValueAtTime(f,t); if(o.to) osc.frequency.exponentialRampToValueAtTime(o.to,t+dur); if(o.detune) osc.detune.value=o.detune;
    var v=o.vol||0.3, a=o.att||0.005;
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(v,t+a); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    if(o.lp){ var lp=ctx.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=o.lp; lp.Q.value=0.7; osc.connect(lp); node=lp; }
    node.connect(g); g.connect(dst); osc.start(t); osc.stop(t+dur+0.05);
  }
  function bell(f,t,dur,v){ v=v||0.28; dur=dur||1.2;
    [[1,1,1],[2,0.32,0.6],[3,0.12,0.4],[4.2,0.06,0.25]].forEach(function(p){ tone(f*p[0],t,dur*p[2],{vol:v*p[1],att:0.004}); });
    tone(f,t,dur*0.5,{type:'triangle',vol:v*0.25,att:0.003}); }
  function pad(fs,t,dur,v){ fs.forEach(function(f,i){ tone(f,t,dur,{type:'triangle',vol:(v||0.12),att:0.25,detune:(i%2?6:-6),lp:2200}); tone(f*2,t,dur*0.8,{vol:(v||0.12)*0.3,att:0.3}); }); }
  function noise(t,dur,from,to,v){
    var n=Math.floor(ctx.sampleRate*dur), b=ctx.createBuffer(1,n,ctx.sampleRate), d=b.getChannelData(0); for(var i=0;i<n;i++) d[i]=Math.random()*2-1;
    var s=ctx.createBufferSource(); s.buffer=b; var bp=ctx.createBiquadFilter(); bp.type='bandpass'; bp.Q.value=1.4;
    bp.frequency.setValueAtTime(from,t); bp.frequency.exponentialRampToValueAtTime(to,t+dur);
    var g=ctx.createGain(); g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(v||0.25,t+dur*0.35); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(bp); bp.connect(g); g.connect(out()); s.start(t); s.stop(t+dur); }
  function drop(t,f1,f2,dur,v){ var o=ctx.createOscillator(), g=ctx.createGain(); o.type='sine';
    o.frequency.setValueAtTime(f1,t); o.frequency.exponentialRampToValueAtTime(f2,t+dur);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(v,t+0.006); g.gain.exponentialRampToValueAtTime(0.0001,t+dur+0.03);
    o.connect(g); g.connect(bus); var w=ctx.createGain(); w.gain.value=0.5; g.connect(w); w.connect(verb); o.start(t); o.stop(t+dur+0.06); }
  // ---- pig voice: a voiced "o-i-nk" (clean saw source + moving vowel formants), no static ----
  function pigSend(g,wet){ var lv=ctx.createGain(); lv.gain.value=1.4; g.connect(lv); lv.connect(bus); var w=ctx.createGain(); w.gain.value=wet||0.14; lv.connect(w); w.connect(verb); } // 1.9 = Oink louder than UI sounds
  function pigVoice(t,dur,fp,F0,F1,o){
    o=o||{}; var v=o.vol||0.5, mix=ctx.createGain(), env=ctx.createGain(), lp=ctx.createBiquadFilter();
    lp.type='lowpass'; lp.frequency.value=o.lp||3600; lp.Q.value=0.5;
    var srcs=[], a=ctx.createOscillator(), b=ctx.createOscillator(), sub=ctx.createOscillator(), sg=ctx.createGain();
    a.type='sawtooth'; b.type='sawtooth'; b.detune.value=9; sub.type='triangle'; sg.gain.value=o.sub==null?0.35:o.sub;
    [a,b].forEach(function(x){ x.frequency.setValueAtTime(fp[0],t); x.frequency.exponentialRampToValueAtTime(fp[1],t+dur*0.35); x.frequency.exponentialRampToValueAtTime(fp[2],t+dur); });
    sub.frequency.setValueAtTime(fp[0]/2,t); sub.frequency.exponentialRampToValueAtTime(fp[1]/2,t+dur*0.35); sub.frequency.exponentialRampToValueAtTime(fp[2]/2,t+dur);
    if(o.rattle){ var lfo=ctx.createOscillator(), lg=ctx.createGain(), am=ctx.createGain(); lfo.type='sine'; lfo.frequency.value=o.rattle; lg.gain.value=0.5; am.gain.value=0.5; lfo.connect(lg); lg.connect(am.gain); mix.connect(am); am.connect(lp); lfo.start(t); lfo.stop(t+dur+0.05); }
    else mix.connect(lp);
    var src=ctx.createGain(); a.connect(src); b.connect(src); sub.connect(sg); sg.connect(mix);
    // three vowel formants in parallel, gliding from F0 set to F1 set
    [[0,4,1],[1,7,0.55],[2,9,0.18]].forEach(function(k){ var bp=ctx.createBiquadFilter(), gg=ctx.createGain(); bp.type='bandpass'; bp.Q.value=k[1];
      bp.frequency.setValueAtTime(F0[k[0]],t); bp.frequency.exponentialRampToValueAtTime(F1[k[0]],t+dur*(o.morph||0.6)); gg.gain.value=k[2]*1.7; src.connect(bp); bp.connect(gg); gg.connect(mix); });
    var hold=o.hold||0.7;
    env.gain.setValueAtTime(0.0001,t); env.gain.exponentialRampToValueAtTime(v,t+(o.att||0.02)); env.gain.setValueAtTime(v,t+dur*hold); env.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    if(o.drive){ var ws=ctx.createWaveShaper(), cv=new Float32Array(1024); for(var ci=0;ci<1024;ci++){ var xx=ci/511.5-1; cv[ci]=Math.tanh(xx*o.drive)/Math.tanh(o.drive); } ws.curve=cv; lp.connect(ws); ws.connect(env); }
    else lp.connect(env);
    pigSend(env,o.wet);
    [a,b,sub].forEach(function(x){ x.start(t); x.stop(t+dur+0.05); });
  }
  var O=[480,850,2500], I=[300,2000,2800], NK=[250,1100,2400], U=[320,700,2400];
  function oinkOne(t,f,dur,vol){ pigVoice(t,dur,[f,f*1.35,f*0.8],O,I,{vol:vol,hold:0.62,morph:0.55}); pigVoice(t+dur*0.62,dur*0.3,[f*1.1,f*1.05,f*0.85],I,NK,{vol:vol*0.6,att:0.005,morph:0.5}); }
  function whistle(t,dur,f1,f2,v){
    var o=ctx.createOscillator(), g=ctx.createGain(), lfo=ctx.createOscillator(), lg=ctx.createGain();
    o.type='sine'; o.frequency.setValueAtTime(f1,t); o.frequency.exponentialRampToValueAtTime(f2,t+dur*0.75); o.frequency.exponentialRampToValueAtTime(f2*0.92,t+dur);
    lfo.frequency.value=6; lg.gain.value=f2*0.012; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(v,t+dur*0.3); g.gain.setValueAtTime(v,t+dur*0.7); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.connect(g); pigSend(g,0.3); o.start(t); lfo.start(t); o.stop(t+dur+0.05); lfo.stop(t+dur+0.05);
  }
  // cute pig: same rattly throat as the snore, but higher, lighter (little sub) and brighter
  var SN=[340,950,2500], UC=[380,850,2500];
  function grunt(t,dur,fp,rat,vol,lp){ pigVoice(t,dur,fp,UC,SN,{vol:vol||0.42,rattle:rat||38,sub:0.25,att:Math.min(0.03,dur*0.2),hold:0.6,lp:lp||3000}); }
  var AH=[750,1250,2600];
  function uwiVoice(t,dur,f0,f1,vol){ pigVoice(t,dur,[f0,f1,f1*0.93],U,I,{vol:vol||0.36,rattle:42,sub:0.15,att:0.03,hold:0.78,morph:0.45,lp:4200}); }
  var BAB=[[U,O],[O,I],[I,U],[AH,O],[U,I],[O,AH],[I,O],[AH,I]];
  function babble(t,n,base){ var dt=0;
    for(var i=0;i<n;i++){ var d=0.075+((i*37)%5)*0.012, f=base*(1+(((i*53)%7)-3)*0.07), v=BAB[(i*3)%BAB.length];
      pigVoice(t+dt,d,[f,f*(i%2?1.18:0.9),f*(i%3?1.05:0.85)],v[0],v[1],{vol:0.32,rattle:44,sub:0.15,att:0.012,hold:0.55,morph:0.7,lp:4000}); dt+=d+0.035+((i*29)%3)*0.02; } }
  var PIG={
    marketUp: function(t){ uwiVoice(t,0.12,380,620,0.42); uwiVoice(t+0.15,0.12,420,700,0.44);
      pigVoice(t+0.32,1.25,[520,1150,980],U,AH,{vol:0.5,rattle:52,sub:0.05,att:0.04,hold:0.82,morph:0.25,lp:5200,drive:2.6});
      pigVoice(t+0.32,1.25,[1040,2300,1960],AH,I,{vol:0.08,rattle:52,sub:0,att:0.05,hold:0.82,morph:0.3,lp:6000}); },
    marketDown: function(t){ pigVoice(t,1.15,[980,760,300],AH,U,{vol:0.5,rattle:40,sub:0.1,att:0.03,hold:0.6,morph:0.7,lp:4800,drive:2.4});
      [0,1,2].forEach(function(i){ pigVoice(t+1.22+i*0.16,0.12,[420-i*40,380-i*40,260-i*30],U,U,{vol:0.36,rattle:38,sub:0.15,att:0.01,hold:0.5,lp:3000,drive:1.6}); }); },
    uwi:      function(t){ uwiVoice(t,0.55,300,720,0.36); },
    uwiShort: function(t){ uwiVoice(t,0.26,340,660,0.6); },
    babble:   function(t){ babble(t,7,270); },
    oink:   function(t){ grunt(t,0.22,[190,260,170],38,0.42); grunt(t+0.28,0.2,[210,285,185],40,0.4); },
    oinkHi: function(t){ grunt(t,0.15,[250,330,230],44,0.38,3400); },
    snort:  function(t){ grunt(t,0.08,[160,190,150],46,0.4,2600); grunt(t+0.11,0.09,[150,180,140],44,0.38,2600); },
    snore:  function(t){ pigVoice(t,1.0,[75,90,70],U,[300,800,2300],{vol:0.42,rattle:28,sub:0.7,att:0.35,hold:0.6,lp:1600}); whistle(t+1.15,0.9,750,1700,0.06); },
    oinkDeep:  function(t){ grunt(t,0.28,[140,190,125],32,0.45,2400); grunt(t+0.34,0.26,[150,200,130],32,0.43,2400); },
    oinkSqueal:function(t){ pigVoice(t,0.45,[420,780,560],I,[380,2300,3000],{vol:0.3,sub:0.1,hold:0.75,rattle:46,lp:3600}); },
    oinkLaugh: function(t){ [0,1,2,3,4].forEach(function(i){ grunt(t+i*0.12,0.1,[230+i*10,300+i*10,210],44,0.36,3200); }); },
    grunts:    function(t){ [0,0.2,0.44].forEach(function(dt,i){ grunt(t+dt,0.13,[170+i*12,215+i*12,155],40,0.4,2800); }); }
  };









  var N=function(m){ return 440*Math.pow(2,(m-69)/12); };
  var SFX={
    pump:PIG.marketUp, dump:PIG.marketDown, oink:PIG.oink, oinkHi:PIG.oinkHi, snort:PIG.snort, snore:PIG.snore, uwi:PIG.uwi, uwiShort:PIG.uwiShort, babble:PIG.babble,
    open:  function(t){ pad([N(60),N(64),N(67),N(71)],t,2.6,0.1); [72,79,76,84].forEach(function(m,i){ bell(N(m),t+0.35+i*0.22,1.6,0.16); }); },
    click: function(t){ drop(t,320,1100,0.07,0.32); drop(t+0.05,900,1700,0.035,0.08); },
    xOpen: function(t){ drop(t,240,1250,0.12,0.32); drop(t+0.09,1100,2000,0.05,0.09); drop(t+0.13,1500,2500,0.04,0.05); },
    xClose:function(t){ drop(t,1150,300,0.11,0.3); drop(t+0.08,500,260,0.05,0.07); },
    xTab:  function(t){ drop(t,700,1900,0.045,0.24); },
    xToggle:function(t){ drop(t,420,1150,0.05,0.26); drop(t+0.075,620,1550,0.05,0.22); },
    ok:    function(t){ bell(N(84),t,0.9,0.22); bell(N(91),t+0.11,1.3,0.22); },
    fail:  function(t){ tone(N(57),t,0.22,{type:'square',vol:0.12,lp:1100}); tone(N(52),t+0.16,0.42,{type:'square',vol:0.12,lp:900}); tone(N(40),t+0.16,0.42,{vol:0.18}); },
    filled:function(t){ [88,91,96].forEach(function(m,i){ bell(N(m),t+i*0.1,1.1,0.17); }); },
    tp:    function(t){ tone(N(83),t,0.09,{type:'square',vol:0.08,lp:5000}); tone(N(88),t+0.07,0.5,{type:'square',vol:0.08,lp:5000}); bell(N(100),t+0.07,0.7,0.08); },
    loss:  function(t){ bell(N(64),t,0.7,0.2); tone(N(64),t,0.35,{type:'triangle',vol:0.08,to:N(62)}); },
    claim: function(t){ [83,88,86,91,95].forEach(function(m,i){ tone(N(m),t+i*0.075,0.06,{type:'square',vol:0.06,lp:5200}); bell(N(m+12),t+i*0.075+0.03,0.35,0.06); }); },
    liq:   function(t){ for(var i=0;i<3;i++){ tone(N(69),t+i*0.32,0.15,{type:'sawtooth',vol:0.1,lp:1400}); tone(N(62),t+i*0.32+0.15,0.17,{type:'sawtooth',vol:0.1,lp:1200}); } tone(N(38),t,1.0,{vol:0.22,att:0.02}); },
    inR:   function(t){ [72,76,79,84].forEach(function(m,i){ tone(N(m),t+i*0.06,0.6,{type:'triangle',vol:0.1,att:0.01}); }); bell(N(91),t+0.26,1.0,0.12); },
    outR:  function(t){ [84,79,76,72].forEach(function(m,i){ tone(N(m),t+i*0.06,0.5,{type:'triangle',vol:0.09,att:0.01}); }); },
    drag:  function(t){ tone(2300,t,0.02,{type:'triangle',vol:0.07,att:0.001}); },
    launch:function(t){ noise(t,1.0,250,6000,0.2); tone(N(48),t,1.0,{type:'triangle',vol:0.12,to:N(84),att:0.05}); [72,76,79,84].forEach(function(m){ bell(N(m),t+0.95,1.4,0.11); }); pad([N(60),N(64),N(67)],t+0.95,1.4,0.08); },
    grad:  function(t){ [60,64,67,72,76,79,84].forEach(function(m,i){ tone(N(m),t+i*0.055,0.14,{type:'square',vol:0.06,lp:3000}); }); pad([N(60),N(67),N(72),N(76)],t+0.4,1.6,0.1); bell(N(91),t+0.42,1.6,0.16); },
    ath:   function(t){ for(var i=0;i<10;i++) bell(N(84+[0,4,7,12,7,12,16,19,16,24][i]),t+i*0.05,0.5,0.07); noise(t+0.45,0.6,5000,9000,0.05); },
    connect:function(t){ bell(N(79),t,0.8,0.18); bell(N(86),t+0.12,1.2,0.2); pad([N(67),N(74),N(79)],t+0.1,1.0,0.06); },
    theme: function(t){ noise(t,0.32,700,3600,0.12); bell(N(88),t+0.22,0.8,0.1); },
    copy:  function(t){ tone(1250,t,0.05,{vol:0.18,to:1700,att:0.002}); }
  };
  var lastAt={}, GAP={oink:0.6,oinkHi:0.8,snort:0.3,snore:1.8,uwi:0.6,uwiShort:0.8,babble:0.9,click:0.04,xOpen:0.04,xClose:0.04,xTab:0.04,xToggle:0.04,drag:0.05,inR:1.5,outR:1.5,grad:45,filled:0.4,ath:2};
  var PIG_SFX={pump:1,dump:1,oink:1,oinkHi:1,snort:1,snore:1,uwi:1,uwiShort:1,babble:1};
  function oinkHere(){ var hv=document.getElementById('home'), cs=document.getElementById('csPanel');
    return (hv&&hv.classList.contains('active'))||(cs&&cs.classList.contains('open')); }
  window.eonSfx=function(name){
    if(!on||!SFX[name]) return; if(PIG_SFX[name]&&!oinkHere()) return; var c=ensure(); if(!c) return;
    if(!greeted&&running()){ greeted=true; if(name!=='open'){ var nn=name; SFX.open(c.currentTime+0.01); lastAt.open=c.currentTime; setTimeout(function(){ eonSfx(nn); },350); return; } }
    if(c.state!=='running'){ pending=name; return; }
    var now=c.currentTime;
    if(now-(lastAt[name]||-99)<(GAP[name]||0.15)) return; lastAt[name]=now;
    if(!/^(click|drag|x[A-Z])/.test(name)) lastAt.click=lastAt.xOpen=lastAt.xClose=lastAt.xTab=lastAt.xToggle=now; // a result sound replaces the tap that caused it
    try{ SFX[name](now+0.01); }catch(e){}
  };
  (function(){ var _sfx=window.eonSfx; window.eonSfx=function(n){ if(n==='fail'&&window.okSorry) try{ okSorry(); }catch(e){} return _sfx.apply(this,arguments); }; })();
  // wallet activity -> sound
  window.eonSfxLog=function(e){
    var t=(e&&e.title)||'';
    if(/^Liquidated/.test(t)) eonSfx('liq');
    else if(/filled/.test(t)) eonSfx('filled');
    else if(/^Closed/.test(t)) {}
    else if(/^(Swapped|Sent|Redeemed|Opened|Placed)/.test(t)) eonSfx('ok');
  };
  // other tokens graduating (news toasts) get the graduation jingle, at most once in a while
  if(typeof window.pushToast==='function'){ var pt=window.pushToast; window.pushToast=function(e){ if(e&&e.cat==='grad') eonSfx('grad'); return pt.apply(this,arguments); }; }
  // taps: first one says hello, disabled action buttons say no, everything else clicks
  var TAP='button,a[href],[onclick],[role="button"],select,label[for],.card,.pl-card,.news-card,.cw-opt,.ap-btn,.ap-opt,.wl-tab,.wl-row,.rg-h';
  var ACT='.pm-go,.ef-save,.ord-submit,.ex-go,.launch,.oc-go,.wm-go,#wmGo';
  // which elixir: close / tab / toggle / open / plain
  var K_CLOSE='.panel-close,.modal-x,.pm-x,.cs-close,.back-btn,.ef-cancel,.oc-cancel,[aria-label="Close"],[aria-label="Back"]';
  var K_TAB='.pm-tab,.wl-tab,.tk-tab,.tk-tf,.rg-tf button,#lvSpeed button,.pp-chips button,.ord-type button,.ord-pct button,.ur-days button,.ex-lev button,.promo-dot,#promoDots>*,.sc-btn,.cs-opt';
  var K_TOG='#rgChips button,.ord-side button,.ex-side button,input[type=checkbox],[role="switch"],#tkTypeCandle,#tkTypeLine';
  var K_OPEN='.card,.pl-card,.news-card,.nav-item,.add-menu button,.add-menu a,.btn-connect,.promo-btn,.stk-buy,.wl-act,.wl-mini,.ef-change,.ap-btn,.cw-opt';
  function kindOf(el){
    if(el.matches(K_CLOSE)) return 'xClose';
    var oc=el.getAttribute('onclick')||'';
    if(/close|showView\('home'\)/i.test(oc)&&!el.classList.contains('nav-item')) return 'xClose';
    if(el.matches(K_TAB)) return 'xTab';
    if(el.matches(K_TOG)) return 'xToggle';
    if(el.matches(K_OPEN)||/open|showView/i.test(oc)) return 'xOpen';
    return 'click';
  }
  // iPhone/iPad (and the Claude app) only allow sound from inside a real tap. Every finished tap
  // opens the audio, the first one plays the welcome, and anything asked for meanwhile plays right after.
  function running(){ return ctx&&ctx.state==='running'; }
  function flush(){ if(!running()) return; if(!greeted){ greeted=true; pending=null; eonSfx('open'); return; } if(pending){ var n=pending; pending=null; eonSfx(n); } }
  var silent=null;
  function unlock(){
    if(!on) return; inGesture=true;
    try{
      try{ if(navigator.audioSession) navigator.audioSession.type='playback'; }catch(e){}
      if(!silent){ silent=new Audio('data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQIAAAAAAA=='); silent.setAttribute('playsinline',''); silent.volume=0.01; }
      if(!running()){ var pr=silent.play(); if(pr&&pr.catch) pr.catch(function(){}); }
      var c=ensure(); if(!c) return;
      try{ var src=c.createBufferSource(); src.buffer=c.createBuffer(1,1,22050); src.connect(c.destination); src.start(0); }catch(e){}
      if(running()) flush(); else if(c.resume) c.resume().then(flush).catch(function(){});
    } finally { inGesture=false; }
  }
  ['pointerup','touchend','mouseup','click','keydown'].forEach(function(ev){ document.addEventListener(ev,unlock,{capture:true,passive:true}); });
  function want(n){ if(running()&&greeted) eonSfx(n); else pending=n; }
  document.addEventListener('pointerdown',function(e){
    if(e.button>0||!on) return;
    var hit=document.elementFromPoint(e.clientX,e.clientY)||e.target; // disabled buttons hand their taps to the parent
    var el=hit.closest&&hit.closest(TAP); if(!el||el.id==='sndBtn') return;
    if(el.disabled){ if(el.matches(ACT)) want('fail'); return; }
    want(kindOf(el));
  },true);
  var sb=document.getElementById('sndBtn');
  function paint(){ if(!sb) return; sb.classList.toggle('off',!on); sb.setAttribute('aria-label',on?'Sound on':'Sound off'); sb.title=on?'Sound on':'Sound off'; }
  if(sb) sb.addEventListener('click',function(){
    on=!on; pending=null; paint();
    if(on){ greeted=false; unlock(); }
    else if(ctx&&ctx.suspend){ try{ ctx.suspend(); }catch(e){} }
  });
  paint();
})();
