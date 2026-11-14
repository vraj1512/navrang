import React, { useState, useRef, useEffect } from 'react';
import { post } from '../utils/api';
import { X, Send, Command, Loader2 } from 'lucide-react';

export default function AIAssistantWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'Hi Vraj! I am OpenClaw, your AI ERP assistant. How can I help you today?' }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim()) return;

    const newMessages = [...messages, { role: 'user', content: input }];
    setMessages(newMessages);
    setInput('');
    setIsLoading(true);

    try {
      const response = await post('/ai-agent/chat', {
        messages: newMessages
      });
      
      setMessages(prev => [...prev, { role: 'assistant', content: response.response }]);
    } catch (error) {
      console.error('AI chat error:', error);
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: 'Sorry, I encountered an error connecting to the ERP system.' 
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* Floating Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="fixed bottom-6 right-6 p-4 rounded-full bg-[#5C0E1B] text-[#F7F0E2] shadow-card-lg transition-transform z-50 flex items-center justify-center hover:bg-[#7A1F2E]"
        >
          <Command size={24} className="mr-2" />
          <span className="font-semibold">OpenClaw Agent</span>
        </button>
      )}

      {/* Chat Window */}
      {isOpen && (
        <div className="fixed bottom-6 right-6 w-96 h-[500px] bg-card rounded-card shadow-card-lg border border-[#E7DCC6] dark:border-[#3A2F26] flex flex-col z-50 overflow-hidden transform transition-colors">
          {/* Header */}
          <div className="bg-[#5C0E1B] text-[#F7F0E2] p-4 flex justify-between items-center">
            <div className="flex items-center space-x-2">
              <Command size={20} />
              <h3 className="font-display font-semibold">OpenClaw AI ERP</h3>
            </div>
            <button 
              onClick={() => setIsOpen(false)}
              className="text-[#D9BFA8] hover:text-white transition-colors"
            >
              <X size={20} />
            </button>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F7F4EF] dark:bg-[#1A1310]">
            {messages.map((msg, idx) => (
              <div 
                key={idx} 
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div 
                  className={`max-w-[80%] rounded-card px-4 py-2 text-sm shadow-sm ${
                    msg.role === 'user' 
                      ? 'bg-[#5C0E1B] text-[#F7F0E2] rounded-br-none' 
                      : 'bg-white dark:bg-[#241C18] border border-[#E7DCC6] dark:border-[#3A2F26] text-[#1F1612] dark:text-[#F3E6CC] rounded-bl-none'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-card border border-[#E7DCC6] dark:border-[#3A2F26] text-stone-500 dark:text-stone-400 rounded-card rounded-bl-none px-4 py-2 flex items-center space-x-2 shadow-card">
                  <Loader2 size={16} className="animate-spin" />
                  <span className="text-sm">Agent thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="p-4 bg-card border-t border-[#E7DCC6] dark:border-[#3A2F26] flex items-center space-x-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Ask OpenClaw to check pending work..."
              className="flex-1 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#1F1612] dark:text-[#F3E6CC] rounded-full px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#B58A3A]"
            />
            <button 
              onClick={handleSend}
              disabled={isLoading || !input.trim()}
              className="p-2 bg-[#5C0E1B] text-[#F7F0E2] rounded-full hover:bg-[#7A1F2E] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Send size={18} className="translate-x-0.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
