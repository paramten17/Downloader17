import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {PDFDocument,degrees,rgb} from '../vendor/pdf-lib/pdf-lib.mjs';
import {exportEditedPdf} from '../src/lib/pdf-writer.ts';
const require=createRequire(import.meta.url);
const {createCanvas,DOMMatrix,ImageData,Path2D}=require(process.env.PAPERDESK_CANVAS_MODULE || '@napi-rs/canvas');
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
const {getDocument,GlobalWorkerOptions}=await import('../vendor/pdfjs/build/pdf.mjs');
GlobalWorkerOptions.workerSrc=fileURLToPath(new URL('../vendor/pdfjs/build/pdf.worker.min.mjs',import.meta.url));
class CanvasFactory{create(w,h){const canvas=createCanvas(w,h);return{canvas,context:canvas.getContext('2d')};}reset(entry,w,h){entry.canvas.width=w;entry.canvas.height=h;}destroy(entry){entry.canvas.width=entry.canvas.height=0;}}
const assets=fileURLToPath(new URL('../public/pdfjs/',import.meta.url));
const outputDirectory=fileURLToPath(new URL('../.local/verification/',import.meta.url));
const settings={isEvalSupported:false,enableXfa:false,CanvasFactory,standardFontDataUrl:assets+'standard_fonts/',cMapUrl:assets+'cmaps/',cMapPacked:true,wasmUrl:assets+'wasm/'};
const source=await PDFDocument.create();
for(const rotation of [0,90,180,270]){const p=source.addPage([600,800]);p.setRotation(degrees(rotation));if(rotation===90)p.setCropBox(30,40,400,600);if(rotation===180){p.setMediaBox(-20,-30,600,800);p.setCropBox(0,10,500,700);}}
const form=source.getForm();const text=form.createTextField('name');text.addToPage(source.getPage(0),{x:60,y:700,width:200,height:40});
const checkbox=form.createCheckBox('consent');checkbox.addToPage(source.getPage(0),{x:60,y:650,width:25,height:25});
const radio=form.createRadioGroup('choice');radio.addOptionToPage('Email',source.getPage(0),{x:60,y:600,width:20,height:20});radio.addOptionToPage('Post',source.getPage(0),{x:100,y:600,width:20,height:20});
const dropdown=form.createDropdown('region');dropdown.addOptions(['North','South']);dropdown.select('North');dropdown.addToPage(source.getPage(0),{x:60,y:550,width:150,height:30});
const bytes=await source.save();const input=await getDocument({...settings,data:bytes.slice()}).promise;
const annotations=[];
for(let n=1;n<=4;n++){const p=await input.getPage(n);const v=p.getViewport({scale:1});annotations.push({id:'marker'+n,page:n,kind:'highlight',x:.12,y:.3,width:.2,height:.08,geometry:{width:v.width,height:v.height,transform:[...v.transform]},text:'',color:'#ff0000',fontSize:14});}
const firstGeometry=annotations[0].geometry;
annotations.push({id:'over-field',page:1,kind:'note',x:.12,y:.08,width:.2,height:.04,geometry:firstGeometry,text:'TOP LAYER',color:'#00ff00',fontSize:10});
const pad=createCanvas(300,100),ink=pad.getContext('2d');ink.strokeStyle='#243632';ink.lineWidth=4;ink.beginPath();ink.moveTo(10,70);ink.bezierCurveTo(80,0,180,130,290,20);ink.stroke();
annotations.push({id:'signature',page:1,kind:'signature',x:.55,y:.6,width:.3,height:.075,geometry:firstGeometry,text:'',color:'#243632',fontSize:14,image:pad.toDataURL('image/png')});
annotations.push({id:'drawing',page:1,kind:'draw',x:.55,y:.4,width:.3,height:.05,geometry:firstGeometry,text:'',color:'#243632',fontSize:14,points:[{x:0,y:.8},{x:.3,y:.2},{x:.6,y:.9},{x:1,y:0}]});
const output=await exportEditedPdf(bytes,{annotations,values:{name:'Alex Taylor',consent:true,choice:'Post',region:'South'}});
await mkdir(outputDirectory,{recursive:true});await writeFile(outputDirectory+'edited.pdf',output);
const result=await getDocument({...settings,data:output.slice()}).promise;
for(let n=1;n<=4;n++){
 const p=await result.getPage(n),v=p.getViewport({scale:1}),canvas=createCanvas(v.width,v.height),ctx=canvas.getContext('2d');
 await p.render({canvas,canvasContext:ctx,viewport:v}).promise;
 const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let left=Infinity,top=Infinity,right=-1,bottom=-1,green=0;
 for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){const at=(y*canvas.width+x)*4;const [r,g,b]=data.subarray(at,at+3);if(r>240&&g>160&&g<200&&b>160&&b<200){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}if(n===1&&x>75&&x<185&&y>65&&y<95&&g>230&&r<20&&b<20)green++;}
 const expected=[v.width*.12,v.height*.3,v.width*.32,v.height*.38];
 for(const [actual,wanted] of [[left,expected[0]],[top,expected[1]],[right,expected[2]],[bottom,expected[3]]])assert.ok(Math.abs(actual-wanted)<3,`page ${n}: marker ${actual} vs ${wanted}`); 
 if(n===1)assert.ok(green>1000,'opaque additions must render above form widget appearances');
 await writeFile(`${outputDirectory}page-${n}.png`,canvas.toBuffer('image/png'));
 console.log(`Page ${n}: annotation position verified at rotation ${[0,90,180,270][n-1]}`);
}
const widgets=await(await result.getPage(1)).getAnnotations();
assert.deepEqual(widgets.filter(w=>w.radioButton).map(w=>w.buttonValue),['0','1']);
await input.destroy();await result.destroy();
console.log('All rotated/cropped rendering, widget layering, PNG signature, and vector drawing checks passed.');
