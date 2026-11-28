import React, { useState } from 'react';
import { Loader2, MessageSquare, Send } from 'lucide-react';
import type { AnalyzedBill, AppPage, BillWorkspaceTab, ChatMessage } from '../types.ts';

interface AssistantPageProps {
  bill: AnalyzedBill | null;
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
}

const STARTER_QUESTIONS = [
  'Explain my bill in simple English',
  'Which charges should I ask the hospital to clarify?',
  'Why are there two entries for the same medicine?',
  'What are consumable charges?',
];

function cleanDisplayText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[*•]\s+/gm, '- ')
    .replace(/(^|\s)\*([^*\n]+)\*(\s|$)/g, '$1$2$3')
    .trim();
}

export const AssistantPage: React.FC<AssistantPageProps> = ({ bill, onNavigate }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: bill
        ? `Loaded your bill from ${bill.metadata.hospitalName}. Ask about any charge, medical term, duplicate entry, or insurance estimate.`
        : 'Upload a bill for line-by-line help, or ask a general question about hospital charges, medical terms, or reference rates.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setIsSending(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          history: nextHistory,
          bill,
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      const replyText =
        res.ok && data.reply
          ? cleanDisplayText(data.reply)
          : data.error || 'Unable to answer right now. Please try again.';

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: replyText,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: 'Network error contacting the assistant. Please try again.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">AI Bill Assistant</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {bill
              ? `Grounded in ${bill.metadata.hospitalName} (${bill.lineItems.length} items)`
              : 'Ask any hospital billing or medical terminology question'}
          </p>
        </div>
        {!bill && (
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg self-start cursor-pointer"
          >
            Upload Bill
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {STARTER_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void sendQuestion(q)}
            disabled={isSending}
            className="px-3 py-1.5 text-xs font-medium text-[#0b2e2b] bg-white border border-emerald-950/15 hover:bg-emerald-50/70 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="bg-white border border-emerald-950/10 rounded-2xl flex flex-col h-[520px]">
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-[#0b2e2b] text-white'
                    : 'bg-[#f5f7f6] text-[#0b1f1d] border border-emerald-950/10'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800 mb-1">
                    <MessageSquare className="w-3.5 h-3.5" />
                    ClearMed Assistant
                  </div>
                )}
                {msg.content}
              </div>
            </div>
          ))}

          {isSending && (
            <div className="flex justify-start">
              <div className="bg-[#f5f7f6] border border-emerald-950/10 rounded-xl px-4 py-3 text-xs text-slate-600 inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                Checking bill details...
              </div>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="p-4 border-t border-emerald-950/10 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about any charge, test, or verification flag..."
            className="flex-1 px-4 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
};
