// Files for one feedback message: chosen, pasted or spoken. They live in
// the draft for the life of the screen and are never stored.
import React, { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import type { FeedbackFile } from "../../workshop/shared/feedback.ts";
import { notice } from "../../workshop/shared/notice.ts";
import { L, Row, Said, Verb, fact } from "./workshop-parts";

export function encode(file: File): Promise<FeedbackFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, mime: file.type, base64: String(reader.result).split(",")[1] });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
export const canRecord = () => Platform.OS === "web" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
const problem = (cause: string) => notice("feedback-recording-unavailable", "Your feedback stays in the editor.", cause, "Try recording again.");
/** A voice note of at most 15 seconds and 72 kB, handed over as a file. */
export function useRecorder(onFile: (file: File) => void, onBusy: (busy: boolean) => void) {
  const [mode, setMode] = useState<"idle" | "starting" | "recording" | "saving">("idle");
  const [message, setMessage] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onFile);
  latest.current = onFile;
  useEffect(() => {
    onBusy(mode !== "idle");
  }, [mode]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      onBusy(false);
    };
  }, []);
  const record = async () => {
    if (recorder.current?.state === "recording") return recorder.current.stop();
    setMode("starting");
    setMessage("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) return stream.getTracks().forEach((t) => t.stop());
      const kind = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
      if (!kind) throw new Error();
      const format = kind.includes("webm") ? "webm" : kind.includes("ogg") ? "ogg" : "mp4";
      const current = new MediaRecorder(stream, { mimeType: kind, audioBitsPerSecond: 24000 });
      recorder.current = current;
      const chunks: Blob[] = [];
      current.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      current.onstop = () => {
        clearTimeout(timer.current);
        stream?.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        if (!mounted.current) return;
        setMode("saving");
        try {
          const blob = new Blob(chunks, { type: kind });
          if (!blob.size || blob.size > 72000) throw new Error();
          latest.current(new File([blob], `voice-${Date.now()}.${format}`, { type: kind }));
        } catch {
          setMessage(problem("The recording could not be kept."));
        }
        setMode("idle");
      };
      current.start();
      setMode("recording");
      timer.current = setTimeout(() => current.state === "recording" && current.stop(), 15000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (mounted.current) {
        setMessage(problem("The microphone could not start."));
        setMode("idle");
      }
    }
  };
  return { mode, message, record };
}

function Attachment({ file, remove, busy }: { file: File; remove(): void; busy: boolean }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <View style={{ maxWidth: "100%" }}>
      {!!src && file.type.startsWith("image/") && createElement("img", { src, alt: file.name, style: { maxHeight: 70, maxWidth: 150, objectFit: "contain", alignSelf: "flex-start" } })}
      {!!src && file.type.startsWith("audio/") && createElement("audio", { src, controls: true, preload: "metadata", "aria-label": `Play ${file.name}`, style: { maxWidth: "100%", width: 230, height: 32 } })}
      <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 12 }}>
        <Text selectable style={{ ...fact, color: L.text, flexShrink: 1 }}>{file.name}</Text>
        <Verb label="remove" name={"Remove " + file.name} disabled={busy} onPress={remove} />
      </View>
    </View>
  );
}

/** Wraps the writing so a paste into it can carry files, and offers to choose or record one. */
export function Files({ children, files, add, remove, busy, onRecording }: { children: ReactNode; files: File[]; add(files: File[]): void; remove(index: number): void; busy: boolean; onRecording(busy: boolean): void }) {
  const picker = useRef<HTMLInputElement>(null);
  const voice = useRecorder((file) => add([file]), onRecording);
  if (Platform.OS !== "web") return <>{children}</>;
  const locked = busy || (voice.mode !== "idle" && voice.mode !== "recording");
  return createElement(
    "div",
    {
      style: { display: "flex", flexDirection: "column" },
      onPaste: (event: React.ClipboardEvent) => {
        const pasted = Array.from(event.clipboardData.files);
        if (busy || !pasted.length) return;
        if (!event.clipboardData.getData("text/plain")) event.preventDefault();
        event.stopPropagation();
        add(pasted);
      },
    },
    children,
    ...files.map((file, i) => <Attachment key={i} file={file} busy={busy} remove={() => remove(i)} />),
    createElement("input", {
      type: "file",
      multiple: true,
      hidden: true,
      ref: picker,
      "aria-label": "Files for this feedback",
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        add(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = "";
      },
    }),
    <Row key="verbs">
      <Verb label="attach files" disabled={busy} onPress={() => picker.current?.click()} />
      {canRecord() && <Verb label={voice.mode === "recording" ? "stop recording" : "record audio"} strong={voice.mode === "recording"} disabled={locked} onPress={() => void voice.record()} />}
      {voice.mode === "recording" && <Text accessibilityLiveRegion="polite" style={fact}>Recording up to 15 seconds.</Text>}
    </Row>,
    !!voice.message && <Said key="said" text={voice.message} />,
  );
}

/**
 * Wraps a mark's tools and words so a paste anywhere among them can carry files, and hands back
 * the verb that chooses some. Off the web there is neither, and the words stand alone.
 */
export function Pasting({ children, add, busy }: { children(attach: ReactNode): ReactNode; add(files: File[]): void; busy: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  if (Platform.OS !== "web") return <>{children(null)}</>;
  return createElement(
    "div",
    {
      style: { display: "flex", flexDirection: "column" },
      onPaste: (event: React.ClipboardEvent) => {
        const pasted = Array.from(event.clipboardData.files);
        if (busy || !pasted.length) return;
        if (!event.clipboardData.getData("text/plain")) event.preventDefault();
        event.stopPropagation();
        add(pasted);
      },
    },
    children(<Verb label="attach files" disabled={busy} onPress={() => picker.current?.click()} />),
    createElement("input", {
      type: "file",
      multiple: true,
      hidden: true,
      ref: picker,
      "aria-label": "Files for this mark",
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        add(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = "";
      },
    }),
  );
}
