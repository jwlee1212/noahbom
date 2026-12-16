import type { FurnitureKind } from '@noahbom/engine';
import { isExtra } from '../furnitureDesign';
import { PRESETS } from '../presets';
import { ExtraFurniture } from './ExtraFurniture';
import { useId } from 'react';
import { usePrefs } from '../lib/prefs';

export function Wordmark() {
  return <span className="wordmark"><svg width="32" height="32" viewBox="0 0 36 36" fill="none" aria-hidden>
    <path d="M3 16 18 4l15 12v14q0 3-3 3H6q-3 0-3-3Z" fill="#ffc64d"/>
    <path d="M2 16 16 4q2-2 4 0l14 12" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round"/>
    <path d="M11 21v1m14-1v1m-10 3q3 4 6 0" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round"/>
  </svg>놓아봄</span>;
}

function Plant() {
  return <g>
    <path d="M0 1Q-5-31-20-29Q-24-15 0 1" fill="#518469"/>
    <path d="M0 1Q-13-40 2-43Q13-35 0 1" fill="#8eb16b"/>
    <path d="M0 1Q0-28 20-29Q24-15 0 1" fill="#387864"/>
    <path d="M0 1Q-10-17-24-13Q-14 0 0 1M0 1Q11-17 23-11Q17 1 0 1" fill="#a3bf6e"/>
    <path d="M-13 0h26l-3 17q-10 6-20 0Z" fill="#d37349"/>
    <ellipse rx="13" ry="4" fill="#f3a379"/>
    <path d="M-7 7l1 7" strokeWidth="3" stroke="#f4a479"/>
  </g>;
}

function Bed() {
  return <g>
    <path d="M0 0 74-37 189 20 115 58Z" fill="#885338" opacity=".2" transform="translate(5 6)"/>
    <path d="M0-57 74-94V-37L0 0Z" fill="#ba7043"/>
    <path d="M0-57 74-94l6 3L6-54Z" fill="#f5c180"/>
    <path d="M6-54 80-91v52L6-2Z" fill="#d9985a"/>
    {[16,29,42,55,68].map(x=><path key={x} d={'M'+x+' '+(-46-x/2)+'v25'} stroke="#efba79" strokeWidth="4"/>)}
    <path d="M0-15 115 42v16L0 0Z" fill="#d68c51"/>
    <path d="M115 42 189 5v15l-74 38Z" fill="#b46c42"/>
    <path d="M5-32 80-70 188-16v22l-73 37L5-12Z" fill="#ece5d4"/>
    <path d="M5-32 80-70 188-16l-73 37Z" fill="#fff9ec"/>
    <path d="M10-37q-5-20 4-20l41-21q13-7 24 10l10 9q4 5-8 10L35-27q-10 4-25-10" fill="#fffcf0" stroke="#ecdbbe" strokeWidth="2"/>
    <path d="M47-15 120-52 188-18q4 2 0 6l-72 36Z" fill="#8bb6db"/>
    <path d="M47-15 116 20v21L47 7Z" fill="#7199c4"/>
    <path d="M116 20 190-17V4l-74 37Z" fill="#557eab"/>
    <path d="M39-18 115-56l17 9-76 38v20L39 3Z" fill="#c6e1f4"/>
    <path d="M56-9v20" stroke="#678cb5" strokeWidth="2"/>
    {[0,1,2].map(i=><g key={i} transform={'translate('+i*15+' '+i*7.5+')'}>
      <path d="M57-8l75-38M72-1V18" stroke="white" strokeOpacity=".45" strokeWidth="2"/>
    </g>)}
    {[0,1,2,3].map(i=><path key={i} d={'M'+(68+15*i)+' '+(-14-7.5*i)+'l59 29'} stroke="white" strokeOpacity=".4" strokeWidth="2"/>)}
  </g>;
}

function Desk() {
  return <g>
    <path d="M0-58V0m100-8v58m40-78v58" stroke="#a86942" strokeWidth="8" strokeLinecap="butt"/>
    <path d="M5-51 30-39V12L5 0Z" fill="#d89453"/>
    <path d="M0-63 41-83 144-32 103-11Z" fill="#f8c27f"/>
    <path d="M0-63 103-11v9L0-54Z" fill="#da8d48"/>
    <path d="M103-11 144-32v9L103-2Z" fill="#b0683d"/>
    <path d="M33-53 52-62 96-40 77-31Z" fill="#fbf4e5"/>
    <path d="M52-62 96-40l3-30-44-22Z" fill="#384c59" stroke="#384c59" strokeWidth="4"/>
    <path d="M56-64 93-46 95-68 58-86Z" fill="#afcfca"/>
    <path d="M48-53l25 12" stroke="#a3998b" strokeWidth="4"/>
    <g transform="translate(24 -77) scale(.65)"><Plant/></g>
    <path d="M110-35v-35l-12-6" fill="none" stroke="#58574b" strokeWidth="3"/>
    <ellipse cx="110" cy="-35" rx="10" ry="5" fill="#d89025"/>
    <path d="M103-77q-16-15-22 6l19 7Z" fill="#ffbf35"/>
    <path d="M10 7v28m36-10v28m26-43v28" stroke="#946043" strokeWidth="5"/>
    <path d="M7 0 37-15 77 5 47 20v8L7 8Z" fill="#7a9a71"/>
    <path d="M47 20 77 5v8L47 28Z" fill="#567864"/>
    <path d="M7 1v-29q0-6 6-3L43-16q5 2 5 9v28Z" fill="#9fb986"/>
  </g>;
}

function Closet() {
  return <g>
    <path d="M0 0v-127l99 49V49Z" fill="#88ab90"/>
    <path d="M0-127l42-21 99 49-42 21Z" fill="#cfe2bb"/>
    <path d="M99-78l42-21V28L99 49Z" fill="#54796c"/>
    <path d="M6-116 93-73v110L6-6Z" fill="#b0cba6"/>
    <path d="M49-95V16M6-32l87 43" stroke="#789d83" strokeWidth="3"/>
    <path d="M41-55v12m16-4v12" stroke="#fff3ce" strokeWidth="6"/>
  </g>;
}

export function ObjectArt({kind}: {kind: FurnitureKind}) {
  return <svg className="tiny-art" aria-hidden viewBox="0 0 200 190" strokeLinejoin="round" strokeLinecap="round">
    <ellipse cx="100" cy="152" rx="78" ry="20" fill="#744227" opacity=".09"/>
    {isExtra(kind) ? <ExtraFurniture icon model={{ ...PRESETS[kind][0]!, kind }}/> :
    <g transform={kind==='bed'?'translate(6 113)':kind==='desk'?'translate(30 111)':'translate(30 146) scale(.92)'}>
      {kind==='bed'?<Bed/>:kind==='desk'?<Desk/>:<Closet/>}
    </g>}
  </svg>;
}

export function Diorama({empty=false, host=false}: {empty?:boolean; host?:boolean}) {
  const id = useId();
  const {mascot} = usePrefs();
  return <div className="diorama" aria-hidden>
    <svg viewBox="0 0 400 361" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <linearGradient id={id}><stop stopColor="#f5d7ad"/><stop offset="1" stopColor="#ffeacb"/></linearGradient>
        <linearGradient id={id+'sky'} x2="0" y2="1"><stop stopColor="#8bc9e6"/><stop offset="1" stopColor="#d6f0f0"/></linearGradient>
      </defs>
      <path d="M12 246 200 152 388 246v12L200 352 12 258Z" fill="#cd8451"/>
      <path d="M200 339 388 245v13l-188 94Z" fill="#a96a43"/>
      <path d="M12 245 200 151 388 245 200 339Z" fill="#f7ce91"/>
      {Array.from({length:15},(_,i)=><path key={i} d={'M'+(24+i*12)+' '+(239-i*6)+'l188 94m-'+(i%3*38+40)+' -'+(i%3*19+20)+'l12-6'} stroke="#eab87d" strokeWidth="1.4"/>)}
      <path d="M12 245V102L200 8v143Z" fill={'url(#'+id+')'}/>
      <path d="M200 8 388 102v143l-188-94Z" fill="#f0c594"/>
      <path d="M12 103 200 9l188 94" stroke="#ffebca" strokeWidth="9" fill="none"/>
      <path d="M12 104v141l188-94 188 94V104" stroke="#d6945b" strokeWidth="8" strokeLinejoin="round" fill="none"/>
      <g transform="matrix(1 -.5 0 1 60 108)">
        <rect width="96" height="88" fill={'url(#'+id+'sky)'}/>
        <path d="M0 29Q5 15 15 21Q30-1 40 28ZM53 49q7-12 15-9 12-23 28 9Z" fill="white"/>
        <path d="M0 78q16-39 38-4 14-21 27-3 10-24 31-8v25H0" fill="#9cc67c"/>
        <path d="M0 0h96v88H0ZM48 0v88M0 39h96" stroke="#fffdf1" strokeWidth="6" fill="none"/>
        <path d="M-9 92H106" stroke="#d78b48" strokeWidth="7"/>
        <path d="M-14-9H110" stroke="#99633b" strokeWidth="4"/>
        {[-7,88].map(x=><g key={x} transform={'translate('+x+' -7)'}>
          <path d="M0 0h18l5 100q-6 6-13 2-8 5-14-1Z" fill="#f9faf0"/>
          <path d="M5 3 2 101M13 3l2 98" stroke="#e6e5d3" strokeWidth="3"/>
        </g>)}
      </g>
      <g transform="matrix(1 .5 0 1 222 55)">
        <rect width="45" height="51" rx="1" fill="#fffaf0" stroke="#ae6b3b" strokeWidth="4"/>
        <circle cx="26" cy="16" r="8" fill="#ffab55"/>
        <path d="M5 45v-9q14-19 35-8v17" fill="#aabd80"/><path d="M8 45q20-19 32-12v12" fill="#598e78"/>
        <path d="M69 45h74" stroke="#b77142" strokeWidth="7"/>
        <path d="M80 41V18M90 41V12M100 41V23" stroke="#faf2d7" strokeWidth="8"/>
        <path d="M80 41V18" stroke="#db7153" strokeWidth="8"/>
        <path d="M100 41V23" stroke="#577e76" strokeWidth="8"/>
      </g>
      <g transform="translate(349 148) scale(.7)"><Plant/></g>
      <path d="M95 217l88-44 125 63-88 44Z" fill="#fff6db" stroke="#fff6db" strokeWidth="12"/>
      <path d="M95 217l88-44 125 63-88 44Z" fill="none" stroke="#d8975e" strokeWidth="2" strokeDasharray="4 5"/>
      {!empty && <>
        <g transform="translate(202 174) scale(.93)"><g className="intro-piece intro-desk"><Desk/></g></g>
        <g transform="translate(46 243) scale(1.02)"><g className="intro-piece intro-bed"><Bed/></g></g>
      </>}
      <g transform="translate(336 228) scale(1.24)"><g className="intro-piece intro-plant"><Plant/></g></g>
      <g fill="#ffbd36" className="intro-stars">
        <path d="M36 24Q38 43 53 45Q38 47 36 65Q34 47 19 45Q34 43 36 24"/>
        <path d="M376 49Q378 62 388 64Q378 66 376 79Q374 66 364 64Q374 62 376 49"/>
        <path d="M67 296Q70 313 81 315Q69 317 67 332Q65 317 53 315Q65 313 67 296"/>
      </g>
      <path d="M346 35h12m-6-6v12M43 306H31m6-6v12" stroke="#6d9d83" strokeWidth="4"/>
    </svg>
    {host && mascot && <img className="host" src="/noa/noa-wave.png" alt=""/>}
  </div>;
}
