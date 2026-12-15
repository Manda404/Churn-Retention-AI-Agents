import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";

import { transcribe } from "@/api";
import { cn } from "@/lib/utils";

/** A question longer than this is cut: the recording stops by itself. */
const MAX_SECONDS = 60;

type Props = {
  onText: (text: string) => void;
  onError: (message: string | null) => void;
  disabled?: boolean;
};

const supported = typeof window !== "undefined" && "MediaRecorder" in window && Boolean(navigator.mediaDevices?.getUserMedia);

/** Records the advisor's spoken question and hands back the transcript (Whisper on Groq, via the API). */
export function VoiceButton({ onText, onError, disabled }: Props) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (seconds >= MAX_SECONDS) recorder.current?.stop();
  }, [seconds]);

  // Leaving the page mid-recording must release the microphone.
  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function start() {
    onError(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError("Le micro n'est pas accessible. Autorisez-le dans le navigateur, puis réessayez.");
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream.current);
    rec.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    rec.onstop = async () => {
      stream.current?.getTracks().forEach((track) => track.stop());
      const audio = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      if (!audio.size) {
        setState("idle");
        return;
      }
      setState("transcribing");
      try {
        const text = await transcribe(audio);
        if (text) onText(text);
        else onError("Je n'ai rien entendu. Réessayez en parlant plus près du micro.");
      } catch (error) {
        onError(error instanceof Error && error.message ? error.message : "La transcription a échoué.");
      } finally {
        setState("idle");
      }
    };
    recorder.current = rec;
    setSeconds(0);
    rec.start();
    setState("recording");
  }

  if (!supported) return null;

  const recording = state === "recording";
  const label = recording ? "Arrêter et transcrire" : state === "transcribing" ? "Transcription en cours" : "Dicter la question";

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={recording}
      disabled={disabled || state === "transcribing"}
      onClick={() => (recording ? recorder.current?.stop() : start())}
      className={cn(
        "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-btn border px-3 text-[15px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        recording
          ? "border-risk-high bg-risk-high text-surface hover:bg-risk-high-text"
          : "border-line-strong bg-paper text-ink hover:bg-surface",
      )}
    >
      {state === "transcribing" ? (
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : recording ? (
        <>
          <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          <span className="tnum" aria-live="off">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </span>
        </>
      ) : (
        <Mic className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
