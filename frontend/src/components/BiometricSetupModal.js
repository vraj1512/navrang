/**
 * BiometricSetupModal Component
 *
 * Prompts users to enable biometric authentication (Face ID, Touch ID, Windows Hello)
 * for faster login. Shows only once per session unless dismissed.
 */

import React, { useState, useEffect } from 'react';
import { Fingerprint, X, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { registerBiometric, getBiometricName, isPlatformAuthenticatorAvailable } from '../utils/webauthn';

const BiometricSetupModal = ({ isOpen, onClose, onSuccess }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [biometricName, setBiometricName] = useState('Biometric Login');
  const [isSupported, setIsSupported] = useState(false);

  // Check if platform authenticator is available
  useEffect(() => {
    console.log('🔐 BiometricSetupModal: Component mounted, isOpen:', isOpen);

    const checkSupport = async () => {
      const available = await isPlatformAuthenticatorAvailable();
      console.log('🔐 BiometricSetupModal: Platform authenticator available:', available);
      setIsSupported(available);
      if (available) {
        const name = getBiometricName();
        console.log('🔐 BiometricSetupModal: Biometric name:', name);
        setBiometricName(name);
      }
    };

    if (isOpen) {
      console.log('✅ BiometricSetupModal: Modal is open, checking support...');
      checkSupport();
    }
  }, [isOpen]);

  // Prevent body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = 'unset';
      };
    }
  }, [isOpen]);

  // Close on ESC key
  useEffect(() => {
    const handleEscape = (e) => {
      if (e.key === 'Escape' && isOpen && !isLoading) {
        handleDismiss();
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, isLoading]);

  const handleEnableBiometric = async () => {
    setIsLoading(true);

    try {
      const result = await registerBiometric();

      if (result.success) {
        toast.success(result.message || 'Biometric authentication enabled!');

        // Mark as setup complete in localStorage
        localStorage.setItem('biometric_setup_prompted', 'true');

        // Notify parent component
        if (onSuccess) {
          onSuccess();
        }

        onClose();
      } else {
        toast.error(result.error || 'Failed to enable biometric authentication');
      }
    } catch (error) {
      console.error('Biometric setup error:', error);
      toast.error('Failed to enable biometric authentication. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDismiss = () => {
    // Mark as prompted so we don't show again this session
    localStorage.setItem('biometric_setup_prompted', 'true');
    onClose();
  };

  if (!isOpen) {
    console.log('🔐 BiometricSetupModal: Not rendering (isOpen = false)');
    return null;
  }

  // Don't show modal if biometrics aren't supported
  if (!isSupported) {
    console.log('🔐 BiometricSetupModal: Not rendering (biometrics not supported)');
    return null;
  }

  console.log('✅ BiometricSetupModal: Rendering modal!');
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-sm p-4 animate-fade-in"
      onClick={handleDismiss}
    >
      <div
        className="relative max-w-md w-full bg-white dark:bg-gray-800 rounded-3xl shadow-2xl border border-emerald-100 dark:border-gray-700 animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={handleDismiss}
          disabled={isLoading}
          className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Content */}
        <div className="p-8">
          {/* Icon */}
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-20 h-20 bg-gradient-to-br from-emerald-500 to-green-500 dark:from-emerald-600 dark:to-green-600 rounded-2xl flex items-center justify-center shadow-lg">
                <Fingerprint className="w-10 h-10 text-white" />
              </div>
              <div className="absolute -top-1 -right-1">
                <Sparkles className="w-6 h-6 text-amber-400 drop-shadow-lg" />
              </div>
            </div>
          </div>

          {/* Title */}
          <h2 className="text-2xl font-bold text-center mb-3 text-gray-900 dark:text-white">
            Unlock Navrang faster?
          </h2>

          {/* Description */}
          <p className="text-center text-gray-600 dark:text-gray-300 mb-8">
            Enable <span className="font-semibold text-emerald-600 dark:text-emerald-400">{biometricName}</span> for quick and secure login without typing your password.
          </p>

          {/* Benefits */}
          <div className="space-y-3 mb-8">
            <div className="flex items-start gap-3 p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl border border-emerald-100 dark:border-emerald-800">
              <div className="w-6 h-6 rounded-full bg-emerald-500 dark:bg-emerald-600 flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">✓</span>
              </div>
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white text-sm">Lightning Fast</h3>
                <p className="text-xs text-gray-600 dark:text-gray-400">Login in seconds with just a tap</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-100 dark:border-blue-800">
              <div className="w-6 h-6 rounded-full bg-blue-500 dark:bg-blue-600 flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">🔒</span>
              </div>
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white text-sm">Ultra Secure</h3>
                <p className="text-xs text-gray-600 dark:text-gray-400">Your biometric data never leaves your device</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 bg-purple-50 dark:bg-purple-900/20 rounded-xl border border-purple-100 dark:border-purple-800">
              <div className="w-6 h-6 rounded-full bg-purple-500 dark:bg-purple-600 flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">⚡</span>
              </div>
              <div>
                <h3 className="font-semibold text-gray-900 dark:text-white text-sm">Always Available</h3>
                <p className="text-xs text-gray-600 dark:text-gray-400">Works even when offline</p>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="space-y-3">
            <button
              onClick={handleEnableBiometric}
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-emerald-600 to-green-600 dark:from-emerald-500 dark:to-green-500 text-white py-3.5 px-4 rounded-xl font-semibold text-base hover:from-emerald-700 hover:to-green-700 dark:hover:from-emerald-600 dark:hover:to-green-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 dark:focus:ring-emerald-400 focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:-translate-y-0.5"
            >
              {isLoading ? (
                <div className="flex items-center justify-center">
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                  <span>Setting up...</span>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2">
                  <Fingerprint className="w-5 h-5" />
                  <span>Enable {biometricName}</span>
                </div>
              )}
            </button>

            <button
              onClick={handleDismiss}
              disabled={isLoading}
              className="w-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 py-3 px-4 rounded-xl font-medium text-base hover:bg-gray-200 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-400 dark:focus:ring-gray-500 focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Maybe Later
            </button>
          </div>

          {/* Privacy Note */}
          <p className="text-xs text-center text-gray-500 dark:text-gray-400 mt-6">
            Your biometric data stays on your device and is never sent to our servers
          </p>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        @keyframes fade-in {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes slide-up {
          from {
            opacity: 0;
            transform: translateY(20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        .animate-fade-in {
          animation: fade-in 0.2s ease-out;
        }

        .animate-slide-up {
          animation: slide-up 0.3s ease-out 0.1s backwards;
        }
      `}</style>
    </div>
  );
};

export default BiometricSetupModal;
