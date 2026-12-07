import React from 'react';

interface ImperialLogoProps {
  className?: string;
}

export default function ImperialLogo({ className = "w-12 h-12" }: ImperialLogoProps) {
  return (
    <svg 
      viewBox="0 0 500 500" 
      className={`${className} filter drop-shadow-[0_2px_8px_rgba(180,120,30,0.35)] select-none`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* Rich Metallic Gold Gradients */}
        <linearGradient id="gold-primary" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#8a6f27" />
          <stop offset="25%" stopColor="#e5c158" />
          <stop offset="50%" stopColor="#b88e2f" />
          <stop offset="75%" stopColor="#f3da7a" />
          <stop offset="100%" stopColor="#7a5c1b" />
        </linearGradient>

        <linearGradient id="gold-bright" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#9d7e35" />
          <stop offset="30%" stopColor="#fce99a" />
          <stop offset="70%" stopColor="#e0b84c" />
          <stop offset="100%" stopColor="#8d6f2c" />
        </linearGradient>

        <radialGradient id="shield-dark-bg" cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#25242d" />
          <stop offset="70%" stopColor="#141318" />
          <stop offset="100%" stopColor="#08070a" />
        </radialGradient>

        <linearGradient id="gold-darker" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#d5af4a" />
          <stop offset="50%" stopColor="#8b6823" />
          <stop offset="100%" stopColor="#4f380e" />
        </linearGradient>

        {/* Text Paths */}
        <path id="curve-chakra" d="M 125,75 Q 250,30 375,75" fill="none" />
        <path id="curve-pub" d="M 140,400 Q 250,450 360,400" fill="none" />
      </defs>

      {/* 1. OUTER LAUREL WREATH (Laurel branches hugging the sides) */}
      <g stroke="url(#gold-primary)" strokeWidth="1" fill="url(#gold-bright)">
        {/* Left Laurel Leaves */}
        <path d="M 100,180 C 70,220 70,300 105,350" fill="none" strokeWidth="4" strokeLinecap="round" />
        <path d="M 100,180 Q 80,175 75,190 Q 95,195 100,180 Z" />
        <path d="M 88,210 Q 68,210 65,225 Q 85,225 88,210 Z" />
        <path d="M 80,245 Q 60,250 58,265 Q 78,260 80,245 Z" />
        <path d="M 77,280 Q 57,290 55,305 Q 75,298 77,280 Z" />
        <path d="M 82,315 Q 65,330 63,345 Q 81,332 82,315 Z" />
        <path d="M 95,345 Q 80,365 80,380 Q 96,360 95,345 Z" />

        {/* Right Laurel Leaves */}
        <path d="M 400,180 C 430,220 430,300 395,350" fill="none" strokeWidth="4" strokeLinecap="round" />
        <path d="M 400,180 Q 420,175 425,190 Q 405,195 400,180 Z" />
        <path d="M 412,210 Q 432,210 435,225 Q 415,225 412,210 Z" />
        <path d="M 420,245 Q 440,250 442,265 Q 422,260 420,245 Z" />
        <path d="M 423,280 Q 443,290 445,305 Q 425,298 423,280 Z" />
        <path d="M 418,315 Q 435,330 437,345 Q 419,332 418,315 Z" />
        <path d="M 405,345 Q 420,365 420,380 Q 404,360 405,345 Z" />
      </g>

      {/* 2. MAJESTIC INNER SHIELD */}
      {/* Outer Golden Shield Rim */}
      <path 
        d="M 120,100 C 180,95 250,75 250,75 C 250,75 320,95 380,100 C 410,210 400,320 250,420 C 100,320 90,210 120,100 Z" 
        fill="url(#gold-primary)"
        stroke="url(#gold-bright)"
        strokeWidth="3"
      />
      {/* Inner Dark Patterned Shield Body */}
      <path 
        d="M 128,107 C 185,102 250,84 250,84 C 250,84 315,102 372,107 C 400,205 391,310 250,405 C 109,310 100,205 128,107 Z" 
        fill="url(#shield-dark-bg)"
        stroke="url(#gold-darker)"
        strokeWidth="2.5"
      />

      {/* Subtle Shield Vignette Grid lines inside the shield for the authentic steel/engraved texture */}
      <g stroke="rgba(212,175,55,0.04)" strokeWidth="1">
        <line x1="150" y1="120" x2="350" y2="350" />
        <line x1="350" y1="120" x2="150" y2="350" />
        <line x1="250" y1="90" x2="250" y2="400" />
        <line x1="120" y1="240" x2="380" y2="240" />
      </g>

      {/* 3. DOUBLE-HEADED ROYAL EAGLE (Highly intricate symmetrical vector) */}
      <g id="double-headed-eagle" fill="url(#gold-bright)" stroke="url(#gold-darker)" strokeWidth="0.8">
        {/* Center Tail Feathers */}
        <path d="M 235,300 L 230,355 Q 250,370 270,355 L 265,300 Q 250,310 235,300 Z" />
        <path d="M 242,305 L 240,360 L 250,375 L 260,360 L 258,305 Z" fill="url(#gold-primary)" />
        
        {/* Left Wing (Broad, detailed medieval style feathers) */}
        <path d="M 230,200 
                 C 210,180 185,150 145,155 
                 C 142,165 140,180 152,195 
                 C 142,200 138,212 150,225 
                 C 138,230 135,245 152,255 
                 C 138,260 137,275 155,285
                 C 145,290 147,305 165,305
                 C 185,305 210,270 230,240 Z" />
                 
        {/* Wing internal lines/feathers layer 2 */}
        <path d="M 220,205 C 205,190 185,175 160,180 Q 155,200 170,215 Q 160,225 175,238 Q 165,248 180,258 L 220,230 Z" fill="url(#gold-primary)" opacity="0.9" />

        {/* Right Wing (Symmetrical counterpart) */}
        <path d="M 270,200 
                 C 290,180 315,150 355,155 
                 C 358,165 360,180 348,195 
                 C 358,200 362,212 350,225 
                 C 362,230 365,245 348,255 
                 C 362,260 363,275 345,285
                 C 355,290 353,305 335,305
                 C 315,305 290,270 270,240 Z" />

        {/* Right wing internal lines layer 2 */}
        <path d="M 280,205 C 295,190 315,175 340,180 Q 345,200 330,215 Q 340,225 325,238 Q 335,248 320,258 L 280,230 Z" fill="url(#gold-primary)" opacity="0.9" />

        {/* Eagle Left Neck and Head */}
        <path d="M 230,200 C 215,190 215,160 222,145 C 214,142 210,148 208,150 L 205,142 C 215,135 228,135 235,145 C 238,150 240,165 242,185 Z" />
        <path d="M 208,145 L 214,146 L 210,150 Z" fill="#ffffff" stroke="none" /> {/* Eye/beak accent */}
        
        {/* Eagle Right Neck and Head */}
        <path d="M 270,200 C 285,190 285,160 278,145 C 286,142 290,148 292,150 L 295,142 C 285,135 272,135 265,145 C 262,150 260,165 258,185 Z" />
        <path d="M 292,145 L 286,146 L 290,150 Z" fill="#ffffff" stroke="none" />

        {/* Eagle Chest and Body */}
        <path d="M 230,185 C 230,165 270,165 270,185 C 275,210 275,280 250,295 C 225,280 225,210 230,185 Z" />
        {/* Chest Pattern (Golden scale armor effect representing imperial power) */}
        <path d="M 240,195 Q 250,202 260,195 Q 250,210 240,215 Q 250,222 260,215 Q 250,235 240,240 Q 250,245 260,240" fill="none" stroke="url(#gold-primary)" strokeWidth="3" strokeLinecap="round" opacity="0.7" />

        {/* Left Claw holding Royal Scepter */}
        <path d="M 220,265 Q 212,275 205,285 L 210,290 Q 218,280 225,270 Z" />
        <circle cx="212" cy="278" r="5" fill="url(#gold-primary)" />
        {/* Scepter stick & crown top */}
        <line x1="180" y1="320" x2="225" y2="255" stroke="url(#gold-primary)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="225" cy="255" r="4" fill="url(#gold-bright)" />
        <path d="M 221,251 L 229,259 M 229,251 L 221,259" stroke="url(#gold-primary)" strokeWidth="1.5" />

        {/* Right Claw holding Royal Sovereign's Orb */}
        <path d="M 280,265 Q 288,275 295,285 L 290,290 Q 282,280 275,270 Z" />
        {/* Sovereign's Orb */}
        <circle cx="295" cy="282" r="9" fill="url(#gold-primary)" />
        <circle cx="295" cy="282" r="7" fill="url(#gold-bright)" />
        {/* Cross on top of Orb */}
        <line x1="295" y1="270" x2="295" y2="274" stroke="url(#gold-darker)" strokeWidth="2" />
        <line x1="293" y1="272" x2="297" y2="272" stroke="url(#gold-darker)" strokeWidth="2" />
      </g>

      {/* 4. MEDIEVAL IMPERIAL CROWN (Floating symmetrically on top of the eagle heads) */}
      <g id="imperial-crown" fill="url(#gold-bright)" stroke="url(#gold-darker)" strokeWidth="1">
        {/* Crown base */}
        <path d="M 220,125 Q 250,132 280,125 L 282,118 Q 250,124 218,118 Z" />
        {/* Crown jewels (dots on base) */}
        <circle cx="230" cy="122" r="1.5" fill="#ef4444" stroke="none" />
        <circle cx="240" cy="123" r="1.5" fill="#3b82f6" stroke="none" />
        <circle cx="250" cy="123.5" r="1.5" fill="#ef4444" stroke="none" />
        <circle cx="260" cy="123" r="1.5" fill="#3b82f6" stroke="none" />
        <circle cx="270" cy="122" r="1.5" fill="#ef4444" stroke="none" />

        {/* Crown Arches and Spikes */}
        <path d="M 220,118 C 215,100 230,95 235,105 C 240,90 248,85 250,105 C 252,85 260,90 265,105 C 270,95 285,100 280,118 Z" />
        {/* Inner velvet (dark reddish-purple filler) */}
        <path d="M 225,118 C 228,105 240,100 250,102 C 260,100 272,105 275,118 Z" fill="#581c2b" stroke="none" opacity="0.8" />
        {/* Crown central cross on top */}
        <line x1="250" y1="80" x2="250" y2="92" stroke="url(#gold-primary)" strokeWidth="3" />
        <line x1="245" y1="85" x2="255" y2="85" stroke="url(#gold-primary)" strokeWidth="3" />
        <circle cx="250" cy="80" r="1" fill="#fff" />
      </g>

      {/* 5. ELEGANT GOLDEN TOP RIBBON ("CHAKRA") */}
      <g id="top-ribbon">
        {/* Ribbon Background folded ends */}
        <path d="M 100,85 L 125,60 L 125,85 Z" fill="url(#gold-darker)" stroke="url(#gold-primary)" strokeWidth="1" />
        <path d="M 400,85 L 375,60 L 375,85 Z" fill="url(#gold-darker)" stroke="url(#gold-primary)" strokeWidth="1" />
        
        {/* Main Ribbon banner */}
        <path 
          d="M 120,80 Q 250,35 380,80 L 370,105 Q 250,60 130,105 Z" 
          fill="url(#gold-bright)" 
          stroke="url(#gold-primary)" 
          strokeWidth="1.5" 
        />
        
        {/* Inward curve of banner edges */}
        <path d="M 120,80 L 130,105 L 100,85 Z" fill="url(#gold-primary)" />
        <path d="M 380,80 L 370,105 L 400,85 Z" fill="url(#gold-primary)" />

        {/* Text "CHAKRA" beautifully styled along the curved textpath */}
        <text fontStyle="normal" fontWeight="900" fontSize="23" letterSpacing="6" fill="#141318">
          <textPath href="#curve-chakra" startOffset="50%" textAnchor="middle">
            CHAKRA
          </textPath>
        </text>
      </g>

      {/* 6. ELEGANT GOLDEN BOTTOM RIBBON ("PUB") */}
      <g id="bottom-ribbon">
        {/* Ribbon Background folded ends */}
        <path d="M 115,385 L 140,410 L 140,385 Z" fill="url(#gold-darker)" stroke="url(#gold-primary)" strokeWidth="1" />
        <path d="M 385,385 L 360,410 L 360,385 Z" fill="url(#gold-darker)" stroke="url(#gold-primary)" strokeWidth="1" />

        {/* Main Ribbon Banner */}
        <path 
          d="M 135,380 Q 250,430 365,380 L 355,412 Q 250,462 145,412 Z" 
          fill="url(#gold-bright)" 
          stroke="url(#gold-primary)" 
          strokeWidth="1.5" 
        />
        
        {/* Fold shadows */}
        <path d="M 135,380 L 145,412 L 115,385 Z" fill="url(#gold-primary)" />
        <path d="M 365,380 L 355,412 L 385,385 Z" fill="url(#gold-primary)" />

        {/* Text "PUB" beautifully styled along the curved bottom textpath */}
        <text fontStyle="normal" fontWeight="900" fontSize="26" letterSpacing="10" fill="#141318">
          <textPath href="#curve-pub" startOffset="50%" textAnchor="middle">
            PUB
          </textPath>
        </text>
      </g>

      {/* 7. AUTHENTIC GOLD DUST SPARKLES around the Crest for supreme royal aesthetic */}
      <g fill="#fcd34d" opacity="0.6">
        <circle cx="95" cy="120" r="1.5" />
        <circle cx="110" cy="140" r="1" />
        <circle cx="390" cy="130" r="1.5" />
        <circle cx="410" cy="150" r="1" />
        <circle cx="250" cy="50" r="2" />
        <circle cx="230" cy="55" r="1" />
        <circle cx="270" cy="55" r="1" />
        <circle cx="105" cy="300" r="1.5" />
        <circle cx="395" cy="300" r="1.5" />
        <circle cx="150" cy="430" r="1.2" />
        <circle cx="350" cy="430" r="1.2" />
      </g>
    </svg>
  );
}
