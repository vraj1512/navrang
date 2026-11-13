import React, { useState, useEffect } from 'react';
import { Fingerprint, Trash2, Plus, Smartphone, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { useAuth } from '../contexts/AuthContext';
import {
  isPlatformAuthenticatorAvailable,
  getBiometricName,
  registerBiometric,
  listCredentials,
  deleteCredential,
  isWebAuthnSupported
} from '../utils/webauthn';

const BiometricSettings = ({ onClose }) => {
  const { user, refreshUser } = useAuth();
  const [isSupported, setIsSupported] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);
  const [credentials, setCredentials] = useState([]);
  const [deletingId, setDeletingId] = useState(null);
  const [biometricName, setBiometricName] = useState('Biometric');

  useEffect(() => {
    checkSupportAndLoadCredentials();
  }, []);

  const checkSupportAndLoadCredentials = async () => {
    setIsLoading(true);
    try {
      const webAuthnSupported = isWebAuthnSupported();
      const platformAvailable = await isPlatformAuthenticatorAvailable();
      setIsSupported(webAuthnSupported && platformAvailable);
      
      if (webAuthnSupported) {
        setBiometricName(getBiometricName());
      }

      const result = await listCredentials();
      if (result.success) {
        setCredentials(result.credentials || []);
      }
    } catch (error) {
      console.error('Error loading biometric settings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleEnableBiometric = async () => {
    setIsRegistering(true);
    try {
      localStorage.removeItem('biometric_setup_prompted');

      const result = await registerBiometric();

      if (result.success) {
        toast.success(result.message || 'Biometric authentication enabled!');
        await checkSupportAndLoadCredentials();
        if (refreshUser) {
          await refreshUser();
        }
        // Don't close popover after adding - let user see the new device
      } else {
        toast.error(result.error || 'Failed to enable biometric authentication');
      }
    } catch (error) {
      console.error('Biometric registration error:', error);
      toast.error('Failed to enable biometric authentication');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleDeleteCredential = async (credentialId) => {
    setDeletingId(credentialId);
    try {
      const result = await deleteCredential(credentialId);

      if (result.success) {
        toast.success('Device removed successfully');
        await checkSupportAndLoadCredentials();
        if (refreshUser) {
          await refreshUser();
        }
        // Close popover if no more devices
        if (credentials.length <= 1 && onClose) {
          setTimeout(() => onClose(), 500);
        }
      } else {
        toast.error(result.error || 'Failed to remove device');
      }
    } catch (error) {
      console.error('Error deleting credential:', error);
      toast.error('Failed to remove device');
    } finally {
      setDeletingId(null);
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'Never';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  if (isLoading) {
    return (
      <div className="p-4 flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--success))]" />
        <span className="ml-2 text-sm text-stone-600 dark:text-stone-400">Loading...</span>
      </div>
    );
  }

  const isEnabled = credentials.length > 0;

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-3 pb-3 border-b border-stone-200 dark:border-stone-700">
        <div className="p-2 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-lg">
          <Fingerprint className="h-5 w-5 text-[hsl(var(--success))]" />
        </div>
        <div>
          <h3 className="font-semibold text-stone-900 dark:text-white">Biometric Login</h3>
          <p className="text-xs text-stone-500 dark:text-stone-400">{biometricName}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
        {isEnabled ? (
          <>
            <CheckCircle2 className="h-4 w-4 text-[hsl(var(--success))]" />
            <span className="text-sm font-medium text-[hsl(var(--success))]">
              Enabled
            </span>
            <span className="text-xs text-stone-500 dark:text-stone-400 ml-auto">
              {credentials.length} device{credentials.length !== 1 ? 's' : ''}
            </span>
          </>
        ) : (
          <>
            <AlertCircle className="h-4 w-4 text-[#7A591D] dark:text-[#C89B4B]" />
            <span className="text-sm font-medium text-[#7A591D] dark:text-[#C89B4B]">
              Not Enabled
            </span>
          </>
        )}
      </div>

      {!isSupported && (
        <div className="p-3 rounded-lg bg-[#E9D9B4]/40 dark:bg-amber-900/20 border border-[#D9C9A8] dark:border-amber-800">
          <p className="text-xs text-[#7A591D] dark:text-[#C89B4B]">
            Biometric authentication is not supported on this device or browser.
          </p>
        </div>
      )}

      {isSupported && credentials.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-stone-600 dark:text-stone-400 uppercase tracking-wide">
            Registered Devices
          </p>
          {credentials.map((cred) => (
            <div
              key={cred.id || cred.credential_id}
              className="flex items-center gap-3 p-3 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700"
            >
              <Smartphone className="h-4 w-4 text-stone-500 dark:text-stone-400" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-stone-900 dark:text-white truncate">
                  {cred.device_name || 'Unknown Device'}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Added: {formatDate(cred.created_at)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDeleteCredential(cred.id || cred.credential_id)}
                disabled={deletingId === (cred.id || cred.credential_id)}
                className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-[hsl(var(--destructive)/0.08)] dark:hover:bg-[hsl(var(--destructive)/0.1)]"
              >
                {deletingId === (cred.id || cred.credential_id) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </Button>
            </div>
          ))}
        </div>
      )}

      {isSupported && (
        <Button
          onClick={handleEnableBiometric}
          disabled={isRegistering}
          className="w-full bg-[hsl(var(--success))] text-white"
        >
          {isRegistering ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Setting up...
            </>
          ) : (
            <>
              <Plus className="h-4 w-4 mr-2" />
              {isEnabled ? 'Add Another Device' : `Enable ${biometricName}`}
            </>
          )}
        </Button>
      )}

      <p className="text-xs text-center text-stone-500 dark:text-stone-400">
        Your biometric data never leaves your device
      </p>
    </div>
  );
};

export default BiometricSettings;
