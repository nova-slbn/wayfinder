/// <reference lib="dom" />
import { createElement, useRef, useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { RecordAudio } from "./record-audio.tsx";
import type { FeedbackFile } from "../shared/feedback.ts";

export function encodeFeedback(file: File): Promise<FeedbackFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, mime: file.type, base64: String(reader.result).split(",")[1] });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function Attachment({ file, remove, busy, color }: { file: File; remove(): void; busy: boolean; color: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <View style={{ padding: 6, gap: 4, maxWidth: "100%" }}>
    {src && file.type.startsWith("image/") && createElement("img", {
      src, alt: file.name, style: { maxHeight: 70, maxWidth: 150, objectFit: "contain", alignSelf: "flex-start" },
    })}
    {src && file.type.startsWith("audio/") && createElement("audio", {
      src, controls: true, preload: "metadata", "aria-label": `Play ${file.name}`, style: { maxWidth: "100%", width: 230 },
    })}
    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} disabled={busy} onPress={remove}>
      <Text style={{ color, padding: 4 }}>{file.name}  ×</Text>
    </Pressable>
  </View>;
}

function pastedFiles(event: React.ClipboardEvent, busy: boolean, add: (files: File[]) => void) {
  const files = Array.from(event.clipboardData.files);
  if (busy || !files.length) return;
  if (!event.clipboardData.getData("text/plain")) event.preventDefault();
  event.stopPropagation();
  add(files);
}

export function FilePasteArea({children, add, busy, color}: {
  children: ReactNode; add(files: File[]): void; busy: boolean; color: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return createElement("div", { onPaste: (event: React.ClipboardEvent) => pastedFiles(event, busy, add) },
    children, createElement("input", { type: "file", multiple: true, hidden: true, ref: picker,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = "";
      } }), <Pressable accessibilityRole="button" disabled={busy} onPress={() => picker.current?.click()} style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ color }}>Attach files</Text></Pressable>);
}

export function FeedbackFiles({ children, add, onRecording, busy, color, files, remove }: {
  files: File[]; remove(index: number): void; children: ReactNode; add(files: File[]): void; onRecording(value: boolean): void; busy: boolean; color: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return createElement("div", {
    style: { display: "flex", flexDirection: "column" },
    onPaste: (event: React.ClipboardEvent) => pastedFiles(event, busy, add),
  }, children, <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{files.map((file, index) =>
    <Attachment key={index} file={file} remove={() => remove(index)} busy={busy} color={color} />)}</View>, createElement("input", { type: "file", multiple: true, hidden: true, ref: picker,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = "";
    } }), <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16 }}>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => picker.current?.click()} style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ color }}>Attach files</Text></Pressable>
    <RecordAudio color={color} label="Record audio" disabled={busy} onBusy={onRecording} onFile={file => add([file])} />
  </View>);
}
