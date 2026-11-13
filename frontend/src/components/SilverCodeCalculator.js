import React, { useState } from 'react';
import { Calculator, Copy } from 'lucide-react';
import api from '../utils/api';

const SilverCodeCalculator = () => {
  const [melting, setMelting] = useState('');
  const [touch, setTouch] = useState('');
  const [encodedCode, setEncodedCode] = useState('');
  
  const [decodeInput, setDecodeInput] = useState('');
  const [decodedMelting, setDecodedMelting] = useState(null);
  const [decodedTouch, setDecodedTouch] = useState(null);
  
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleEncode = async () => {
    setError('');
    setSuccess('');
    
    if (!melting || !touch) {
      setError('Please enter both melting and touch values');
      return;
    }

    try {
      const response = await api.post('/api/stock/silver-code/encode', {
        melting: parseFloat(melting),
        touch: parseFloat(touch)
      });
      setEncodedCode(response.data.code);
      setSuccess('Code generated successfully');
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to generate code');
    }
  };

  const handleDecode = async () => {
    setError('');
    setSuccess('');
    
    if (!decodeInput) {
      setError('Please enter a code to decode');
      return;
    }

    try {
      const response = await api.post('/api/stock/silver-code/decode', {
        code: decodeInput.toUpperCase()
      });
      setDecodedMelting(response.data.melting);
      setDecodedTouch(response.data.touch);
      setSuccess('Code decoded successfully');
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to decode code');
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setSuccess('Copied to clipboard');
    setTimeout(() => setSuccess(''), 2000);
  };

  return (
    <div className="rounded-xl border border-[#E8DCC8] bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <Calculator className="h-5 w-5 text-[#8A929C]" />
        <h3 className="text-lg font-semibold text-[#1F1612]">Silver Tag Code Calculator</h3>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-[hsl(var(--destructive)/0.08)] border border-[hsl(var(--destructive)/0.3)] p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {success && (
        <div className="mb-4 rounded-lg bg-[hsl(var(--success)/0.08)] border border-[hsl(var(--success)/0.3)] p-3 text-sm text-[hsl(var(--success))]">
          {success}
        </div>
      )}

      <div className="space-y-6">
        {/* Encode Section */}
        <div>
          <h4 className="mb-3 text-sm font-semibold text-[#5C4A3A]">Encode (Melting + Touch → Code)</h4>
          <div className="flex flex-wrap gap-3">
            <div className="relative">
              <input
                type="number"
                placeholder="Melting (e.g., 60)"
                value={melting}
                onChange={(e) => setMelting(e.target.value)}
                className="w-40 rounded-lg border border-[#D4C4B0] px-3 py-2 pr-8 text-sm focus:border-[#8A929C] focus:outline-none focus:ring-1 focus:ring-[#8A929C]"
              />
              <span className="absolute right-3 top-2.5 text-sm text-[#9A8674]">%</span>
            </div>
            <div className="relative">
              <input
                type="number"
                placeholder="Touch (e.g., 70)"
                value={touch}
                onChange={(e) => setTouch(e.target.value)}
                className="w-40 rounded-lg border border-[#D4C4B0] px-3 py-2 pr-8 text-sm focus:border-[#8A929C] focus:outline-none focus:ring-1 focus:ring-[#8A929C]"
              />
              <span className="absolute right-3 top-2.5 text-sm text-[#9A8674]">%</span>
            </div>
            <button
              onClick={handleEncode}
              className="rounded-lg bg-[#8A929C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7A828C] transition"
            >
              Generate Code
            </button>
          </div>
          {encodedCode && (
            <div className="mt-3 flex items-center gap-3 rounded-lg bg-[#F5F1EA] p-3">
              <span className="text-sm font-semibold text-[#5C4A3A]">Code:</span>
              <span className="font-mono text-lg font-bold text-[#8A929C]">{encodedCode}</span>
              <button
                onClick={() => copyToClipboard(encodedCode)}
                className="flex items-center gap-1 rounded-lg border border-[#D4C4B0] bg-white px-3 py-1 text-xs font-semibold text-[#5C4A3A] hover:bg-[#F5F1EA] transition"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            </div>
          )}
        </div>

        <div className="border-t border-[#E8DCC8]"></div>

        {/* Decode Section */}
        <div>
          <h4 className="mb-3 text-sm font-semibold text-[#5C4A3A]">Decode (Code → Melting + Touch)</h4>
          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              placeholder="Code (e.g., A70)"
              value={decodeInput}
              onChange={(e) => setDecodeInput(e.target.value.toUpperCase())}
              maxLength={10}
              className="w-40 rounded-lg border border-[#D4C4B0] px-3 py-2 font-mono text-sm focus:border-[#8A929C] focus:outline-none focus:ring-1 focus:ring-[#8A929C]"
            />
            <button
              onClick={handleDecode}
              className="rounded-lg bg-[#8A929C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#7A828C] transition"
            >
              Decode
            </button>
          </div>
          {decodedMelting !== null && decodedTouch !== null && (
            <div className="mt-3 flex items-center gap-6 rounded-lg bg-[#F5F1EA] p-3">
              <div>
                <span className="text-sm font-semibold text-[#5C4A3A]">Melting: </span>
                <span className="text-lg font-bold text-[hsl(var(--success))]">{decodedMelting}%</span>
              </div>
              <div>
                <span className="text-sm font-semibold text-[#5C4A3A]">Touch: </span>
                <span className="text-lg font-bold text-[hsl(var(--success))]">{decodedTouch}%</span>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-[#E8DCC8]"></div>

        {/* Reference Table */}
        <div>
          <h4 className="mb-3 text-sm font-semibold text-[#5C4A3A]">Melting Reference Table</h4>
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F9F7F4] p-4 sm:grid-cols-5">
            <div className="text-sm"><strong className="text-[#8A929C]">A</strong> = 60%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">B</strong> = 65%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">C</strong> = 70%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">D</strong> = 75%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">E</strong> = 80%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">F</strong> = 85%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">G</strong> = 90%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">H</strong> = 95%</div>
            <div className="text-sm"><strong className="text-[#8A929C]">I</strong> = 100%</div>
          </div>
          <p className="mt-2 text-xs text-[#9A8674]">
            Example: A70 = Melting 60%, Touch 70%
          </p>
        </div>
      </div>
    </div>
  );
};

export default SilverCodeCalculator;
