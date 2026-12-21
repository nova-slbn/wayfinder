import { describe, expect, it } from "vitest";
import { format, formats, journalFile, validBytes } from "./attachments";
import { request } from "./contract";

describe("private mark originals",()=>{
  it("uses a controlled extension and honors unknown desktop MIME labels",()=>{
    expect(format("cue.DOCX","application/octet-stream")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(format("voice.webm","audio/webm")).toBe("audio/webm");
    expect(format("voice.mp3","")).toBe("audio/mpeg");
    expect(format("fake.html","text/html")).toBeUndefined();
    expect(format("a.__proto__","")).toBeUndefined();
    for (const ext of Object.values(formats)) {
      const uid="a".repeat(36);
      expect(journalFile(uid+"-8."+ext)?.[1]).toBe(uid);
      expect(journalFile(uid+"-8."+ext+".js")).toBeNull();
      expect(journalFile("../"+uid+"-1."+ext)).toBeNull();
    }
  });
  it("accepts standard clipboard image containers and checks HEIF brands",()=>{
    const file=(s:string)=>new Uint8Array(Buffer.from(s,"latin1"));
    expect(format("pasted.bmp","image/png")).toBe("image/png");
    expect(format("a.tif","")).toBe("image/tiff");
    expect(validBytes("image/tiff",file("II\x2a\x00"))).toBe(true);
    expect(validBytes("image/heic",file("\x00\x00\x00\x10ftypheic\x00\x00\x00\x00"))).toBe(true);
    expect(validBytes("image/avif",file("\x00\x00\x00\x10ftypmp42\x00\x00\x00\x00"))).toBe(false);
  });
  it("refuses an invalid file or unsanctioned client-supplied path",()=>{
    const record={op:"record",id:"daily",station:"sketches",basis:"c".repeat(64),entry:{kind:"friction",text:"read"}};
    const note={type:"text/plain",base64:"YWJj"};
    expect(request.safeParse({...record, media:[note]}).success).toBe(true);
    expect(request.safeParse({...record, media:[{...note,path:"elsewhere"}]}).success).toBe(false);
    expect(request.safeParse({...record, media:[{...note,type:"text/html"}]}).success).toBe(false);
    expect(request.safeParse({...record, media:Array(9).fill(note)}).success).toBe(false);
    expect(validBytes("text/plain",new Uint8Array([65,0,66]))).toBe(false);
    expect(validBytes("application/pdf",new TextEncoder().encode("hello"))).toBe(false);
    expect(validBytes("video/webm",new TextEncoder().encode("not webm"))).toBe(false);
  });
});
