
const fs=require("fs"),path=require("path")
const D0=new Function(fs.readFileSync(path.join("overlay","Drift.js"),"utf8").replace(/^\.pragma library\s*/,"")+";return {rebuild}")()
const DD=require("../overlay/DriftDraw.mjs"),D={rebuild:D0.rebuild,paths:DD.paths}
const w=230,h=150,bases=[],nbL=[],nbR=[]
for(let r=5;r<h;r+=3)for(let c=0;c<w;c++){if((c+r)%37<4)continue;bases.push(r*w+c);nbL.push(c&&(c-1+r)%37>=4?r*w+c-1:-1);nbR.push(c<w-1&&(c+1+r)%37>=4?r*w+c+1:-1)}
const S=D.rebuild(null,{w,h,bases,nbL,nbR});for(const b of bases){S.depth[b]=3+(b%7);S.active.push(b)}
let t=Date.now(),N=20,len=0;for(let i=0;i<N;i++)len=D.paths(S,8,16).fill.length
console.log(bases.length+" snowy cells: "+((Date.now()-t)/N).toFixed(1)+" ms per rebuild, "+(len/1024|0)+" KB path")
