// === LOVE SHIELD - Multiplayer Game Engine ===
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const socket = io();

// === CONFIG ===
const LOVE_MESSAGES = [
  "I'm always here for you 💕","I'll protect you no matter what ❤️","Get well soon, my love 💖",
  "You make my world beautiful 🌸","Together forever 💞","You're my everything 💝",
  "I love you more each day 💗","Stay strong, I'm with you 🤗","My heart beats for you 💓",
  "You're the best thing in my life ✨","Nothing can hurt you when I'm here 🛡️",
  "Your smile is my superpower 😊","I'll chase away every germ for you! 💪"
];
const SECRET_MESSAGES = [
  "Rashmi, you're the reason I smile every day 💖",
  "Secret: Rahul thinks about you 24/7! 🤫",
  "Hidden treasure: My love for you is infinite ♾️",
  "You found a secret! Rahul loves Rashmi forever 💍",
  "Easter egg: You're the cutest person in any universe 🌌"
];
const GIFT_MESSAGES = {
  flower:"A beautiful flower for my beautiful girl 🌸",chocolate:"Sweet chocolates for my sweetest love 🍫",
  hug:"The warmest hug to make you feel better 🤗",kiss:"A gentle kiss to heal your heart 😘",
  lovenote:"Every word I write is filled with love for you 💌"
};
const GIFT_COSTS = {flower:50,chocolate:100,hug:150,kiss:200,lovenote:250};
const GIFT_HEAL = {flower:8,chocolate:12,hug:18,kiss:22,lovenote:30};

// === RASHMI POWERS ===
const POWERS = {
  heal:   {cd:600,  dur:0,   label:'Heal restores 1 heart! 💫'},
  freeze: {cd:900,  dur:180, label:'All germs frozen! ❄️'},
  blast:  {cd:1200, dur:0,   label:'Love Blast! All germs damaged! 💖'},
  shield: {cd:720,  dur:300, label:'Shield protects Rashmi! 🛡️'}
};
let powerCooldowns = {heal:0, freeze:0, blast:0, shield:0};

// === GAME STATE ===
let W, H, role = null, roomCode = null;
let game = null;

function initState() {
  return {
    state:'TITLE', score:0, healMeter:0, wave:1, waveTimer:0, waveGermCount:0,
    germsToSpawn:5, germSpeed:1, spawnTimer:0, spawnInterval:90,
    dayTime:0, protectStreak:0,
    rahul:{x:0,y:0,vx:0,vy:0,attacking:false,atkTimer:0,atkCooldown:0,frame:0,dir:1,boosted:0},
    rashmi:{x:0,y:0,health:3,maxHealth:3,emotion:'happy',emotionTimer:0,frame:0,invuln:0,shieldTimer:0},
    germs:[], particles:[], floatingTexts:[], dialogueTimer:0,
    secrets:[], bgStars:[], bgClouds:[], bgHearts:[],
    keys:{}, touch:{active:false,sx:0,sy:0,mx:0,my:0,atk:false},
    isMobile: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent),
    time:0, lastMsg:0, germIdCounter:0, freezeTimer:0
  };
}

// === RESIZE ===
function resize() {
  W = canvas.width = window.innerWidth * devicePixelRatio;
  H = canvas.height = window.innerHeight * devicePixelRatio;
  canvas.style.width = window.innerWidth+'px';
  canvas.style.height = window.innerHeight+'px';
  ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0);
  W = window.innerWidth; H = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// === UTILS ===
const lerp = (a,b,t)=>a+(b-a)*t;
const rand = (a,b)=>Math.random()*(b-a)+a;
const dist = (a,b)=>Math.hypot(a.x-b.x, a.y-b.y);
const clamp = (v,mn,mx)=>Math.max(mn,Math.min(mx,v));

// === MULTIPLAYER: ROLE SELECTION & ROOM ===
window.selectRole = function(r) {
  role = r;
  document.getElementById('titleScreen').classList.add('hidden');
  document.getElementById('roomScreen').classList.remove('hidden');
  if (r === 'rahul') {
    document.getElementById('roomCreate').classList.remove('hidden');
    socket.emit('createRoom');
  } else {
    document.getElementById('roomJoin').classList.remove('hidden');
  }
};

window.joinRoom = function() {
  const code = document.getElementById('roomCodeInput').value.trim().toUpperCase();
  if (code.length < 3) return;
  document.getElementById('joinError').classList.add('hidden');
  socket.emit('joinRoom', code);
};

window.copyCode = function() {
  if (roomCode) navigator.clipboard.writeText(roomCode).catch(()=>{});
};

socket.on('roomCreated', code => {
  roomCode = code;
  document.getElementById('roomCodeText').textContent = code;
});

socket.on('joined', code => { roomCode = code; });

socket.on('joinError', msg => {
  const el = document.getElementById('joinError');
  el.textContent = msg; el.classList.remove('hidden');
});

socket.on('bothConnected', () => {
  document.getElementById('roomScreen').classList.add('hidden');
  startGameInternal();
});

socket.on('partnerDisconnected', () => {
  const ps = document.getElementById('partnerStatus');
  if (ps) { ps.textContent = '🔴 Partner disconnected'; ps.className = 'partner-status disconnected'; }
});

// Rashmi receives game state from Rahul
socket.on('gameState', state => {
  if (role !== 'rashmi' || !game) return;
  // Update renderable state
  game.rahul = state.r;
  game.rashmi = state.m;
  game.germs = state.g;
  game.score = state.s;
  game.healMeter = state.h;
  game.wave = state.w;
  game.dayTime = state.d;
  game.state = state.st;
  game.time = state.t;
  if (state.ft !== undefined) game.freezeTimer = state.ft;
  // Sync new particles
  if (state.np) state.np.forEach(p => game.particles.push(p));
  if (state.nft) state.nft.forEach(ft => game.floatingTexts.push(ft));
  // Update UI
  updateHealthUI();
  updateScoreUI();
  document.getElementById('waveDisplay').textContent = 'Wave ' + game.wave;
  document.getElementById('healMeterFill').style.width = game.healMeter + '%';
  // Handle special states
  if (state.dlg) showDialogue(state.dlg.e, state.dlg.t);
  if (state.sec) showSecret(state.sec);
  if (state.cut) showCutsceneUI(state.cut.e, state.cut.t);
  if (state.st === 'GAMEOVER') showGameOverUI();
});

// Rahul receives Rashmi's click actions
socket.on('rashmiAction', action => {
  if (role !== 'rahul' || !game) return;
  if (action.type === 'power') {
    processRashmiPower(action.power);
  } else {
    const ax = action.x * W, ay = action.y * H;
    processRashmiAction(ax, ay, action.type);
  }
});

// === PARTICLE SYSTEM ===
let newParticles = [], newFloats = [];
function spawnParticle(x,y,type,count=1){
  for(let i=0;i<count;i++){
    const a=rand(0,Math.PI*2), sp=rand(1,3);
    const p = {x,y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-1,life:1,decay:rand(0.01,0.025),size:rand(6,14),type,rot:rand(0,6.28)};
    game.particles.push(p);
    if(role==='rahul') newParticles.push(p);
  }
}
function spawnFloatingText(x,y,text,color='#fff'){
  const ft = {x,y,text,color,life:1,vy:-1.5};
  game.floatingTexts.push(ft);
  if(role==='rahul') newFloats.push(ft);
}

// === DRAW CHARACTERS ===
function drawRahul(x,y,frame,attacking,dir){
  ctx.save(); ctx.translate(x,y);
  const bob = Math.sin(frame*0.15)*2;
  ctx.fillStyle='rgba(0,0,0,0.1)';
  ctx.beginPath(); ctx.ellipse(0,28+bob,16,5,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#4A90D9';
  roundRect(-10,2+bob,20,18,4);
  ctx.fillStyle='#5BA0E9';
  ctx.fillRect(-14,4+bob,5,12); ctx.fillRect(9,4+bob,5,12);
  ctx.fillStyle='#3B5998';
  ctx.fillRect(-8,19+bob,6,10); ctx.fillRect(2,19+bob,6,10);
  ctx.fillStyle='#D2956A';
  ctx.beginPath(); ctx.arc(0,-10+bob,14,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#2C1810';
  ctx.beginPath(); ctx.arc(0,-14+bob,14,Math.PI,Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(0,-16+bob,10,Math.PI+0.3,Math.PI*2-0.3); ctx.fill();
  for(let i=-2;i<=2;i++){
    ctx.beginPath();ctx.moveTo(i*5,-24+bob);ctx.lineTo(i*5+3,-30+bob-Math.abs(i)*2);
    ctx.lineTo(i*5+6,-24+bob);ctx.fill();
  }
  ctx.fillStyle='#fff';
  ctx.beginPath();ctx.arc(-5,-10+bob,4,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(5,-10+bob,4,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#2C1810';
  ctx.beginPath();ctx.arc(-4,-10+bob,2.5,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(6,-10+bob,2.5,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#8B4513'; ctx.lineWidth=1.5; ctx.lineCap='round';
  ctx.beginPath();ctx.arc(0,-5+bob,5,0.2,Math.PI-0.2);ctx.stroke();
  if(attacking){
    const glow = game.rahul.boosted > 0 ? 'rgba(255,215,0,0.7)' : 'rgba(100,200,255,0.7)';
    const r2 = game.rahul.boosted > 0 ? 50 : 35;
    ctx.strokeStyle=glow;ctx.lineWidth=3;
    ctx.beginPath();ctx.arc(0,0,r2+Math.sin(frame*0.5)*5,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle=`rgba(100,200,255,${0.1+Math.sin(frame*0.3)*0.05})`;
    ctx.beginPath();ctx.arc(0,0,r2+3,0,Math.PI*2);ctx.fill();
  }
  // Boost glow
  if(game.rahul.boosted > 0){
    ctx.fillStyle=`rgba(255,215,0,${0.08+Math.sin(frame*0.1)*0.04})`;
    ctx.beginPath();ctx.arc(0,0,30,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}

function drawRashmi(x,y,frame,emotion){
  ctx.save(); ctx.translate(x,y);
  const bob = Math.sin(frame*0.15+1)*2;
  ctx.fillStyle='rgba(0,0,0,0.1)';
  ctx.beginPath(); ctx.ellipse(0,28+bob,14,5,0,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#FFB6C1';
  ctx.beginPath();ctx.moveTo(-12,5+bob);ctx.lineTo(-16,22+bob);
  ctx.lineTo(16,22+bob);ctx.lineTo(12,5+bob);ctx.closePath();ctx.fill();
  ctx.fillStyle='#FF69B4';
  ctx.beginPath();ctx.moveTo(-6,12+bob);ctx.lineTo(6,12+bob);
  ctx.lineTo(4,22+bob);ctx.lineTo(-4,22+bob);ctx.closePath();ctx.fill();
  ctx.fillStyle='#D2956A';
  ctx.fillRect(-5,21+bob,4,8); ctx.fillRect(1,21+bob,4,8);
  ctx.fillRect(-15,6+bob,4,10); ctx.fillRect(11,6+bob,4,10);
  ctx.fillStyle='#D2956A';
  ctx.beginPath(); ctx.arc(0,-10+bob,13,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#1a0a0a';
  ctx.beginPath();ctx.arc(0,-13+bob,14,Math.PI,Math.PI*2);ctx.fill();
  ctx.fillRect(-14,-12+bob,5,28); ctx.fillRect(9,-12+bob,5,28);
  ctx.beginPath();ctx.arc(0,-14+bob,12,Math.PI+0.2,Math.PI*2-0.2);ctx.fill();
  ctx.fillStyle='#FF1493';
  ctx.beginPath();ctx.arc(10,-16+bob,4,0,Math.PI*2);ctx.fill();
  const eyeY = emotion==='sad' ? -9 : -10;
  ctx.fillStyle='#fff';
  ctx.beginPath();ctx.arc(-4,eyeY+bob,3.5,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(4,eyeY+bob,3.5,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#2C1810';
  ctx.beginPath();ctx.arc(-3.5,eyeY+bob,2,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(4.5,eyeY+bob,2,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#1a0a0a';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(-7,eyeY-2+bob);ctx.lineTo(-8,eyeY-4+bob);ctx.stroke();
  ctx.beginPath();ctx.moveTo(7,eyeY-2+bob);ctx.lineTo(8,eyeY-4+bob);ctx.stroke();
  ctx.fillStyle='rgba(255,100,100,0.3)';
  ctx.beginPath();ctx.ellipse(-8,-5+bob,4,2.5,0,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.ellipse(8,-5+bob,4,2.5,0,0,Math.PI*2);ctx.fill();
  if(emotion==='sad'){
    ctx.strokeStyle='#8B4513';ctx.lineWidth=1.5;ctx.lineCap='round';
    ctx.beginPath();ctx.arc(0,-2+bob,4,Math.PI+0.3,Math.PI*2-0.3);ctx.stroke();
    ctx.fillStyle='rgba(100,180,255,0.7)';
    ctx.beginPath();ctx.arc(-6,-4+bob,2,0,Math.PI*2);ctx.fill();
  } else if(emotion==='love'){
    ctx.fillStyle='#FF69B4';
    ctx.beginPath();ctx.arc(0,-4+bob,3,0,Math.PI);ctx.fill();
    ctx.fillStyle='rgba(255,105,180,0.15)';
    ctx.beginPath();ctx.arc(0,-10+bob,20,0,Math.PI*2);ctx.fill();
  } else {
    ctx.strokeStyle='#8B4513';ctx.lineWidth=1.5;ctx.lineCap='round';
    ctx.beginPath();ctx.arc(0,-5+bob,4,0.2,Math.PI-0.2);ctx.stroke();
  }
  if(game.rashmi.invuln>0 && Math.floor(game.rashmi.invuln/4)%2){
    ctx.fillStyle='rgba(255,255,255,0.3)';
    ctx.beginPath();ctx.arc(0,0+bob,25,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}

function roundRect(x,y,w,h,r){
  ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
  ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();ctx.fill();
}

// === DRAW GERM ===
function drawGerm(g){
  ctx.save();ctx.translate(g.x,g.y);ctx.rotate(Math.sin(g.wobble)*0.3);
  const s=g.size, pulse=1+Math.sin(g.wobble*2)*0.08;
  ctx.scale(pulse,pulse);
  ctx.fillStyle=g.color;
  ctx.beginPath();ctx.arc(0,0,s,0,Math.PI*2);ctx.fill();
  ctx.fillStyle=g.color2;
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3+g.wobble*0.5;
    ctx.beginPath();ctx.arc(Math.cos(a)*(s+3),Math.sin(a)*(s+3),s*0.3,0,Math.PI*2);ctx.fill();
  }
  ctx.fillStyle='#fff';
  ctx.beginPath();ctx.arc(-s*0.3,-s*0.15,s*0.3,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(s*0.3,-s*0.15,s*0.3,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#300';
  ctx.beginPath();ctx.arc(-s*0.25,-s*0.15,s*0.15,0,Math.PI*2);ctx.fill();
  ctx.beginPath();ctx.arc(s*0.35,-s*0.15,s*0.15,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#300';ctx.lineWidth=1.5;ctx.lineCap='round';
  ctx.beginPath();ctx.moveTo(-s*0.3,s*0.25);
  ctx.quadraticCurveTo(0,s*0.5,s*0.3,s*0.25);ctx.stroke();
  // Weakened indicator (from Rashmi's tap)
  if(g.slowed){
    ctx.strokeStyle='rgba(255,105,180,0.5)';ctx.lineWidth=2;ctx.setLineDash([3,3]);
    ctx.beginPath();ctx.arc(0,0,s+8,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
  }
  ctx.restore();
}

// === BACKGROUND ===
function initBg(){
  game.bgStars=[];game.bgClouds=[];game.bgHearts=[];
  for(let i=0;i<80;i++) game.bgStars.push({x:rand(0,W),y:rand(0,H*0.7),s:rand(1,3),tw:rand(0,6)});
  for(let i=0;i<6;i++) game.bgClouds.push({x:rand(0,W),y:rand(30,H*0.35),w:rand(60,120),sp:rand(0.1,0.3)});
  for(let i=0;i<10;i++) game.bgHearts.push({x:rand(0,W),y:rand(0,H),s:rand(8,16),sp:rand(0.2,0.5),o:rand(0.1,0.25)});
  game.secrets=[];
  for(let i=0;i<SECRET_MESSAGES.length;i++){
    game.secrets.push({x:rand(60,W-60),y:rand(60,H-100),msg:SECRET_MESSAGES[i],found:false,pulse:rand(0,6)});
  }
}

function drawBackground(){
  const dt = game.dayTime;
  const grad = ctx.createLinearGradient(0,0,0,H);
  if(dt<0.25){const t=dt/0.25;grad.addColorStop(0,lerpColor('#2D1B4E','#87CEEB',t));grad.addColorStop(1,lerpColor('#FF9AA2','#E0F7FA',t));}
  else if(dt<0.5){const t=(dt-0.25)/0.25;grad.addColorStop(0,lerpColor('#87CEEB','#FF6B6B',t));grad.addColorStop(1,lerpColor('#E0F7FA','#FFD93D',t));}
  else if(dt<0.75){const t=(dt-0.5)/0.25;grad.addColorStop(0,lerpColor('#FF6B6B','#0D0221',t));grad.addColorStop(1,lerpColor('#FFD93D','#1A0533',t));}
  else{const t=(dt-0.75)/0.25;grad.addColorStop(0,lerpColor('#0D0221','#2D1B4E',t));grad.addColorStop(1,lerpColor('#1A0533','#FF9AA2',t));}
  ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);

  const nightAlpha = dt>0.6&&dt<0.95 ? Math.min(1,(dt>0.75?1:(dt-0.6)/0.15)) : 0;
  if(nightAlpha>0){
    game.bgStars.forEach(s=>{
      s.tw+=0.03;
      ctx.fillStyle=`rgba(255,255,230,${(0.4+Math.sin(s.tw)*0.3)*nightAlpha})`;
      ctx.beginPath();ctx.arc(s.x,s.y,s.s,0,Math.PI*2);ctx.fill();
    });
  }
  ctx.fillStyle=`rgba(255,255,255,${0.15+nightAlpha*0.05})`;
  game.bgClouds.forEach(c=>{
    c.x+=c.sp; if(c.x>W+c.w) c.x=-c.w;
    drawCloud(c.x,c.y,c.w);
  });
  game.bgHearts.forEach(h=>{
    h.y-=h.sp; if(h.y<-20){h.y=H+20;h.x=rand(0,W);}
    ctx.fillStyle=`rgba(255,105,180,${h.o})`;
    drawHeart(h.x,h.y,h.s);
  });
  const groundGrad = ctx.createLinearGradient(0,H-80,0,H);
  groundGrad.addColorStop(0, dt>0.6?'#1a1230':'#90EE90');
  groundGrad.addColorStop(1, dt>0.6?'#0d0a1a':'#228B22');
  ctx.fillStyle=groundGrad; ctx.fillRect(0,H-60,W,60);
  for(let i=0;i<Math.floor(W/60);i++){
    const fx=i*60+30, fy=H-58;
    ctx.fillStyle=['#FFB7C5','#DDA0DD','#FFD700','#FF69B4'][i%4];
    drawTinyFlower(fx,fy,4+Math.sin(game.time*0.02+i)*1);
  }
  // Secret sparkles (only for interact)
  game.secrets.forEach(s=>{
    if(s.found)return;s.pulse+=0.05;
    const a=0.15+Math.sin(s.pulse)*0.1;
    ctx.fillStyle=`rgba(255,215,0,${a})`;
    ctx.beginPath();ctx.arc(s.x,s.y,8+Math.sin(s.pulse)*3,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=`rgba(255,255,200,${a*0.7})`;ctx.font='12px serif';ctx.textAlign='center';
    ctx.fillText('✨',s.x,s.y+4);
  });
}

function drawCloud(x,y,w){const h=w*0.4;ctx.beginPath();ctx.arc(x,y,h*0.5,0,Math.PI*2);ctx.arc(x+w*0.25,y-h*0.2,h*0.6,0,Math.PI*2);ctx.arc(x+w*0.55,y-h*0.1,h*0.4,0,Math.PI*2);ctx.arc(x+w*0.4,y+h*0.1,h*0.35,0,Math.PI*2);ctx.fill();}
function drawHeart(x,y,s){ctx.beginPath();ctx.moveTo(x,y+s*0.3);ctx.bezierCurveTo(x,y-s*0.3,x-s,y-s*0.3,x-s,y+s*0.1);ctx.bezierCurveTo(x-s,y+s*0.6,x,y+s,x,y+s);ctx.bezierCurveTo(x,y+s,x+s,y+s*0.6,x+s,y+s*0.1);ctx.bezierCurveTo(x+s,y-s*0.3,x,y-s*0.3,x,y+s*0.3);ctx.fill();}
function drawTinyFlower(x,y,s){for(let i=0;i<5;i++){const a=i*Math.PI*2/5-Math.PI/2;ctx.beginPath();ctx.arc(x+Math.cos(a)*s,y+Math.sin(a)*s,s*0.5,0,Math.PI*2);ctx.fill();}ctx.fillStyle='#FFD700';ctx.beginPath();ctx.arc(x,y,s*0.4,0,Math.PI*2);ctx.fill();}
function lerpColor(a,b,t){const ah=parseInt(a.slice(1),16),bh=parseInt(b.slice(1),16);const ar=(ah>>16)&255,ag=(ah>>8)&255,ab=ah&255;const br=(bh>>16)&255,bg=(bh>>8)&255,bb=bh&255;return `rgb(${Math.round(lerp(ar,br,t))},${Math.round(lerp(ag,bg,t))},${Math.round(lerp(ab,bb,t))})`;}

// === PARTICLES DRAW ===
function drawParticles(){
  game.particles.forEach(p=>{
    ctx.save();ctx.globalAlpha=p.life;ctx.translate(p.x,p.y);ctx.rotate(p.rot||0);
    if(p.type==='heart'){ctx.fillStyle='#FF69B4';drawHeart(0,0,p.size*0.5);}
    else if(p.type==='sparkle'){ctx.fillStyle=`rgba(255,215,0,${p.life})`;drawStar(0,0,p.size*0.5,4);}
    else if(p.type==='petal'){ctx.fillStyle='#FFB7C5';ctx.beginPath();ctx.ellipse(0,0,p.size*0.5,p.size*0.2,0,0,Math.PI*2);ctx.fill();}
    else if(p.type==='zap'){ctx.fillStyle='#FFD700';ctx.font=`${p.size}px serif`;ctx.textAlign='center';ctx.fillText('⚡',0,0);}
    else if(p.type==='boost'){ctx.fillStyle='rgba(255,215,0,0.6)';ctx.beginPath();ctx.arc(0,0,p.size,0,Math.PI*2);ctx.fill();}
    else{ctx.fillStyle='rgba(255,255,255,0.8)';ctx.beginPath();ctx.arc(0,0,p.size*0.3,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  });
  game.floatingTexts.forEach(ft=>{
    ctx.save();ctx.globalAlpha=ft.life;ctx.fillStyle=ft.color;ctx.font='bold 14px Outfit';ctx.textAlign='center';
    ctx.fillText(ft.text,ft.x,ft.y);ctx.restore();
  });
}
function drawStar(x,y,r,points){ctx.beginPath();for(let i=0;i<points*2;i++){const a=i*Math.PI/points-Math.PI/2,rad=i%2?r*0.4:r;ctx[i?'lineTo':'moveTo'](x+Math.cos(a)*rad,y+Math.sin(a)*rad);}ctx.closePath();ctx.fill();}

// === INPUT (Rahul only) ===
document.addEventListener('keydown',e=>{if(game && role==='rahul')game.keys[e.key]=true;});
document.addEventListener('keyup',e=>{if(game && role==='rahul')game.keys[e.key]=false;});

// Canvas click - secrets (both), Rashmi tap actions
canvas.addEventListener('click',e=>{
  if(!game||game.state!=='PLAYING') return;
  const rect=canvas.getBoundingClientRect();
  const cx=e.clientX-rect.left, cy=e.clientY-rect.top;

  if(role==='rashmi'){
    // Rashmi sends tap action to Rahul
    socket.emit('rashmiAction', {x:cx/W, y:cy/H, type:'tap'});
    showTapEffect(e.clientX, e.clientY);
    return;
  }
  // Rahul: check secrets
  game.secrets.forEach(s=>{
    if(!s.found && Math.hypot(cx-s.x,cy-s.y)<20){
      s.found=true; showSecret(s.msg);
      spawnParticle(s.x,s.y,'sparkle',12);
      game.score+=30; game.healMeter=Math.min(100,game.healMeter+5);
    }
  });
});

// Also let Rashmi tap on mobile touch
canvas.addEventListener('touchstart',e=>{
  if(role!=='rashmi'||!game||game.state!=='PLAYING') return;
  e.preventDefault();
  const t=e.touches[0], rect=canvas.getBoundingClientRect();
  const cx=t.clientX-rect.left, cy=t.clientY-rect.top;
  socket.emit('rashmiAction', {x:cx/W, y:cy/H, type:'tap'});
  showTapEffect(t.clientX, t.clientY);
},{passive:false});

function showTapEffect(x,y){
  const el=document.getElementById('tapEffect');
  el.style.left=x+'px';el.style.top=y+'px';
  el.classList.remove('hidden');
  el.style.animation='none';el.offsetHeight;el.style.animation='';
  setTimeout(()=>el.classList.add('hidden'),600);
}

// Mobile joystick (Rahul only)
const joystickArea=document.getElementById('joystickArea');
const joystickThumb=document.getElementById('joystickThumb');
const attackBtnMobile=document.getElementById('attackBtnMobile');
if(joystickArea){
  joystickArea.addEventListener('touchstart',e=>{if(role!=='rahul')return;e.preventDefault();const t=e.touches[0];game.touch.active=true;game.touch.sx=t.clientX;game.touch.sy=t.clientY;game.touch.mx=t.clientX;game.touch.my=t.clientY;},{passive:false});
  joystickArea.addEventListener('touchmove',e=>{if(role!=='rahul')return;e.preventDefault();const t=e.touches[0];game.touch.mx=t.clientX;game.touch.my=t.clientY;const dx=t.clientX-game.touch.sx,dy=t.clientY-game.touch.sy,maxD=40,d=Math.hypot(dx,dy),scale=Math.min(d,maxD)/Math.max(d,0.1);joystickThumb.style.transform=`translate(${dx*scale}px,${dy*scale}px)`;},{passive:false});
  const endTouch=()=>{if(game)game.touch.active=false;joystickThumb.style.transform='';};
  joystickArea.addEventListener('touchend',endTouch);joystickArea.addEventListener('touchcancel',endTouch);
}
if(attackBtnMobile){
  attackBtnMobile.addEventListener('touchstart',e=>{e.preventDefault();if(game&&role==='rahul')game.touch.atk=true;},{passive:false});
  attackBtnMobile.addEventListener('touchend',()=>{if(game)game.touch.atk=false;});
}

// === PROCESS RASHMI'S TAP (on Rahul's client) ===
function processRashmiAction(ax, ay, type){
  if(!game || game.state!=='PLAYING') return;
  // Check if tap is near a germ → weaken it
  let hitGerm = null, minD = 60;
  game.germs.forEach(g=>{
    const d = Math.hypot(ax-g.x, ay-g.y);
    if(d < minD){ minD=d; hitGerm=g; }
  });
  if(hitGerm){
    hitGerm.hp--;
    hitGerm.speed *= 0.5; // slow it
    hitGerm.slowed = true;
    spawnParticle(hitGerm.x, hitGerm.y, 'zap', 3);
    spawnFloatingText(hitGerm.x, hitGerm.y-15, 'ZAP! ⚡', '#FFD700');
    if(hitGerm.hp <= 0){
      game.score += 10;
      game.healMeter = Math.min(100, game.healMeter+3);
      spawnParticle(hitGerm.x, hitGerm.y, 'sparkle', 6);
      spawnFloatingText(hitGerm.x, hitGerm.y-10, '+10 💖', '#FFD700');
    }
    return;
  }
  // Check if tap is near Rahul → boost him
  if(Math.hypot(ax-game.rahul.x, ay-game.rahul.y) < 60){
    game.rahul.boosted = 180; // 3 seconds boost
    spawnParticle(game.rahul.x, game.rahul.y, 'boost', 6);
    spawnFloatingText(game.rahul.x, game.rahul.y-20, 'BOOST! 💪', '#7EB8FF');
    return;
  }
  // Tap near Rashmi → small heal
  if(Math.hypot(ax-game.rashmi.x, ay-game.rashmi.y) < 60){
    game.healMeter = Math.min(100, game.healMeter+5);
    spawnParticle(game.rashmi.x, game.rashmi.y, 'heart', 5);
    spawnFloatingText(game.rashmi.x, game.rashmi.y-20, 'Love! 💕', '#FF69B4');
  }
}

// === RASHMI'S POWERS (processed on Rahul's client) ===
function processRashmiPower(powerType) {
  if (!game || game.state !== 'PLAYING') return;
  const pw = POWERS[powerType];
  if (!pw) return;

  if (powerType === 'heal') {
    game.rashmi.health = Math.min(game.rashmi.maxHealth, game.rashmi.health + 1);
    game.healMeter = Math.min(100, game.healMeter + 10);
    updateHealthUI();
    spawnParticle(game.rashmi.x, game.rashmi.y, 'sparkle', 12);
    spawnParticle(game.rashmi.x, game.rashmi.y, 'heart', 8);
    spawnFloatingText(game.rashmi.x, game.rashmi.y - 25, 'HEALED! 💫', '#7BFFB7');
    game.rashmi.emotion = 'love'; game.rashmi.emotionTimer = 120;
    pendingDialogue = {e:'💫', t: pw.label};
    showDialogue('💫', pw.label);
  }
  else if (powerType === 'freeze') {
    game.freezeTimer = pw.dur;
    game.germs.forEach(g => { g.frozen = true; g.origSpeed = g.speed; g.speed = 0; });
    spawnParticle(W / 2, H / 2, 'sparkle', 15);
    spawnFloatingText(W / 2, H / 3, 'FREEZE! ❄️', '#7BD4FF');
    pendingDialogue = {e:'❄️', t: pw.label};
    showDialogue('❄️', pw.label);
  }
  else if (powerType === 'blast') {
    game.germs.forEach(g => {
      g.hp -= 2;
      spawnParticle(g.x, g.y, 'heart', 3);
      if (g.hp <= 0) {
        game.score += 10;
        game.healMeter = Math.min(100, game.healMeter + 2);
        spawnParticle(g.x, g.y, 'sparkle', 4);
      }
    });
    game.germs = game.germs.filter(g => g.hp > 0);
    spawnParticle(game.rashmi.x, game.rashmi.y, 'heart', 20);
    spawnFloatingText(W / 2, H / 3, 'LOVE BLAST! 💖', '#FF69B4');
    updateScoreUI();
    pendingDialogue = {e:'💖', t: pw.label};
    showDialogue('💖', pw.label);
  }
  else if (powerType === 'shield') {
    game.rashmi.shieldTimer = pw.dur;
    spawnParticle(game.rashmi.x, game.rashmi.y, 'sparkle', 8);
    spawnFloatingText(game.rashmi.x, game.rashmi.y - 25, 'SHIELD! 🛡️', '#7EB8FF');
    pendingDialogue = {e:'🛡️', t: pw.label};
    showDialogue('🛡️', pw.label);
  }
}

// === usePower (Rashmi's client) ===
window.usePower = function(powerType) {
  if (role !== 'rashmi' || !game || game.state !== 'PLAYING') return;
  if (powerCooldowns[powerType] > 0) return;
  powerCooldowns[powerType] = POWERS[powerType].cd;
  socket.emit('rashmiAction', { type: 'power', power: powerType });
  // Visual feedback
  const btn = document.getElementById('power' + powerType.charAt(0).toUpperCase() + powerType.slice(1));
  if (btn) btn.classList.add('on-cooldown');
  showTapEffect(W / 2, H / 2);
};

function updatePowerCooldownsUI() {
  ['heal','freeze','blast','shield'].forEach(p => {
    if (powerCooldowns[p] > 0) powerCooldowns[p]--;
    const pct = POWERS[p].cd > 0 ? (powerCooldowns[p] / POWERS[p].cd) * 100 : 0;
    const overlay = document.getElementById('cd' + p.charAt(0).toUpperCase() + p.slice(1));
    if (overlay) overlay.style.height = pct + '%';
    const btn = document.getElementById('power' + p.charAt(0).toUpperCase() + p.slice(1));
    if (btn) {
      if (powerCooldowns[p] <= 0) btn.classList.remove('on-cooldown');
      else btn.classList.add('on-cooldown');
    }
  });
}

// === GERM SPAWNING ===
const GERM_TYPES=[
  {color:'#7BC950',color2:'#5DA038',speed:1,size:12,hp:1},
  {color:'#9B59B6',color2:'#7D3C98',speed:1.5,size:10,hp:1},
  {color:'#F39C12',color2:'#D68910',speed:1,size:14,hp:2},
  {color:'#E74C3C',color2:'#C0392B',speed:2,size:11,hp:1},
];
function spawnGerm(){
  const typeIdx = Math.min(Math.floor(rand(0,Math.min(game.wave*0.5,GERM_TYPES.length))),GERM_TYPES.length-1);
  const type=GERM_TYPES[typeIdx];
  const side=Math.floor(rand(0,4));
  let x,y;
  if(side===0){x=rand(0,W);y=-20;}else if(side===1){x=W+20;y=rand(0,H);}
  else if(side===2){x=rand(0,W);y=H+20;}else{x=-20;y=rand(0,H);}
  game.germs.push({
    x,y,size:type.size,color:type.color,color2:type.color2,
    speed:type.speed*game.germSpeed,hp:type.hp,wobble:rand(0,6),
    id:game.germIdCounter++, slowed:false
  });
}

// === GAME LOGIC (Rahul only) ===
let sendStateCounter = 0;
let pendingDialogue = null, pendingSecret = null, pendingCutscene = null;

function update(){
  if(game.state!=='PLAYING' || role!=='rahul') return;
  game.time++;
  game.dayTime=(game.dayTime+0.0001)%1;
  pendingDialogue=null; pendingSecret=null; pendingCutscene=null;
  newParticles=[]; newFloats=[];

  const k=game.keys;
  let dx=0,dy=0;
  if(k['ArrowLeft']||k['a']||k['A'])dx-=1;
  if(k['ArrowRight']||k['d']||k['D'])dx+=1;
  if(k['ArrowUp']||k['w']||k['W'])dy-=1;
  if(k['ArrowDown']||k['s']||k['S'])dy+=1;
  if(game.touch.active){
    const tdx=game.touch.mx-game.touch.sx, tdy=game.touch.my-game.touch.sy;
    const td=Math.hypot(tdx,tdy);
    if(td>8){dx+=tdx/td;dy+=tdy/td;}
  }
  const speed=3.5;
  if(dx||dy){const len=Math.hypot(dx,dy);game.rahul.vx=dx/len*speed;game.rahul.vy=dy/len*speed;game.rahul.dir=dx>0?1:-1;}
  else{game.rahul.vx*=0.8;game.rahul.vy*=0.8;}
  game.rahul.x=clamp(game.rahul.x+game.rahul.vx,30,W-30);
  game.rahul.y=clamp(game.rahul.y+game.rahul.vy,40,H-40);
  game.rahul.frame++;
  if(game.rahul.boosted>0)game.rahul.boosted--;

  if(game.rahul.atkCooldown>0)game.rahul.atkCooldown--;
  if((k[' ']||game.touch.atk)&&!game.rahul.attacking&&game.rahul.atkCooldown<=0){
    game.rahul.attacking=true;game.rahul.atkTimer=20;game.rahul.atkCooldown=25;
    spawnParticle(game.rahul.x,game.rahul.y,'sparkle',4);
  }
  if(game.rahul.attacking){game.rahul.atkTimer--;if(game.rahul.atkTimer<=0)game.rahul.attacking=false;}

  const followDist=50;
  game.rashmi.x+=((game.rahul.x-followDist*game.rahul.dir)-game.rashmi.x)*0.04;
  game.rashmi.y+=(game.rahul.y-game.rashmi.y)*0.04;
  game.rashmi.frame++;
  if(game.rashmi.invuln>0)game.rashmi.invuln--;
  if(game.rashmi.shieldTimer>0)game.rashmi.shieldTimer--;
  if(game.rashmi.emotionTimer>0){game.rashmi.emotionTimer--;if(game.rashmi.emotionTimer<=0)game.rashmi.emotion='happy';}
  // Unfreeze germs when timer expires
  if(game.freezeTimer>0){game.freezeTimer--;if(game.freezeTimer<=0){game.germs.forEach(g=>{if(g.frozen){g.speed=g.origSpeed||1;g.frozen=false;}});}}

  game.spawnTimer++;
  if(game.spawnTimer>=game.spawnInterval&&game.waveGermCount<game.germsToSpawn){
    spawnGerm();game.waveGermCount++;game.spawnTimer=0;
  }
  if(game.waveGermCount>=game.germsToSpawn&&game.germs.length===0){
    game.wave++;game.waveGermCount=0;
    game.germsToSpawn=Math.min(5+game.wave*2,30);
    game.germSpeed=1+game.wave*0.08;
    game.spawnInterval=Math.max(30,90-game.wave*3);
    document.getElementById('waveDisplay').textContent='Wave '+game.wave;
    pendingDialogue={e:'💪',t:'Wave '+game.wave+'! Stay strong together!'};
    showDialogue('💪','Wave '+game.wave+'! Stay strong together!');
    spawnParticle(W/2,H/2,'heart',8);
  }

  const atkRange = game.rahul.boosted > 0 ? 55 : 45;
  game.germs.forEach(g=>{
    g.wobble+=0.08;
    const gdx=game.rashmi.x-g.x,gdy=game.rashmi.y-g.y,gd=Math.hypot(gdx,gdy);
    if(gd>1){g.x+=gdx/gd*g.speed;g.y+=gdy/gd*g.speed;}
    if(gd<25&&game.rashmi.invuln<=0){
      if(game.rashmi.shieldTimer>0){
        // Shield absorbs the hit!
        game.rashmi.shieldTimer=0; g.hp=0;
        spawnParticle(game.rashmi.x,game.rashmi.y,'sparkle',10);
        spawnFloatingText(game.rashmi.x,game.rashmi.y-20,'Shield blocked! 🛡️','#7EB8FF');
        game.rashmi.invuln=30;
      } else {
        game.rashmi.health--;game.rashmi.invuln=90;
        game.rashmi.emotion='sad';game.rashmi.emotionTimer=120;game.protectStreak=0;
        updateHealthUI();spawnParticle(game.rashmi.x,game.rashmi.y,'heart',3);
        const msg=LOVE_MESSAGES[Math.floor(rand(0,LOVE_MESSAGES.length))];
        showDialogue('🤗',msg); pendingDialogue={e:'🤗',t:msg};
        g.hp=0;
        if(game.rashmi.health<=0){gameOver();return;}
      }
    }
    if(game.rahul.attacking&&Math.hypot(game.rahul.x-g.x,game.rahul.y-g.y)<atkRange){
      g.hp--; if(g.hp<=0){
        game.score+=10;game.healMeter=Math.min(100,game.healMeter+3);game.protectStreak++;
        spawnParticle(g.x,g.y,'sparkle',6);spawnFloatingText(g.x,g.y-10,'+10','#FFD700');
        updateScoreUI();
        if(game.protectStreak%5===0&&game.protectStreak>0){
          const m=LOVE_MESSAGES[Math.floor(rand(0,LOVE_MESSAGES.length))];
          showDialogue('💖',m);pendingDialogue={e:'💖',t:m};
          game.rashmi.emotion='love';game.rashmi.emotionTimer=90;
          spawnParticle(game.rashmi.x,game.rashmi.y,'heart',8);
        }
      }
    }
  });
  game.germs=game.germs.filter(g=>g.hp>0);

  if(game.healMeter>=100) triggerCutscene();
  document.getElementById('healMeterFill').style.width=game.healMeter+'%';

  game.particles.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.vy+=0.02;p.life-=p.decay;p.rot=(p.rot||0)+0.05;});
  game.particles=game.particles.filter(p=>p.life>0);
  game.floatingTexts.forEach(ft=>{ft.y+=ft.vy;ft.life-=0.015;});
  game.floatingTexts=game.floatingTexts.filter(ft=>ft.life>0);

  if(game.time-game.lastMsg>600&&Math.random()<0.005){
    game.lastMsg=game.time;
    const m=LOVE_MESSAGES[Math.floor(rand(0,LOVE_MESSAGES.length))];
    showDialogue('💕',m);pendingDialogue={e:'💕',t:m};
  }
  if(game.dialogueTimer>0){game.dialogueTimer--;if(game.dialogueTimer<=0)hideDialogue();}

  // Send state to Rashmi every 2 frames
  sendStateCounter++;
  if(sendStateCounter%2===0){
    socket.emit('gameState',{
      r:{x:game.rahul.x,y:game.rahul.y,frame:game.rahul.frame,attacking:game.rahul.attacking,dir:game.rahul.dir,boosted:game.rahul.boosted},
      m:{x:game.rashmi.x,y:game.rashmi.y,frame:game.rashmi.frame,emotion:game.rashmi.emotion,health:game.rashmi.health,maxHealth:game.rashmi.maxHealth,invuln:game.rashmi.invuln,emotionTimer:game.rashmi.emotionTimer,shieldTimer:game.rashmi.shieldTimer},
      g:game.germs.map(g=>({x:g.x,y:g.y,size:g.size,color:g.color,color2:g.color2,wobble:g.wobble,hp:g.hp,slowed:g.slowed,frozen:g.frozen})),
      ft:game.freezeTimer,
      s:game.score,h:game.healMeter,w:game.wave,d:game.dayTime,st:game.state,t:game.time,
      np:newParticles.length?newParticles:undefined,
      nft:newFloats.length?newFloats:undefined,
      dlg:pendingDialogue,sec:pendingSecret,cut:pendingCutscene
    });
  }
}

// === RENDER (both roles) ===
function render(){
  ctx.clearRect(0,0,W,H);
  drawBackground();
  if(game.state==='PLAYING'||game.state==='GIFT_SHOP'||game.state==='CUTSCENE'){
    // Freeze overlay
    if(game.freezeTimer>0){
      ctx.fillStyle='rgba(100,200,255,0.06)';
      ctx.fillRect(0,0,W,H);
    }
    game.germs.forEach(g=>{
      drawGerm(g);
      if(g.frozen){
        ctx.save();ctx.globalAlpha=0.4;
        ctx.fillStyle='rgba(100,200,255,0.3)';
        ctx.beginPath();ctx.arc(g.x,g.y,g.size+6,0,Math.PI*2);ctx.fill();
        ctx.restore();
      }
    });
    drawRashmi(game.rashmi.x,game.rashmi.y,game.rashmi.frame,game.rashmi.emotion);
    // Shield bubble around Rashmi
    if(game.rashmi.shieldTimer>0){
      const sa=0.25+Math.sin(game.time*0.1)*0.1;
      ctx.save();
      ctx.strokeStyle=`rgba(126,184,255,${sa})`;
      ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(game.rashmi.x,game.rashmi.y,35+Math.sin(game.time*0.08)*3,0,Math.PI*2);ctx.stroke();
      ctx.fillStyle=`rgba(126,184,255,${sa*0.2})`;
      ctx.beginPath();ctx.arc(game.rashmi.x,game.rashmi.y,35,0,Math.PI*2);ctx.fill();
      ctx.restore();
    }
    drawRahul(game.rahul.x,game.rahul.y,game.rahul.frame,game.rahul.attacking,game.rahul.dir);
    drawParticles();
    ctx.save();
    ctx.strokeStyle=`rgba(255,105,180,${0.15+Math.sin(game.time*0.03)*0.05})`;
    ctx.lineWidth=2;ctx.setLineDash([4,6]);
    ctx.beginPath();ctx.moveTo(game.rahul.x,game.rahul.y);ctx.lineTo(game.rashmi.x,game.rashmi.y);ctx.stroke();
    ctx.restore();
    const mx=(game.rahul.x+game.rashmi.x)/2,my=(game.rahul.y+game.rashmi.y)/2-5;
    ctx.fillStyle='rgba(255,105,180,0.5)';drawHeart(mx,my+Math.sin(game.time*0.05)*3,5);
  }
}

// === UI HELPERS ===
function updateHealthUI(){const hc=document.getElementById('healthDisplay');let html='';for(let i=0;i<game.rashmi.maxHealth;i++){html+=i<game.rashmi.health?'<span>❤️</span>':'<span class="heart-empty">🤍</span>';}hc.innerHTML=html;}
function updateScoreUI(){document.getElementById('scoreValue').textContent=game.score;document.getElementById('shopBalance').textContent=game.score;}
function showDialogue(emoji,text){document.getElementById('dialogueEmoji').textContent=emoji;document.getElementById('dialogueText').textContent=text;const dp=document.getElementById('dialoguePopup');dp.classList.remove('hidden');dp.style.animation='none';dp.offsetHeight;dp.style.animation='';game.dialogueTimer=180;}
function hideDialogue(){document.getElementById('dialoguePopup').classList.add('hidden');}
function showSecret(msg){const sm=document.getElementById('secretMessage');document.getElementById('secretText').textContent=msg;sm.classList.remove('hidden');sm.style.animation='none';sm.offsetHeight;sm.style.animation='';setTimeout(()=>sm.classList.add('hidden'),3500);}
function showCutsceneUI(emoji,text){document.getElementById('cutsceneEmoji').textContent=emoji;document.getElementById('cutsceneText').textContent=text;document.getElementById('cutsceneOverlay').classList.remove('hidden');setTimeout(()=>document.getElementById('cutsceneOverlay').classList.add('hidden'),4000);}
function showGameOverUI(){document.getElementById('finalScore').textContent=game.score;document.getElementById('finalWave').textContent=game.wave;document.getElementById('gameOverScreen').classList.remove('hidden');document.getElementById('hud').classList.add('hidden');document.getElementById('mobileControls').classList.add('hidden');}

// === GIFT SYSTEM ===
window.buyGift=function(type){
  if(role!=='rahul'){showDialogue('💕','Only Rahul can buy gifts!');return;}
  const cost=GIFT_COSTS[type];
  if(game.score<cost){showDialogue('💔','Not enough hearts yet!');return;}
  game.score-=cost;game.healMeter=Math.min(100,game.healMeter+GIFT_HEAL[type]);updateScoreUI();
  const msg=GIFT_MESSAGES[type];showDialogue('🎁',msg);pendingDialogue={e:'🎁',t:msg};
  game.rashmi.emotion='love';game.rashmi.emotionTimer=150;
  const types={flower:'petal',chocolate:'heart',hug:'boost',kiss:'heart',lovenote:'heart'};
  spawnParticle(game.rashmi.x,game.rashmi.y,types[type]||'heart',15);
  spawnParticle(game.rashmi.x,game.rashmi.y,'heart',8);
};
window.toggleGiftShop=function(){
  const shop=document.getElementById('giftShop');
  if(shop.classList.contains('hidden')){shop.classList.remove('hidden');game.state='GIFT_SHOP';document.getElementById('shopBalance').textContent=game.score;}
  else{shop.classList.add('hidden');game.state='PLAYING';}
};

// === CUTSCENE ===
function triggerCutscene(){
  game.healMeter=0;game.state='CUTSCENE';
  const cutscenes=[
    {emoji:'💑',text:'Rahul holds Rashmi close... Everything is warm and safe.'},
    {emoji:'💖',text:'A magical moment... Rahul whispers "I love you" to Rashmi.'},
    {emoji:'🌟',text:'Their love shines brighter than all the stars combined!'},
    {emoji:'😘',text:'Rahul gives Rashmi the sweetest kiss. She feels wonderful!'},
    {emoji:'🤗',text:'The warmest hug heals everything. Love is the best medicine!'}
  ];
  const c=cutscenes[Math.floor(rand(0,cutscenes.length))];
  showCutsceneUI(c.emoji,c.text);
  pendingCutscene={e:c.emoji,t:c.text};
  spawnParticle(W/2,H/2,'heart',20);spawnParticle(W/2,H/2,'sparkle',15);
  game.rashmi.health=Math.min(game.rashmi.maxHealth,game.rashmi.health+1);updateHealthUI();
  setTimeout(()=>{if(game)game.state='PLAYING';},4000);
}

function gameOver(){
  game.state='GAMEOVER';showGameOverUI();
}

window.restartGame=function(){
  document.getElementById('gameOverScreen').classList.add('hidden');
  startGameInternal();
};

// === START GAME ===
function startGameInternal(){
  game=initState();resize();
  game.rahul.x=W/2;game.rahul.y=H/2;
  game.rashmi.x=W/2-50;game.rashmi.y=H/2;
  game.state='PLAYING';
  initBg();
  document.getElementById('hud').classList.remove('hidden');
  if(role==='rashmi'){
    document.getElementById('rashmiHint').classList.remove('hidden');
    document.getElementById('rashmiPowers').classList.remove('hidden');
    powerCooldowns={heal:0,freeze:0,blast:0,shield:0};
  }
  if(role==='rahul'&&game.isMobile) document.getElementById('mobileControls').classList.remove('hidden');
  updateHealthUI();updateScoreUI();
  document.getElementById('waveDisplay').textContent='Wave 1';
  document.getElementById('healMeterFill').style.width='0%';
  setTimeout(()=>showDialogue('💕',"Let's protect Rashmi together! 💪❤️"),500);
}

// === MAIN LOOP ===
function gameLoop(){
  if(game){
    if(role==='rahul') update();
    // Rashmi also updates particles locally
    if(role==='rashmi'&&game.state==='PLAYING'){
      game.particles.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.vy+=0.02;p.life-=p.decay;p.rot=(p.rot||0)+0.05;});
      game.particles=game.particles.filter(p=>p.life>0);
      game.floatingTexts.forEach(ft=>{ft.y+=ft.vy;ft.life-=0.015;});
      game.floatingTexts=game.floatingTexts.filter(ft=>ft.life>0);
      game.bgClouds.forEach(c=>{c.x+=c.sp;if(c.x>W+c.w)c.x=-c.w;});
      game.bgHearts.forEach(h=>{h.y-=h.sp;if(h.y<-20){h.y=H+20;h.x=rand(0,W);}});
      game.bgStars.forEach(s=>{s.tw+=0.03;});
      if(game.dialogueTimer>0){game.dialogueTimer--;if(game.dialogueTimer<=0)hideDialogue();}
      updatePowerCooldownsUI();
    }
    render();
  }
  requestAnimationFrame(gameLoop);
}

// === INIT ===
game=initState();
gameLoop();
