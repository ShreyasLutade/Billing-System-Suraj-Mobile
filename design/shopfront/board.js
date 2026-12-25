// The board as a light box on the shop's wall: frame, depth, shadow and the glow behind it.
const { chromium } = require('playwright'); const fs = require('fs'); const D = __dirname + '/';
const uri = 'data:image/png;base64,' + fs.readFileSync(D + 'front.png').toString('base64');
const W = 1120, WALL = 612, CUT = 638, H = WALL + 1370 - CUT, bw = 968, bh = Math.round(bw * 582 / 1120), bx = (W - bw) / 2, by = 54;
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: W, height: H } });
await p.setContent(`<style>body{margin:0;background:#0b141b}div{position:absolute}
.wall{inset:0 0 auto;height:${WALL}px;background:repeating-linear-gradient(90deg,transparent 0 276px,#05090d 276px 279px,#ffffff0c 279px 280px),linear-gradient(#26343d,#18232b 45%,#0f171d)}
.cap{left:0;right:0;top:0;height:20px;background:linear-gradient(#5d6c75,#2b3840 40%,#121a20);box-shadow:0 10px 18px #0009}
.glow{left:${bx - 6}px;top:${by - 6}px;width:${bw + 12}px;height:${bh + 12}px;border-radius:16px;box-shadow:0 0 34px 10px #dfe6ffb0,0 0 80px 26px #b9c8ff55}
.drop{left:${bx + 10}px;top:${by + 30}px;width:${bw - 20}px;height:${bh + 14}px;background:#000;filter:blur(16px);opacity:.75}
.side{left:${bx - 11}px;top:${by - 11}px;width:${bw + 22}px;height:${bh + 36}px;border-radius:13px;background:linear-gradient(#8d99a1,#3a454d 93%,#161d22 95.500%,#090d10)}
.frame{left:${bx - 11}px;top:${by - 11}px;width:${bw + 22}px;height:${bh + 22}px;border-radius:13px;background:linear-gradient(100deg,#eef2f5,#98a4ac 22%,#d9e0e5 48%,#7d8991 74%,#c6cfd5)}
.face{left:${bx}px;top:${by}px;width:${bw}px;height:${bh}px;border-radius:4px;background:url(${uri}) 0 0/${bw}px auto;box-shadow:0 0 0 2px #06090c}
.shine{left:${bx}px;top:${by}px;width:${bw}px;height:${bh}px;border-radius:4px;background:radial-gradient(70% 90% at 50% 40%,#ffffff12,transparent),linear-gradient(112deg,#ffffff1c 0,#ffffff08 26%,transparent 26.300%);box-shadow:inset 0 0 26px #0008}
.shop{left:0;top:${WALL}px;width:${W}px;height:${H - WALL}px;background:url(${uri}) 0 -${CUT}px}
.under{left:0;top:${WALL}px;width:${W}px;height:46px;background:linear-gradient(#000c,transparent)}</style>
<div class=wall></div><div class=cap></div><div class=drop></div><div class=glow></div><div class=side></div><div class=frame></div><div class=face></div><div class=shine></div><div class=shop></div><div class=under></div>`);
await p.waitForTimeout(500); await p.screenshot({ path: D + 'shop.png' }); console.log(W, H, WALL / H); await b.close(); })();
