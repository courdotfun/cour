// GENERATED from design/cour-v8.html — Oink "Mario run" end-of-page strip (home, laptop/PC).
// Verbatim v8 code; only wrapped so it can (re)initialise when Next renders #home client-side
// (window.__courEndRun()), and guarded against double init. Decorative only — no data.
(function(){
  if (window.__courEndRun) return;
  var st=document.createElement('style'); st.textContent="  .es-strip{display:none;position:relative;height:230px;margin:34px auto 0;text-align:center}\r\n  @media(min-width:821px){.es-strip{display:block}}\r\n  .es-strip .es-cap{position:absolute;left:0;right:0;bottom:4px;font-size:12.5px;color:var(--muted-2,#8d86ad)}\r\n  @media(min-width:821px){.mascot{scale:var(--cs-s,.82)}}\r\n  body.mr-going .mascot{opacity:0!important;pointer-events:none!important;transition:opacity .35s}\r\n  .mr-runner{position:absolute;left:0;top:0;width:88px;height:88px;z-index:45;pointer-events:none;will-change:transform}\r\n  .mr-runner .mr-body{width:100%;height:100%;transform-origin:50% 100%}\r\n  .mr-runner svg{width:100%;height:100%;display:block;overflow:visible;filter:drop-shadow(0 6px 8px rgba(0,0,0,.25))}\r\n  .mr-runner .es-ec{display:none}\r\n  .mr-acc .mr-sh{transform-box:fill-box;transform-origin:50% 100%;animation:mrStep .26s ease-in-out infinite alternate}.mr-acc .mr-sh1{animation-delay:.26s}\r\n  .mr-acc .mr-tails{transform-box:fill-box;transform-origin:100% 50%;animation:mrFlap .22s ease-in-out infinite alternate}\r\n  @keyframes mrStep{from{transform:translateY(0)}to{transform:translateY(-4px)}}@keyframes mrFlap{from{transform:rotate(-8deg)}to{transform:rotate(10deg)}}\r\n  @media(prefers-reduced-motion:reduce){.mr-acc .mr-sh,.mr-acc .mr-tails{animation:none!important}}\r\n  .mr-runner.rest .ok-eyes{display:none}.mr-runner.rest .es-ec{display:inline}\r\n  .mr-runner.rest .mr-body{animation:mrBreathe 3.4s ease-in-out infinite}\r\n  @keyframes mrBreathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.035,.965)}}\r\n  .mr-z{position:absolute;left:66%;top:-6px;font-weight:800;color:var(--muted);opacity:0;display:none}\r\n  .mr-runner.rest .mr-z{display:block;animation:mrZ 3s ease-in infinite}\r\n  .mr-z.z2{animation-delay:1s!important;font-size:.8em}.mr-z.z3{animation-delay:2s!important;font-size:.65em}\r\n  @keyframes mrZ{0%{opacity:0;transform:translate(0,0) scale(.6)}20%{opacity:.9}100%{opacity:0;transform:translate(24px,-44px) scale(1.2) rotate(10deg)}}\r\n  .mr-prop{position:absolute;pointer-events:none;transition:transform .4s cubic-bezier(.3,1.3,.5,1),opacity .35s;box-sizing:border-box}\r\n  .mr-prop.hide{opacity:0;transform:scale(.6)}\r\n  .mr-wall,.mr-plat{z-index:44;border:3px solid var(--ink,#1e1f24);border-radius:4px;background-color:#d98650;background-image:linear-gradient(var(--ink,#1e1f24) 2.5px,transparent 2.5px),linear-gradient(90deg,var(--ink,#1e1f24) 2.5px,transparent 2.5px);background-size:100% 28px,26px 100%;box-shadow:inset -4px -4px 0 rgba(0,0,0,.18),inset 4px 4px 0 rgba(255,255,255,.22)}\r\n  .mr-wall{width:54px;height:90px}\r\n  .mr-plat{height:26px;background-size:100% 24px,26px 100%}\r\n  .mr-pipe{z-index:44;width:96px;height:58px}\r\n  .mr-pipe i{position:absolute;display:block;box-sizing:border-box;border:3px solid var(--ink,#1e1f24);background:linear-gradient(90deg,#7a5cf0,#b3a0ff 38%,#6246d8)}\r\n  .mr-pipe .rim{left:-7px;right:-7px;top:0;height:22px;border-radius:7px}\r\n  .mr-pipe .bd{left:4px;right:4px;top:19px;bottom:0;border-top:0}\r\n  .mr-pipe.shake{animation:mrShake .3s linear}\r\n  @keyframes mrShake{0%,100%{translate:0}25%{translate:-3px 0}75%{translate:3px 0}}\r\n  .mr-dust{position:absolute;z-index:43;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#e9e4f2;opacity:.8;pointer-events:none;animation:mrDust .5s ease-out forwards}\r\n  @keyframes mrDust{to{transform:translate(var(--dx),-14px) scale(.2);opacity:0}}\r\n  @media(prefers-reduced-motion:reduce){.mr-runner.rest .mr-body,.mr-z{animation:none!important}}\r"; document.head.appendChild(st);
  // Oink's Mario run at the end of the page (laptop and PC): sits in the bottom-left corner, runs along the bottom, hops a wall,
// climbs brick platforms up the empty right column to a pipe right under Top Movers, goes in, and comes back to the bottom-left corner.
function __init(){
  var home=document.getElementById('home'); if(!home) return;
  var NS='http://www.w3.org/2000/svg', INK='#1e1f24';
  var calm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var strip=document.createElement('div'); strip.className='es-strip'; strip.setAttribute('aria-hidden','true'); strip.innerHTML='<div class="es-cap">That\'s everything. Scroll up to explore.</div>';
  var lk=home.querySelector('.legal-links'); if(lk) home.insertBefore(strip,lk); else home.appendChild(strip);
  function tierKey(){ try{ var t=window.okTotal&&okTotal(); if(t!=null&&window.okTierKey) return okTierKey(t); }catch(e){} return 'bokek'; }
  function pigSvg(k){
    var h=(window.okPigSvg&&okPigSvg('ikan'))||''; if(!h) return '';
    var d=document.createElement('div'); d.innerHTML=h; var sv=d.firstChild; if(!sv) return '';
    sv.setAttribute('aria-hidden','true'); sv.removeAttribute('role'); sv.removeAttribute('aria-label');
    var eyes=sv.querySelector('.ok-eyes');
    if(eyes){ var g=document.createElementNS(NS,'g'); g.setAttribute('class','es-ec'); g.setAttribute('fill','none'); g.setAttribute('stroke',INK); g.setAttribute('stroke-width','3.4'); g.setAttribute('stroke-linecap','round');
      ['M22 46q9 8 18 0','M80 46q9 8 18 0'].forEach(function(dd){ var pa=document.createElementNS(NS,'path'); pa.setAttribute('d',dd); g.appendChild(pa); });
      eyes.parentNode.insertBefore(g,eyes.nextSibling); }
    // runner kit: a racing singlet with a "C" badge, navy shorts with a white stripe, and sneakers (same for every tier)
    var html=sv.innerHTML, a0=html.indexOf('<g clip-path="url(#'), a1=html.lastIndexOf('<circle cx="60" cy="67" r="42" fill="none"');
    if(a0>0&&a1>a0){
      var kit='<g clip-path="'+html.substring(a0+14,html.indexOf('"',a0+14))+'">'
        +'<path d="M14 52 Q30 68 40 88 Q60 94 80 88 Q90 68 106 52 L106 116 L14 116 Z" fill="#ff5a3c"/>'
        +'<path d="M14 52 Q26 66 33 84 M106 52 Q94 66 87 84" fill="none" stroke="#fff" stroke-width="5"/>'
        +'<path class="ok-line" d="M14 52 Q30 68 40 88 Q60 94 80 88 Q90 68 106 52"/>'
        +'<path d="M8 91 Q60 99 112 91 L112 122 L8 122 Z" fill="#263a8c" stroke="'+INK+'" stroke-width="2.4"/>'
        +'<path d="M27 96 L24 112 M93 96 L96 112" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>'
        +'</g>';
      sv.innerHTML=html.substring(0,a0)+kit+html.substring(a1);
    }
    var acc='<g class="mr-acc"><g class="mr-tails"><path d="M30 34 q-10 -3 -17 3 M30 34 q-9 5 -15 13" fill="none" stroke="'+INK+'" stroke-width="7.4" stroke-linecap="round"/><path d="M30 34 q-10 -3 -17 3 M30 34 q-9 5 -15 13" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/></g><path d="M30 34 Q60 6 90 34" fill="none" stroke="'+INK+'" stroke-width="9.5" stroke-linecap="round"/><path d="M30 34 Q60 6 90 34" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/></g><g class="mr-acc">';
    [32,66].forEach(function(x,i){
      acc+='<g class="mr-sh mr-sh'+i+'"><rect x="'+x+'" y="104" width="23" height="11" rx="5.5" fill="#fff" stroke="'+INK+'" stroke-width="2.6"/><path d="M'+(x+13)+' 105.5 h4.5 a4 4 0 0 1 4 4 v1.5 h-8.5z" fill="#ff5a3c"/><path d="M'+(x+2)+' 112.4 h'+19+'" stroke="'+INK+'" stroke-width="2" stroke-linecap="round"/></g>';
    });
    acc+='</g>';
    sv.insertAdjacentHTML('beforeend',acc);
    return sv.outerHTML;
  }
  var rn=null, body=null, curTier='', running=false, inView=false, abort=false, lastAct=Date.now(), nextAt=0, userScrolled=false, SH=88;
  ['pointermove','pointerdown','keydown','wheel','touchstart'].forEach(function(ev){ window.addEventListener(ev,function(){ lastAct=Date.now(); },{passive:true}); });
  function wide(){ return window.innerWidth>820; }
  function geo(){
    var sy=window.scrollY||0, sr=strip.getBoundingClientRect();
    return {sy:sy, gy:sr.top+sy+sr.height-40, x0:Math.max(60,sr.left+60)};
  }
  function place(x,y,rot,sx,sy2){ rn.style.transform='translate('+(x-SH/2)+'px,'+(y-SH)+'px) rotate('+(rot||0)+'deg) scale('+(sx||1)+','+(sy2||1)+')'; }
  function build(){
    if(rn||!wide()) return; SH=Math.round(Math.max(72,Math.min(92,window.innerWidth/1366*88)));
    rn=document.createElement('div'); rn.className='mr-runner'; rn.style.display='none'; rn.style.width=rn.style.height=SH+'px';
    rn.innerHTML='<div class="mr-body"></div>'; body=rn.firstChild;
    document.body.appendChild(rn); dress(true); var g=geo(); place(g.x0,g.gy);
  }
  function dress(force){ if(!rn) return; var t=tierKey(); if(!force&&t===curTier) return; curTier=t; body.innerHTML=pigSvg(t); }
  function destroy(){ if(rn){ rn.remove(); rn=null; body=null; } curTier=''; }
  function ease(u){ return u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2; }
  function mk(cls,x,y,w,h){ var e=document.createElement('div'); e.className='mr-prop '+cls+' hide'; e.style.cssText='left:'+x+'px;top:'+y+'px'+(w?';width:'+w+'px':'')+(h?';height:'+h+'px':''); document.body.appendChild(e); return e; }
  function userStop(){ userScrolled=true; }
  function run(){
    if(running||!rn||!wide()||calm||document.hidden) return;
    var mv=document.querySelector('.movers'), np=document.querySelector('.news-panel'); if(!mv||!np) return;
    running=true; abort=false; userScrolled=false;
    var g=geo(), sy0=g.sy, gy=g.gy, x0=g.x0;
    var mr=mv.getBoundingClientRect(), pr=np.getBoundingClientRect();
    var colL=pr.left, colR=pr.right, colW=colR-colL;
    var pipeW=96, pipeH=58, wallW=54, wallH=90;
    var pipeX=colR-pipeW/2-8, pipeTop=mr.bottom+g.sy+26;
    var wallX=Math.max(x0+300,colL-120);
    var platW=Math.max(70,Math.min(104,Math.round(colW*.42)));
    var top1=gy-wallH, rise=top1-pipeTop; if(rise<90) rise=90;
    var n=Math.max(2,Math.round(rise/96)), step=rise/n;
    var props=[], segs=[], pos={x:x0,y:gy};
    var wall=mk('mr-wall',wallX-wallW/2,gy-wallH,wallW,wallH); props.push(wall);
    var plats=[];
    for(var i=1;i<n;i++){ var left=((n-1-i)%2===0); var cx=left?(colL+platW/2+4):(colR-platW/2-4); var py=top1-step*i; plats.push({x:cx,y:py}); props.push(mk('mr-plat',cx-platW/2,py,platW,26)); }
    var pipe=mk('mr-pipe',pipeX-pipeW/2,pipeTop,pipeW,pipeH); pipe.innerHTML='<i class="bd"></i><i class="rim"></i>'; props.push(pipe);
    props.push(mk('mr-plat',pipeX-pipeW/2-10,pipeTop+pipeH,pipeW+20,26));
    void document.body.offsetWidth; props.forEach(function(p){ p.classList.remove('hide'); });
    function go(x,y,d,arc,bob,sink){ segs.push({d:d,x0:pos.x,y0:pos.y,x1:x,y1:y,arc:arc||0,bob:bob||0,sink:sink||0}); pos={x:x,y:y}; }
    function wait(d){ go(pos.x,pos.y,d,0,0,0); }
    var V=.40;
    rn.style.display='block'; document.body.classList.add('mr-going'); body.style.animation='mrPop .6s cubic-bezier(.2,1.3,.4,1)'; setTimeout(function(){ if(body) body.style.animation=''; },650); wait(700);
    go(wallX-wallW/2-90,gy,(wallX-wallW/2-90-x0)/V,0,1);
    go(wallX,top1,560,44);
    wait(180);
    plats.forEach(function(p){ go(p.x,p.y,500,Math.min(70,step*.55+26)); wait(90); });
    go(pipeX,pipeTop,520,36);
    wait(320);
    go(pipeX,pipeTop+SH+4,820,0,0,1);
    window.addEventListener('wheel',userStop,{passive:true}); window.addEventListener('touchmove',userStop,{passive:true});
    var htmlEl=document.documentElement, oldSB=htmlEl.style.scrollBehavior; htmlEl.style.scrollBehavior='auto';
    var si=0, t0=performance.now(), st=t0, lastDust=0, finished=false, vh=window.innerHeight;
    function dust(x,y){ for(var k=0;k<3;k++){ var d=document.createElement('div'); d.className='mr-dust'; d.style.cssText='left:'+x+'px;top:'+y+'px;--dx:'+((k-1)*14)+'px'; document.body.appendChild(d); (function(e){ setTimeout(function(){e.remove();},520); })(d); } }
    function onKey(e){ if(e.key==='Escape') abort=true; else if(e.key.indexOf('Arrow')===0||e.key==='PageUp'||e.key==='PageDown'||e.key===' ') userScrolled=true; }
    document.addEventListener('keydown',onKey);
    function camera(y){ if(userScrolled) return; var cur=window.scrollY||0, want=Math.max(0,y-vh*.55); if(want<cur) window.scrollTo(0,cur+(want-cur)*.16); }
    function finish(){
      if(finished) return; finished=true;
      document.removeEventListener('keydown',onKey); window.removeEventListener('wheel',userStop); window.removeEventListener('touchmove',userStop);
      props.forEach(function(p){ p.classList.add('hide'); setTimeout(function(){ p.remove(); },500); });
      // back to the bottom-left corner: pop in, then rest
      var g2=geo(); rn.style.clipPath='none'; place(g2.x0,g2.gy); document.body.classList.remove('mr-going'); body.style.animation='mrPop .8s cubic-bezier(.2,1.3,.4,1)'; (function(r,b){ setTimeout(function(){ r.style.transition='opacity .5s'; r.style.opacity='0'; },1100); setTimeout(function(){ r.style.display='none'; r.style.opacity=''; r.style.transition=''; if(b) b.style.animation=''; },1650); })(rn,body);
      var max=document.documentElement.scrollHeight-vh;
      if(!userScrolled&&!abort){ var from=window.scrollY||0, ts=performance.now(); (function back(now){ var u=Math.min(1,(now-ts)/900); window.scrollTo(0,from+(max-from)*ease(u)); if(u<1&&!userScrolled) requestAnimationFrame(back); else htmlEl.style.scrollBehavior=oldSB; })(ts); } else htmlEl.style.scrollBehavior=oldSB;
      running=false; nextAt=Date.now()+14000;
    }
    function frame(now){
      if(abort||document.hidden||!rn){ finish(); return; }
      var s=segs[si];
      if(!s){ pipe.classList.add('shake'); setTimeout(function(){ pipe.classList.remove('shake'); },320); setTimeout(finish,480); return; }
      var u=Math.min(1,(now-st)/s.d), e=s.arc?ease(u):u, x=s.x0+(s.x1-s.x0)*e, y=s.y0+(s.y1-s.y0)*e;
      if(s.arc) y-=4*s.arc*u*(1-u);
      var rot=0, sx=1, sy2=1;
      if(s.bob){ var ph=(now-t0)*.022; y-=Math.abs(Math.sin(ph))*9; rot=Math.sin(ph)*5; if(now-lastDust>130&&u<1){ lastDust=now; dust(x-26,gy-2); } }
      if(s.arc){ rot=(u-.5)*14; var q=Math.sin(u*Math.PI); sy2=1+.07*q; sx=1-.05*q; }
      if(s.sink){ sx=1+.1*u; sy2=1-.1*u; }
      place(x,y,rot,sx,sy2);
      rn.style.clipPath=s.sink?'inset(0 0 '+Math.max(0,Math.min(SH,y-pipeTop))+'px 0)':'none';
      camera(y);
      if(u>=1){ si++; st=now; }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(function(n){ st=n; t0=n; frame(n); });
  }
  // keyframes for the pop at home
  // CS Oink matches the Mario Oink size on wide screens
  function syncCs(){ var h=Math.max(72,Math.min(92,window.innerWidth/1366*88)); var sc=Math.min(1,window.innerWidth/1920), ms=Math.max(sc*1.3,1.1); document.documentElement.style.setProperty('--cs-s',(h/(98*ms)).toFixed(3)); }
  syncCs(); window.addEventListener('resize',syncCs);
  var kf=document.createElement('style'); kf.textContent='@keyframes mrPop{0%{transform:translateY(30px) scale(0) rotate(-360deg);opacity:0}55%{transform:translateY(-12px) scale(1.15) rotate(8deg);opacity:1}80%{transform:translateY(2px) scale(.96)}100%{transform:none;opacity:1}}'; document.head.appendChild(kf);
  if('IntersectionObserver' in window){
    new IntersectionObserver(function(es){ es.forEach(function(e){
      inView=e.isIntersecting;
      if(inView){ build(); nextAt=Math.max(nextAt,Date.now()+2500); }
      else if(!running){ destroy(); }
    }); },{threshold:.35}).observe(strip);
  }
  setInterval(function(){ if(rn) dress(false); var now=Date.now(); if(inView&&!running&&rn&&now>nextAt&&now-lastAct>1500&&!document.hidden&&!document.querySelector('.lg-ov.show,.modal-back.show,.ord-modalback.show,.pm-back.show,.ok-ov.show,.cs-panel.open')) run(); },1000);
  window.addEventListener('resize',function(){ if(!running&&rn){ var g=geo(); place(g.x0,g.gy); } if(!wide()) destroy(); });
  document.addEventListener('keydown',function(e){
    if(e.key!=='M'||!e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||e.repeat) return;
    var t=e.target, tag=t&&t.tagName; if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable)||running||!wide()) return;
    e.preventDefault();
    var go=function(){ build(); if(rn) setTimeout(run,60); };
    var max=document.documentElement.scrollHeight-window.innerHeight;
    if((window.scrollY||0)<max-8){ document.documentElement.style.scrollBehavior='smooth'; window.scrollTo(0,max); setTimeout(function(){ document.documentElement.style.scrollBehavior=''; go(); },900); } else go();
  });
}
  window.__courEndRun=function(){ var h=document.getElementById('home'); if(!h||h.querySelector('.es-strip')) return; try{ __init(); }catch(e){} };
  if(document.readyState!=='loading') window.__courEndRun(); else document.addEventListener('DOMContentLoaded', window.__courEndRun);
})();
