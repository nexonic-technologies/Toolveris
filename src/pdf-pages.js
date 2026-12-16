'use strict';

// This function is also the worker boundary. Keep its dependencies inside it.
function pageEngine() {
  const MiB=1024*1024, maxPages=200, maxObjects=20000;
  const fail=message=>{ throw Error(message); };
  const invalid=()=>fail('Invalid or unsupported PDF structure. Try exporting a fresh, static PDF.');
  const number=(n,max=Number.MAX_SAFE_INTEGER)=>{
    if (!Number.isSafeInteger(n) || n<0 || n>max) invalid();
    return n;
  };
  function binary(bytes) {
    let s='';
    for (let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return s;
  }
  function bytes(s) {
    const data=new Uint8Array(s.length);
    for (let i=0;i<s.length;i++) data[i]=s.charCodeAt(i);
    return data;
  }
  const white=/[\0\t\n\f\r ]/;
  const delimiter=/[\0\t\n\f\r ()<>[\]{}/%]/;
  const dict=v=>v instanceof Map ? v : invalid();
  const key=(d,k)=>dict(d).get('/'+k);
  const ref=(id,gen=0)=>({id,gen});

  function reader(s,pos,budget) {
    function skip() {
      while (pos<s.length) {
        if (white.test(s[pos])) pos++;
        else if (s[pos]==='%') {
          while (pos<s.length && s[pos]!=='\r' && s[pos]!=='\n') pos++;
        } else break;
      }
    }
    function word() {
      skip();
      const start=pos;
      while (pos<s.length && !delimiter.test(s[pos])) pos++;
      if (start===pos || pos-start>128) invalid();
      return s.slice(start,pos);
    }
    const uint=()=>number(Number(word()));
    function value(depth=0) {
      if (depth>48 || --budget.tokens<0) fail('PDF object complexity limit exceeded.');
      skip();
      const start=pos, c=s[pos++];
      if (c==='<' && s[pos]==='<') {
        pos++;
        const d=new Map();
        for (;;) {
          skip();
          if (s.startsWith('>>',pos)) {pos+=2;return d;}
          if (s[pos]!=='/') invalid();
          const name=value(depth+1);
          if (d.has(name)) invalid();
          d.set(name,value(depth+1));
        }
      }
      if (c==='[') {
        const a=[];
        for (;;) {
          skip();
          if (s[pos]===']') {pos++;return a;}
          a.push(value(depth+1));
        }
      }
      if (c==='/') {
        while (pos<s.length && !delimiter.test(s[pos])) pos++;
        if (pos-start>512) invalid();
        return s.slice(start,pos).replace(/#([0-9a-f]{2})/gi,(part,hex)=>{
          const ch=String.fromCharCode(parseInt(hex,16));
          return /[a-z0-9_.-]/i.test(ch) ? ch : part;
        });
      }
      if (c==='(') {
        let nesting=1;
        while (pos<s.length && nesting) {
          const ch=s[pos++];
          if (ch==='\\') pos++;
          else if (ch==='(') nesting++;
          else if (ch===')') nesting--;
        }
        if (nesting) invalid();
        return s.slice(start,pos);
      }
      if (c==='<') {
        const end=s.indexOf('>',pos);
        if (end<0 || /[^a-f0-9\s]/i.test(s.slice(pos,end))) invalid();
        pos=end+1;
        return s.slice(start,pos);
      }
      pos=start;
      const token=word();
      if (['true','false','null'].includes(token)) return token;
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) invalid();
      const n=Number(token);
      if (!Number.isFinite(n) || Math.abs(n)>1e15) invalid();
      if (/^\d+$/.test(token)) {
        const saved=pos;
        skip();
        if (/[0-9]/.test(s[pos])) {
          const gen=word();
          skip();
          if (/^\d+$/.test(gen) && s[pos]==='R' && (pos+1===s.length || delimiter.test(s[pos+1]))) {
            pos++;
            return ref(number(n),number(Number(gen),65535));
          }
        }
        pos=saved;
      }
      return n;
    }
    function streamStart() {
      if (s[pos]==='\r') pos++;
      if (s[pos++]!=='\n') invalid();
      return pos;
    }
    return {word,uint,value,streamStart};
  }

  async function decodeIndex(d,budget) {
    let data=d.stream;
    if (!data) invalid();
    let filter=key(d,'Filter'), params=key(d,'DecodeParms');
    if (Array.isArray(filter) && filter.length===1) filter=filter[0];
    if (Array.isArray(params)) params=params[0];
    if (filter) {
      if (filter!=='/FlateDecode') fail('Unsupported PDF index compression.');
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
      const parts=[];
      for await (const chunk of stream) {
        budget.inflated-=chunk.length;
        if (budget.inflated<0) fail('Compressed PDF index exceeds 12 MiB.');
        parts.push(chunk);
      }
      data=new Uint8Array(await new Blob(parts).arrayBuffer());
    }
    const predictor=params && params!=='null' ? key(params,'Predictor') ?? 1 : 1;
    if (predictor===1) return data;
    const width=number(key(params,'Columns'),32);
    if (!width || predictor<10 || predictor>15 || data.length%(width+1)) invalid();
    const out=new Uint8Array(data.length/(width+1)*width);
    let j=0;
    for (let i=0;i<data.length;) {
      const mode=data[i++];
      if (mode>2) fail('Unsupported PDF index predictor.');
      for (let k=0;k<width;k++,j++) {
        const prev=mode===2 ? out[j-width] : mode===1 && k ? out[j-1] : 0;
        out[j]=data[i++]+(prev || 0);
      }
    }
    return out;
  }

  async function parse(data,budget={tokens:400000,inflated:12*MiB}) {
    const s=binary(data);
    if (!/^%PDF-(1\.[0-7]|2\.0)/.test(s)) fail('Choose a PDF with a valid header.');
    const end=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-2048));
    if (!end) invalid();
    const offset=number(Number(end[1]),data.length-1);
    const index=new Map(), objects=new Map(), busy=new Set();
    const add=(id,entry)=>{
      if (!id || index.has(id) || index.size>=maxObjects) invalid();
      index.set(id,entry);
    };
    function indirect(at,id,gen) {
      const r=reader(s,at,budget);
      const actual=r.uint(), generation=r.uint();
      if ((id!==undefined && (actual!==id || generation!==gen)) || r.word()!=='obj') invalid();
      const v=r.value();
      let marker=r.word();
      if (marker==='stream') {
        const size=number(resolve(key(v,'Length')),data.length);
        // Locate the stream EOL without skipping any binary whitespace.
        const start=r.streamStart();
        if (start+size>data.length) invalid();
        v.stream=data.subarray(start,start+size);
        const tail=reader(s,start+size,budget);
        if (tail.word()!=='endstream') invalid();
        marker=tail.word();
      }
      if (marker!=='endobj') invalid();
      return v;
    }
    function resolve(v) {
      if (v?.id===undefined) return v;
      const entry=index.get(v.id);
      if (!entry || entry.gen!==v.gen || busy.has(v.id) || busy.size>48) invalid();
      if (objects.has(v.id)) return objects.get(v.id);
      if (entry.at===undefined) invalid();
      busy.add(v.id);
      const item=indirect(entry.at,v.id,v.gen);
      busy.delete(v.id);
      objects.set(v.id,item);
      return item;
    }
    let trailer;
    if (s.startsWith('xref',offset)) {
      const r=reader(s,offset,budget);
      r.word();
      let count=0;
      for (;;) {
        const token=r.word();
        if (token==='trailer') break;
        const first=number(Number(token)), n=r.uint();
        if (!n || (count+=n)>maxObjects+1) invalid();
        for (let i=0;i<n;i++) {
          const at=r.uint(), gen=r.uint(), type=r.word();
          if (type==='n') add(first+i,{at:number(at,data.length-1),gen});
          else if (type!=='f') invalid();
        }
      }
      trailer=dict(r.value());
    } else {
      trailer=dict(indirect(offset));
      if (key(trailer,'Type')!=='/XRef') invalid();
      const widths=key(trailer,'W'), ranges=key(trailer,'Index') || [0,key(trailer,'Size')];
      if (!Array.isArray(widths) || widths.length!==3 || !Array.isArray(ranges) || ranges.length%2) invalid();
      widths.forEach(n=>number(n,8));
      const raw=await decodeIndex(trailer,budget);
      let p=0, total=0;
      function field(n) {
        let result=0;
        while (n--) result=result*256+raw[p++];
        return number(result);
      }
      for (let i=0;i<ranges.length;i+=2) {
        const first=number(ranges[i]), n=number(ranges[i+1]);
        if ((total+=n)>maxObjects+1) invalid();
        for (let j=0;j<n;j++) {
          const type=widths[0]?field(widths[0]):1, a=field(widths[1]), b=field(widths[2]);
          if (type===1) add(first+j,{at:number(a,data.length-1),gen:b});
          else if (type===2) add(first+j,{container:a,slot:b,gen:0});
          else if (type!==0) invalid();
        }
      }
      if (p!==raw.length) invalid();
    }
    if (key(trailer,'Encrypt')) fail('Encrypted PDFs are not supported.');
    if (trailer.has('/Prev') || trailer.has('/XRefStm')) fail('Export a single-revision PDF first. Incremental or hybrid files are unsupported.');
    const packed=new Set([...index.values()].map(e=>e.container).filter(n=>n!==undefined));
    for (const id of packed) {
      const stream=resolve(ref(id));
      if (key(stream,'Type')!=='/ObjStm') invalid();
      const raw=binary(await decodeIndex(stream,budget));
      const n=number(key(stream,'N'),maxObjects), first=number(key(stream,'First'),raw.length);
      const r=reader(raw,0,budget);
      for (let i=0;i<n;i++) {
        const oid=r.uint(), start=first+r.uint(), entry=index.get(oid);
        if (entry?.container!==id || entry.slot!==i || start>=raw.length) invalid();
        objects.set(oid,reader(raw,start,budget).value());
      }
    }
    const catalog=resolve(key(trailer,'Root'));
    if (key(catalog,'Type')!=='/Catalog') invalid();
    if (['AcroForm','Perms','OCProperties','Collection','NeedsRendering'].some(k=>key(catalog,k)))
      fail('Forms, signatures, layers and portfolios are unsupported. Use a static PDF.');
    const pages=[], seen=new Set();
    function box(v) {
      const a=resolve(v);
      if (!Array.isArray(a) || a.length!==4) invalid();
      const b=a.map(resolve);
      if (b.some(n=>!Number.isFinite(n) || Math.abs(n)>1000000) || b[2]<=b[0] || b[3]<=b[1]) invalid();
      return b;
    }
    function walk(ptr,inherited,depth) {
      if (depth>48 || seen.has(ptr?.id) || pages.length>=maxPages) fail('Invalid page tree or more than 200 pages.');
      seen.add(ptr?.id);
      const d=resolve(ptr), attrs={...inherited};
      for (const k of ['MediaBox','CropBox','Resources','Rotate']) if (key(d,k)!==undefined) attrs[k]=key(d,k);
      if (key(d,'Type')==='/Pages') {
        const kids=resolve(key(d,'Kids')), before=pages.length;
        if (!Array.isArray(kids) || !kids.length) invalid();
        for (const child of kids) walk(child,attrs,depth+1);
        if (pages.length-before!==resolve(key(d,'Count'))) invalid();
        return;
      }
      if (key(d,'Type')!=='/Page') invalid();
      const media=box(attrs.MediaBox), crop=attrs.CropBox ? box(attrs.CropBox) : media.slice();
      const angle=resolve(attrs.Rotate) ?? 0;
      if (!Number.isSafeInteger(angle) || angle%90 || (resolve(key(d,'UserUnit')) ?? 1)!==1) invalid();
      const resources=attrs.Resources || new Map();
      dict(resolve(resources));
      const content=resolve(key(d,'Contents'));
      const streams=content===undefined ? [] : Array.isArray(content)?content:[key(d,'Contents')];
      if (streams.length>2000 || streams.some(v=>!resolve(v)?.stream)) invalid();
      pages.push({media,crop,angle:(angle%360+360)%360,resources,streams,group:key(d,'Group'),resolve,document:index});
    }
    walk(key(catalog,'Pages'),{},0);
    if (!pages.length) invalid();
    return pages;
  }

  function select(spec,count) {
    if (typeof spec!=='string' || !spec.trim() || spec.length>2048) fail('Enter page numbers or ranges, for example 1, 3-5.');
    if (spec.trim().toLowerCase()==='all') return Array.from({length:count},(_,i)=>i);
    const result=[];
    for (const token of spec.split(',')) {
      const m=/^(\d+)(?:\s*-\s*(\d+))?$/.exec(token.trim());
      if (!m) fail('Use page numbers and ranges separated by commas.');
      const a=Number(m[1]), b=Number(m[2] ?? a);
      if (Math.min(a,b)<1 || Math.max(a,b)>count) fail('Choose pages between 1 and '+count+'.');
      for (let n=a;;n+=a<b?1:-1) {
        if (result.length>=maxPages) fail('Select up to 200 pages.');
        result.push(n-1);
        if (n===b) break;
      }
    }
    return result;
  }

  const decimal=n=>Number.isInteger(n)?String(n):n.toFixed(12).replace(/0+$/,'').replace(/\.$/,'');
  function write(pages) {
    // Copy only page content and its resources. Never append the source file.
    const chunks=[], offsets=[0], pending=[], copied=new Map();
    let size=0, tokens=500000;
    function put(part) {
      if (typeof part==='string') part=bytes(part);
      size+=part.length;
      if (size>48*MiB) fail('Output exceeds 48 MiB.');
      chunks.push(part);
    }
    function object(id,body,stream) {
      offsets[id]=size;
      put(id+' 0 obj\n'+body+'\n');
      if (stream) {put('stream\n');put(stream);put('\nendstream\n');}
      put('endobj\n');
    }
    function enqueue(value,page) {
      if (pending.length>=maxObjects) invalid();
      pending.push({value,page});
      return (pages.length+2+pending.length)+' 0 R';
    }
    function copy(v,page) {
      if (--tokens<0) fail('Output too complex.');
      if (v?.id!==undefined) {
        if (!copied.has(page.document)) copied.set(page.document,new Map());
        const refs=copied.get(page.document);
        const resolved=page.resolve(v);
        if (!refs.has(v.id)) refs.set(v.id,enqueue(resolved,page));
        return refs.get(v.id);
      }
      if (Array.isArray(v)) return '['+v.map(item=>copy(item,page)).join(' ')+']';
      if (v instanceof Map) {
        if (['/Page','/Pages','/Catalog','/EmbeddedFile','/Filespec','/Action','/Annot','/Sig'].includes(key(v,'Type')) ||
            ['/JavaScript','/Launch','/GoToR'].includes(key(v,'S')) || (v.stream && v.has('/F')))
          fail('Unsupported linked or interactive page resources.');
        const parts=[];
        for (const [k,item] of v) {
          if (['/AA','/OpenAction','/JS','/Metadata','/PieceInfo','/AF'].includes(k) || (v.stream && k==='/Length')) continue;
          parts.push(k+' '+copy(item,page));
        }
        if (v.stream) parts.push('/Length '+v.stream.length);
        return '<< '+parts.join(' ')+' >>';
      }
      if (typeof v==='number') return decimal(v);
      if (typeof v==='string') return v;
      invalid();
    }
    put('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(i+3)+' 0 R').join(' ')+'] >>');
    pages.forEach((page,i)=>{
      const content=page.streams.map(s=>copy(s,page));
      if (page.label) {
        const stream=source=>{
          const d=new Map();
          d.stream=bytes(source);
          return enqueue(d,page);
        };
        content.unshift(stream('q\n'));
        content.push(stream('\nQ\n'+page.label));
      }
      let body='<< /Type /Page /Parent 2 0 R /MediaBox '+copy(page.media,page)+' /CropBox '+copy(page.crop,page)+
        ' /Rotate '+page.angle+' /Resources '+copy(page.resources,page)+' /Contents ['+content.join(' ')+']';
      if (page.group) body+=' /Group '+copy(page.group,page);
      object(i+3,body+' >>');
    });
    for (let i=0;i<pending.length;i++) {
      const {page,value}=pending[i];
      object(i+pages.length+3,copy(value,page),value.stream);
    }
    const xref=size;
    put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const off of offsets.slice(1)) put(String(off).padStart(10,'0')+' 00000 n \n');
    put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(chunks,{type:'application/pdf'});
  }

  // Stroke numerals as paths to avoid replacing embedded page fonts.
  function stamp(page,n) {
    const [x,y,r,t]=page.crop, w=r-x, h=t-y;
    const label=String(n);
    const width=label.length*9;
    if (Math.min(w,h)<width+24) fail('Page too small for a number.');
    const matrix={
      0:[1,0,0,1,x+w/2,y],90:[0,1,-1,0,r,y+h/2],
      180:[-1,0,0,-1,x+w/2,t],270:[0,-1,1,0,x,y+h/2]
    }[page.angle];
    const segments=['0 10 m 6 10 l','6 10 m 6 5 l','6 5 m 6 0 l','0 0 m 6 0 l','0 5 m 0 0 l','0 10 m 0 5 l','0 5 m 6 5 l'];
    const digits=['012345','12','01643','01623','5612','05623','056432','012','0123456','012356'];
    let ops='q '+matrix.map(decimal).join(' ')+' cm 1 g '+(-width/2-4)+' 8 '+(width+8)+' 18 re f 0 G 1.4 w 1 J\n';
    for (let i=0;i<label.length;i++) {
      ops+='q 1 0 0 1 '+(i*9-width/2+1.5)+' 12 cm '+[...digits[label[i]]].map(d=>segments[d]).join(' ')+' S Q\n';
    }
    return ops+'Q\n';
  }

  const ids=['merge','split','extract','rotate','crop','number','blank','inspect'];
  async function run(id,input,o={}) {
    const kind=id.slice(4), merge=kind==='merge';
    const files=merge ? input : [input];
    if (!Array.isArray(files) || files.length<(merge?2:1) || files.length>12) fail('Choose 2 to 12 PDFs.');
    if (files.some(f=>!f?.size || f.size>16*MiB) || files.reduce((s,f)=>s+f.size,0)>32*MiB)
      fail('Choose PDFs up to 16 MiB each and 32 MiB combined.');
    const docs=[], budget={tokens:400000,inflated:12*MiB};
    let count=0;
    for (const file of files) {
      let pages;
      try { pages=await parse(new Uint8Array(await file.arrayBuffer()),budget); }
      catch (error) {
        const reason=error instanceof TypeError ? 'Unreadable PDF data or compression.' : error.message;
        fail((merge?'File '+(docs.length+1)+' · ':'')+reason);
      }
      if ((count+=pages.length)>maxPages) fail('Use up to 200 pages in total.');
      docs.push(pages);
    }
    let pages=docs.flat();
    if (merge && o.layout==='Interleave') {
      pages=[];
      for (let i=0;pages.length<count;i++) for (const doc of docs) if (doc[i]) pages.push(doc[i]);
    }
    const details=merge?files.map((f,i)=>f.name+' · '+docs[i].length+' pages'):[];
    if (kind==='inspect') {
      for (const [i,page] of pages.entries()) {
        const [x,y,r,t]=page.crop;
        details.push('Page '+(i+1)+' · '+decimal(r-x)+' × '+decimal(t-y)+' pt · '+page.angle+'° clockwise');
      }
      return {blob:new Blob([details.join('\n')+'\n'],{type:'text/plain'}),name:'page-report.txt',details,summary:count+' pages'};
    }
    if (kind==='split') {
      const ends=[];
      if (count<2) fail('Choose a document with at least two pages.');
      if (o.splitAfter?.trim()) {
        for (const token of o.splitAfter.split(',')) {
          const page=Number(token);
          if (!/^\d+$/.test(token.trim()) || page<=(ends.at(-1) ?? 0) || page>=count)
            fail('Enter increasing split points between 1 and '+(count-1)+'.');
          ends.push(page);
        }
      } else {
        const n=o.groupSize ?? 1;
        if (!Number.isInteger(n) || n<1 || n>=count) fail('Choose a group size smaller than the page count.');
        for (let i=n;i<count;i+=n) ends.push(i);
      }
      ends.push(count);
      if (ends.length>24) fail('Use larger groups to create at most 24 PDFs.');
      const parts=[];
      let total=0, start=0;
      for (const end of ends) {
        const blob=write(pages.slice(start,end));
        if ((total+=blob.size)>47*MiB) fail('Split files exceed 47 MiB. Try larger groups.');
        const name='pages-'+String(start+1).padStart(3,'0')+'-'+String(end).padStart(3,'0')+'.pdf';
        start=end;
        parts.push(new File([blob],name,{type:'application/pdf'}));
      }
      return {parts};
    }
    if (kind==='extract') {
      const order=select(o.pageRange,count);
      if (o.action==='Exclude') pages=pages.filter((_,i)=>!order.includes(i));
      else pages=order.map(i=>pages[i]);
      if (!pages.length) fail('Keep at least one page.');
      details.push('Source pages · '+pages.map(p=>docs[0].indexOf(p)+1).join(', '));
    }
    if (kind==='rotate' || kind==='crop') {
      const selected=new Set(select(o.pageRange ?? 'all',count));
      for (const i of selected) {
        const page=pages[i];
        if (kind==='rotate') {
          const turn=Number(o.turn ?? 90);
          if (![90,180,270].includes(turn)) fail('Select a quarter, half or three-quarter turn.');
          page.angle=(page.angle+turn)%360;
        } else {
          const m=o.inset ?? 18, [x,y,r,t]=page.crop;
          if (!Number.isInteger(m) || m<1 || m*2>=Math.min(r-x,t-y)) fail('Choose a positive inset smaller than half the shortest page side.');
          page.crop=[x+m,y+m,r-m,t-m];
        }
      }
      details.push('Updated pages · '+[...selected].map(i=>i+1).join(', '));
    }
    if (kind==='blank') {
      const at=o.insertAfter ?? 0;
      if (!Number.isInteger(at) || at<0 || at>count || count===maxPages) fail('Choose a valid insertion point and keep the output within 200 pages.');
      const {media,crop,angle}=pages[Math.max(0,at-1)];
      pages.splice(at,0,{media,crop,angle,streams:[],resources:new Map()});
      details.push('Inserted blank page '+(at+1));
    }
    if (kind==='number') {
      const first=o.firstNumber ?? 1;
      if (!Number.isInteger(first) || first<0 || first>9999) fail('Start numbering from 0 to 9999.');
      pages.forEach((page,i)=>{page.label=stamp(page,first+i);});
      details.push('Numbers '+first+' to '+(first+count-1));
    }
    return {blob:write(pages),summary:pages.length+' pages · PDF',details,name:kind+'.pdf'};
  }
  return {run,parse,select,ids};
}

const pageTools=(()=>{
  const engine=pageEngine();
  let stop;
  function workerRun(id,input,options) {
    const source='const engine=('+pageEngine.toString()+')();onmessage=async({data})=>{try{postMessage(await engine.run(...data))}catch(e){postMessage({error:e.message})}}';
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    return new Promise((resolve,reject)=>{
      let worker,timer;
      function finish(value,message) {
        clearTimeout(timer);
        worker?.terminate();
        URL.revokeObjectURL(url);
        stop=undefined;
        if (message) reject(Error(message)); else resolve(value);
      }
      stop=()=>finish(null,'Canceled');
      try {
        worker=new Worker(url);
        worker.onmessage=e=>finish(e.data,e.data.error);
        worker.onerror=()=>finish(null,'PDF worker failed. Try a smaller static document.');
        timer=setTimeout(()=>finish(null,'PDF processing exceeded 30 seconds.'),30000);
        worker.postMessage([id,input,options]);
      } catch (e) {finish(null,e.message);}
    });
  }
  async function process(id,input,{check,...options}={}) {
    const result=typeof window==='undefined' ? await engine.run(id,input,options) : await workerRun(id,input,options);
    check?.();
    if (!result.parts) return result;
    const tools=typeof module==='undefined' ? extraTools : require('./tools.js');
    const archive=await tools.handlers['archive.zip'](result.parts,{mode:'Store',check});
    archive.name='split.zip';
    return archive;
  }
  const handlers=Object.fromEntries(engine.ids.map(k=>['pdf.'+k,(input,o)=>process('pdf.'+k,input,o)]));
  return {...engine,handlers,cancel:()=>stop?.()};
})();
if (typeof module!=='undefined') module.exports=pageTools;
