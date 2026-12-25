const { chromium } = require('playwright'); const fs=require('fs');
const uri=f=>'data:image/png;base64,'+fs.readFileSync(__dirname+'/'+f).toString('base64');
const L=[['S',64,178,79,244],['U',200,323,83,244],['R',351,477,83,242],['A',476,623,83,242],['J',623,723,83,244],['M',40,181,279,433],['O',197,325,276,436],['B',341,458,280,434],['I',474,516,280,434],['L',537,636,280,434],['E',649,754,278,432]];
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1120,height:1450}});
await p.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="1120" height="1450" viewBox="0 0 1120 1450">
<defs><linearGradient id="g" x2="1"><stop stop-color="#1c171e"/><stop offset=".5" stop-color="#1d151d"/><stop offset="1" stop-color="#14151c"/></linearGradient>
<linearGradient id="f" x2="0" y2="1"><stop stop-color="#0a0c18"/><stop offset="1" stop-color="#060812"/></linearGradient></defs>
<image href="${uri('straight.png')}" width="1120" height="1450"/>
<rect x="0" y="0" width="1120" height="12" fill="url(#g)"/><rect x="0" y="50" width="1120" height="409" fill="url(#g)"/><rect x="815" y="0" width="305" height="60" fill="url(#g)"/><rect x="0" y="0" width="14" height="584" fill="#1c171e"/><rect x="1076" y="440" width="44" height="140" fill="#14151c"/>
<svg x="780" y="60" width="300" height="390"><defs><clipPath id="c"><path d="M12 47a34 34 0 0 1 34-34H258a30 30 0 0 1 30 30V350a30 30 0 0 1-30 30H46a34 34 0 0 1-34-30z"/></clipPath></defs><g clip-path="url(#c)"><image href="${uri('p.png')}" width="300" height="390"/></g>
<rect x="14" y="17" width="88" height="98" rx="27" fill="#d9d9dc" stroke="#bcbcc2" stroke-width="1.5"/>
${[[40,45],[40,90],[79,66]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="17" fill="#8d8d96"/><circle cx="${x}" cy="${y}" r="14.500" fill="#0c0d13"/><circle cx="${x}" cy="${y}" r="6" fill="#232838"/><circle cx="${x-4}" cy="${y-5}" r="2" fill="#8fa0c0"/>`).join('')}
<circle cx="80" cy="36" r="6" fill="#f6f3ea"/><circle cx="80" cy="97" r="6" fill="#16171d"/>
<rect x="173" y="25" width="47" height="15" rx="7.500" fill="#07080c"/></svg>
<g id="t" fill="#e9e8f8" stroke="#e9e8f8" font-family="Liberation Sans" font-weight="700" font-size="200">${L.map(l=>`<text data-b="${l.slice(1)}" stroke-width="13" stroke-linejoin="miter">${l[0]}</text>`).join('')}</g>
<g fill="#f1f1f8"><text id="n" x="857" y="42" font-family="Liberation Sans" font-weight="700" font-size="35" textLength="200" lengthAdjust="spacingAndGlyphs">9516533556</text>
<path transform="translate(826 14) scale(1.2)" d="M6.6 1.200 9.200 6.800 6.400 9.200c1.200 3 3.600 5.600 6.600 7.200l2.600-2.600 5.600 3-1 4.800c-.2.900-1 1.500-1.900 1.400C8.800 22 1.600 14.400 1 5.400c0-1 .6-1.800 1.500-2z"/></g>
</svg>`);
await p.evaluate(()=>{for(const t of document.querySelectorAll('#t text')){const [x0,x1,y0,y1]=t.dataset.b.split(',').map(Number);
 // glyph ink from a canvas
 const c=document.createElement('canvas').getContext('2d');c.font='700 200px Liberation Sans';const m=c.measureText(t.textContent);const l=-m.actualBoundingBoxLeft-6.5,r=m.actualBoundingBoxRight+6.5,u=-m.actualBoundingBoxAscent-6.5,d=m.actualBoundingBoxDescent+6.5;
 const sx=(x1-x0)/(r-l),sy=(y1-y0)/(d-u);t.setAttribute('transform',`translate(${x0-l*sx} ${y0-u*sy}) scale(${sx} ${sy})`)}});
await p.screenshot({path:__dirname+'/signed.png'});await b.close()})();
