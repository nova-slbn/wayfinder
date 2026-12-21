/// <reference lib="dom" />
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { notice } from "../shared/notice.ts";

export const canRecord = () => Platform.OS === "web" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

export function RecordAudio({ onFile, onBusy, color, label, disabled }: {
  onFile(file: File): Promise<void> | void; onBusy(value: boolean): void; color: string; label: string; disabled?: boolean;
}) {
  const [mode, setMode] = useState<"idle" | "starting" | "recording" | "saving">("idle");
  const [message, setMessage] = useState("");
  const problem = (cause: string) => notice("feedback-recording-unavailable",
    "Your feedback stays in the editor.", cause, "Try recording again.");
  useEffect(() => { onBusy(mode !== "idle"); return () => onBusy(false); }, [mode, onBusy]);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(onFile);
  latest.current = onFile;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);

  const record = async () => {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    setMode("starting"); setMessage("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.getTracks().forEach(track => track.stop()); return; }
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t));
      if (!type) throw new Error();
      const format = type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : "mp4";
      const current = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 24000 });
      recorder.current = current;
      const chunks: Blob[] = [];
      current.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      current.onstop = async () => {
        clearTimeout(timer.current);
        stream?.getTracks().forEach(track => track.stop());
        recorder.current = null;
        if (!mounted.current) return;
        setMode("saving");
        try {
          const blob = new Blob(chunks, { type });
          if (!blob.size || blob.size > 72000) throw new Error();
          if (mounted.current) await latest.current(new File([blob], `voice-${Date.now()}.${format}`, { type }));
        } catch { if (mounted.current) setMessage(problem("The recording could not be kept.")); }
        finally { if (mounted.current) setMode("idle"); }
      };
      current.start();
      setMode("recording");
      timer.current = setTimeout(() => { if (current.state === "recording") current.stop(); }, 15000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (mounted.current) { setMessage(problem("The microphone could not start.")); setMode("idle"); }
    }
  };
  if (!canRecord()) return null;
  const locked = disabled || (mode !== "idle" && mode !== "recording");
  return <View><Pressable accessibilityRole="button" accessibilityState={{ disabled: locked }} disabled={locked} onPress={record} style={{ minHeight: 44, justifyContent: "center" }}>
    <Text style={{ color }}>{mode === "recording" ? "Stop recording" : label}</Text></Pressable>
    {mode === "recording" && <Text accessibilityLiveRegion="polite" style={{ color }}>Recording up to 15 seconds.</Text>}
    {message && <Text accessibilityLiveRegion="polite" style={{ color }}>{message}</Text>}
  </View>;
}
