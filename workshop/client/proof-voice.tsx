/// <reference lib="dom" />
import { createContext, createElement, useContext, useEffect, useRef, useState } from "react";
import { RecordAudio, canRecord } from "./record-audio.tsx";
import { Platform, Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { markupRpc } from "../shared/contracts.ts";
import { notice } from "../shared/notice.ts";
import { MAX_TEXT, type MarkupTarget, type VoiceTake } from "../shared/markup.ts";

export const TrialPlayback = createContext<((source: {base64: string; mimeType: string}) => Promise<void>) | undefined>(undefined);

export function PlayTake({take, color}: {take: VoiceTake; color: string}) {
  const play = useContext(TrialPlayback);
  const [message, setMessage] = useState("");
  if (Platform.OS === "web") return createElement("audio", { controls: true, style: { width: "100%", maxWidth: 300 },
    src: `data:audio/${take.format};base64,${take.audio}`, "aria-label": "Play pinned recording" });
  if (!play) return null;
  return <View><Pressable accessibilityRole="button" onPress={() => {
    setMessage("");
    void play({base64: take.audio, mimeType: "audio/" + take.format}).catch(() =>
      setMessage(notice("proof-playback-unavailable", "I kept the recording.",
        "The device could not play this take.", "Open the same pin on the host.")));
  }}><Text style={{color,padding:10}}>Play pinned recording</Text></Pressable>
    {message ? <Text style={{color}}>{message}</Text> : null}</View>;
}

export function ProofVoice({ target, take, destination, onTake, onWords, onBusy, color }: {
  target: MarkupTarget; take?: VoiceTake; destination?: string; color: string;
  onBusy(value: boolean): void; onTake(take?: VoiceTake): Promise<void>; onWords(words: string): void;
}) {
  const rpc = useRpc(markupRpc);
  const [mode, setMode] = useState<"idle" | "transcribing">("idle");
  const [message, setMessage] = useState("");
  const [words, setWords] = useState("");
  const [recording, setRecording] = useState(false);
  useEffect(() => {
    onBusy(recording || mode !== "idle");
    return () => onBusy(false);
  }, [recording, mode, onBusy]);
  const latest = useRef(onTake);
  latest.current = onTake;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const problem = (cause: string) => notice("proof-voice-unavailable",
    "Your typed feedback stays in the editor.", cause, "Type the comment or try recording again.");
  if (!canRecord() && !take) return null;
  const transcribe = async () => {
    if (!take || !destination) return;
    setMode("transcribing");
    setMessage("");
    try {
      const result = await rpc({ action: "transcribe", target, destination, ...take });
      if (mounted.current) {
        if (result.ok && result.transcript) setWords(result.transcript);
        else setMessage(result.message);
      }
    } catch { if (mounted.current) setMessage(problem("The transcription request did not finish.")); }
    finally { if (mounted.current) setMode("idle"); }
  };
  const button = (label: string, action: () => void, disabled = recording || mode !== "idle") =>
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={{ padding: 10 }}>
      <Text style={{ color }}>{label}</Text></Pressable>;
  return <View>
    <RecordAudio label={take ? "Record again" : "Record comment"} color={color} onBusy={setRecording} disabled={mode !== "idle"}
      onFile={async file => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        setWords(""); setMessage("");
        await latest.current({ format: file.name.split(".").pop() as VoiceTake["format"], audio: btoa(binary) });
      }} />
    {take ? <>
      <PlayTake take={take} color={color} />
      {destination ? button(mode === "transcribing" ? "Transcribing…" : "Transcribe with " + destination, transcribe)
        : <Text style={{ color }}>Type the words or configure a transcription service on the workshop host.</Text>}
      {button("Remove take", () => { setWords(""); void latest.current(undefined).catch(() => setMessage(problem("The removal could not be saved."))); })}
    </> : null}
    {words ? <><Text selectable style={{ color }}>{words}</Text>{words.length <= MAX_TEXT ? button("Use transcript", () => { onWords(words); setWords(""); })
      : <Text style={{ color }}>Select the words to keep in the comment.</Text>}</> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={{ color }}>{message}</Text> : null}
  </View>;
}
