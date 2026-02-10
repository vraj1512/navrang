import React from 'react';

/**
 * 🤖 AIStatusIndicator Component
 *
 * Pulsing circular indicator showing AI is active/listening
 * Displays current business health score
 */
const AIStatusIndicator = ({ score = 85, status = 'active' }) => {
  const getStatusColor = () => {
    if (score >= 80) return '#10B981'; // Green
    if (score >= 60) return '#F59E0B'; // Amber
    return '#EF4444'; // Red
  };

  const getStatusText = () => {
    if (score >= 80) return 'Excellent';
    if (score >= 60) return 'Good';
    return 'Needs Attention';
  };

  return (
    <div className="flex items-center gap-3">
      {/* Pulsing AI Icon */}
      <div className="relative">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{
            background: 'linear-gradient(135deg, #00D4FF, #0099FF)',
            boxShadow: '0 0 20px rgba(0, 212, 255, 0.5)',
            animation: 'aiPulse 2s ease-in-out infinite'
          }}
        >
          <span className="text-xl">🤖</span>
        </div>
        {/* Pulse rings */}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            border: '2px solid rgba(0, 212, 255, 0.5)',
            animation: 'pulse-ring 2s ease-out infinite'
          }}
        />
      </div>

      {/* Status Text */}
      <div>
        <p className="text-white text-sm font-semibold">
          AI Status: <span style={{ color: getStatusColor() }}>{getStatusText()}</span>
        </p>
        <p className="text-xs text-white/60">Health Score: {score}/100</p>
      </div>
    </div>
  );
};

export default AIStatusIndicator;
