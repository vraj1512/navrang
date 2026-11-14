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

    const checkSupport = async () => {
      const available = await isPlatformAuthenticatorAvailable();
      setIsSupported(available);
      if (available) {
        const name = getBiometricName();
        setBiometricName(name);
      }
    };

    if (isOpen) {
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
    return null;
  }

  // Don't show modal if biometrics aren't supported
  if (!isSupported) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-sm p-4 animate-bio-fade-in"
      onClick={handleDismiss}
    >
      <div
        className="relative max-w-md w-full bg-white dark:bg-stone-800 rounded-3xl shadow-card-lg border border-[hsl(var(--success)/0.3)] dark:border-stone-700 animate-bio-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={handleDismiss}
          disabled={isLoading}
          className="absolute top-4 right-4 p-2 text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 transition-colors rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 disabled:opacity-50"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Content */}
        <div className="p-8">
          {/* Icon */}
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-20 h-20 bg-[hsl(var(--success))] rounded-card flex items-center justify-center shadow-lg">
                <Fingerprint className="w-10 h-10 text-white" />
              </div>
              <div className="absolute -top-1 -right-1">
                <Sparkles className="w-6 h-6 text-[#7A591D] dark:text-[#C89B4B] drop-shadow-lg" />
              </div>
            </div>
          </div>

          {/* Title */}
          <h2 className="text-2xl font-bold text-center mb-3 text-stone-900 dark:text-white">
            Unlock Navrang faster?
          </h2>

          {/* Description */}
          <p className="text-center text-stone-600 dark:text-stone-300 mb-8">
            Enable <span className="font-semibold text-[hsl(var(--success))]">{biometricName}</span> for quick and secure login without typing your password.
          </p>

          {/* Benefits */}
          <div className="space-y-3 mb-8">
            <div className="flex items-start gap-3 p-3 bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] rounded-xl border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]">
              <div className="w-6 h-6 rounded-full bg-[hsl(var(--success))] dark:bg-[hsl(var(--success))] flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">✓</span>
              </div>
              <div>
                <h3 className="font-semibold text-stone-900 dark:text-white text-sm">Lightning Fast</h3>
                <p className="text-xs text-stone-600 dark:text-stone-400">Login in seconds with just a tap</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 bg-[#F1ECE3] dark:bg-muted rounded-xl border border-border">
              <div className="w-6 h-6 rounded-full bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">🔒</span>
              </div>
              <div>
                <h3 className="font-semibold text-stone-900 dark:text-white text-sm">Ultra Secure</h3>
                <p className="text-xs text-stone-600 dark:text-stone-400">Your biometric data never leaves your device</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 bg-[#F1ECE3] dark:bg-muted rounded-xl border border-border">
              <div className="w-6 h-6 rounded-full bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0 mt-0.5">
                <span className="text-white text-sm">⚡</span>
              </div>
              <div>
                <h3 className="font-semibold text-stone-900 dark:text-white text-sm">Always Available</h3>
                <p className="text-xs text-stone-600 dark:text-stone-400">Works even when offline</p>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="space-y-3">
            <button
              onClick={handleEnableBiometric}
              disabled={isLoading}
              className="w-full bg-[hsl(var(--success))] text-white py-3.5 px-4 rounded-xl font-semibold text-base focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-card-lg transform"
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
              className="w-full bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-stone-200 py-3 px-4 rounded-xl font-medium text-base hover:bg-stone-200 dark:hover:bg-stone-600 focus:outline-none focus:ring-2 focus:ring-ring dark:focus:ring-ring focus:ring-offset-2 dark:focus:ring-offset-gray-800 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Maybe Later
            </button>
          </div>

          {/* Privacy Note */}
          <p className="text-xs text-center text-stone-500 dark:text-stone-400 mt-6">
            Your biometric data stays on your device and is never sent to our servers
          </p>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        /* Namespaced: bare fade-in/slide-up collide with the keyframes other
           components inject, and the last style block to land wins globally. */
        @keyframes bio-fade-in {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes bio-slide-up {
          from {
            opacity: 0;
            transform: translateY(20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        .animate-bio-fade-in {
          animation: bio-fade-in 0.2s ease-out;
        }

        .animate-bio-slide-up {
          animation: bio-slide-up 0.3s ease-out 0.1s backwards;
        }
      `}</style>
    </div>
  );
};

export default BiometricSetupModal;
