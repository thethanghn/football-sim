'use strict';
global.xtValue = function (x, y, side) { const xc = Math.max(0, Math.min(100, x)), yc = Math.max(0, Math.min(100, y)); const fwdX = side === 'player' ? xc : 100 - xc, xN = fwdX / 100, yOff = Math.abs(yc - 50) / 50; return (0.005 + 0.395 * Math.pow(xN, 3)) * (1 - yOff * 0.55 * xN); };
const ContinuousEngine = require('../continuous-engine.js');
let _seed = parseInt((process.argv.find(a=>a.startsWith('--seed='))||'=777').split('=')[1],10)>>>0;
function srand(){_seed^=_seed<<13;_seed^=_seed>>>17;_seed^=_seed<<5;return((_seed>>>0)%1e6)/1e6;}
Math.random = srand;
const FORMATION=['GK','RB','CB','CB','LB','RM','CM','CM','LM','ST','ST'];
const HOME={GK:[8,50],RB:[24,82],CB:[20,60],CB2:[20,40],LB:[24,18],RM:[48,80],CM:[44,58],CM2:[44,42],LM:[48,20],ST:[66,58],ST2:[66,42]};
const KEYS=['pace','finishing','composure','passing','creativity','dribbling','strength','anticipation','tackling','balance','determination','decisions','vision','positioning'];
const cl=(v,a,b)=>Math.max(a,Math.min(b,v));
function mk(id,pos,ov,nm){const p={id,position:pos,naturalPosition:pos,overall:ov,name:nm,condition:100,instructions:{}};for(const k of KEYS)p[k]=cl(ov+(srand()-0.5)*24,30,95);return p;}
function team(base,bias){const seen={},of=[];for(let i=0;i<11;i++){const pos=FORMATION[i];const k=seen[pos]?pos+'2':pos;seen[pos]=1;of.push(mk(base+i,pos,70+bias,(base?'A':'H')+i));}return{onField:of};}
const m=new Map();const slots=['GK','RB','CB','CB2','LB','RM','CM','CM2','LM','ST','ST2'];
for(let i=0;i<11;i++){const[x,y]=HOME[slots[i]];m.set(i,{x,y});m.set(100+i,{x:100-x,y});}
const tac={mentality:'normal',passing:'mixed',counterAttack:'no',closingDown:'standard'};
const sim={playerTeam:team(0,5),cpuTeam:team(100,0),tactics:tac,cpuTactics:tac,isRunning:true,isPaused:false,matchSpeed:'normal',playerScore:0,cpuScore:0,matchTime:0,
  matchFlow:{_home:m,_suspendAutoMovers(){},_startBallFrameLoop(){}},addEvent(t,k){console.log('   EVENT',k,String(t).replace(/<[^>]+>/g,''));},updateUI(){}};
let VNOW=0;performance.now=()=>VNOW;   // virtual wall-clock (see engine-smoke.cjs)
const eng=new ContinuousEngine(sim);eng._externalClock=true;eng._seed();eng._kickoff('player');
console.log('kickoff carrier',eng.currentCarrier);
for(let f=0;f<17600;f++){
  VNOW+=16;eng.advanceClock(16);eng._hybridStep(16);
  if(f%600===0||f<6){
    const c=eng.currentCarrier,b=eng.ball;const it=c!=null?eng._intent[c]:null;const p=c!=null?eng.players[c]:null;
    // nearest opponent dist to ball
    let nd=999,nid=null;for(const idS in eng.players){const id=+idS;if(c!=null&&(id<100)===(c<100))continue;const pp=eng.players[id];const d=Math.hypot(pp.x-b.x,pp.y-b.y);if(d<nd){nd=d;nid=id;}}
    console.log(`f${f} t${(eng.matchTime/60000).toFixed(1)}m carrier=${c} mode=${it?it.mode:'-'} `+
      `carrierXY=${p?p.x.toFixed(1)+','+p.y.toFixed(1):'-'} ballXY=${b.x.toFixed(1)},${b.y.toFixed(1)} `+
      `nearestOppDist=${nd.toFixed(2)}(#${nid}) settled=${c!=null?((eng._lastDeliberate-(eng._carrierSince||0))>eng._dur(550)):'-'}`);
  }
}
