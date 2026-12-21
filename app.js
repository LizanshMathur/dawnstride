'use strict';
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icons = {
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  settings:'<path d="M3 7h5m4 0h9M3 17h9m4 0h5"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>',
  run:'<circle cx="16" cy="4" r="2.2" fill="currentColor" stroke="none"/><path d="M5 10l4-3 5 1 3 4 4-3M13 9l-4 5 6 2-1 5M9 14l-3 5H2"/>',
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  activity:'<path d="M2 13h5l3-10 4 18 3-11 2 3h3"/>',
  gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C1 9 5 0 9 4c2 1 3 4 3 4C23 9 19 0 15 4c-2 1-3 4-3 4"/>',
  moon:'<path d="M21 14A9.4 9.4 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z"/>',
  sun:'<circle cx="12" cy="12" r="5.5"/><path d="M12 1v2M12 21v2M1 12h2M21 12h2M4 4l1.5 1.5M18.5 18.5L20 20M4 20l1.5-1.5M18.5 5.5L20 4"/>',
  camera:'<path d="M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
  flag:'<path d="M5 22V4c5-5 8 5 15 0v10c-7 5-10-5-15 0" fill="currentColor"/>',
  play:'<path fill="currentColor" d="M6 4v16l14-8z"/>',
  stop:'<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  replay:'<path d="M4 5v6h6M4 11a8 8 0 1 1 1 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  prev:'<path d="m14 6-6 6 6 6"/>', next:'<path d="m10 6 6 6-6 6"/>',
  fire:'<path d="M12 1C14 8 3 9 4 16a8 8 0 0 0 16-1c0-3-1-6-4-8 0 2 0 3-1 4C16 6 14 3 12 1" fill="currentColor" stroke="none"/><path d="M12 12c0 4-4 4-3 8 2 4 8 2 7-2-1-2-2-4-4-6" fill="#ffd55f" stroke="none"/>',
  bolt:'<path fill="currentColor" d="M14 2 4 14h7l-1 8 10-13h-7z"/>'
};
function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85">'+icons[name]+'</svg>';
}
$$('i[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const storage = {
  get(key) { try { return localStorage.getItem('dawnstride-'+key); } catch { return null; } },
  set(key,value) { try { localStorage.setItem('dawnstride-'+key,value); } catch {} }
};
const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)');
const previewRewards = [
  [10, 'major'], [30, 'major'], [45, 'small'], [60, 'major'], [70, 'small'],
  [80, 'small'], [90, 'major'], [98, 'small'], [105, 'small'], [113, 'small'], [120, 'final']
].map(([day, kind]) => ({day, kind, steps: day * 10000, photos: day}));
let milestoneDefinitions = previewRewards;
let milestones = milestoneDefinitions.map(reward => reward.day);
const giftDays = previewRewards.filter(reward => reward.kind !== 'final').map(reward => reward.day);
const xpPerDay = 50;
function xpFor(days) {
  return (days * xpPerDay).toLocaleString('en-IN') + ' XP';
}
const colors = ['#52bb81','#ffa923','#a389fb','#ff786b','#ffd961'];
function rewardColor(day) {
  const majorIndex = [10, 30, 60, 90, 120].indexOf(day);
  return colors[majorIndex < 0 ? milestones.indexOf(day) % colors.length : majorIndex] || colors[0];
}
const pan = $('.pan');
const land = $('.landscape');
const course = $('#course');
const dialog = $('#dialog');
let progress = 0;
let current = progress;
let tour = false;
let animation = 0;

let monthOffset = 0;
let positions = [];
const clamp = (x,min,max)=>Math.max(min,Math.min(x,max));
const nextReward = day=>milestones.find(m=>m>day);
const earned = day=>giftDays.filter(m=>m<=day).length;
function theme(dark) {
  document.documentElement.classList.toggle('dark',dark);
  $('#theme').innerHTML='<span>'+icon(dark?'moon':'sun')+'</span>';
  $('#theme').setAttribute('aria-checked',String(dark));
  $('#theme').setAttribute('role','switch');
  $('#theme').title=dark?'Switch to light mode':'Switch to dark mode';
  $('#theme').setAttribute('aria-label',$('#theme').title);
  $('meta[name=theme-color]').content=dark?'#0c1917':'#f7f8f2';
  storage.set('theme',dark?'dark':'light');
}
theme(storage.get('theme')==='dark');

function stroke(c,color,width,points) {
  c.strokeStyle=color;
  c.lineWidth=width;
  c.lineJoin='round';
  c.lineCap='round';
  c.beginPath();
  points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
  c.stroke();
}
function circle(c,x,y,r,color) {
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
}
function box(c,x,y,w,h,r,fill) {
  c.fillStyle=fill;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function shade(c,base) {
  const g=c.createLinearGradient(0,15,0,58);
  g.addColorStop(0,'#fff8bf');g.addColorStop(.34,base);g.addColorStop(1,base);
  return g;
}
function prize(canvas,day,unlocked) {
  canvas.width=256;canvas.height=256;
  const c=canvas.getContext('2d');c.scale(4,4);
  const base=rewardColor(day);
  if(day===120){
    for(const side of [-1,1]){
      c.beginPath();c.ellipse(32+side*15,23,11,9,0,0,Math.PI*2);
      c.strokeStyle='#ca7d18';c.lineWidth=6;c.stroke();c.strokeStyle='#ffdc54';c.lineWidth=3;c.stroke();
    }
    box(c,28,34,8,18,3,'#e89c11'); box(c,18,48,28,7,3,'#ffda50');
    box(c,14,53,36,8,3,'#523829');box(c,22,55,20,4,1,'#ffc937');
    box(c,14,10,36,33,[3,3,19,19],shade(c,'#ef9e10'));
    box(c,12,8,40,6,3,'#ffdb62');
    stroke(c,'#fff6a7',3,[[19,17],[20,26],[23,31]]);
    c.fillStyle='#fff6ad';c.font='bold 19px sans-serif';c.fillText('★',24,32);
  } else {
    const ribbon=day===30?'#d95429':day===90?'#ffde77':'#fff3c8';
    c.save();c.translate(32,35);c.rotate(-.09);c.translate(-32,-35);
    box(c,10,27,44,32,6,'#714325');box(c,10,26,44,30,5,shade(c,base));
    box(c,10,27,44,7,0,'#0002');box(c,27,29,10,28,1,ribbon);
    for(const side of [-1,1]) {
      c.save();c.translate(32,20);c.scale(side,1);
      c.beginPath();c.moveTo(0,0);c.bezierCurveTo(11,-25,31,-1,0,0);
      c.strokeStyle='#64351955';c.lineWidth=6;c.stroke();c.strokeStyle=ribbon;c.lineWidth=4;c.stroke();c.restore();
    }
    box(c,6,20,52,11,3,base);box(c,7,20,50,2,1,'#fff6');
    box(c,26,19,12,12,1,ribbon);box(c,12,35,3,15,1.5,'#fff6');c.restore();
  }
  if(unlocked) {
    circle(c,51,47,11,'#fff');circle(c,51,47,9,'#16683c');
    stroke(c,'#fff',2.6,[[47,47],[50,50],[55,44]]);
  }
}
let pins = [];
function setMilestones(definitions) {
  const changed = !pins.length || definitions.length !== milestoneDefinitions.length ||
    definitions.some((reward, index) =>
      reward.day !== milestoneDefinitions[index].day || reward.kind !== milestoneDefinitions[index].kind);
  milestoneDefinitions = definitions;
  if (!changed) return;
  // Guests use the illustrative version. Members receive definitions from the server.
  milestones = definitions.map(reward => reward.day);
  pins = definitions.map(({day, kind}) => {
    const button = document.createElement('button');
    button.className = 'pin' + (kind === 'small' ? ' smallGift' : '');
    button.innerHTML = '<canvas></canvas><span>Day ' + day + '</span>';
    button.onclick = () => openReward(day);
    return button;
  });
  $('#stations').replaceChildren(...pins);
  layout();
}
// Each interval has its own length so the early gift markers stay easy to tap.
const anchors = [
  [0, .036, .74], [10, .115, .68], [30, .31, .78],
  [60, .52, .66], [90, .73, .77], [120, .93, .69]
];
function layout(){
  const w=land.clientWidth,h=land.clientHeight;
  if(!w||!h)return;
  const ratio=Math.min(devicePixelRatio||1,2);
  course.width=Math.round(w*ratio);course.height=Math.round(h*ratio);
  positions=[];
  for(let i=1;i<anchors.length;i++){
    const [a,x1,y1]=anchors[i-1], [b,x2,y2]=anchors[i];
    for(let day=a;day<=b;day++){
      const t=(day-a)/(b-a);
      positions[day]={x:w*(x1+(x2-x1)*t),y:h*(y1+(y2-y1)*(1-Math.cos(Math.PI*t))/2)};
    }
  }
  pins.forEach((pin,i)=>{
    const point=positions[milestones[i]];
    pin.style.left=point.x+'px';pin.style.top=point.y+'px';
  });
  drawTrack(current);follow(current);
}
function locationAt(value) {
  const low=Math.floor(value),t=value-low;
  const a=positions[low],b=positions[Math.ceil(value)];
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
}
function follow(value) {
  if(positions.length)pan.scrollLeft=locationAt(value).x-pan.clientWidth*.43;
}
function drawTrack(value) {
  if(!positions.length||!land.clientWidth||!land.clientHeight)return;
  const w=land.clientWidth,h=land.clientHeight;
  const c=course.getContext('2d');
  c.setTransform(course.width/w,0,0,course.height/h,0,0);
  c.clearRect(0,0,w,h);
  const night=document.documentElement.classList.contains('dark');
  const path=positions.map(p=>[p.x,p.y]);
  const point=locationAt(value);
  const complete=path.slice(0,Math.floor(value)+1);
  complete.push([point.x,point.y]);
  stroke(c,'#173c2938',29,path.map(([x,y])=>[x,y+3]));
  stroke(c,night?'#a4dbac':'#fff7d9',27,path);
  stroke(c,night?'#32665e':'#dfb675',22,path);
  stroke(c,night?'#244e4e':'#ffe4a3',18,path);
  stroke(c,night?'#c6ef68':'#175e3d',22,complete);
  for(let i=0;i<=120;i++){
    const {x,y}=positions[i],done=i<=value;
    if((milestones.includes(i) && milestoneDefinitions.find(reward => reward.day === i).kind !== 'small') || i===0){
      circle(c,x,y,9,done?'#20452a':'#fff9df');
      circle(c,x,y,6,done?'#d2fa78':'#875626');
      circle(c,x,y,3,done?'#1d5636':'#fff3b4');
    }else{
      const col=done?(night?'#204930':'#dcfc87'):(night?'#c3ded0':'#af8150');
      circle(c,x,y,Math.min(2.65,w*.0024),col);
    }
  }
  circle(c,point.x,point.y,12,'#fffef4');
  circle(c,point.x,point.y,9,'#18482d');
  circle(c,point.x,point.y,5,'#d9ff71');
  $('#runner').classList.toggle('early',value<16);
  $('#runner').style.left=point.x+'px';
  $('#runner').style.top=(point.y-5)+'px';
  pins.forEach((pin,i)=>pin.classList.toggle('occupied',Math.abs(point.x-positions[milestones[i]].x)<37));
}
// The runner is articulated at the hip, knee, shoulder and elbow.
const athlete=$('#athlete').getContext('2d');
// A cycle goes through reach, foot strike, toe-off, heel lift and knee drive.
// Each pose stores the knee, ankle and shoe angle relative to the hip.
const poses = [
  [17,  7,  16, 26, -.08],
  [13, 13,  18, 32, -.15],
  [ 7, 16,   0, 34,  .02],
  [-4, 17, -15, 32,  .45],
  [-12,13, -28, 20,  .94],
  [-7, 15, -25,  8, 1.16],
  [ 6, 16, -13, 11,  .85],
  [15, 10,   3, 23,  .42]
];
function legPose(phase) {
  const index = Math.floor(phase);
  const next = poses[(index + 1) % poses.length];
  return poses[index].map((v, i) => v + (next[i] - v) * (phase - index));
}
function stride(time){
  if(document.body.classList.contains("waiting")||$("#dashboard").hidden){requestAnimationFrame(stride);return}
  const c=athlete; c.setTransform(3,0,0,3,0,0);c.clearRect(0,0,80,87);
  const phase = prefersReduced.matches ? 0 : time % 680 / 680 * poses.length;
  const swing = Math.cos(phase * Math.PI / 4);
  const hip = 46 - 2 * Math.cos(phase * Math.PI / 2);
  const skin='#b96339',navy='#142c33';
  function leg(cycle,near){
    const [kx,ky,ax,ay,angle] = legPose(cycle);
    const x = near ? 37 : 33;
    const knee = [x+kx, hip+ky];
    const ankle = [x+ax, hip+ay];
    const cuff = [x+kx*.56, hip+ky*.56];
    const sock = [ankle[0]+(kx-ax)*.28, ankle[1]+(ky-ay)*.28];
    stroke(c, '#112b38', 8, [cuff,knee,ankle]);
    stroke(c, near?'#ed9959':'#ba6742', 6, [cuff,knee,ankle]);
    stroke(c, near?navy:'#365368', 10, [[x,hip-3],cuff]);
    stroke(c, near?'#fffbe1':'#c5e4f0', 6, [sock,ankle]);
    c.save();
    c.translate(...ankle);
    c.rotate(angle);
    stroke(c, '#182c38', 8, [[-1,0],[7,1]]);
    stroke(c, near?'#ff5421':'#f48826', 6, [[-1,0],[7,1]]);
    stroke(c, '#fffce6', 2.5, [[-3,3],[9,4]]);
    c.restore();
  }
  function arm(phase,near) {
    const elbow=[42+phase*13,hip-9];
    const hand=[elbow[0]+10,elbow[1]-phase*10];
    stroke(c,near?skin:'#884629',5,[[42,hip-21],elbow,hand]);
    stroke(c,near?'#fb5927':'#ba381e',8,[[42,hip-21],[42+phase*5,hip-16]]);
  }
  leg((phase + poses.length/2) % poses.length,false);arm(swing,false);
  stroke(c,navy,14,[[35,hip-3],[38,hip-8]]);
  stroke(c,skin,7,[[43,hip-21],[46,hip-28]]);
  stroke(c,'#fa5428',15,[[36,hip-10],[41,hip-22]]);
  stroke(c,'#ff9d43',3,[[40,hip-9],[45,hip-19]]);
  stroke(c,navy,6,[[29,hip-4],[41,hip-3]]);
  leg(phase,true);
  arm(-swing,true);
  circle(c,47,hip-33,8,skin);circle(c,44,hip-36,8,navy);
  circle(c,51,hip-34,4.7,skin);
  stroke(c,navy,3.3,[[49,hip-34],[55,hip-34]]);
  stroke(c,'#d4ff76',3.5,[[38,hip-37],[56,hip-38]]);
  if(!prefersReduced.matches){
    const shift=(time/40)%12;
    stroke(c,'#fffce3',2,[[6+shift,hip-6],[16+shift,hip-6]]);
    stroke(c,'#fffce3',2,[[12-shift,hip+1],[20-shift,hip+1]]);
  }
  requestAnimationFrame(stride);
}
requestAnimationFrame(stride);

setMilestones(document.body.classList.contains("waiting") ? [] : previewRewards);
