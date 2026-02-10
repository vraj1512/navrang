import React from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * 🎯 HubButton Component
 *
 * Large, touch-optimized hub entry button
 * Shows hub icon, name, and pending items count
 */
const HubButton = ({
  hubId,
  icon,
  label,
  description,
  pendingCount = 0,
  gradient,
  glowColor
}) => {
  const navigate = useNavigate();

  const hubClasses = {
    'order': 'order-hub',
    'operations': 'operations-hub',
    'finance': 'finance-hub',
    'analytics': 'analytics-hub',
    'admin': 'admin-hub',
    'system': 'system-hub'
  };

  const hubRoutes = {
    'order': '/orders/hub-dashboard',
    'operations': '/operations/hub-dashboard',
    'finance': '/finance/hub-dashboard',
    'analytics': '/analytics/hub-dashboard',
    'admin': '/admin/hub-dashboard',
    'system': '/system/hub-dashboard'
  };

  const handlePress = () => {
    navigate(hubRoutes[hubId] || '/');
  };

  return (
    <button
      onClick={handlePress}
      className={`
        hub-button ${hubClasses[hubId] || ''}
        relative active:scale-[0.96]
      `}
    >
      {/* Pending Badge */}
      {pendingCount > 0 && (
        <span className="pending-badge">
          {pendingCount > 99 ? '99+' : pendingCount}
        </span>
      )}

      {/* Hub Icon */}
      <div className="hub-icon">
        {icon}
      </div>

      {/* Hub Label */}
      <span className="text-white font-semibold text-sm">
        {label}
      </span>

      {/* Description (visible on hover/focus) */}
      {description && (
        <span className="text-xs text-white/60 mt-1 text-center px-2">
          {description}
        </span>
      )}
    </button>
  );
};

export default HubButton;
