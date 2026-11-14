import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { get, post } from '../utils/api';

const SessionManager = ({ userId, userName, isAdmin }) => {
  const [sessions, setSessions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAllSessions, setShowAllSessions] = useState(false);

  useEffect(() => {
    if (isAdmin) {
      fetchAllSessions();
    } else {
      fetchUserSessions(userId);
    }
  }, [userId, isAdmin, showAllSessions]);

  const fetchAllSessions = async () => {
    try {
      setIsLoading(true);
      const params = showAllSessions ? '' : '?active_only=true';
      const response = await get(`/sessions${params}`);
      // Backend returns a bare array; guard so an unexpected object shape
      // can never crash the reduce() below (ErrorBoundary on /users).
      setSessions(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error('Error fetching sessions:', error);
      toast.error('Failed to load sessions');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchUserSessions = async (uid) => {
    try {
      setIsLoading(true);
      const response = await get(`/sessions/user/${uid}?active_only=true`);
      setSessions(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error('Error fetching sessions:', error);
      toast.error('Failed to load sessions');
    } finally {
      setIsLoading(false);
    }
  };

  const revokeSession = async (sessionId, targetUserName) => {
    try {
      await post(`/sessions/${sessionId}/revoke`);
      toast.success(`Session revoked for ${targetUserName}`);
      // Refresh sessions
      if (isAdmin) {
        fetchAllSessions();
      } else {
        fetchUserSessions(userId);
      }
    } catch (error) {
      console.error('Error revoking session:', error);
      toast.error(error.response?.data?.detail || 'Failed to revoke session');
    }
  };

  const revokeAllUserSessions = async (targetUserId, targetUserName) => {
    if (!confirm(`Are you sure you want to revoke ALL active sessions for ${targetUserName}? They will be logged out from all devices.`)) {
      return;
    }

    try {
      const response = await post(`/sessions/user/${targetUserId}/revoke-all`);
      toast.success(response.data.message || `All sessions revoked for ${targetUserName}`);
      // Refresh sessions
      if (isAdmin) {
        fetchAllSessions();
      } else {
        fetchUserSessions(userId);
      }
    } catch (error) {
      console.error('Error revoking all sessions:', error);
      toast.error(error.response?.data?.detail || 'Failed to revoke sessions');
    }
  };

  const getDeviceIcon = (deviceType) => {
    switch (deviceType) {
      case 'mobile': return '📱';
      case 'tablet': return '📟';
      case 'desktop': return '🖥️';
      default: return '💻';
    }
  };

  const getBrowserIcon = (browser) => {
    switch (browser) {
      case 'Chrome': return '🌐';
      case 'Safari': return '🧭';
      case 'Firefox': return '🦊';
      case 'Edge': return '🔷';
      case 'Opera': return '🎭';
      default: return '🌐';
    }
  };

  const formatTime = (isoString) => {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  const isActive = (expiresAt) => {
    return new Date(expiresAt) > new Date();
  };

  // Group sessions by user (for admin view)
  const sessionsByUser = isAdmin ? sessions.reduce((acc, session) => {
    if (!acc[session.user_id]) {
      acc[session.user_id] = {
        user_id: session.user_id,
        username: session.username,
        full_name: session.full_name,
        sessions: []
      };
    }
    acc[session.user_id].sessions.push(session);
    return acc;
  }, {}) : null;

  return (
    <div className="space-y-4">
      {/* Header with toggle for admin */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
          {isAdmin ? 'All User Sessions' : 'Your Active Sessions'}
        </h3>
        {isAdmin && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showAllSessions}
              onChange={(e) => setShowAllSessions(e.target.checked)}
              className="rounded"
            />
            <span className="text-stone-600 dark:text-stone-400">Show all sessions</span>
          </label>
        )}
      </div>

      {isLoading ? (
        <div className="text-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#D9C9A8] dark:border-[#4A3D2A] mx-auto"></div>
          <p className="mt-4 text-stone-600 dark:text-stone-400">Loading sessions...</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="text-center py-8 bg-white dark:bg-stone-800 rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A]">
          <p className="text-stone-600 dark:text-stone-400">No active sessions found</p>
        </div>
      ) : isAdmin ? (
        // Admin view: Grouped by user
        <div className="space-y-4">
          {Object.values(sessionsByUser).map((userGroup) => (
            <div key={userGroup.user_id} className="border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg overflow-hidden bg-white dark:bg-stone-800">
              {/* User header */}
              <div className="px-4 py-3 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] border-b border-[#D9C9A8] dark:border-[#4A3D2A] flex items-center justify-between">
                <div>
                  <h4 className="font-semibold text-stone-900 dark:text-stone-100">{userGroup.full_name}</h4>
                  <p className="text-sm text-stone-600 dark:text-stone-400">@{userGroup.username}</p>
                </div>
                <button
                  onClick={() => revokeAllUserSessions(userGroup.user_id, userGroup.full_name)}
                  className="px-3 py-1 bg-[hsl(var(--destructive)/0.08)] hover:bg-red-200 dark:bg-[hsl(var(--destructive)/0.1)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive rounded text-sm font-medium transition-colors"
                >
                  Revoke All ({userGroup.sessions.length})
                </button>
              </div>

              {/* Sessions list */}
              <div className="divide-y divide-stone-200 dark:divide-stone-700">
                {userGroup.sessions.map((session) => (
                  <div key={session.id} className="px-4 py-3 flex items-center justify-between hover:bg-stone-50 dark:hover:bg-stone-700/50">
                    <div className="flex items-center gap-4">
                      {/* Device icon */}
                      <div className="text-2xl">
                        {getDeviceIcon(session.device_type)}
                      </div>

                      {/* Session info */}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-stone-900 dark:text-stone-100">
                            {session.device_type === 'mobile' ? 'Mobile' :
                             session.device_type === 'tablet' ? 'Tablet' : 'Desktop'}
                          </span>
                          <span className="text-stone-500 dark:text-stone-400">•</span>
                          <span className="text-sm text-stone-600 dark:text-stone-400 flex items-center gap-1">
                            {getBrowserIcon(session.browser)} {session.browser}
                          </span>
                          <span className="text-stone-500 dark:text-stone-400">•</span>
                          <span className="text-sm text-stone-600 dark:text-stone-400">{session.os}</span>
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                          <span>IP: {session.ip_address}</span>
                          <span className="mx-2">•</span>
                          <span>{session.location}</span>
                          <span className="mx-2">•</span>
                          <span>Last active: {formatTime(session.last_activity)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-3">
                      {session.is_current_session && (
                        <span className="px-2 py-1 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] rounded text-xs font-medium">
                          Current Session
                        </span>
                      )}
                      <button
                        onClick={() => revokeSession(session.id, userGroup.full_name)}
                        disabled={session.is_current_session}
                        className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                          session.is_current_session
                            ? 'bg-stone-100 text-stone-500 dark:text-stone-400 cursor-not-allowed'
                            : 'bg-[hsl(var(--destructive)/0.08)] hover:bg-red-200 dark:bg-[hsl(var(--destructive)/0.1)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive dark:text-destructive'
                        }`}
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        // User view: List of own sessions
        <div className="border border-[#D9C9A8] dark:border-[#4A3D2A] rounded-lg overflow-hidden bg-white dark:bg-stone-800">
          <div className="divide-y divide-stone-200 dark:divide-stone-700">
            {sessions.map((session) => (
              <div key={session.id} className="px-4 py-3 flex items-center justify-between hover:bg-stone-50 dark:hover:bg-stone-700/50">
                <div className="flex items-center gap-4">
                  {/* Device icon */}
                  <div className="text-2xl">
                    {getDeviceIcon(session.device_type)}
                  </div>

                  {/* Session info */}
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-stone-900 dark:text-stone-100">
                        {session.device_type === 'mobile' ? 'Mobile' :
                         session.device_type === 'tablet' ? 'Tablet' : 'Desktop'}
                      </span>
                      <span className="text-stone-500 dark:text-stone-400">•</span>
                      <span className="text-sm text-stone-600 dark:text-stone-400 flex items-center gap-1">
                        {getBrowserIcon(session.browser)} {session.browser}
                      </span>
                      <span className="text-stone-500 dark:text-stone-400">•</span>
                      <span className="text-sm text-stone-600 dark:text-stone-400">{session.os}</span>
                    </div>
                    <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      <span>IP: {session.ip_address}</span>
                      <span className="mx-2">•</span>
                      <span>{session.location}</span>
                      <span className="mx-2">•</span>
                      <span>Login: {formatTime(session.login_time)}</span>
                      <span className="mx-2">•</span>
                      <span>Last active: {formatTime(session.last_activity)}</span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-3">
                  {session.is_current_session && (
                    <span className="px-2 py-1 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] rounded text-xs font-medium">
                      This Device
                    </span>
                  )}
                  <button
                    onClick={() => revokeSession(session.id, userName)}
                    disabled={session.is_current_session}
                    className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                      session.is_current_session
                        ? 'bg-stone-100 text-stone-500 dark:text-stone-400 cursor-not-allowed'
                        : 'bg-[hsl(var(--destructive)/0.08)] hover:bg-red-200 dark:bg-[hsl(var(--destructive)/0.1)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive dark:text-destructive'
                    }`}
                  >
                    {session.is_current_session ? "Current" : "Revoke"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Revoke all button for users */}
          {sessions.length > 1 && (
            <div className="px-4 py-3 bg-stone-50 dark:bg-stone-700/50 border-t border-stone-200 dark:border-stone-700">
              <button
                onClick={() => revokeAllUserSessions(userId, userName)}
                className="w-full px-4 py-2 bg-destructive hover:bg-destructive text-white rounded-lg font-medium transition-colors"
              >
                Revoke All Other Sessions
              </button>
            </div>
          )}
        </div>
      )}

      {/* Info for admin */}
      {isAdmin && (
        <div className="mt-4 p-3 bg-[#F1ECE3] dark:bg-muted border border-border rounded-lg">
          <p className="text-sm text-[#5C4A3F] dark:text-[#A08D7B]">
            <strong>💡 Tip:</strong> Use this to monitor suspicious login activity. If you see sessions from unknown IPs/devices, revoke them immediately and ask the user to change their password.
          </p>
        </div>
      )}
    </div>
  );
};

export default SessionManager;
