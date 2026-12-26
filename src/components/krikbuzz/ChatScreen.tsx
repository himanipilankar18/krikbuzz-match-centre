import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send, ShieldCheck } from "lucide-react";
import { useMatchStore } from "@/lib/match/match-store";
import { strings } from "@/lib/match/strings";
import { ActionButton, Card, SectionHeading } from "./ui";

function ChatAvatar({ initials, tone }: { initials: string; tone: number }) {
  return <span className={`chat-avatar avatar-tone-${tone}`} aria-hidden="true">{initials}</span>;
}

export function ChatScreen({ compact = false }: { compact?: boolean }) {
  const messages = useMatchStore((state) => state.chat);
  const sendChat = useMatchStore((state) => state.sendChat);
  const blockedNotice = useMatchStore((state) => state.blockedNotice);
  const chatError = useMatchStore((state) => state.chatError);
  const rateLimitUntil = useMatchStore((state) => state.rateLimitUntil);
  const demoSignedIn = useMatchStore((state) => state.demoSignedIn);
  const [text, setText] = useState("");
  const [now, setNow] = useState(Date.now());
  const bottomRef = useRef<HTMLDivElement>(null);
  const remaining = rateLimitUntil ? Math.max(0, Math.ceil((rateLimitUntil - now) / 1000)) : 0;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!text.trim() || remaining > 0) return;
    const result = await sendChat(text);
    if (result === "sent") setText("");
  };

  return (
    <Card className={`chat-card ${compact ? "chat-card-compact" : ""}`}>
      <div className="chat-header"><SectionHeading eyebrow="THE FAN STAND" title="Match chat" action={<span className="chat-online"><span className="online-dot" />Live</span>} /><p>Big moments, good banter. Keep it friendly.</p></div>
      <div className="chat-messages" role="log" aria-label="Match chat messages" aria-live="polite">
        {messages.length === 0 ? <div className="chat-empty"><span><MessageCircle size={22} /></span><strong>{strings.beFirst}</strong><p>Send the first cheer for your team.</p></div> : messages.map((message) => <article className={`chat-message ${message.mine ? "chat-mine" : ""}`} key={message.id}>
          {!message.mine && <ChatAvatar initials={message.initials} tone={message.tone} />}
          <div className="chat-message-content"><div className="chat-meta"><strong>{message.mine ? "You" : message.name}</strong><time>{new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(message.at))}</time></div><div className="chat-bubble">{message.text}</div></div>
          {message.mine && <ChatAvatar initials={message.initials} tone={message.tone} />}
        </article>)}
        <div ref={bottomRef} />
      </div>
      <div className="chat-bottom">
        {!demoSignedIn && <p className="chat-signin-hint"><ShieldCheck size={14} />Try as a demo fan to join the chat.</p>}
        {blockedNotice && <p className="inline-notice notice-blocked" role="status">{strings.blocked}</p>}
        {chatError && <p className="inline-notice notice-blocked" role="alert">{chatError}</p>}
        {remaining > 0 && <p className="inline-notice notice-rate" role="status">{strings.rateLimit(remaining)}</p>}
        <form className="chat-composer" onSubmit={(event) => void submit(event)}>
          <label htmlFor="chat-message" className="sr-only">Write a match chat message</label>
          <input id="chat-message" value={text} onChange={(event) => setText(event.currentTarget.value)} placeholder="Say something nice…" maxLength={200} disabled={remaining > 0} />
          <ActionButton type="submit" aria-label="Send message" disabled={!text.trim() || remaining > 0}><Send size={17} /></ActionButton>
        </form>
        <div className="chat-safety"><span>200 characters max</span><span><ShieldCheck size={12} /> Friendly chat only</span></div>
      </div>
    </Card>
  );
}
