'use strict';

const media = (() => {
  function fitImage(w, h, maxWidth, maxHeight) {
    if (![w,h,maxWidth,maxHeight].every(n => Number.isInteger(n) && n >= 1 && n <= 8192))
      throw Error('Use whole dimensions between 1 and 8192 pixels.');
    if (w*h > 12000000) throw Error('Choose an image up to 12 megapixels.');
    const scale = Math.min(1,maxWidth/w,maxHeight/h);
    return [w,h].map(n => Math.max(1,Math.round(n*scale)));
  }

  async function decode(file) {
    if (!file || !file.size || file.size > 12*1024*1024) throw Error('Choose a PNG up to 12 MiB.');
    const data = new DataView(await file.arrayBuffer());
    if (data.byteLength < 33 || data.getUint32(0) !== 0x89504e47 ||
        data.getUint32(4) !== 0x0d0a1a0a || data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452)
      throw Error('Choose a valid PNG image.');
    fitImage(data.getUint32(16), data.getUint32(20), 8192, 8192);
    let complete = false;
    for (let pos = 8; pos+12 <= data.byteLength;) {
      const type = data.getUint32(pos+4), length = data.getUint32(pos);
      if (type === 0x6163544c) throw Error('Animated PNGs are unsupported.');
      pos += 12 + length;
      if (type === 0x49454e44) {
        complete = length === 0 && pos === data.byteLength;
        break;
      }
    }
    if (!complete) throw Error('Incomplete PNG or unexpected trailing data.');
    return createImageBitmap(file,{imageOrientation:'from-image'});
  }

  function surface(w,h,white=false) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Insufficient memory for preview.');
    ctx.imageSmoothingQuality = 'high';
    if (white) {
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,w,h);
    }
    return ctx;
  }

  async function encode(canvas, type='image/png', quality=0.93) {
    const blob = await new Promise(done => canvas.toBlob(done,type,quality));
    if (!blob || blob.type !== type) throw Error('Export failed. Try smaller dimensions.');
    return blob;
  }

  function palette(bitmap) {
    const ctx = surface(...fitImage(bitmap.width,bitmap.height,256,256));
    const {width,height} = ctx.canvas;
    ctx.drawImage(bitmap,0,0,width,height);
    const pixels = ctx.getImageData(0,0,width,height).data;
    const bins = new Map();
    for (let i=0;i<pixels.length;i+=4) {
      const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
      if (pixels[i+3]<128) continue;
      const key = (r>>4)*256 + (g>>4)*16 + (b>>4);
      const bin = bins.get(key) || [0,0,0,0];
      bin[0]++; bin[1]+=r; bin[2]+=g; bin[3]+=b;
      bins.set(key,bin);
    }
    if (!bins.size) throw Error('No sufficiently opaque colors found.');
    const colors = [...bins.values()].sort((a,b)=>b[0]-a[0]).slice(0,6).map(([n,...rgb]) =>
      '#' + rgb.map(v=>Math.round(v/n).toString(16).padStart(2,'0')).join(''));
    return {colors,blob:new Blob([colors.join('\n')],{type:'text/plain'}),name:'palette.txt',
      summary:colors.length+' dominant colors'};
  }

  async function image(id,file,o) {
    const bitmap = await decode(file);
    try {
      const {width:w,height:h} = bitmap;
      if (id === 'image.palette') return palette(bitmap);
      const jpeg = id === 'image.convert';
      let W=w, H=h, x=0, y=0, sw=w, sh=h;
      if (id === 'image.resize') [W,H] = fitImage(w,h,o.width,o.height);
      if (id === 'image.crop') {
        const ratio = {'Square':1,'Landscape 16:9':16/9,'Portrait 4:5':4/5}[o.mode];
        W = sw = Math.max(1,Math.min(w,Math.round(h*ratio)));
        H = sh = Math.max(1,Math.min(h,Math.round(w/ratio)));
        x = Math.floor((w-sw)/2); y = Math.floor((h-sh)/2);
      }
      const transform = id === 'image.transform';
      if (transform && ['Right 90°','Left 90°'].includes(o.mode)) [W,H] = [h,w];
      const ctx = surface(W,H,jpeg);
      if (transform) {
        ctx.translate(W/2,H/2);
        if (o.mode === 'Mirror horizontal') ctx.scale(-1,1);
        else if (o.mode === 'Mirror vertical') ctx.scale(1,-1);
        else ctx.rotate(Math.PI * {'Right 90°':0.5,'Left 90°':-0.5,'Turn 180°':1}[o.mode]);
        ctx.translate(-w/2,-h/2);
      }
      if (id === 'image.adjust') {
        if (![o.light,o.contrast,o.saturation].every(n=>Number.isInteger(n)&&n>=0&&n<=200))
          throw Error('Adjustments must be whole percentages from 0 to 200.');
        ctx.filter = 'brightness('+o.light+'%) contrast('+o.contrast+'%) saturate('+o.saturation+'%)';
      }
      ctx.drawImage(bitmap,x,y,sw,sh,0,0,transform?w:W,transform?h:H);
      const blob = jpeg ? await encode(ctx.canvas,'image/jpeg',Number(o.mode)/100) : await encode(ctx.canvas);
      const name = {'image.resize':'resized.png','image.crop':'cropped.png','image.adjust':'adjusted.png',
        'image.transform':'transformed.png','image.convert':'converted.jpg'}[id];
      return {canvas:ctx.canvas,blob,name,summary:w+' × '+h+' → '+W+' × '+H+' px'};
    } finally { bitmap.close(); }
  }

  function filesFor(files,o) {
    if (!files?.length || files.length>12) throw Error('Choose 1 to 12 PNGs.');
    if (files.reduce((n,f)=>n+f.size,0)>48*1024*1024) throw Error('Selection exceeds 48 MiB.');
    return o.order === 'Filename' ? [...files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})) : files;
  }

  function drawInside(ctx,bitmap,x,y,w,h) {
    const scale = Math.min(w/bitmap.width,h/bitmap.height);
    const dw = bitmap.width*scale, dh = bitmap.height*scale;
    ctx.drawImage(bitmap,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
  }

  async function contact(files,o) {
    const list = filesFor(files,o);
    const cols = Math.min(Number(o.mode),list.length);
    const ctx = surface(cols*400,Math.ceil(list.length/cols)*340,true);
    ctx.fillStyle = '#192643';
    ctx.font = '18px sans-serif';
    for (const [i,file] of list.entries()) {
      o.check?.();
      const bitmap = await decode(file);
      const x = (i%cols)*400, y = Math.floor(i/cols)*340;
      try { drawInside(ctx,bitmap,x+16,y+16,368,270); }
      finally { bitmap.close(); }
      ctx.fillText(file.name,x+16,y+316,368);
    }
    return {canvas:ctx.canvas,blob:await encode(ctx.canvas),name:'contact.png',summary:list.length+' thumbnails'};
  }

  // Each page uses one JPEG stream. Only fixed ASCII syntax enters the PDF structure.
  function makePDF(pages,w,h) {
    const parts = [], offsets = [0];
    let size = 0;
    function add(chunk) {
      parts.push(chunk);
      size += typeof chunk === 'string' ? chunk.length : chunk.size;
    }
    function object(body) {
      offsets.push(size);
      add(offsets.length-1+' 0 obj\n');
      for (const part of body) add(part);
      add('\nendobj\n');
    }
    add('%PDF-1.4\n');
    object(['<< /Type /Catalog /Pages 2 0 R >>']);
    const refs = pages.map((_,i)=>(3+i*3)+' 0 R').join(' ');
    object(['<< /Type /Pages /Count '+pages.length+' /Kids ['+refs+'] >>']);
    pages.forEach((jpeg,i) => {
      const id = 3+i*3;
      object(['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h+'] /Contents '+(id+1)+
        ' 0 R /Resources << /XObject << /Im '+(id+2)+' 0 R >> >> >>']);
      const paint = 'q '+w+' 0 0 '+h+' 0 0 cm /Im Do Q';
      object(['<< /Length '+paint.length+' >>\nstream\n',paint,'\nendstream']);
      object(['<< /Type /XObject /Subtype /Image /Width '+w*2+' /Height '+h*2+
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.size+
        ' >>\nstream\n',jpeg,'\nendstream']);
    });
    const xref = size;
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const pos of offsets.slice(1)) add(String(pos).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function wrapText(ctx,text,width) {
    const lines = [];
    const segments = new Intl.Segmenter(undefined,{granularity:'grapheme'});
    for (const para of text.split(/\r\n?|\n/)) {
      let line = '';
      for (const {segment} of segments.segment(para)) {
        if (line && ctx.measureText(line+segment).width>width) {
          const space = line.lastIndexOf(' ');
          lines.push(space>0 ? line.slice(0,space) : line);
          line = space>0 ? line.slice(space+1) : '';
          if (ctx.measureText(line+segment).width>width) {
            lines.push(line);
            line = '';
          }
        }
        line += segment;
      }
      lines.push(line);
      if (lines.length>600) throw Error('Too many lines. Shorten the document.');
    }
    return lines;
  }

  async function pdf(input,o,images) {
    if (images) {
      if (!Array.isArray(input)) throw Error('Choose a list of PNGs.');
      input = filesFor(input,o);
    } else {
      if (typeof input !== 'string' || input.length>16000) throw Error('Use up to 16,000 UTF-16 units.');
      if (!input.trim()) throw Error('Enter text to create a PDF.');
    }
    const [w,h] = o.mode==='Letter' ? [612,792] : [595,842];
    const pages = [], previews = [];
    const ctx = surface(2*w,2*h,true);
    const advance = 38, rows = Math.floor((2*h-144)/advance);
    ctx.font = '26px sans-serif';
    const items = images ? input : wrapText(ctx,input,2*w-144);
    const count = images ? items.length : Math.ceil(items.length/rows);
    if (count>12) throw Error('A PDF may contain up to 12 pages.');
    for (let i=0;i<count;i++) {
      o.check?.();
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,2*w,2*h);
      if (images) {
        const bitmap = await decode(items[i]);
        try { drawInside(ctx,bitmap,48,48,2*w-96,2*h-96); }
        finally { bitmap.close(); }
      } else {
        ctx.fillStyle = '#172640';
        ctx.direction = o.direction==='Right to left' ? 'rtl':'ltr';
        items.slice(i*rows,(i+1)*rows).forEach((line,j) =>
          ctx.fillText(line,ctx.direction==='rtl'?2*w-72:72,100+j*advance,2*w-144));
      }
      const preview = surface(Math.round(w/2),Math.round(h/2));
      preview.drawImage(ctx.canvas,0,0,preview.canvas.width,preview.canvas.height);
      previews.push(preview.canvas);
      pages.push(await encode(ctx.canvas,'image/jpeg'));
    }
    return {pages:previews,blob:makePDF(pages,w,h),name:images?'images.pdf':'text.pdf',
      summary:count+(count===1?' page':' pages')+' · '+o.mode};
  }

  const handlers = {
    'image.contact':contact,
    'pdf.images':(files,o)=>pdf(files,o,true),
    'pdf.text':(text,o)=>pdf(text,o,false)
  };
  for (const id of ['image.resize','image.crop','image.transform','image.convert','image.adjust','image.palette'])
    handlers[id] = (file,o)=>image(id,file,o);
  return {handlers,fitImage};
})();
if (typeof module !== 'undefined') module.exports = media;
