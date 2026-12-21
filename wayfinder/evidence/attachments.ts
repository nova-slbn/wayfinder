// Never use a client filename as a storage path. Keep the extension map shared
// between the picker, journal writer, history reader and attachment previews.
export const formats = {
  "image/png":"png", "image/jpeg":"jpg", "image/webp":"webp", "image/gif":"gif",
  "image/bmp":"bmp", "image/avif":"avif", "image/tiff":"tiff", "image/heic":"heic", "image/heif":"heif",
  "image/x-icon":"ico", "image/jxl":"jxl",
  "video/webm":"webm", "audio/webm":"webm", "video/mp4":"mp4", "audio/mp4":"m4a",
  "audio/mpeg":"mp3", "audio/ogg":"ogg", "audio/wav":"wav", "audio/flac":"flac",
  "text/plain":"txt", "text/markdown":"md", "text/csv":"csv", "application/json":"json",
  "application/pdf":"pdf", "application/msword":"doc", "application/rtf":"rtf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":"pptx",
  "application/vnd.oasis.opendocument.text":"odt",
} as const;
export type Format = keyof typeof formats;
const types = Object.keys(formats) as Format[];
const aliases: Record<string,Format> = {apng:"image/png",jpeg:"image/jpeg",jfif:"image/jpeg",jpe:"image/jpeg",tif:"image/tiff", oga:"audio/ogg", opus:"audio/ogg", log:"text/plain", weba:"audio/webm"};
export const pickerTypes = [...new Set([...Object.values(formats), ...Object.keys(aliases)].map(ext=>"."+ext))].join(",");
export function format(name:string, mime:string): Format | undefined {
  const ext=name.toLowerCase().split(".").pop() ?? "";
  if (mime==="image/x-ms-bmp") return "image/bmp";
  if (mime.startsWith("image/") && Object.hasOwn(formats,mime)) return mime as Format;
  if (Object.hasOwn(aliases,ext)) return aliases[ext];
  if (mime==="audio/webm" && ext==="webm") return "audio/webm";
  if (mime==="audio/mp4" && ext==="mp4") return "audio/mp4";
  return types.find(t=>formats[t]===ext) ?? types.find(t=>t===mime);
}
const allowed = new Set<string>(Object.values(formats));
export function journalFile(name:string){
  const found=/^([a-f0-9-]{36})-[1-8]\.([a-z0-9]+)$/.exec(name);
  return found && allowed.has(found[2]) ? found : null;
}
// Reject obvious mismatches without parsing or executing any uploaded document.
export function validBytes(type:Format, b:Uint8Array):boolean {
  if(!b.length) return false;
  const magic=(s:string,offset=0)=>Array.from(s).every((c,i)=>c.charCodeAt(0)===b[i+offset]);
  const ext=formats[type];
  switch(ext) {
    case "png": return magic("\x89PNG\r\n\x1a\n");
    case "jpg": return magic("\xff\xd8\xff");
    case "bmp": return magic("BM") && b.length>=26;
    case "ico": return magic("\x00\x00\x01\x00") && b.length>=22;
    case "tiff": return magic("II\x2a\x00") || magic("MM\x00\x2a");
    case "jxl": return magic("\xff\x0a") || magic("\x00\x00\x00\x0cJXL \x0d\x0a\x87\x0a");
    case "avif": case "heic": case "heif": {
      if(!magic("ftyp",4)) return false;
      const brands=ext==="avif" ? ["avif","avis"] : ["heic","heix","hevc","hevx","heim","heis","mif1","msf1"];
      const box=Math.min(b.length,256,new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(0));
      for(let i=8;i+4<=box;i+=4) if(i!==12 && brands.some(x=>magic(x,i))) return true;
      return false;
    }
    case "gif": return magic("GIF87a") || magic("GIF89a");
    case "webp": return magic("RIFF") && magic("WEBP",8);
    case "webm": return magic("\x1aE\xdf\xa3");
    case "mp4": case "m4a": return magic("ftyp",4);
    case "ogg": return magic("OggS");
    case "flac": return magic("fLaC");
    case "wav": return magic("RIFF") && magic("WAVE",8);
    case "mp3": return magic("ID3") || (b[0]===255 && (b[1]&224)===224);
    case "pdf": return magic("%PDF-");
    case "doc": return magic("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1");
    case "rtf": return magic("{\\rtf");
    case "docx": case "xlsx": case "pptx": case "odt":
      if(!magic("PK\x03\x04")) return false;
      return new TextDecoder("latin1").decode(b).includes({
        docx:"word/document.xml",xlsx:"xl/workbook.xml",pptx:"ppt/presentation.xml",odt:"content.xml"
      }[ext]);
    case "txt": case "md": case "csv": case "json":
      if(b.includes(0)) return false;
      try { const text=new TextDecoder("utf-8",{fatal:true}).decode(b); if(ext==="json") JSON.parse(text); return true } catch { return false }
    default: return false;
  }
}
