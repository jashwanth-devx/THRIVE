import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

export function csvCell(value:unknown):string {
  let s=String(value??'');
  if (/^[\s]*[=+@-]/.test(s)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}

const font=(name:string)=>fileURLToPath(new URL('../assets/fonts/'+name,import.meta.url));
const fonts={
  latin:font('NotoSans-Regular.ttf'), extended:font('NotoSans-Regular.ttf'),
  cyrillic:font('NotoSans-Regular.ttf'), greek:font('NotoSans-Regular.ttf'),
  devanagari:font('NotoSansDevanagari-Regular.ttf')
};
function script(c:string):keyof typeof fonts{
  const n=c.codePointAt(0)||0;
  if((n>=0x900&&n<=0x97f)||n===0x20b9||n===0x200c||n===0x200d)return 'devanagari';
  if(n>=0x400&&n<=0x52f)return 'cyrillic';
  if(n>=0x370&&n<=0x3ff)return 'greek';
  if(n>=0x100&&n<=0x24f)return 'extended';
  return 'latin';
}
/** The embedded UTF-8 attachment preserves the full text for scripts outside the bundled fonts. */
export function textPdf(lines:string[]):Promise<Buffer>{
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:42,info:{Title:'THRIVE personal report'}});
    const chunks:Buffer[]=[];
    doc.on('data',(b:Buffer)=>chunks.push(b));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
    try{
      doc.file(Buffer.from(lines.join('\n'),'utf8'),{name:'thrive-report.txt',type:'text/plain',description:'Full UTF-8 report text'});
      doc.fontSize(10);
      for(const line of lines){
        const runs:Array<{font:keyof typeof fonts;text:string}>=[];
        for(const c of String(line).replace(/\r/g,'')){
          const f=script(c),last=runs[runs.length-1];
          if(last?.font===f)last.text+=c;else runs.push({font:f,text:c});
        }
        if(!runs.length){doc.moveDown(.7);continue;}
        runs.forEach((r,i)=>doc.font(fonts[r.font]).text(r.text,{continued:i<runs.length-1}));
      }
      doc.end();
    }catch(e){reject(e instanceof Error?e:new Error('PDF export failed.'));doc.end();}
  });
}
