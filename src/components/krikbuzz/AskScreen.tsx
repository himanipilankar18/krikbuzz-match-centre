import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleHelp, Mic, MicOff, Send, Sparkles } from "lucide-react";
import { useMatchStore } from "@/lib/match/match-store";
import { strings } from "@/lib/match/strings";
import type { AskAnswer } from "@/lib/match/types";
import { ActionButton, Card, SectionHeading } from "./ui";

interface SpeechResultLike { transcript: string }
interface SpeechEventLike { results: ArrayLike<ArrayLike<SpeechResultLike>> }
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechWindow = Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor };

interface AskLine { id: number; question: string; response?: AskAnswer; typing?: boolean }
const examples = ["Who is the top scorer?", "What is the run rate?", "How many sixes so far?"];

export function AskScreen({ compact = false }: { compact?: boolean }) {
  const ask = useMatchStore((state) => state.ask);
  const [lines, setLines] = useState<AskLine[]>([]);
  const [question, setQuestion] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [thinking, setThinking] = useState(false);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const sequence = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const speechWindow = window as SpeechWindow;
    setVoiceAvailable(Boolean(speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition));
    return () => speechRef.current?.stop();
  }, []);

  const askNow = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || thinking) return;
    const id = ++sequence.current;
    setQuestion("");
    setThinking(true);
    setLines((current) => [...current, { id, question: trimmed, typing: true }]);
    try {
      const answerPromise = ask(trimmed);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 300));
      const response = await answerPromise;
      setLines((current) => current.map((line) => line.id === id ? { id, question: trimmed, response } : line));
    } catch {
      setLines((current) => current.map((line) => line.id === id ? {
        id,
        question: trimmed,
        response: { answer: "I couldn't reach the match service. Please try again.", source: "Connection error", refused: true },
      } : line));
    } finally {
      setThinking(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void askNow(question);
  };

  const toggleVoice = () => {
    if (listening) {
      speechRef.current?.stop();
      setListening(false);
      return;
    }
    const speechWindow = window as SpeechWindow;
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      const transcript = result?.[0]?.transcript;
      if (transcript) setQuestion(transcript);
    };
    recognition.onend = () => setListening(false);
    speechRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  return (
    <Card className={`ask-card ${compact ? "ask-card-compact" : ""}`}>
      <div className="ask-heading"><div className="ask-badge"><Sparkles size={17} /></div><div><p className="eyebrow">MATCH BUDDY</p><h2>Ask the match</h2></div><span className="local-label">MATCH FACTS</span></div>
      <p className="ask-intro">Straight from the scorecard. No guesswork, just match facts.</p>
      <div className="ask-conversation" role="log" aria-label="Match questions and answers" aria-live="polite">
        {lines.length === 0 ? <div className="ask-empty"><CircleHelp size={20} /><p>Ask what’s happening out there.</p></div> : lines.map((line) => <article className="ask-exchange" key={line.id}>
          <p className="ask-question">{line.question}</p>
          {line.typing ? <div className="typing-indicator" aria-label="Match buddy is thinking"><i /><i /><i /></div> : line.response && <div className={`ask-answer ${line.response.refused ? "ask-refusal" : ""}`}>
            <p>{line.response.answer}</p><span className="source-pill">{line.response.source}</span>
          </div>}
        </article>)}
      </div>
      {lines.length === 0 && <div className="ask-examples">{examples.map((example) => <button key={example} type="button" onClick={() => void askNow(example)}>{example}</button>)}</div>}
      <form className="ask-composer" onSubmit={submit}>
        <label htmlFor="ask-question" className="sr-only">Ask a question about this match</label>
        <input ref={inputRef} id="ask-question" value={question} onChange={(event) => setQuestion(event.currentTarget.value)} placeholder="Ask a match question…" maxLength={140} />
        {voiceAvailable && <button type="button" className={`voice-button ${listening ? "voice-listening" : ""}`} onClick={toggleVoice} aria-label={listening ? "Stop listening" : "Ask by voice"}>
          {listening ? <MicOff size={17} /> : <Mic size={17} />}{listening && <span className="voice-wave" aria-hidden="true"><i /><i /><i /><i /></span>}
        </button>}
        <ActionButton type="submit" aria-label="Ask question" disabled={!question.trim() || thinking}><Send size={16} /></ActionButton>
      </form>
    </Card>
  );
}
