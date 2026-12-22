// npm install @napi-rs/canvas ; node render.cjs > frames.rgba
// Output: 320 x 240 RGBA, 30 fps, 10 seconds
const {createCanvas,loadImage}=require('@napi-rs/canvas')
const {once}=require('node:events')
const canvas=createCanvas(640,480), c=canvas.getContext('2d')
const out=createCanvas(320,240), o=out.getContext('2d')
o.imageSmoothingQuality='high'
const tau=2*Math.PI, {cos,sin,exp}=Math
function smooth(x){
  x=Math.min(1,Math.max(0,x))
  return x*x*(3-2*x)
}
async function render(){
 const layers=await Promise.all(Array.from({length:8},(_,i)=>loadImage(__dirname+'/layer/layer'+(i+1)+'.png')))
 function layer(n,d,x=0,y=0,a=1,angle=0){
   c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha=a
   c.drawImage(layers[n-1],-d/2,-d/2,d,d);c.restore()
 }
 function glow(x,y,r,color){
   let g=c.createRadialGradient(x,y,0,x,y,r)
   g.addColorStop(0,color);g.addColorStop(1,'rgba(0,85,255,0)')
   c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
 }
 for(let f=0;f<300;f++){
   const t=f/30
   const window=(start,end,d)=>smooth((t-start)/d)*smooth((end-t)/d)
   const listen=window(2.25,5.05,.4)
   const voice=(delay)=>[5.12,5.39,5.72,6.28,6.58,6.83,7.14,7.72,8.05,8.42,8.68]
      .reduce((s,b,i)=>s+(.73+.25*cos(i*2.4))*exp(-(((t-delay-b)/.105)**2)),0)
   const pulse=voice(0), breath=sin(tau*t/5)
   const left=window(.65,1.72,.24), right=window(2.34,3.65,.19)
   const x=-10*left+10*right+1.4*sin(tau*t/5), y=-4*left-6*right+1.3*breath
   c.setTransform(2,0,0,2,320,240)
   c.fillStyle='#020613';c.fillRect(-160,-120,320,240)
   glow(0,0,176,'#0a3887')
   glow(0,0,132+9*listen+12*pulse,'#126cff')
   c.globalCompositeOperation='screen'
   for(const start of [2.4,3.55,5.08,6.25,7.68,8.53]){
     let u=(t-start)/1.15
     if(u>0&&u<1) layer(8,228+116*u,0,0,.18*sin(Math.PI*u)*(1-u))
   }
   c.globalCompositeOperation='source-over'
   const size=1+.012*breath+.038*listen+.026*voice(.09)
   layer(1,218*size)
   layer(2,166*size,0,0,1,t*tau/10+.36*listen)
   c.translate(x*.38,y*.38)
   layer(3,159*(1+.022*breath+.05*listen+.09*voice(.055)))
   c.translate(x*.62,y*.62)
   layer(4,92*(1+.03*breath-.075*listen+.11*pulse))
   layer(5,69*(1+.03*breath+.04*listen+.14*pulse))
   layer(6,52*(1+.04*breath+.12*listen+.18*pulse))
   c.globalCompositeOperation='screen'
   glow(13,13,36+8*pulse,'#1768c2')
   c.globalCompositeOperation='source-over'
   layer(7,53+4*listen+10*pulse,14+1.6*breath,14+1.2*cos(tau*t/5))
   c.globalCompositeOperation='screen'
   glow(0,0,100,'rgba(63,153,255,'+(.06+.14*listen+.23*pulse)+')')
   c.globalCompositeOperation='source-over'
   c.fillStyle='rgba(1,9,31,0.045)'
   for(let row=0;row<240;row+=2)c.fillRect(-180,row-120-y,360,1)
   o.drawImage(canvas,0,0,320,240)
   if(!process.stdout.write(Buffer.from(o.getImageData(0,0,320,240).data)))await once(process.stdout,'drain')
 }
}
render()
