'use strict';

const printTools = (() => {
  const core=typeof module==='undefined' ? media : require('./media.js');
  const prompts={
    checklist:'One task per line',
    labels:'One label per line. Use | for line breaks within a label',
    cards:'One question | answer pair per line',
    calendar:'Month in YYYY-MM format'
  };
  const counts={checklist:20,labels:16,cards:6,proof:6};
  const ink='#163046', accent='#087360', line='#bac9d1';

  function monthGrid(value,sunday) {
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)) throw Error('Enter a month as YYYY-MM, for example 2027-02.');
    const [y,m]=value.split('-').map(Number);
    const start=new Date(Date.UTC(y,m-1,1));
    const offset=(start.getUTCDay()+(sunday ? 0 : 6))%7;
    const days=new Date(Date.UTC(y,m,0)).getUTCDate();
    return {start,offset,days};
  }

  function rowsFor(kind,value) {
    if (typeof value!=='string' || !value.trim() || value.length>16000) throw Error('Enter 1 to 16,000 characters.');
    const rows=value.trim().split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean);
    if (rows.length>12*counts[kind]) throw Error('Use up to '+(12*counts[kind])+' entries for 12 pages.');
    return rows.map((row,i)=>{
      const parts=kind==='checklist' ? [row] : row.split('|').map(s=>s.trim());
      if (parts.some(s=>!s) || (kind==='cards' && parts.length!==2) || (kind==='labels' && parts.length>4))
        throw Error('Check entry '+(i+1)+'. '+prompts[kind]+(kind==='labels'?'. Use up to four lines.':'.'));
      return parts;
    });
  }

  function text(ctx,value,x,y,width,size,align='left') {
    ctx.fillStyle=ink;
    ctx.textAlign=align;
    ctx.font=size+'px sans-serif';
    const measured=ctx.measureText(value).width;
    if (measured>width) {
      const reduced=Math.floor(size*width/measured);
      if (reduced<18) throw Error('Shorten the entry starting with “'+value.slice(0,24)+'…” to fit the page.');
      ctx.font=reduced+'px sans-serif';
    }
    ctx.fillText(value,x,y,width);
  }

  function calendar(ctx,w,h,grid,sunday) {
    const {start,offset,days}=grid;
    const title=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'long',timeZone:'UTC',calendar:'gregory'});
    const weekday=new Intl.DateTimeFormat(undefined,{weekday:'short',timeZone:'UTC'});
    text(ctx,title.format(start),64,120,w-128,54);
    const dx=(w-128)/7, dy=(h-284)/6;
    for (let i=0;i<42;i++) {
      const x=64+(i%7)*dx, y=220+Math.floor(i/7)*dy;
      if (i<7) text(ctx,weekday.format(new Date(Date.UTC(2023,0,1+i+(sunday?0:1)))),x+12,195,dx-24,26);
      ctx.strokeRect(x,y,dx,dy);
      if (i>=offset && i<offset+days) text(ctx,String(i-offset+1),x+12,y+38,dx-24,26);
    }
  }

  function stationery(ctx,kind,w,h,rows,page,title) {
    if (kind==='checklist') text(ctx,title || 'Checklist',64,110,w-128,46);
    rows.forEach((parts,i)=>{
      if (kind==='checklist') {
        const y=168+i*((h-230)/20);
        ctx.strokeStyle=accent;
        ctx.strokeRect(65,y,26,26);
        text(ctx,parts[0],116,y+23,w-180,28);
      } else if (kind==='labels') {
        const dx=(w-128)/2, dy=(h-128)/8;
        const x=64+(i%2)*dx, y=64+Math.floor(i/2)*dy;
        ctx.strokeRect(x,y,dx,dy);
        parts.forEach((s,j)=>text(ctx,s,x+dx/2,y+dy/2+9+(j-(parts.length-1)/2)*32,dx-48,26,'center'));
      } else {
        const dx=(w-128)/2, dy=(h-128)/6, y=64+i*dy;
        ctx.strokeRect(64,y,dx*2,dy);
        ctx.setLineDash([8,8]);
        ctx.beginPath(); ctx.moveTo(w/2,y); ctx.lineTo(w/2,y+dy); ctx.stroke();
        ctx.setLineDash([]);
        parts.forEach((s,j)=>text(ctx,s,64+(j+0.5)*dx,y+dy/2+10,dx-48,32,'center'));
      }
    });
    text(ctx,String(page+1),w-64,h-28,100,20,'right');
  }

  function posterGrid(width,height,w,h,span) {
    if (![2,3].includes(span)) throw Error('Choose a poster span of 2 or 3 sheets.');
    const scale=span/Math.max(width/w,height/h);
    const cols=Math.min(span,Math.ceil(width*scale/w)), rows=Math.min(span,Math.ceil(height*scale/h));
    return {cols,rows,scale};
  }

  async function render(kind,input,o) {
    let [w,h]=o.mode==='Letter' ? [1224,1584] : [1190,1684];
    const pages=[], previews=[], perPage=counts[kind];
    const sunday=o.weekStart==='Sunday';
    let items,grid,bitmap,total=1;
    if (kind==='calendar') grid=monthGrid(String(input).trim(),sunday);
    else if (kind==='proof') {
      if (!Array.isArray(input)) throw Error('Choose a list of images.');
      items=core.filesFor(input,o);
    } else if (kind==='poster') {
      const span=o.span ?? 2;
      if (![2,3].includes(span)) throw Error('Choose a poster span of 2 or 3 sheets.');
      ({bitmap}=await core.decode(input));
      if (bitmap.width>bitmap.height) [w,h]=[h,w];
      grid=posterGrid(bitmap.width,bitmap.height,w-96,h-96,span);
      total=grid.cols*grid.rows;
    } else items=rowsFor(kind,input);
    if (items) total=Math.ceil(items.length/perPage);
    try {
      const ctx=core.surface(w,h);
      for (let p=0;p<total;p++) {
        o.check?.();
        ctx.fillStyle='white'; ctx.fillRect(0,0,w,h);
        ctx.strokeStyle=line; ctx.lineWidth=2;
        const rows=items?.slice(p*perPage,(p+1)*perPage);
        if (kind==='calendar') calendar(ctx,w,h,grid,sunday);
        else if (kind==='poster') {
          const col=p%grid.cols, row=Math.floor(p/grid.cols);
          const dx=w-96, dy=h-96;
          ctx.save();
          ctx.beginPath(); ctx.rect(48,48,dx,dy); ctx.clip();
          const width=bitmap.width*grid.scale, height=bitmap.height*grid.scale;
          const left=(grid.cols*dx-width)/2, top=(grid.rows*dy-height)/2;
          ctx.drawImage(bitmap,48+left-col*dx,48+top-row*dy,width,height);
          ctx.restore();
          ctx.strokeRect(48,48,dx,dy);
          text(ctx,'Row '+(row+1)+' of '+grid.rows+'   ·   Column '+(col+1)+' of '+grid.cols,48,h-18,w-96,20);
        } else if (kind==='proof') {
          const dx=(w-96)/2, dy=(h-96)/3;
          for (const [i,file] of rows.entries()) {
            o.check?.();
            const {bitmap:img}=await core.decode(file);
            const x=48+i%2*dx, y=48+Math.floor(i/2)*dy;
            try { core.drawInside(ctx,img,x+16,y+16,dx-32,dy-92); }
            finally { img.close(); }
            ctx.strokeRect(x+16,y+dy-52,24,24);
            text(ctx,file.name,x+54,y+dy-30,dx-70,24);
          }
        } else stationery(ctx,kind,w,h,rows,p,o.sheetTitle?.trim());
        const thumb=core.surface(Math.round(w/4),Math.round(h/4));
        thumb.drawImage(ctx.canvas,0,0,thumb.canvas.width,thumb.canvas.height);
        previews.push(thumb.canvas);
        pages.push(await core.encode(ctx.canvas,'image/jpeg'));
      }
      return {pages:previews,blob:core.makePDF(pages,w/2,h/2),name:kind+'.pdf',
        summary:total+(total===1?' page':' pages')+' · '+(o.mode==='Letter'?'Letter':'A4')};
    } finally { bitmap?.close(); }
  }

  const names=[...Object.keys(prompts),'poster','proof'];
  const handlers=Object.fromEntries(names.map(kind=>['pdf.'+kind,(value,o={})=>render(kind,value,o)]));
  return {handlers,prompts,monthGrid,rowsFor,posterGrid};
})();
if (typeof module !== 'undefined') module.exports=printTools;
