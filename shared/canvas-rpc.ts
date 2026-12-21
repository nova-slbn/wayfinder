import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
const id = z.string().min(1).max(512);
const mark = z.object({
  source:id, revision:id, selection:z.string().max(2000000),
  text:z.string().max(8000).optional(), context:z.string().max(12000).optional(),
  ink:z.string().max(50000).optional(), gesture:z.string().max(1000).optional(),
  transcript:z.string().max(8000).optional(),
  photos:z.array(z.string().max(2000000)).max(3).optional()
});
const input=z.object({
  agentId:id, operationId:z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/),
  action:z.enum(["destinations","product","send","redo","repair","keep","technique","list","remove","adapt","status","capabilities","feedback","lessons","edit"]),
  destination:id.optional(), mark:mark.optional(), itemId:id.optional(), title:z.string().max(120).optional()
});
const item=z.object({id,kind:z.enum(["whole","technique","lesson"]),title:id,sample:z.string(),parent:id.optional(),revision:id,source:id});
const output=z.object({
  operationId:id,status:z.enum(["done","pending","unknown","failed","unsupported"]),
  destinations:z.array(z.object({id,title:z.string()})).optional(),
  code:z.string().optional(),targetAgentId:id.optional(),items:z.array(item).optional(),
  verification:z.enum(["dispatched","checking","failed","activated","superseded"]).optional(), commit:z.string().optional(),
  photos:z.boolean().optional(),repair:z.boolean().optional()
});
export type CanvasRequest=z.infer<typeof input>;
export type CanvasMark=z.infer<typeof mark>;
export type CanvasReceipt=z.infer<typeof output>;
export type CanvasItem=z.infer<typeof item>;
export const canvasRpc=defineRpc({name:"wayfinder.canvas",input,output});
