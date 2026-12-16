'use strict';

const photoTools = (() => {
  const core = typeof module === 'undefined' ? media : require('./media.js');
  const names = ['trim','key','matte','dither','levels','balance','median','reflection','repeat','splash'];

  function integer(value, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) throw Error('Choose a whole number from ' + min + ' to ' + max + '.');
    return value;
  }

  function bounds(data, w, h, cutoff) {
    let left=w, top=h, right=-1, bottom=-1;
    for (let i=3; i<data.length; i+=4) {
      if (data[i]<=cutoff) continue;
      const x=(i>>2)%w, y=Math.floor((i>>2)/w);
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
    if (right<0) throw Error('No pixels above the opacity cutoff.');
    return [left,top,right-left+1,bottom-top+1];
  }

  function gains(data, levels) {
    const low=[255,255,255], high=[0,0,0], sum=[0,0,0];
    for (let i=0; i<data.length; i+=4) {
      if (!data[i+3]) continue;
      for (let k=0; k<3; k++) {
        low[k]=Math.min(low[k],data[i+k]);
        high[k]=Math.max(high[k],data[i+k]);
        sum[k]+=data[i+k]*data[i+3];
      }
    }
    const target=(sum[0]+sum[1]+sum[2])/3;
    return sum.map((v,k) => {
      if (!levels) return [0,v ? target/v : 1];
      return high[k]>low[k] ? [low[k],255/(high[k]-low[k])] : [0,1];
    });
  }

  async function pixels(kind, data, w, h, o) {
    const color=o.pickColor ?? '#ffffff';
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error('Choose a hex color.');
    const [r,g,b]=color.slice(1).match(/../g).map(v=>parseInt(v,16));
    const tolerance=integer(o.tolerance ?? 30,0,255);
    const adjust=['levels','balance'].includes(kind) && gains(data,kind==='levels');
    const original=kind==='median' && data.slice();
    const window9=new Uint8Array(9);
    let errors=new Float32Array(w+2), next=new Float32Array(w+2);
    for (let y=0; y<h; y++) {
      if (y && y%128===0) {
        await new Promise(done=>setTimeout(done,0));
        o.check?.();
      }
      for (let x=0; x<w; x++) {
        const i=(y*w+x)*4;
        if (!data[i+3]) continue;
        if (adjust) {
          for (let k=0; k<3; k++) data[i+k]=(data[i+k]-adjust[k][0])*adjust[k][1];
        } else if (original) {
          if (!x || !y || x===w-1 || y===h-1) continue;
          for (let k=0; k<3; k++) {
            let j=0;
            for (let dy=-1; dy<=1; dy++) for (let dx=-1; dx<=1; dx++) {
              const p=i+4*(dy*w+dx);
              window9[j++]=original[p+3] ? original[p+k] : original[i+k];
            }
            data[i+k]=window9.sort()[4];
          }
        } else {
          const luma=0.2126*data[i]+0.7152*data[i+1]+0.0722*data[i+2];
          if (kind==='dither') {
            const value=luma+errors[x+1], tone=value>=128 ? 255 : 0;
            const err=(value-tone)/16;
            errors[x+2]+=7*err;
            next[x]+=3*err; next[x+1]+=5*err; next[x+2]+=err;
            data[i]=data[i+1]=data[i+2]=tone;
          } else {
            const match=Math.max(Math.abs(data[i]-r),Math.abs(data[i+1]-g),Math.abs(data[i+2]-b))<=tolerance;
            if (kind==='key' && match) data[i+3]=0;
            if (kind==='splash' && !match) data[i]=data[i+1]=data[i+2]=luma;
          }
        }
      }
      if (kind==='dither') {
        [errors,next]=[next,errors];
        next.fill(0);
      }
    }
  }

  async function render(kind,file,o) {
    const {bitmap}=await core.decode(file);
    try {
      o.check?.();
      const {width:w,height:h}=bitmap;
      const tiles=kind==='repeat' ? integer(o.tiles ?? 3,2,6) : 1;
      const extra=kind==='reflection' ? Math.ceil(h*integer(o.reflectPct ?? 50,10,100)/100) : 0;
      const W=w*tiles, H=h*tiles+extra;
      core.fitImage(W,H,8192,8192);
      let ctx=core.surface(W,H);
      if (kind==='matte') {
        if (!/^#[0-9a-f]{6}$/i.test(o.pickColor ?? '#ffffff')) throw Error('Choose a hex color.');
        ctx.fillStyle=o.pickColor ?? '#ffffff';
        ctx.fillRect(0,0,w,h);
      }
      if (extra) {
        ctx.save();
        ctx.translate(0,2*h); ctx.scale(1,-1);
        ctx.drawImage(bitmap,0,0);
        ctx.restore();
        const fade=ctx.createLinearGradient(0,h,0,H);
        fade.addColorStop(0,'rgba(0,0,0,.55)'); fade.addColorStop(1,'transparent');
        ctx.globalCompositeOperation='destination-in';
        ctx.fillStyle=fade; ctx.fillRect(0,h,w,extra);
        ctx.globalCompositeOperation='source-over';
      }
      for (let y=0; y<tiles; y++) for (let x=0; x<tiles; x++) ctx.drawImage(bitmap,x*w,y*h);
      if (kind==='trim') {
        const [x,y,cw,ch]=bounds(ctx.getImageData(0,0,w,h).data,w,h,integer(o.cutoff ?? 0,0,254));
        ctx=core.surface(cw,ch);
        ctx.drawImage(bitmap,x,y,cw,ch,0,0,cw,ch);
      } else if (!['matte','repeat','reflection'].includes(kind)) {
        const frame=ctx.getImageData(0,0,w,h);
        await pixels(kind,frame.data,w,h,o);
        ctx.putImageData(frame,0,0);
      }
      o.check?.();
      const canvas=ctx.canvas;
      return {canvas,blob:await core.encode(canvas),name:kind+'.png',summary:canvas.width+' × '+canvas.height+' px'};
    } finally { bitmap.close(); }
  }

  const handlers=Object.fromEntries(names.map(kind=>['image.'+kind,(file,o={})=>render(kind,file,o)]));
  return {handlers,pixels,bounds};
})();
if (typeof module !== 'undefined') module.exports=photoTools;
